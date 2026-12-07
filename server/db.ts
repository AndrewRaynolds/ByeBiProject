import { Pool } from "pg";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "@shared/schema";
import { isVercelApiMode, VERCEL_CORE_MODE } from "./vercelPreview";

export type AppDatabase = NodePgDatabase<typeof schema>;

export interface DatabaseConnection {
  db: AppDatabase;
  close(): Promise<void>;
}

export function createDatabase(databaseUrl: string): DatabaseConnection {
  const isServerless = isVercelApiMode(process.env.VERCEL_API_MODE);
  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: { rejectUnauthorized: process.env.VERCEL_API_MODE === VERCEL_CORE_MODE },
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
