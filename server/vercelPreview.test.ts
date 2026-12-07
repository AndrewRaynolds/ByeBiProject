import { describe, expect, it } from "vitest";
import { assertVercelPreviewTarget, validateVercelPreviewEnvironment, getPreviewDatabaseFailure } from "./vercelPreview";

const env = {
  VERCEL_API_MODE: "readonly-preview", VERCEL_ENV: "preview", VERCEL_URL: "candidate.vercel.app",
  MERCHANDISE_SALES_MODE: "disabled", PRINTFUL_CONFIRM_ORDERS: "false",
  TRANSACTIONAL_EMAIL_MODE: "disabled", NEWSLETTER_EMAIL_MODE: "disabled",
  CRITICAL_DATA_PERSISTENCE: "database", DATABASE_URL: "postgresql://test:test@127.0.0.1:1/test",
  SUPABASE_URL: "https://supabase.invalid", SUPABASE_SERVICE_ROLE_KEY: "offline-role",
  AVIASALES_PARTNER_ID: "offline",
};

describe("Vercel read-only API runtime", () => {
  it("uses the actual preview origin and requires database credentials without paid-provider keys", () => {
    expect(validateVercelPreviewEnvironment({ ...env, APP_BASE_URL: "https://byebi.it" }).APP_BASE_URL).toBe("https://candidate.vercel.app");
    expect(() => validateVercelPreviewEnvironment({ ...env, DATABASE_URL: undefined })).toThrow("DATABASE_URL is required");
  });
  it.each(["production", "development", undefined])("refuses execution in %s", (target) => {
    expect(() => assertVercelPreviewTarget({ ...env, VERCEL_ENV: target })).toThrow("restricted");
  });
  it.each(["MERCHANDISE_SALES_MODE", "PRINTFUL_CONFIRM_ORDERS", "TRANSACTIONAL_EMAIL_MODE", "NEWSLETTER_EMAIL_MODE"])("fails closed when %s is enabled or absent", (key) => {
    expect(() => assertVercelPreviewTarget({ ...env, [key]: "live" })).toThrow(key);
    expect(() => assertVercelPreviewTarget({ ...env, [key]: undefined })).toThrow(key);
  });
  it("rejects Replit managed credential fallback", () => {
    expect(() => assertVercelPreviewTarget({ ...env, REPL_IDENTITY: "offline" })).toThrow("Replit connector");
  });
});

describe("Preview database diagnostics", () => {
  it("reports only allowlisted codes through wrapped errors", () => {
    expect(getPreviewDatabaseFailure({ message: "secret SQL", cause: { code: "ENETUNREACH", message: "secret URL" } })).toBe("ENETUNREACH");
    expect(getPreviewDatabaseFailure({ code: "28P01" })).toBe("28P01");
    expect(getPreviewDatabaseFailure({ code: "secret-value", message: "secret URL" })).toBe("UNCLASSIFIED");
    expect(getPreviewDatabaseFailure(null)).toBe("UNCLASSIFIED");
    const cycle: { cause?: unknown } = {}; cycle.cause = cycle;
    expect(getPreviewDatabaseFailure(cycle)).toBe("UNCLASSIFIED");
  });
});

const qaRef = "zcbyeduaodndmztpgrif";
const qaUrl = `https://${qaRef}.supabase.co`;
const qaEnv = {
  ...env, VERCEL_API_MODE: "writable-preview", SUPABASE_URL: qaUrl, VITE_SUPABASE_URL: qaUrl,
  DATABASE_URL: `postgresql://postgres.${qaRef}:offline@aws-0-eu-north-1.pooler.supabase.com:6543/postgres`,
};

describe("isolated writable Preview target", () => {
  it("allows the development project's transaction pooler", () => {
    expect(validateVercelPreviewEnvironment(qaEnv).mode).toBe("writable-preview");
  });

  it.each([
    { VERCEL_ENV: "production" },
    { VITE_SUPABASE_URL: "https://different.supabase.co" },
    { SUPABASE_URL: "https://different.supabase.co" },
    { DATABASE_URL: "postgresql://postgres.different:offline@aws-0-eu-west-1.pooler.supabase.com:6543/postgres" },
    { DATABASE_URL: `postgresql://postgres.${qaRef}:offline@not-supabase.invalid:6543/postgres` },
    { DATABASE_URL: `${qaEnv.DATABASE_URL}?host=different.invalid` },
    { MERCHANDISE_SALES_MODE: "test" },
  ])("rejects unsafe configuration %#", (override) => {
    expect(() => validateVercelPreviewEnvironment({ ...qaEnv, ...override })).toThrow();
  });
});
