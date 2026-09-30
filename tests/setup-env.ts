import "dotenv/config";

// Les tests d'intégration utilisent une base dédiée (jamais la base de production).
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgresql://postgres@localhost:5432/salon_test";
