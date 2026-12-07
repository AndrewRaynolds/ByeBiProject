import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

// Test the actual emitted bundle in a fresh process with synthetic credentials.
// Do not inherit host credentials, query a real database, or contact providers.
const mode = process.argv[2] ?? "readonly-preview";
if (!["readonly-preview", "writable-preview", "core-production"].includes(mode)) throw new Error("Invalid Vercel smoke mode");
const production = mode === "core-production";
const writable = mode !== "readonly-preview";
const ref = production ? "lvxuzeemzxxfvndqdnvm" : "zcbyeduaodndmztpgrif";
const supabaseUrl = writable ? `https://${ref}.supabase.co` : "https://supabase.invalid";
const env = {
  NODE_ENV: "production", VERCEL_API_MODE: mode, VERCEL_ENV: production ? "production" : "preview",
  VERCEL_URL: "offline.vercel.app", VERCEL_PROJECT_PRODUCTION_URL: "offline-public.vercel.app", CRITICAL_DATA_PERSISTENCE: "database",
  DATABASE_URL: writable
    ? `postgresql://postgres.${ref}:offline@aws-0-eu-north-1.pooler.supabase.com:6543/postgres`
    : "postgresql://test:test@127.0.0.1:1/test",
  SUPABASE_URL: supabaseUrl, VITE_SUPABASE_URL: supabaseUrl, SUPABASE_SERVICE_ROLE_KEY: "offline-role",
  AVIASALES_PARTNER_ID: "offline", MERCHANDISE_SALES_MODE: "disabled", PRINTFUL_CONFIRM_ORDERS: "false",
  TRANSACTIONAL_EMAIL_MODE: "disabled", NEWSLETTER_EMAIL_MODE: "disabled",
};
const bundle = resolve(".vercel/output/functions/__byebi_api.func/index.cjs");
const test = `
const assert = require('node:assert/strict');
const net = require('node:net');
const originalConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function(...args) {
  let first = args[0]; if (Array.isArray(first)) first = first[0];
  const host = first && typeof first === 'object' ? (first.host || first.hostname) : args[1];
  if (typeof host === 'string' && !['127.0.0.1', 'localhost', '::1'].includes(host)) throw new Error('Offline test blocked external connection');
  return originalConnect.apply(this, args);
};
const { default: handler } = require(${JSON.stringify(bundle)});
const server = require('node:http').createServer(handler);
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const health = await fetch(base + '/api/health');
    assert.equal(health.status, 200);
    assert.equal((await health.json()).runtime, ${JSON.stringify(`vercel-${mode}`)});
    assert.equal(health.headers.get('cache-control'), 'no-store');
    const missing = await fetch(base + '/api/missing');
    assert.equal(missing.status, 404); assert.ok(missing.headers.get('content-type').includes('application/json'));
    for (const [path, options] of [
      ['/api/stripe/webhook', { method: 'POST', body: '{}' }],
      ['/api/newsletter/unsubscribe?token=offline', {}],
      ['/api/trips/1/planning/proposal', { method: 'POST' }],
      ['/api/chat/openai-stream', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'Ciao' }) }],
    ]) assert.equal((await fetch(base + path, options)).status, 503);
    const unauthenticatedSave = await fetch(base + '/api/trips', { method: 'POST' });
    assert.equal(unauthenticatedSave.status, ${writable ? 401 : 503});
    const handoff = await fetch(base + '/api/flights/search?origin=Rome&destination=Barcelona&departDate=2099-10-10&returnDate=2099-10-13&passengers=2&currency=EUR');
    assert.equal(handoff.status, 200);
    const flightUrl = new URL((await handoff.json()).checkoutUrl);
    assert.equal(flightUrl.searchParams.has('marker'), ${!writable});
    const planner = { version: 1, brand: 'byebro', partyType: 'bachelor', origin: { canonical: 'Rome' },
      destination: null, startDate: null, endDate: null, participants: null, budgetPerPerson: null, preferences: null,
      status: 'draft', createdAt: '2026-10-01T12:00:00.000Z', updatedAt: '2026-10-01T12:00:00.000Z' };
    const sse = await fetch(base + '/api/chat/openai-stream', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Ispirami', locale: 'it', planner, plannerAction: { type: 'suggest_destinations', seenIds: [] } }) });
    assert.equal(sse.status, 200); assert.ok(sse.headers.get('content-type').includes('text/event-stream'));
    assert.ok((await sse.text()).includes('"done":true'));
    console.log('PASS actual Vercel bundle: cold start, local routing, no-store, provider/write guards, deterministic SSE');
  } finally { await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
`;
execFileSync(process.execPath, ["--input-type=commonjs", "-e", test], {
  env, stdio: "inherit", timeout: 20_000,
});
