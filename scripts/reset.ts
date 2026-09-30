/** Réinitialise la base LOCALE (supprime tout), applique les migrations. */
import "dotenv/config";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

async function main() {
  const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DIRECT_URL ou DATABASE_URL manquant");
  const isLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  if (!isLocal && !process.argv.includes("--force")) {
    console.error("✗ Refusé : la base n'est pas locale. Ajoutez --force si vous êtes certain de vouloir TOUT effacer.");
    process.exit(1);
  }
  const client = postgres(url, { max: 1, onnotice: () => {} });
  await client.unsafe(
    "drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;",
  );
  await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
  await client.end();
  console.log("✓ Base réinitialisée");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
