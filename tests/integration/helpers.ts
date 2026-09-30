import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { db } from "@/server/db";
import { employees, serviceCategories, services, customers, expenseCategories } from "@/server/db/schema";
import type { ServiceContext } from "@/server/services/context";
import { setupSalon } from "@/server/services/settings";
import { createUser } from "@/server/services/settings";
import type { Role } from "@/lib/domain/constants";

export async function resetDatabase() {
  const url = process.env.DATABASE_URL!;
  if (!/localhost|127\.0\.0\.1/.test(url) || !url.includes("test")) {
    throw new Error("Les tests d'intégration doivent tourner sur une base locale de test.");
  }
  const client = postgres(url, { max: 1, onnotice: () => {} });
  await client.unsafe(
    "drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;",
  );
  await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
  await client.end();
}

export async function createFixture() {
  const { salon, owner } = await setupSalon(db, {
    salonName: "Salon Test",
    fullName: "Propriétaire",
    email: `owner-${Date.now()}@test.local`,
    password: "motdepasse",
  });
  const ctxFor = (userId: string, userName: string, role: Role, employeeId: string | null = null): ServiceContext => ({
    db,
    salonId: salon.id,
    userId,
    userName,
    role,
    employeeId,
    timezone: salon.timezone,
  });
  const ownerCtx = ctxFor(owner.id, owner.fullName, "OWNER");

  const [tresses] = await db
    .select()
    .from(serviceCategories)
    .where(sql`${serviceCategories.name} = 'Tresses'`);
  const [soins] = await db
    .select()
    .from(serviceCategories)
    .where(sql`${serviceCategories.name} = 'Soins'`);
  const [knotless, soin, brushing] = await db
    .insert(services)
    .values([
      {
        salonId: salon.id,
        categoryId: tresses.id,
        name: "Knotless Braids",
        price: 30000,
        durationMinutes: 180,
        commissionRate: 3000,
      },
      {
        salonId: salon.id,
        categoryId: soins.id,
        name: "Soin profond",
        price: 5000,
        durationMinutes: 30,
        commissionRate: 2500,
      },
      { salonId: salon.id, categoryId: soins.id, name: "Brushing", price: 5000, durationMinutes: 45 },
    ])
    .returning();
  const [awa, fatou, mariama] = await db
    .insert(employees)
    .values([
      { salonId: salon.id, firstName: "Awa", compensationType: "COMMISSION", commissionRate: 2000 },
      { salonId: salon.id, firstName: "Fatou", compensationType: "MIXED", fixedSalary: 100000, commissionRate: 1000 },
      { salonId: salon.id, firstName: "Mariama", compensationType: "FIXED", fixedSalary: 200000 },
    ])
    .returning();
  const [aissatou] = await db
    .insert(customers)
    .values({ salonId: salon.id, firstName: "Aïssatou", lastName: "Ndiaye", phone: "77 123 45 67" })
    .returning();
  const cashier = await createUser(ownerCtx, {
    fullName: "Caissière",
    email: `cashier-${Date.now()}@test.local`,
    role: "CASHIER",
    employeeId: null,
    password: "motdepasse",
  });
  const cashierCtx = ctxFor(cashier.id, "Caissière", "CASHIER");
  const cats = await db
    .select()
    .from(expenseCategories)
    .where(sql`${expenseCategories.salonId} = ${salon.id}`);
  return {
    salon,
    ownerCtx,
    cashierCtx,
    services: { knotless, soin, brushing },
    employees: { awa, fatou, mariama },
    customer: aissatou,
    expenseCategories: Object.fromEntries(cats.map((c) => [c.code, c])),
  };
}

export function inTx<T>(ctx: ServiceContext, fn: (ctx: ServiceContext) => Promise<T>): Promise<T> {
  return db.transaction((tx) => fn({ ...ctx, db: tx }));
}
