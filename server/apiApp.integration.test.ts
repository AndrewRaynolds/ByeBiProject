import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createPlannerDraft } from "@shared/plannerSchemas";

const mocks = vi.hoisted(() => ({
  processWebhook: vi.fn(), stream: vi.fn(), getUser: vi.fn(),
  healthCheck: vi.fn(), createTripIfAbsent: vi.fn(),
}));
vi.mock("./storage", () => ({ storage: { healthCheck: mocks.healthCheck, createTripIfAbsent: mocks.createTripIfAbsent } }));
vi.mock("./supabase", () => ({ supabase: { auth: { getUser: mocks.getUser } } }));
vi.mock("./webhookHandlers", () => ({ WebhookHandlers: { processWebhook: mocks.processWebhook }, MerchandiseOrderRetryError: class extends Error {} }));
vi.mock("./services/openai", () => ({ streamOpenAIChatCompletionWithTools: mocks.stream }));

describe("shared API factory and preview safety", () => {
  let regular: Awaited<ReturnType<typeof import("./apiApp").createApiApp>>;
  let preview: typeof regular;
  let qa: typeof regular;
  let base: string, previewBase: string, qaBase: string;
  beforeAll(async () => {
    const { createApiApp } = await import("./apiApp");
    regular = await createApiApp(); preview = await createApiApp({ previewMode: "readonly-preview" });
    qa = await createApiApp({ previewMode: "writable-preview" });
    // Constructing an API must not open a port or start a process worker.
    expect([regular, preview, qa].every(({ server }) => !server.listening)).toBe(true);
    for (const { server } of [regular, preview, qa]) await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(regular.server.address() as AddressInfo).port}`;
    previewBase = `http://127.0.0.1:${(preview.server.address() as AddressInfo).port}`;
    qaBase = `http://127.0.0.1:${(qa.server.address() as AddressInfo).port}`;
  });
  beforeEach(() => { vi.clearAllMocks(); mocks.healthCheck.mockResolvedValue(undefined); mocks.processWebhook.mockResolvedValue(undefined); });
  afterAll(async () => {
    for (const { server } of [regular, preview, qa]) await new Promise<void>(r => server.close(() => r()));
  });
  it("preserves exact Stripe raw bytes before the JSON parser in the standalone API", async () => {
    const raw = '{ "object": "offline", "whitespace":  true }\n';
    const res = await fetch(`${base}/api/stripe/webhook`, { method: "POST", headers: { "Content-Type": "application/json", "stripe-signature": "offline-signature" }, body: raw });
    expect(res.status).toBe(200);
    expect(mocks.processWebhook).toHaveBeenCalledWith(Buffer.from(raw), "offline-signature");
  });
  it("serves independent health, readiness, local handoffs and a JSON API 404", async () => {
    expect(await (await fetch(`${previewBase}/api/health`)).json()).toMatchObject({ status: "ok", runtime: "vercel-readonly-preview" });
    const ready = await fetch(`${previewBase}/api/ready`);
    expect(ready.headers.get("cache-control")).toBe("no-store"); expect((await ready.json()).status).toBe("ready");
    expect(mocks.healthCheck).toHaveBeenCalledTimes(1);
    const handoff = await fetch(`${previewBase}/api/flights/search?origin=Rome&destination=Barcelona&departDate=2099-10-10&returnDate=2099-10-13&passengers=12&currency=EUR`);
    expect(handoff.status).toBe(200); expect((await handoff.json()).checkoutAdults).toBe(9);
    const missing = await fetch(`${previewBase}/api/missing`);
    expect(missing.status).toBe(404); expect(missing.headers.get("content-type")).toContain("application/json");
  });
  it.each(["/api/stripe/webhook", "/api/stripe/publishable-key", "/api/printful/products", "/api/newsletter/confirm?token=offline", "/api/newsletter/unsubscribe?token=offline", "/api/admin/merchandise/orders", "/API/STRIPE/publishable-key"])("blocks provider/commerce route %s", async (path) => {
    const res = await fetch(`${previewBase}${path}`);
    expect(res.status).toBe(503); expect((await res.json()).code).toBe("PREVIEW_OPERATION_DISABLED");
    expect(mocks.processWebhook).not.toHaveBeenCalled();
  });
  it.each(["POST", "PUT", "PATCH", "DELETE"])("blocks %s before it can modify real trip data", async (method) => {
    const res = await fetch(`${previewBase}/api/trips`, { method, headers: { "Content-Type": "application/json" }, body: "{}" });
    expect(res.status).toBe(503); expect((await res.json()).code).toBe("PREVIEW_READ_ONLY");
    expect(mocks.createTripIfAbsent).not.toHaveBeenCalled();
  });
  it("lets an authenticated QA user save their own trip while keeping paid operations blocked", async () => {
    const request = (path: string, body: unknown, authenticated = false) => fetch(`${qaBase}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(authenticated ? { Authorization: "Bearer qa-fixture" } : {}) },
      body: JSON.stringify(body),
    });
    const trip = { userId: "forged-owner", name: "Fixture", participants: 6, startDate: "2099-10-10",
      endDate: "2099-10-13", departureCity: "Rome", destinations: ["Lisbon"], experienceType: "bachelor" };
    expect((await request("/api/trips", trip)).status).toBe(401);
    expect(mocks.createTripIfAbsent).not.toHaveBeenCalled();
    mocks.getUser.mockResolvedValueOnce({ data: { user: { id: "qa-owner" } }, error: null });
    mocks.createTripIfAbsent.mockResolvedValueOnce({ trip: { id: 1 }, created: true });
    expect((await request("/api/trips", trip, true)).status).toBe(201);
    expect(mocks.createTripIfAbsent).toHaveBeenCalledWith({ ...trip, userId: "qa-owner" });
    for (const path of ["/api/stripe/webhook", "/api/printful/shipping-rates", "/api/trips/1/planning/proposal", "/api/chat/openai-stream", "/api/trips/1/options/preview"]) {
      expect((await request(path, {}, true)).status).toBe(503);
    }
    expect(mocks.processWebhook).not.toHaveBeenCalled();
    expect(mocks.stream).not.toHaveBeenCalled();
  });
  it("allows validated deterministic SSE but blocks paid chat and AI proposals", async () => {
    const request = (path: string, body: unknown) => fetch(`${previewBase}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    expect((await request("/api/chat/openai-stream", { message: "Ciao" })).status).toBe(503);
    expect((await request("/api/trips/1/planning/proposal", {})).status).toBe(503);
    const res = await request("/api/chat/openai-stream", { message: "Ispirami", locale: "it", planner: createPlannerDraft({ brand: "byebro", origin: "Roma" }), plannerAction: { type: "suggest_destinations", seenIds: [] } });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(await res.text()).toContain('"done":true');
    expect(mocks.stream).not.toHaveBeenCalled(); expect(mocks.createTripIfAbsent).not.toHaveBeenCalled();
    expect((await request("/api/chat/openai-stream", { plannerAction: {} })).status).toBe(400);
  });
});
