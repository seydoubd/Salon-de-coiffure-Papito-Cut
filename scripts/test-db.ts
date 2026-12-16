import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";

/** Postgres local pour les tests d'intégration et e2e : npm run db:test-server (laisser tourner). */
async function main() {
  const dir = "./.pg-test";
  const fresh = !existsSync(dir);
  const pg = new EmbeddedPostgres({
    databaseDir: dir,
    user: "postgres",
    password: "postgres",
    port: 5432,
    persistent: true,
  });
  if (fresh) await pg.initialise();
  await pg.start();
  if (fresh) {
    await pg.createDatabase("salon_test");
    await pg.createDatabase("salon_e2e_test");
  }
  console.log("Postgres prêt sur localhost:5432 (salon_test, salon_e2e_test). Ctrl+C pour arrêter.");
  const stop = async () => {
    await pg.stop();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

void main();
