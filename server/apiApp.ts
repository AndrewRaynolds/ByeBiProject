import express, { type Request, type Response, type NextFunction } from "express";
import { registerRoutes } from "./routes";
import { WebhookHandlers } from "./webhookHandlers";
import { aiConcurrencyLimiter, aiLimiter, apiLimiter, commerceLimiter, webhookLimiter, analyticsLimiter, newsletterLimiter } from "./security";
import { storage } from "./storage";
import { createHttpSecurityMiddleware } from "./httpSecurity";
import { getTransactionalEmailStatus } from "./services/transactionalEmail";
import { getNewsletterDeliveryStatus } from "./services/newsletterEmail";
import { requestObservability } from "./requestObservability";
import { getSafeErrorMetadata } from "./safeError";
import { createVercelMutationGuard, createVercelProviderGuard, getPreviewDatabaseFailure, VERCEL_PREVIEW_MODE, type VercelApiMode } from "./vercelPreview";

// Only the standalone entry owns listen(), startup jobs, signals and interval workers.
export async function createApiApp(options: { isShuttingDown?: () => boolean; vercelMode?: VercelApiMode } = {}) {
  const app = express();

  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(createHttpSecurityMiddleware());
  app.use(requestObservability);
  app.use("/api", (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
  if (options.vercelMode) app.use(createVercelProviderGuard(options.vercelMode));

  // Stripe webhook route MUST be registered BEFORE express.json()
  // Stripe integration (connector: Stripe)
  app.post(
    '/api/stripe/webhook',
    webhookLimiter,
    express.raw({ type: 'application/json' }),
    async (req, res) => {
      const signature = req.headers['stripe-signature'];
      if (!signature) {
        return res.status(400).json({ error: 'Missing stripe-signature' });
      }

      try {
        const sig = Array.isArray(signature) ? signature[0] : signature;
        if (!Buffer.isBuffer(req.body)) {
          console.error('STRIPE WEBHOOK ERROR: req.body is not a Buffer');
          return res.status(500).json({ error: 'Webhook processing error' });
        }
        await WebhookHandlers.processWebhook(req.body as Buffer, sig);
        res.status(200).json({ received: true });
      } catch (error: any) {
        console.error('Webhook error', {
          requestId: req.requestId,
          ...getSafeErrorMetadata(error),
        });
        res.status(400).json({ error: 'Webhook processing error' });
      }
    }
  );

  // Now apply JSON middleware for all other routes
  app.use(express.json({ limit: "100kb" }));
  app.use(express.urlencoded({ extended: false, limit: "100kb" }));
  if (options.vercelMode) app.use(createVercelMutationGuard(options.vercelMode));
  app.get("/api/health", (_req, res) => {
    res.status(200).json({
      status: "ok",
      ...(options.vercelMode ? { runtime: `vercel-${options.vercelMode}` } : {}),
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });

  app.get("/api/ready", async (_req, res) => {
    if (options.isShuttingDown?.()) {
      return res.status(503).json({ status: "shutting_down" });
    }

    try {
      await storage.healthCheck();
      res.status(200).json({
        status: "ready",
        persistence:
          process.env.CRITICAL_DATA_PERSISTENCE === "database"
            ? "database"
            : "memory",
        email: {
          orderConfirmations: getTransactionalEmailStatus(),
          newsletter: getNewsletterDeliveryStatus(),
        },
      });
    } catch (error) {
      console.error("Readiness check failed", {
        ...getSafeErrorMetadata(error),
        ...(options.vercelMode ? { connectionFailure: getPreviewDatabaseFailure(error) } : {}),
      });
      res.status(503).json({ status: "unavailable" });
    }
  });

  app.use("/api", apiLimiter);
  app.use("/api/chat", aiConcurrencyLimiter, aiLimiter);
  app.use("/api/generate-itinerary", aiLimiter);
  app.use("/api/stripe", commerceLimiter);
  app.use("/api/printful", commerceLimiter);
  app.use("/api/admin/merchandise", commerceLimiter);
  app.use("/api/analytics", analyticsLimiter);
  app.use("/api/newsletter", newsletterLimiter);

  const server = await registerRoutes(app, { nonCommercial: Boolean(options.vercelMode && options.vercelMode !== VERCEL_PREVIEW_MODE) });
  if (options.vercelMode) {
    app.use("/api", (_req, res) => res.status(404).json({ message: "API route not found" }));
  }
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message =
      status >= 500 && app.get("env") === "production"
        ? "Internal Server Error"
        : err.message || "Internal Server Error";

    console.error("Unhandled request error", getSafeErrorMetadata(err));
    if (!res.headersSent) {
      res.status(status).json({ message });
    }
  });

  return { app, server };
}
