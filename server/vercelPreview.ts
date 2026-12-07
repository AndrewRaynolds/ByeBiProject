import type { RequestHandler } from "express";
import { validateRuntimeEnvironment } from "./runtimeConfig";

export const VERCEL_PREVIEW_MODE = "readonly-preview";

export function assertVercelPreviewTarget(env: NodeJS.ProcessEnv) {
  if (env.VERCEL_API_MODE !== VERCEL_PREVIEW_MODE || env.VERCEL_ENV !== "preview") {
    throw new Error("The standalone Vercel API is restricted to readonly-preview deployments");
  }
  for (const [key, expected] of Object.entries({
    MERCHANDISE_SALES_MODE: "disabled",
    PRINTFUL_CONFIRM_ORDERS: "false",
    TRANSACTIONAL_EMAIL_MODE: "disabled",
    NEWSLETTER_EMAIL_MODE: "disabled",
  })) {
    if (env[key] !== expected) throw new Error(`${key} must be ${expected} in readonly-preview`);
  }
  for (const key of ["REPL_IDENTITY", "WEB_REPL_RENEWAL", "REPLIT_DEPLOYMENT", "REPLIT_CONNECTORS_HOSTNAME"]) {
    if (env[key]) throw new Error("Replit connector configuration is not allowed in readonly-preview");
  }
}

export function validateVercelPreviewEnvironment(env: NodeJS.ProcessEnv) {
  assertVercelPreviewTarget(env);
  const appBaseUrl = env.VERCEL_URL ? `https://${env.VERCEL_URL}` : env.APP_BASE_URL;
  const normalized = { ...env, NODE_ENV: "production", APP_BASE_URL: appBaseUrl };
  validateRuntimeEnvironment(normalized);
  return normalized;
}

// These routes can contact providers or mutate orders/subscriptions even on GET.
export const previewProviderGuard: RequestHandler = (req, res, next) => {
  if (/^\/api\/(?:stripe|printful|merchandise|newsletter)(?:\/|$)/i.test(req.path) ||
      /^\/api\/admin\/merchandise(?:\/|$)/i.test(req.path)) {
    return res.status(503).json({ code: "PREVIEW_OPERATION_DISABLED", message: "Provider operations are disabled in this read-only preview" });
  }
  next();
};

export const previewMutationGuard: RequestHandler = (req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  // The route still validates the full contract before emitting deterministic SSE.
  // Requests without plannerAction would invoke OpenAI and are blocked here.
  if (req.method === "POST" && /^\/api\/chat\/openai-stream\/?$/i.test(req.path) && req.body?.plannerAction) return next();
  return res.status(503).json({ code: "PREVIEW_READ_ONLY", message: "Writes and paid AI calls are disabled in this preview" });
};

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
