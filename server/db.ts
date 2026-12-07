import { Pool } from "pg";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "@shared/schema";
import { isVercelApiMode, VERCEL_CORE_MODE, VERCEL_QA_MODE } from "./vercelPreview";
import { supabaseDatabaseCa } from "./supabaseDatabaseCa";

export type AppDatabase = NodePgDatabase<typeof schema>;

export interface DatabaseConnection {
  db: AppDatabase;
  close(): Promise<void>;
}

export function createDatabase(databaseUrl: string): DatabaseConnection {
  const mode = process.env.VERCEL_API_MODE;
  const isServerless = isVercelApiMode(mode);
  const verifyServer = mode === VERCEL_CORE_MODE || mode === VERCEL_QA_MODE;
  let connectionString = databaseUrl;
  if (verifyServer) {
    // pg-connection-string would replace the TLS options below if sslmode remained.
    const url = new URL(databaseUrl);
    url.searchParams.delete("sslmode");
    connectionString = url.toString();
  }
  const pool = new Pool({
    connectionString,
    ssl: verifyServer ? { ca: supabaseDatabaseCa, rejectUnauthorized: true } : { rejectUnauthorized: false },
    max: isServerless ? 1 : 5,
    ...(isServerless ? {
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 1_000,
      allowExitOnIdle: true,
    } : {}),
  });

  return {
    db: drizzle(pool, { schema }),
    close: () => pool.end(),
  };
}
