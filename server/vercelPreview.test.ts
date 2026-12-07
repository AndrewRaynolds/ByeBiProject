import { describe, expect, it } from "vitest";
import { assertVercelApiTarget, validateVercelRuntimeEnvironment, getPreviewDatabaseFailure } from "./vercelPreview";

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
    expect(validateVercelRuntimeEnvironment({ ...env, APP_BASE_URL: "https://byebi.it" }).APP_BASE_URL).toBe("https://candidate.vercel.app");
    expect(() => validateVercelRuntimeEnvironment({ ...env, DATABASE_URL: undefined })).toThrow("DATABASE_URL is required");
  });
  it.each(["production", "development", undefined])("refuses execution in %s", (target) => {
    expect(() => assertVercelApiTarget({ ...env, VERCEL_ENV: target })).toThrow("restricted");
  });
  it.each(["MERCHANDISE_SALES_MODE", "PRINTFUL_CONFIRM_ORDERS", "TRANSACTIONAL_EMAIL_MODE", "NEWSLETTER_EMAIL_MODE"])("fails closed when %s is enabled or absent", (key) => {
    expect(() => assertVercelApiTarget({ ...env, [key]: "live" })).toThrow(key);
    expect(() => assertVercelApiTarget({ ...env, [key]: undefined })).toThrow(key);
  });
  it("rejects Replit managed credential fallback", () => {
    expect(() => assertVercelApiTarget({ ...env, REPL_IDENTITY: "offline" })).toThrow("Replit connector");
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
    expect(validateVercelRuntimeEnvironment(qaEnv).mode).toBe("writable-preview");
  });

  it("keeps only the validated database endpoint and credentials when a copied URL has options", () => {
    const DATABASE_URL = `${qaEnv.DATABASE_URL}?pgbouncer=true&sslmode=require&host=different.invalid`;
    expect(validateVercelRuntimeEnvironment({ ...qaEnv, DATABASE_URL }).DATABASE_URL).toBe(qaEnv.DATABASE_URL);
  });

  it.each([
    { VERCEL_ENV: "production" },
    { VITE_SUPABASE_URL: "https://different.supabase.co" },
    { SUPABASE_URL: "https://different.supabase.co" },
    { DATABASE_URL: "postgresql://postgres.different:offline@aws-0-eu-west-1.pooler.supabase.com:6543/postgres" },
    { DATABASE_URL: `postgresql://postgres.${qaRef}:offline@not-supabase.invalid:6543/postgres` },
    { MERCHANDISE_SALES_MODE: "test" },
  ])("rejects unsafe configuration %#", (override) => {
    expect(() => validateVercelRuntimeEnvironment({ ...qaEnv, ...override })).toThrow();
  });
});

const productionRef = "lvxuzeemzxxfvndqdnvm";
const productionUrl = `https://${productionRef}.supabase.co`;
const productionEnv = {
  ...env, VERCEL_API_MODE: "core-production", VERCEL_ENV: "production",
  VERCEL_PROJECT_PRODUCTION_URL: "byebi.vercel.app", SUPABASE_URL: productionUrl, VITE_SUPABASE_URL: productionUrl,
  DATABASE_URL: `postgresql://postgres.${productionRef}:offline@aws-0-eu-west-1.pooler.supabase.com:6543/postgres`,
};

it("selects the public origin for a staged production deployment without provider credentials", () => {
  expect(validateVercelRuntimeEnvironment(productionEnv).APP_BASE_URL).toBe("https://byebi.vercel.app");
});

it.each([
  { VERCEL_ENV: "preview" },
  { DATABASE_URL: qaEnv.DATABASE_URL },
  { NEWSLETTER_EMAIL_MODE: "live" },
  { VITE_BOOKING_AFFILIATE_ID: "12345" },
])("fails closed for mismatched production setup %#", (override) => {
  expect(() => validateVercelRuntimeEnvironment({ ...productionEnv, ...override })).toThrow();
});
