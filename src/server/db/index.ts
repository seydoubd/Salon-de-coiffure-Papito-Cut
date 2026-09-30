import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { requireEnv } from "@/server/env";

type Database = ReturnType<typeof createDb>;

function createDb() {
  const client = postgres(requireEnv("DATABASE_URL"), {
    // Le pooler Supabase (mode transaction, port 6543) ne supporte pas les requêtes préparées.
    prepare: false,
    max: process.env.NODE_ENV === "production" ? 5 : 10,
    idle_timeout: 20,
  });
  return drizzle(client, { schema, casing: "snake_case" });
}

const globalForDb = globalThis as unknown as { __salonDb?: Database };

/** Instance unique réutilisée entre les rechargements à chaud et les invocations serverless. */
export const db: Database = globalForDb.__salonDb ?? createDb();
if (process.env.NODE_ENV !== "production") globalForDb.__salonDb = db;

export type DB = Database;
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type Executor = DB | Tx;
export { schema };
