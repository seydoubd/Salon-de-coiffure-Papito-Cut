import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { customers, loyaltySignups, salons } from "@/server/db/schema";
import { getPublicLoyaltyCard } from "@/server/queries/loyalty";
import { joinLoyalty, updateLoyaltySettings } from "@/server/services/loyalty";
import { createFixture, inTx, resetDatabase } from "./helpers";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
let f: Fixture;
const join = (phone: string, ipHash = "ip-a", firstName = "Mehdi") =>
  db.transaction((tx) => joinLoyalty(tx, { salonId: f.salon.id, firstName, phone, consent: false, ipHash }));

beforeAll(async () => {
  await resetDatabase();
  f = await createFixture();
});

describe("inscription par le QR du comptoir", () => {
  it("refuse quand le programme est désactivé", async () => {
    await expect(join("70 111 22 33")).rejects.toThrow(/carte de fidélité/);
  });

  it("crée la fiche d'un nouveau numéro et donne sa carte", async () => {
    await inTx(f.ownerCtx, (ctx) =>
      updateLoyaltySettings(ctx, { enabled: true, stampsForReward: 10, rewardCap: 3000 }),
    );
    const r = await join("70 111 22 33");
    expect(r.status).toBe("created");
    const card = await getPublicLoyaltyCard(r.status === "created" ? r.token : "");
    expect(card?.firstName).toBe("Mehdi");
    expect(card?.progress.stamps).toBe(0);
    expect(JSON.stringify(card)).not.toContain("70 111");
  });

  it("un numéro connu, quelle que soit la saisie, ne donne pas accès à la carte", async () => {
    const r = await join("+221771234567", "ip-b"); // client de la fixture : 77 123 45 67
    expect(r.status).toBe("existing");
    const all = await db.select().from(customers).where(eq(customers.salonId, f.salon.id));
    expect(all.filter((c) => c.phone?.replace(/\D/g, "").endsWith("771234567"))).toHaveLength(1);
  });

  it("limite les inscriptions répétées depuis un même appareil", async () => {
    for (let i = 0; i < 5; i++) await join(`76 000 00 0${i}`, "ip-c", `Test${i}`);
    await expect(join("76 000 00 09", "ip-c")).rejects.toThrow(/Trop d'inscriptions/);
  });

  it("le champ piège invisible ne crée rien", async () => {
    const r = await db.transaction((tx) =>
      joinLoyalty(tx, {
        salonId: f.salon.id,
        firstName: "Bot",
        phone: "75 999 99 99",
        consent: false,
        ipHash: "ip-d",
        website: "spam",
      }),
    );
    expect(r.status).toBe("existing");
    const bots = await db.select().from(customers).where(eq(customers.firstName, "Bot"));
    expect(bots).toHaveLength(0);
  });

  it("deux inscriptions simultanées du même numéro ne créent qu'une fiche", async () => {
    const rs = await Promise.all([join("73 555 44 33", "ip-e", "Ali"), join("73 555 44 33", "ip-f", "Ali")]);
    expect(rs.map((r) => r.status).sort()).toEqual(["created", "existing"]);
    const rows = await db.select().from(customers).where(eq(customers.firstName, "Ali"));
    expect(rows).toHaveLength(1);
  });

  it("purge les traces de plus d'un jour", async () => {
    await db
      .insert(loyaltySignups)
      .values({ salonId: f.salon.id, ipHash: "vieux", createdAt: new Date(Date.now() - 2 * 86400000) });
    await join("72 100 20 30", "ip-g", "Zoe");
    const old = await db.select().from(loyaltySignups).where(eq(loyaltySignups.ipHash, "vieux"));
    expect(old).toHaveLength(0);
  });

  it("limite les inscriptions par salon, tous appareils confondus", async () => {
    const [{ n }] = await db
      .select({ n: sql`count(*)`.mapWith(Number) })
      .from(loyaltySignups)
      .where(eq(loyaltySignups.salonId, f.salon.id));
    if (n < 30) {
      await db
        .insert(loyaltySignups)
        .values(Array.from({ length: 30 - n }, (_, k) => ({ salonId: f.salon.id, ipHash: `fill-${k}` })));
    }
    await expect(join("74 000 00 00", "ip-new")).rejects.toThrow(/Trop d'inscriptions en ce moment/);
  });

  it("un jeton inconnu ou mal formé ne renvoie rien", async () => {
    expect(await getPublicLoyaltyCard("nope")).toBeNull();
    expect(await getPublicLoyaltyCard("0".repeat(32))).toBeNull();
  });
});

describe("inscription par le lien de parrainage", () => {
  const joinWith = (phone: string, referralCode: string | undefined, firstName: string, ipHash: string) =>
    db.transaction((tx) =>
      joinLoyalty(tx, { salonId: f.salon.id, firstName, phone, consent: false, ipHash, referralCode }),
    );
  const byFirstName = async (firstName: string) =>
    (
      await db
        .select()
        .from(customers)
        .where(and(eq(customers.salonId, f.salon.id), eq(customers.firstName, firstName)))
    )[0];

  beforeAll(async () => {
    // Les tests précédents ont atteint le plafond d'inscriptions du salon.
    await db.delete(loyaltySignups).where(eq(loyaltySignups.salonId, f.salon.id));
  });

  it("un nouveau numéro est rattaché au parrain", async () => {
    const r = await joinWith("70 333 44 55", f.customer.referralCode, "Ousmane", "ip-p1");
    expect(r.status).toBe("created");
    expect((await byFirstName("Ousmane")).referredById).toBe(f.customer.id);
  });

  it("un numéro connu n'est pas rattaché", async () => {
    // Mehdi s'est inscrit plus haut avec ce numéro.
    const r = await joinWith("70 111 22 33", f.customer.referralCode, "Mehdi", "ip-p2");
    expect(r.status).toBe("existing");
    expect((await byFirstName("Mehdi")).referredById).toBeNull();
  });

  it("un code inconnu ou illisible est ignoré, sans bloquer l'inscription", async () => {
    expect((await joinWith("70 333 44 56", "0123456789", "Inconnu", "ip-p3")).status).toBe("created");
    expect((await joinWith("70 333 44 57", "pas un code !", "Illisible", "ip-p4")).status).toBe("created");
    expect((await byFirstName("Inconnu")).referredById).toBeNull();
    expect((await byFirstName("Illisible")).referredById).toBeNull();
  });

  it("le code d'un client supprimé est ignoré", async () => {
    const [parti] = await db
      .insert(customers)
      .values({ salonId: f.salon.id, firstName: "Parti", deletedAt: new Date() })
      .returning();
    await joinWith("70 333 44 58", parti.referralCode, "Orphelin", "ip-p5");
    expect((await byFirstName("Orphelin")).referredById).toBeNull();
  });

  it("le code d'un client d'un autre salon est ignoré", async () => {
    const [autreSalon] = await db.insert(salons).values({ name: "Autre salon public" }).returning();
    const [ailleurs] = await db.insert(customers).values({ salonId: autreSalon.id, firstName: "Ailleurs" }).returning();
    const r = await joinWith("70 333 44 59", ailleurs.referralCode, "Voisin", "ip-p6");
    expect(r.status).toBe("created");
    expect((await byFirstName("Voisin")).referredById).toBeNull();
  });
});
