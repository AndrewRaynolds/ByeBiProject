import type { IncomingMessage, ServerResponse } from "node:http";
import type { Express, Request, Response } from "express";
import { validateVercelRuntimeEnvironment, VercelConfigurationError } from "./vercelPreview";
import { getSafeErrorMetadata } from "./safeError";

let application: Promise<Express> | undefined;

async function initialize() {
  const env = validateVercelRuntimeEnvironment(process.env);
  process.env.NODE_ENV = env.NODE_ENV;
  process.env.APP_BASE_URL = env.APP_BASE_URL;
  process.env.DATABASE_URL = env.DATABASE_URL;
  // No import of server/index or Vite: no listener, migrations, backfill, timers,
  // signal handlers, managed webhook creation or database writes at cold start.
  const { createApiApp } = await import("./apiApp");
  return (await createApiApp({ vercelMode: env.mode })).app;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    application ??= initialize().catch((error) => { application = undefined; throw error; });
    const app = await application;
    await new Promise<void>((resolve) => {
      res.once("finish", resolve);
      res.once("close", resolve);
      app(req as Request, res as Response);
    });
  } catch (error) {
    const configField = error instanceof VercelConfigurationError ? error.field : undefined;
    console.error("Vercel API initialization failed", { ...getSafeErrorMetadata(error), configField });
    if (!res.headersSent) {
      res.writeHead(503, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ status: "unavailable" }));
    }
  }
}
