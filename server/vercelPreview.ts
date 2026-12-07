import type { RequestHandler } from "express";
import { validateRuntimeEnvironment } from "./runtimeConfig";

export const VERCEL_PREVIEW_MODE = "readonly-preview";
export const VERCEL_QA_MODE = "writable-preview";
export const VERCEL_CORE_MODE = "core-production";
export type VercelApiMode = typeof VERCEL_PREVIEW_MODE | typeof VERCEL_QA_MODE | typeof VERCEL_CORE_MODE;

// Pin write testing to the separate ByeBi-dev project. This is a public project ref.
const qaRef = "zcbyeduaodndmztpgrif";
const productionRef = "lvxuzeemzxxfvndqdnvm";

export class VercelConfigurationError extends Error {
  constructor(readonly field: string, message: string) {
    super(message);
  }
}

function projectRef(mode: VercelApiMode) {
  if (mode === VERCEL_QA_MODE) return qaRef;
  if (mode === VERCEL_CORE_MODE) return productionRef;
}

export function isVercelApiMode(value: string | undefined): value is VercelApiMode {
  return value === VERCEL_PREVIEW_MODE || value === VERCEL_QA_MODE || value === VERCEL_CORE_MODE;
}

function assertDatabaseProject(databaseUrl: string | undefined, ref: string) {
  const invalidDatabaseUrl = "The database URL must point to the Supabase project for this Vercel mode";
  let url: URL;
  try { url = new URL(databaseUrl ?? ""); }
  catch { throw new VercelConfigurationError("DATABASE_URL_FORMAT", invalidDatabaseUrl); }

  const direct = url.hostname === `db.${ref}.supabase.co` &&
    url.username === "postgres" && ["", "5432"].includes(url.port);
  const pooled = /^aws-\d+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname) &&
    url.username === `postgres.${ref}` && ["5432", "6543"].includes(url.port);
  const safeQuery = [...url.searchParams].every(([key, value]) => key === "sslmode" && ["require", "verify-full"].includes(value));
  if (!["postgres:", "postgresql:"].includes(url.protocol) || url.pathname !== "/postgres" || !url.password || url.hash) {
    throw new VercelConfigurationError("DATABASE_URL_FORMAT", invalidDatabaseUrl);
  }
  if (!direct && !pooled) throw new VercelConfigurationError("DATABASE_URL_TARGET", invalidDatabaseUrl);
  if (!safeQuery) throw new VercelConfigurationError("DATABASE_URL_OPTIONS", invalidDatabaseUrl);
}

export function assertVercelApiTarget(env: NodeJS.ProcessEnv) {
  const mode = env.VERCEL_API_MODE;
  if (!isVercelApiMode(mode) || env.VERCEL_ENV !== (mode === VERCEL_CORE_MODE ? "production" : "preview")) {
    throw new VercelConfigurationError("VERCEL_ENV", "The standalone Vercel API is restricted to the environment for its selected mode");
  }
  const ref = projectRef(mode);
  if (ref && env.VITE_SUPABASE_URL !== `https://${ref}.supabase.co`) {
    throw new VercelConfigurationError("VITE_SUPABASE_URL", "The frontend Supabase URL must point to the project for this Vercel mode");
  }
  if (mode === VERCEL_CORE_MODE && env.VITE_BOOKING_AFFILIATE_ID?.trim()) {
    throw new VercelConfigurationError("VITE_BOOKING_AFFILIATE_ID", "Booking affiliate configuration is unavailable in core-production");
  }
  for (const [key, expected] of Object.entries({
    MERCHANDISE_SALES_MODE: "disabled",
    PRINTFUL_CONFIRM_ORDERS: "false",
    TRANSACTIONAL_EMAIL_MODE: "disabled",
    NEWSLETTER_EMAIL_MODE: "disabled",
  })) {
    if (env[key] !== expected) throw new VercelConfigurationError(key, `${key} must be ${expected} in the standalone Vercel API`);
  }
  for (const key of ["REPL_IDENTITY", "WEB_REPL_RENEWAL", "REPLIT_DEPLOYMENT", "REPLIT_CONNECTORS_HOSTNAME"]) {
    if (env[key]) throw new VercelConfigurationError(key, "Replit connector configuration is not allowed in the standalone Vercel API");
  }
  return mode;
}

export function validateVercelRuntimeEnvironment(env: NodeJS.ProcessEnv) {
  const mode = assertVercelApiTarget(env);
  const hostname = mode === VERCEL_CORE_MODE ? env.VERCEL_PROJECT_PRODUCTION_URL : env.VERCEL_URL;
  const appBaseUrl = hostname ? `https://${hostname}` : env.APP_BASE_URL;
  const normalized = { ...env, NODE_ENV: "production", APP_BASE_URL: appBaseUrl };
  const ref = projectRef(mode);
  if (ref) {
    if (env.SUPABASE_URL !== `https://${ref}.supabase.co`) {
      throw new VercelConfigurationError("SUPABASE_URL", "The server Supabase URL must point to the project for this Vercel mode");
    }
    assertDatabaseProject(env.DATABASE_URL, ref);
  }
  if (!env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    throw new VercelConfigurationError("SUPABASE_SERVICE_ROLE_KEY", "The Supabase server key is required");
  }
  if (!appBaseUrl) throw new VercelConfigurationError("APP_BASE_URL", "The public app URL is required");
  try {
    validateRuntimeEnvironment(normalized, { validateProviderCredentials: false });
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    throw new VercelConfigurationError("RUNTIME_ENVIRONMENT", error.message);
  }
  return { ...normalized, mode };
}

// These routes can contact providers or mutate orders/subscriptions even on GET.
export function createVercelProviderGuard(mode: VercelApiMode): RequestHandler {
  return (req, res, next) => {
    // Existing order history is an authenticated DB read. Status reconciliation is blocked.
    const orderHistory = /^\/api\/merchandise\/orders\/?$/i.test(req.path);
    if (mode !== VERCEL_PREVIEW_MODE && orderHistory && ["GET", "HEAD"].includes(req.method)) return next();
    if (/^\/api\/(?:stripe|printful|merchandise|newsletter)(?:\/|$)/i.test(req.path) ||
        /^\/api\/admin\/merchandise(?:\/|$)/i.test(req.path)) {
      return res.status(503).json({ code: "PREVIEW_OPERATION_DISABLED", message: "Provider operations are disabled on this deployment" });
    }
    next();
  };
}

// Allow only established trip and expense writes in the isolated QA and non-commercial production deployments.
const coreWrites: Record<string, RegExp> = {
  POST: /^\/api\/(?:trips(?:\/\d+\/(?:invite|options))?|expense-groups|expenses)\/?$/i,
  PUT: /^\/api\/(?:trips\/\d+\/(?:planning|organization-status)|expenses\/\d+)\/?$/i,
  PATCH: /^\/api\/trips\/\d+\/(?:preferences|options\/\d+)\/?$/i,
  DELETE: /^\/api\/(?:trips\/\d+(?:\/(?:invite|options\/\d+))?|expense-groups\/\d+|expenses\/\d+)\/?$/i,
};

export function createVercelMutationGuard(mode: VercelApiMode): RequestHandler {
  return (req, res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    // The route still validates the full contract before emitting deterministic SSE.
    if (req.method === "POST" && /^\/api\/chat\/openai-stream\/?$/i.test(req.path) && req.body?.plannerAction) return next();
    if (mode !== VERCEL_PREVIEW_MODE && coreWrites[req.method]?.test(req.path)) return next();
    return res.status(503).json({
      code: mode === VERCEL_PREVIEW_MODE ? "PREVIEW_READ_ONLY" : "PREVIEW_OPERATION_DISABLED",
      message: "This operation is disabled on this deployment",
    });
  };
}

// A bounded diagnostic for Preview logs; never log raw pg messages, SQL or URLs.
export function getPreviewDatabaseFailure(error: unknown): string {
  const allowed = new Set(["28P01", "28000", "3D000", "53300", "ENETUNREACH", "EHOSTUNREACH", "ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ETIMEDOUT", "SELF_SIGNED_CERT_IN_CHAIN", "DEPTH_ZERO_SELF_SIGNED_CERT", "CERT_HAS_EXPIRED", "UNABLE_TO_VERIFY_LEAF_SIGNATURE"]);
  let current = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth++) {
    const item = current as { code?: unknown; cause?: unknown };
    if (typeof item.code === "string" && allowed.has(item.code)) return item.code;
    current = item.cause;
  }
  return "UNCLASSIFIED";
}
