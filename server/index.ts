import "dotenv/config";
import { createApiApp } from "./apiApp";
import { setupVite, serveStatic, log } from "./vite";
import { runMigrations } from "stripe-replit-sync";
import { getManagedStripeWebhookUrl, getStripeSync, hasStripeCredentials } from "./stripeClient";
import { storage } from "./storage";
import { validateRuntimeEnvironment } from "./runtimeConfig";
import { startTransactionalEmailWorker } from "./services/transactionalEmail";
import { getSafeErrorMetadata } from "./safeError";

let isShuttingDown = false;

async function initStripe() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.warn('DATABASE_URL not set - Stripe sync disabled');
    return;
  }

  if (!hasStripeCredentials() && !process.env.REPL_IDENTITY && !process.env.WEB_REPL_RENEWAL) {
    console.warn('Stripe credentials not set - Stripe sync disabled');
    return;
  }

  try {
    console.log('Initializing Stripe schema...');
    await runMigrations({ databaseUrl });
    console.log('Stripe schema ready');

    const stripeSync = await getStripeSync();

    const managedWebhookUrl = getManagedStripeWebhookUrl();
    if (managedWebhookUrl) {
      console.log('Setting up managed webhook...');
      try {
        const result = await stripeSync.findOrCreateManagedWebhook(managedWebhookUrl);
        console.log(`Webhook configured: ${result?.webhook?.url || 'OK'}`);
      } catch (err: any) {
        console.warn('Webhook setup skipped:', err.message);
      }
    } else {
      console.log('Managed Stripe webhook setup skipped outside a production Replit deployment');
    }

    console.log('Syncing Stripe data...');
    stripeSync.syncBackfill()
      .then(() => console.log('Stripe data synced'))
      .catch((err: unknown) => console.error('Error syncing Stripe data', getSafeErrorMetadata(err)));
  } catch (error) {
    console.error('Failed to initialize Stripe', getSafeErrorMetadata(error));
  }
}

async function startServer() {
  validateRuntimeEnvironment(process.env);
  await initStripe();

  const { app, server } = await createApiApp({ isShuttingDown: () => isShuttingDown });

  if (app.get("env") === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const port = Number(process.env.PORT) || 5000;
  const host = process.env.HOST ?? "0.0.0.0";
  const listenOptions: Parameters<typeof server.listen>[0] = { port, host };

  if (process.platform === "linux") {
    listenOptions.reusePort = true;
  }

  await new Promise<void>((resolve, reject) => {
    const handleStartupError = (error: Error) => {
      server.off("error", handleStartupError);
      reject(error);
    };

    server.once("error", handleStartupError);
    server.listen(listenOptions, () => {
      server.off("error", handleStartupError);
      resolve();
    });
  });

  log(`serving on port ${port}`);
  const stopTransactionalEmailWorker = startTransactionalEmailWorker();

  const shutdown = (signal: NodeJS.Signals) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    stopTransactionalEmailWorker();
    log(`${signal} received, shutting down`);

    const forceShutdownTimer = setTimeout(() => {
      console.error("Graceful shutdown timed out");
      process.exit(1);
    }, 10_000);
    forceShutdownTimer.unref();

    server.close(async (serverError) => {
      let exitCode = serverError ? 1 : 0;

      if (serverError) {
        console.error("HTTP server shutdown failed", getSafeErrorMetadata(serverError));
      }

      try {
        await storage.close();
      } catch (databaseError) {
        exitCode = 1;
        console.error("Database shutdown failed", getSafeErrorMetadata(databaseError));
      } finally {
        clearTimeout(forceShutdownTimer);
        process.exit(exitCode);
      }
    });
  };

  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

startServer().catch(async (error) => {
  console.error("Server startup failed", getSafeErrorMetadata(error));
  try {
    await storage.close();
  } catch (databaseError) {
    console.error("Database cleanup after startup failure failed", getSafeErrorMetadata(databaseError));
  }
  process.exitCode = 1;
});
