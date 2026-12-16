import { and, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_REMINDERS } from "@/lib/domain/reminders";
import { db } from "@/server/db";
import { appointments, auditLogs, customers, loyaltyEntries, salons } from "@/server/db/schema";
import { updateLoyaltySettings } from "@/server/services/loyalty";
import { getReminderSettings, listRemindable } from "@/server/queries/reminders";
import { markReminded, updateReminderSettings } from "@/server/services/reminders";
import { createFixture, inTx, resetDatabase } from "./helpers";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
let f: Fixture;
let seq = 0;

const NOW = new Date("2026-12-16T15:00:00Z"); // Dakar = UTC
const daysAgo = (n: number, time = "12:00") => {
  const d = new Date(`2026-12-16T${time}:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d;
};

async function client(firstName: string, values: Partial<typeof customers.$inferInsert> = {}) {
  seq++;
  const [c] = await db
    .insert(customers)
    .values({
      salonId: f.salon.id,
      firstName,
      phone: `70 600 ${String(seq).padStart(2, "0")} 00`,
      lastVisitAt: daysAgo(40),
      ...values,
    })
    .returning();
  return c;
}

const names = async () => (await listRemindable(f.salon.id, NOW)).rows.map((r) => r.firstName);
const appointment = (customerId: string, startsAt: Date, status: "SCHEDULED" | "CONFIRMED" | "CANCELLED") =>
  db.insert(appointments).values({ salonId: f.salon.id, customerId, startsAt, durationMinutes: 30, status });

beforeAll(async () => {
  await resetDatabase();
  f = await createFixture();
});

beforeEach(async () => {
  await db.delete(appointments);
  await db.delete(loyaltyEntries);
  await db.delete(customers);
});

describe("qui apparaît", () => {
  it("fiche active, avec numéro et dernière visite d'au moins N jours", async () => {
    await client("Absent");
    await client("Seuil", { lastVisitAt: daysAgo(28, "23:59") });
    await client("Recent", { lastVisitAt: daysAgo(27, "00:00") });
    await client("Jamais", { lastVisitAt: null });
    await client("SansNumero", { phone: null });
    await client("NumeroVide", { phone: " - " });
    await client("Supprime", { deletedAt: NOW });
    await client("SansAccord", { marketingConsent: false });
    expect((await names()).sort()).toEqual(["Absent", "SansAccord", "Seuil"]);
    const seuil = (await listRemindable(f.salon.id, NOW)).rows.find((r) => r.firstName === "Seuil");
    expect(seuil?.days).toBe(28);
  });

  it("un rendez-vous prévu ou confirmé à partir d'aujourd'hui l'écarte", async () => {
    const prevu = await client("Prevu");
    const confirme = await client("Confirme");
    const annule = await client("Annule");
    const passe = await client("Passe");
    await appointment(prevu.id, daysAgo(-3), "SCHEDULED");
    await appointment(confirme.id, daysAgo(0, "00:00"), "CONFIRMED");
    await appointment(annule.id, daysAgo(-3), "CANCELLED");
    await appointment(passe.id, daysAgo(1, "23:59"), "SCHEDULED");
    expect((await names()).sort()).toEqual(["Annule", "Passe"]);
  });

  it("déjà relancé aujourd'hui : absent jusqu'au lendemain", async () => {
    await client("Aujourdhui", { lastRemindedAt: daysAgo(0, "00:00") });
    await client("Hier", { lastRemindedAt: daysAgo(1, "23:59") });
    expect(await names()).toEqual(["Hier"]);
  });

  it("jamais relancés (ou avant la dernière visite) d'abord, puis les absences les plus récentes", async () => {
    await client("RelanceRecent", { lastVisitAt: daysAgo(30), lastRemindedAt: daysAgo(2) });
    await client("JamaisAncien", { lastVisitAt: daysAgo(90) });
    await client("VieilleRelance", { lastVisitAt: daysAgo(50), lastRemindedAt: daysAgo(60) });
    await client("RelanceAncien", { lastVisitAt: daysAgo(80), lastRemindedAt: daysAgo(2) });
    await client("JamaisRecent", { lastVisitAt: daysAgo(35) });
    const { rows } = await listRemindable(f.salon.id, NOW);
    expect(rows.map((r) => r.firstName)).toEqual([
      "JamaisRecent",
      "VieilleRelance",
      "JamaisAncien",
      "RelanceRecent",
      "RelanceAncien",
    ]);
    // Une relance antérieure à la dernière visite n'est plus affichée.
    expect(rows.find((r) => r.firstName === "VieilleRelance")?.remindedAt).toBeNull();
    expect(rows.find((r) => r.firstName === "RelanceRecent")?.remindedAt).toEqual(daysAgo(2));
  });

  it("donne les tampons de chacun", async () => {
    const riche = await client("Riche");
    await client("Zero");
    await db.insert(loyaltyEntries).values(
      [9, 3].map((delta) => ({
        salonId: f.salon.id,
        customerId: riche.id,
        delta,
        kind: "ADJUST" as const,
        note: "test",
        occurredAt: NOW,
      })),
    );
    await inTx(f.ownerCtx, (ctx) =>
      updateLoyaltySettings(ctx, { enabled: true, stampsForReward: 10, rewardCap: 3000 }),
    );
    const { rows } = await listRemindable(f.salon.id, NOW);
    expect(rows.find((r) => r.firstName === "Riche")?.progress).toMatchObject({ rewards: 1, stamps: 2, toNext: 8 });
    expect(rows.find((r) => r.firstName === "Zero")?.progress).toMatchObject({ rewards: 0, stamps: 0, toNext: 10 });
  });

  it("affiche au plus 200 clients et annonce le total", async () => {
    await db.insert(customers).values(
      Array.from({ length: 201 }, (_, i) => ({
        salonId: f.salon.id,
        firstName: `C${i}`,
        phone: "70 000 00 00",
        lastVisitAt: daysAgo(40),
      })),
    );
    const list = await listRemindable(f.salon.id, NOW);
    expect(list.rows).toHaveLength(200);
    expect(list.total).toBe(201);
  });

  it("ne montre jamais les clients d'un autre salon", async () => {
    const [other] = await db.insert(salons).values({ name: "Autre" }).returning();
    await client("Ailleurs", { salonId: other.id });
    expect(await names()).toEqual([]);
  });
});

describe("enregistrer une relance", () => {
  it("le caissier relance : le client sort de la liste jusqu'au lendemain", async () => {
    const c = await client("Awa");
    await inTx(f.cashierCtx, (ctx) => markReminded(ctx, c.id, { at: NOW }));
    expect(await names()).toEqual([]);
    const tomorrow = new Date("2026-12-17T08:00:00Z");
    expect((await listRemindable(f.salon.id, tomorrow)).rows[0]?.remindedAt).toEqual(NOW);
  });

  it("refuse un client d'un autre salon ou supprimé", async () => {
    const [other] = await db.insert(salons).values({ name: "Autre 2" }).returning();
    const ailleurs = await client("Ailleurs", { salonId: other.id });
    const supprime = await client("Supprime", { deletedAt: NOW });
    for (const id of [ailleurs.id, supprime.id]) {
      await expect(inTx(f.cashierCtx, (ctx) => markReminded(ctx, id))).rejects.toThrow("Client introuvable");
    }
    const [row] = await db.select().from(customers).where(eq(customers.id, ailleurs.id));
    expect(row.lastRemindedAt).toBeNull();
  });
});

describe("réglages", () => {
  it("s'enregistrent sans toucher aux autres réglages, avec une trace au journal", async () => {
    const [before] = await db.select({ settings: salons.settings }).from(salons).where(eq(salons.id, f.salon.id));
    expect(await getReminderSettings(f.salon.id)).toEqual(DEFAULT_REMINDERS);
    await inTx(f.ownerCtx, (ctx) => updateReminderSettings(ctx, { ...DEFAULT_REMINDERS, delayDays: 60 }));
    const [after] = await db.select({ settings: salons.settings }).from(salons).where(eq(salons.id, f.salon.id));
    expect(after.settings).toEqual({ ...before.settings, reminders: { ...DEFAULT_REMINDERS, delayDays: 60 } });
    expect((await listRemindable(f.salon.id, NOW)).settings.delayDays).toBe(60);
    const logs = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.salonId, f.salon.id), eq(auditLogs.action, "reminders.settings")));
    expect(logs).toHaveLength(1);
  });
});
