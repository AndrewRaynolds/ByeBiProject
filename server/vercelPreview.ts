import type { RequestHandler } from "express";
import { validateRuntimeEnvironment } from "./runtimeConfig";

export const VERCEL_PREVIEW_MODE = "readonly-preview";
export const VERCEL_QA_MODE = "writable-preview";
export type VercelPreviewMode = typeof VERCEL_PREVIEW_MODE | typeof VERCEL_QA_MODE;

// Pin write testing to the separate ByeBi-dev project. This is a public project ref.
const qaRef = "zcbyeduaodndmztpgrif";
const qaUrl = `https://${qaRef}.supabase.co`;

export function isVercelPreviewMode(value: string | undefined): value is VercelPreviewMode {
  return value === VERCEL_PREVIEW_MODE || value === VERCEL_QA_MODE;
}

function assertQaDatabase(databaseUrl: string | undefined) {
  let url: URL;
  try { url = new URL(databaseUrl ?? ""); }
  catch { throw new Error("Writable preview requires the ByeBi-dev database URL"); }

  const direct = url.hostname === `db.${qaRef}.supabase.co` &&
    url.username === "postgres" && ["", "5432"].includes(url.port);
  const pooled = /^aws-\d+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname) &&
    url.username === `postgres.${qaRef}` && ["5432", "6543"].includes(url.port);
  const safeQuery = [...url.searchParams].every(([key, value]) => key === "sslmode" && value === "require");
  if (!["postgres:", "postgresql:"].includes(url.protocol) || url.pathname !== "/postgres" ||
      !url.password || url.hash || !safeQuery || (!direct && !pooled)) {
    throw new Error("Writable preview requires the ByeBi-dev database URL");
  }
}

export function assertVercelPreviewTarget(env: NodeJS.ProcessEnv) {
  const mode = env.VERCEL_API_MODE;
  if (!isVercelPreviewMode(mode) || env.VERCEL_ENV !== "preview") {
    throw new Error("The standalone Vercel API is restricted to Preview deployments");
  }
  if (mode === VERCEL_QA_MODE && env.VITE_SUPABASE_URL !== qaUrl) {
    throw new Error("Writable preview requires the ByeBi-dev frontend Supabase URL");
  }
  for (const [key, expected] of Object.entries({
    MERCHANDISE_SALES_MODE: "disabled",
    PRINTFUL_CONFIRM_ORDERS: "false",
    TRANSACTIONAL_EMAIL_MODE: "disabled",
    NEWSLETTER_EMAIL_MODE: "disabled",
  })) {
    if (env[key] !== expected) throw new Error(`${key} must be ${expected} in Vercel Preview`);
  }
  for (const key of ["REPL_IDENTITY", "WEB_REPL_RENEWAL", "REPLIT_DEPLOYMENT", "REPLIT_CONNECTORS_HOSTNAME"]) {
    if (env[key]) throw new Error("Replit connector configuration is not allowed in Vercel Preview");
  }
  return mode;
}

export function validateVercelPreviewEnvironment(env: NodeJS.ProcessEnv) {
  const mode = assertVercelPreviewTarget(env);
  const appBaseUrl = env.VERCEL_URL ? `https://${env.VERCEL_URL}` : env.APP_BASE_URL;
  const normalized = { ...env, NODE_ENV: "production", APP_BASE_URL: appBaseUrl };
  if (mode === VERCEL_QA_MODE) {
    if (env.SUPABASE_URL !== qaUrl) throw new Error("Writable preview requires the ByeBi-dev server Supabase URL");
    assertQaDatabase(env.DATABASE_URL);
  }
  validateRuntimeEnvironment(normalized, { validateProviderCredentials: false });
  return { ...normalized, mode };
}

// These routes can contact providers or mutate orders/subscriptions even on GET.
export const previewProviderGuard: RequestHandler = (req, res, next) => {
  if (/^\/api\/(?:stripe|printful|merchandise|newsletter)(?:\/|$)/i.test(req.path) ||
      /^\/api\/admin\/merchandise(?:\/|$)/i.test(req.path)) {
    return res.status(503).json({ code: "PREVIEW_OPERATION_DISABLED", message: "Provider operations are disabled in this preview" });
  }
  next();
};

// Allow only established trip and expense writes in the isolated QA deployment.
const qaWrites: Record<string, RegExp> = {
  POST: /^\/api\/(?:trips(?:\/\d+\/(?:invite|options))?|expense-groups|expenses)\/?$/i,
  PUT: /^\/api\/(?:trips\/\d+\/(?:planning|organization-status)|expenses\/\d+)\/?$/i,
  PATCH: /^\/api\/trips\/\d+\/(?:preferences|options\/\d+)\/?$/i,
  DELETE: /^\/api\/(?:trips\/\d+(?:\/(?:invite|options\/\d+))?|expense-groups\/\d+|expenses\/\d+)\/?$/i,
};

export function createPreviewMutationGuard(mode: VercelPreviewMode): RequestHandler {
  return (req, res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    // The route still validates the full contract before emitting deterministic SSE.
    if (req.method === "POST" && /^\/api\/chat\/openai-stream\/?$/i.test(req.path) && req.body?.plannerAction) return next();
    if (mode === VERCEL_QA_MODE && qaWrites[req.method]?.test(req.path)) return next();
    return res.status(503).json({
      code: mode === VERCEL_QA_MODE ? "PREVIEW_OPERATION_DISABLED" : "PREVIEW_READ_ONLY",
      message: "This operation is disabled in this preview",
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
