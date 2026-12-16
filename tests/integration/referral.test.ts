import { and, desc, eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { auditLogs, customers, loyaltyEntries, salons, services } from "@/server/db/schema";
import {
  getCustomerLoyalty,
  getPosLoyalty,
  getPublicLoyaltyCard,
  getReferrerFirstName,
  loyaltyBalance,
} from "@/server/queries/loyalty";
import { openRegister } from "@/server/services/cash";
import { adjustLoyalty, updateLoyaltySettings } from "@/server/services/loyalty";
import { regenerateReferralCode, setReferrer, syncReferral } from "@/server/services/referral";
import { cancelSale, correctSale, createSale, settleSaleDue } from "@/server/services/sales";
import { createFixture, inTx, resetDatabase } from "./helpers";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
let f: Fixture;
let coupe: typeof services.$inferSelect; // 3 000, donne un tampon
let phoneSeq = 0;

const balance = (customerId: string) => loyaltyBalance(db, f.salon.id, customerId);

async function newCustomer(firstName: string, referredById: string | null = null) {
  phoneSeq++;
  const [c] = await db
    .insert(customers)
    .values({
      salonId: f.salon.id,
      firstName,
      lastName: "Test",
      phone: `70 500 ${String(phoneSeq).padStart(2, "0")} 00`,
      referredById,
    })
    .returning();
  return c;
}

function sell(customerId: string, opts: { pay?: number; loyaltyReward?: boolean } = {}) {
  const pay = opts.pay ?? 3000;
  return inTx(f.cashierCtx, (ctx) =>
    createSale(ctx, {
      customerId,
      items: [
        {
          serviceId: coupe.id,
          quantity: 1,
          employeeId: f.employees.awa.id,
          ...(opts.loyaltyReward ? { loyaltyReward: true } : {}),
        },
      ],
      payments: pay > 0 ? [{ method: "CASH", amount: pay }] : [],
    }),
  );
}

const settings = (referralEnabled: boolean, enabled = true) =>
  inTx(f.ownerCtx, (ctx) =>
    updateLoyaltySettings(ctx, { enabled, referralEnabled, stampsForReward: 10, rewardCap: 3000 }),
  );

/** Tampons de parrainage nets d'un client, par vente (ventes à 0 omises). */
async function referralNetBySale(customerId: string) {
  const rows = await db
    .select()
    .from(loyaltyEntries)
    .where(
      and(eq(loyaltyEntries.customerId, customerId), inArray(loyaltyEntries.kind, ["REFERRAL", "REFERRAL_REVERSAL"])),
    );
  const net: Record<string, number> = {};
  for (const r of rows) net[r.saleId!] = (net[r.saleId!] ?? 0) + r.delta;
  return Object.fromEntries(Object.entries(net).filter(([, v]) => v !== 0));
}

beforeAll(async () => {
  await resetDatabase();
  f = await createFixture();
  await inTx(f.cashierCtx, (ctx) => openRegister(ctx, { openingFloat: 0 }));
  [coupe] = await db
    .insert(services)
    .values({ salonId: f.salon.id, name: "Coupe", price: 3000, durationMinutes: 30, grantsStamp: true })
    .returning();
  await settings(true);
});

describe("tampons de parrainage", () => {
  it("la 1re visite payée donne +1 au parrain et +1 au filleul, une seule fois", async () => {
    const parrain = await newCustomer("Parrain1");
    const filleul = await newCustomer("Filleul1", parrain.id);
    const s1 = await sell(filleul.id);
    expect(await balance(filleul.id)).toBe(2);
    expect(await balance(parrain.id)).toBe(1);
    expect(await referralNetBySale(parrain.id)).toEqual({ [s1.id]: 1 });
    await sell(filleul.id);
    expect(await balance(filleul.id)).toBe(3);
    expect(await balance(parrain.id)).toBe(1);
  });

  it("les lignes portent l'autre personne et le côté", async () => {
    const parrain = await newCustomer("Parrain1b");
    const filleul = await newCustomer("Filleul1b", parrain.id);
    await sell(filleul.id);
    const [chezParrain] = await db
      .select()
      .from(loyaltyEntries)
      .where(and(eq(loyaltyEntries.customerId, parrain.id), eq(loyaltyEntries.kind, "REFERRAL")));
    expect(chezParrain).toMatchObject({ referralSide: "PARRAIN", referralCustomerId: filleul.id });
    const [chezFilleul] = await db
      .select()
      .from(loyaltyEntries)
      .where(and(eq(loyaltyEntries.customerId, filleul.id), eq(loyaltyEntries.kind, "REFERRAL")));
    expect(chezFilleul).toMatchObject({ referralSide: "FILLEUL", referralCustomerId: parrain.id });
  });

  it("sans parrain, une visite ne donne que son tampon", async () => {
    const seul = await newCustomer("Seul1");
    await sell(seul.id);
    expect(await balance(seul.id)).toBe(1);
  });

  it("annuler la vente qualifiante retire les deux tampons puis les reporte sur la vente suivante", async () => {
    const parrain = await newCustomer("Parrain2");
    const filleul = await newCustomer("Filleul2", parrain.id);
    const s1 = await sell(filleul.id);
    const s2 = await sell(filleul.id);
    expect(await balance(filleul.id)).toBe(3);
    await inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId: s1.id, reason: "Erreur de saisie" }));
    expect(await balance(filleul.id)).toBe(2);
    expect(await balance(parrain.id)).toBe(1);
    expect(await referralNetBySale(parrain.id)).toEqual({ [s2.id]: 1 });
    expect(await referralNetBySale(filleul.id)).toEqual({ [s2.id]: 1 });

    await inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId: s2.id, reason: "Erreur de saisie" }));
    expect(await balance(filleul.id)).toBe(0);
    expect(await balance(parrain.id)).toBe(0);

    // Plus de vente qualifiante : le parrainage attend la prochaine visite payée.
    const s3 = await sell(filleul.id);
    expect(await balance(filleul.id)).toBe(2);
    expect(await referralNetBySale(parrain.id)).toEqual({ [s3.id]: 1 });
  });

  it("vente à crédit : le parrainage attend que la vente soit soldée", async () => {
    const parrain = await newCustomer("Parrain3");
    const filleul = await newCustomer("Filleul3", parrain.id);
    const res = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        customerId: filleul.id,
        items: [{ serviceId: coupe.id, quantity: 1, employeeId: f.employees.awa.id }],
        payments: [{ method: "CASH", amount: 1000 }],
        payLater: true,
      }),
    );
    expect(await balance(parrain.id)).toBe(0);
    await inTx(f.cashierCtx, (ctx) => settleSaleDue(ctx, { saleId: res.id, method: "CASH", amount: 2000 }));
    expect(await balance(filleul.id)).toBe(2);
    expect(await balance(parrain.id)).toBe(1);
  });

  it("une visite payée uniquement par la coupe offerte ne déclenche pas le parrainage", async () => {
    const parrain = await newCustomer("Parrain4");
    const filleul = await newCustomer("Filleul4", parrain.id);
    await inTx(f.ownerCtx, (ctx) =>
      adjustLoyalty(ctx, { customerId: filleul.id, delta: 10, note: "Préparation du test" }),
    );
    await sell(filleul.id, { pay: 0, loyaltyReward: true });
    expect(await balance(filleul.id)).toBe(0);
    expect(await balance(parrain.id)).toBe(0);
    await sell(filleul.id);
    expect(await balance(filleul.id)).toBe(2);
    expect(await balance(parrain.id)).toBe(1);
  });

  it("changer le client de la vente qualifiante retire le parrainage", async () => {
    const parrain = await newCustomer("Parrain5");
    const filleul = await newCustomer("Filleul5", parrain.id);
    const autre = await newCustomer("Autre5");
    const s = await sell(filleul.id);
    expect(await balance(parrain.id)).toBe(1);
    await inTx(f.ownerCtx, (ctx) => correctSale(ctx, { saleId: s.id, customerId: autre.id, reason: "Mauvais client" }));
    expect(await balance(filleul.id)).toBe(0);
    expect(await balance(parrain.id)).toBe(0);
    expect(await balance(autre.id)).toBe(1);
  });

  it("attribuer une vente à un filleul lui donne son parrainage", async () => {
    const parrain = await newCustomer("Parrain5b");
    const filleul = await newCustomer("Filleul5b", parrain.id);
    const autre = await newCustomer("Autre5b");
    const s = await sell(autre.id);
    await inTx(f.ownerCtx, (ctx) =>
      correctSale(ctx, { saleId: s.id, customerId: filleul.id, reason: "Mauvais client" }),
    );
    expect(await balance(autre.id)).toBe(0);
    expect(await balance(filleul.id)).toBe(2);
    expect(await balance(parrain.id)).toBe(1);
  });

  it("parrainage désactivé : pas de nouveau tampon, ceux déjà donnés restent", async () => {
    const parrain = await newCustomer("Parrain6");
    const ancien = await newCustomer("Ancien6", parrain.id);
    await sell(ancien.id);
    expect(await balance(parrain.id)).toBe(1);
    await settings(false);
    try {
      const nouveau = await newCustomer("Nouveau6", parrain.id);
      await sell(nouveau.id);
      expect(await balance(nouveau.id)).toBe(1);
      expect(await balance(parrain.id)).toBe(1);
      await sell(ancien.id);
      expect(await balance(parrain.id)).toBe(1);
    } finally {
      await settings(true);
    }
  });

  it("un parrain supprimé ne reçoit pas de nouveau tampon", async () => {
    const parrain = await newCustomer("ParrainDel");
    const filleul = await newCustomer("FilleulDel", parrain.id);
    await db.update(customers).set({ deletedAt: new Date() }).where(eq(customers.id, parrain.id));
    await sell(filleul.id);
    expect(await balance(parrain.id)).toBe(0);
    expect(await balance(filleul.id)).toBe(1);
    expect(await referralNetBySale(filleul.id)).toEqual({});
  });

  it("choisir un parrain est refusé quand le parrainage est désactivé", async () => {
    const parrain = await newCustomer("ParrainOff");
    const filleul = await newCustomer("FilleulOff");
    await settings(false);
    try {
      await expect(
        inTx(f.cashierCtx, (ctx) => setReferrer(ctx, { customerId: filleul.id, referrerId: parrain.id })),
      ).rejects.toThrow(/Le parrainage n'est pas activé/);
    } finally {
      await settings(true);
    }
  });

  it("pas de rattrapage : une visite faite parrainage coupé ne déclenche rien à la remise en route", async () => {
    const parrain = await newCustomer("ParrainR");
    const filleul = await newCustomer("FilleulR", parrain.id);
    await settings(false);
    await sell(filleul.id);
    expect(await balance(filleul.id)).toBe(1);
    await new Promise((r) => setTimeout(r, 20));
    await settings(true);
    expect(await balance(parrain.id)).toBe(0);
    const suivante = await sell(filleul.id); // l'ancienne visite ne compte pas
    expect(await balance(parrain.id)).toBe(1);
    expect(await referralNetBySale(parrain.id)).toEqual({ [suivante.id]: 1 });
    expect(await balance(filleul.id)).toBe(3);
  });

  it("programme désactivé : aucun tampon de parrainage", async () => {
    const parrain = await newCustomer("Parrain6b");
    const filleul = await newCustomer("Filleul6b", parrain.id);
    await settings(true, false);
    try {
      await sell(filleul.id);
      expect(await balance(filleul.id)).toBe(0);
      expect(await balance(parrain.id)).toBe(0);
    } finally {
      await settings(true);
    }
  });

  it("des synchronisations simultanées ne donnent les tampons qu'une fois", async () => {
    const parrain = await newCustomer("Parrain7");
    const filleul = await newCustomer("Filleul7");
    await sell(filleul.id);
    // Parrain posé directement en base : seul le recalcul doit donner les tampons.
    await db.update(customers).set({ referredById: parrain.id }).where(eq(customers.id, filleul.id));
    await Promise.all([1, 2, 3].map(() => inTx(f.ownerCtx, (ctx) => syncReferral(ctx, filleul.id))));
    expect(await balance(parrain.id)).toBe(1);
    expect(await balance(filleul.id)).toBe(2);
  });
});

describe("choisir le parrain", () => {
  it("au comptoir (caissier), tant que le client n'est pas venu", async () => {
    const parrain = await newCustomer("ParrainA");
    const filleul = await newCustomer("FilleulA");
    await inTx(f.cashierCtx, (ctx) => setReferrer(ctx, { customerId: filleul.id, referrerId: parrain.id }));
    const [row] = await db.select().from(customers).where(eq(customers.id, filleul.id));
    expect(row.referredById).toBe(parrain.id);
    await sell(filleul.id);
    expect(await balance(parrain.id)).toBe(1);
  });

  it("refuse l'auto-parrainage", async () => {
    const c = await newCustomer("SoloA");
    await expect(inTx(f.cashierCtx, (ctx) => setReferrer(ctx, { customerId: c.id, referrerId: c.id }))).rejects.toThrow(
      /propre parrain/,
    );
  });

  it("refuse une boucle dans la chaîne des parrains", async () => {
    const a = await newCustomer("BoucleA");
    const b = await newCustomer("BoucleB", a.id);
    const c = await newCustomer("BoucleC", b.id);
    await expect(inTx(f.cashierCtx, (ctx) => setReferrer(ctx, { customerId: a.id, referrerId: c.id }))).rejects.toThrow(
      /boucle/,
    );
  });

  it("refuse un parrain supprimé ou d'un autre salon", async () => {
    const filleul = await newCustomer("FilleulD");
    const supprime = await newCustomer("Supprime");
    await db.update(customers).set({ deletedAt: new Date() }).where(eq(customers.id, supprime.id));
    await expect(
      inTx(f.cashierCtx, (ctx) => setReferrer(ctx, { customerId: filleul.id, referrerId: supprime.id })),
    ).rejects.toThrow(/Parrain introuvable/);
    const [autreSalon] = await db.insert(salons).values({ name: "Autre salon" }).returning();
    const [ailleurs] = await db.insert(customers).values({ salonId: autreSalon.id, firstName: "Ailleurs" }).returning();
    await expect(
      inTx(f.cashierCtx, (ctx) => setReferrer(ctx, { customerId: filleul.id, referrerId: ailleurs.id })),
    ).rejects.toThrow(/Parrain introuvable/);
  });

  it("après la 1re visite : caissier refusé, motif obligatoire, tampons déplacés, journal", async () => {
    const a = await newCustomer("ParrainB");
    const b = await newCustomer("ParrainC");
    const filleul = await newCustomer("FilleulB");
    await inTx(f.cashierCtx, (ctx) => setReferrer(ctx, { customerId: filleul.id, referrerId: a.id }));
    await sell(filleul.id);
    expect(await balance(a.id)).toBe(1);

    await expect(
      inTx(f.cashierCtx, (ctx) => setReferrer(ctx, { customerId: filleul.id, referrerId: b.id, note: "Erreur" })),
    ).rejects.toThrow(/propriétaire ou le gérant/);
    await expect(
      inTx(f.ownerCtx, (ctx) => setReferrer(ctx, { customerId: filleul.id, referrerId: b.id })),
    ).rejects.toThrow(/motif/);

    await inTx(f.ownerCtx, (ctx) =>
      setReferrer(ctx, { customerId: filleul.id, referrerId: b.id, note: "Erreur au comptoir" }),
    );
    expect(await balance(a.id)).toBe(0);
    expect(await balance(b.id)).toBe(1);
    expect(await balance(filleul.id)).toBe(2);
    const [log] = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.action, "loyalty.referrer"), eq(auditLogs.entityId, filleul.id)))
      .orderBy(desc(auditLogs.createdAt))
      .limit(1);
    expect(log.metadata).toMatchObject({ from: "ParrainB", to: "ParrainC", note: "Erreur au comptoir" });

    await inTx(f.ownerCtx, (ctx) =>
      setReferrer(ctx, { customerId: filleul.id, referrerId: null, note: "Pas de parrain finalement" }),
    );
    expect(await balance(b.id)).toBe(0);
    expect(await balance(filleul.id)).toBe(1);
  });

  it("parrainage désactivé : changer le parrain est refusé, le tampon déjà donné reste", async () => {
    const a = await newCustomer("ParrainE");
    const b = await newCustomer("ParrainF");
    const filleul = await newCustomer("FilleulE", a.id);
    await sell(filleul.id);
    await settings(false);
    try {
      await expect(
        inTx(f.ownerCtx, (ctx) =>
          setReferrer(ctx, { customerId: filleul.id, referrerId: b.id, note: "Erreur au comptoir" }),
        ),
      ).rejects.toThrow(/Le parrainage n'est pas activé/);
      expect(await balance(a.id)).toBe(1);
      expect(await balance(b.id)).toBe(0);
      expect(await balance(filleul.id)).toBe(2);
    } finally {
      await settings(true);
    }
  });

  it("une vente payée sans tampon suffit pour réserver le changement au propriétaire ou au gérant", async () => {
    const a = await newCustomer("ParrainG");
    const b = await newCustomer("ParrainH");
    const filleul = await newCustomer("FilleulG");
    await settings(true, false);
    try {
      await sell(filleul.id); // programme coupé : aucun tampon
    } finally {
      await settings(true);
    }
    expect(await balance(filleul.id)).toBe(0);
    await expect(
      inTx(f.cashierCtx, (ctx) => setReferrer(ctx, { customerId: filleul.id, referrerId: a.id })),
    ).rejects.toThrow(/propriétaire ou le gérant/);
    await inTx(f.ownerCtx, (ctx) =>
      setReferrer(ctx, { customerId: filleul.id, referrerId: b.id, note: "Il était déjà venu" }),
    );
    const [row] = await db.select().from(customers).where(eq(customers.id, filleul.id));
    expect(row.referredById).toBe(b.id);
  });

  it("des changements croisés A->B et B->A ne créent pas de boucle", async () => {
    const a = await newCustomer("CroiseA");
    const b = await newCustomer("CroiseB");
    const res = await Promise.allSettled([
      inTx(f.cashierCtx, (ctx) => setReferrer(ctx, { customerId: a.id, referrerId: b.id })),
      inTx(f.cashierCtx, (ctx) => setReferrer(ctx, { customerId: b.id, referrerId: a.id })),
    ]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("un nouveau code de parrainage remplace l'ancien", async () => {
    const c = await newCustomer("CodeA");
    const code = await inTx(f.ownerCtx, (ctx) => regenerateReferralCode(ctx, c.id));
    expect(code).toMatch(/^[0-9a-f]{10}$/);
    expect(code).not.toBe(c.referralCode);
  });
});

describe("lectures", () => {
  it("caisse : « Parrainé par ? » pour un client jamais venu, puis « 1re visite » jusqu'à la vente", async () => {
    const parrain = await newCustomer("ParrainL");
    const filleul = await newCustomer("FilleulL");
    let pos = await getPosLoyalty(f.salon.id, filleul.id, "CASHIER");
    expect(pos).toMatchObject({ canSetReferrer: true, referralPending: false });
    expect((await getPosLoyalty(f.salon.id, filleul.id, "STYLIST")).canSetReferrer).toBe(false);

    await inTx(f.cashierCtx, (ctx) => setReferrer(ctx, { customerId: filleul.id, referrerId: parrain.id }));
    pos = await getPosLoyalty(f.salon.id, filleul.id, "CASHIER");
    expect(pos).toMatchObject({ canSetReferrer: false, referralPending: true });

    await sell(filleul.id);
    pos = await getPosLoyalty(f.salon.id, filleul.id, "CASHIER");
    expect(pos).toMatchObject({ canSetReferrer: false, referralPending: false });

    const venu = await newCustomer("VenuL");
    await sell(venu.id);
    expect((await getPosLoyalty(f.salon.id, venu.id, "CASHIER")).canSetReferrer).toBe(false);
  });

  it("caisse : un client déjà venu (vente payée sans tampon) ne peut plus se voir choisir de parrain", async () => {
    const [soin] = await db
      .insert(services)
      .values({ salonId: f.salon.id, name: "Soin sans tampon", price: 2000, durationMinutes: 20, grantsStamp: false })
      .returning();
    const venu = await newCustomer("VenuSansTampon");
    await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        customerId: venu.id,
        items: [{ serviceId: soin.id, quantity: 1, employeeId: f.employees.awa.id }],
        payments: [{ method: "CASH", amount: 2000 }],
      }),
    );
    expect((await getPosLoyalty(f.salon.id, venu.id, "CASHIER")).canSetReferrer).toBe(false);
  });

  it("carte publique : nombre d'amis venus, jamais de nom", async () => {
    const parrain = await newCustomer("ParrainM");
    const venu = await newCustomer("VenuM", parrain.id);
    await newCustomer("AttenteM", parrain.id);
    await sell(venu.id);
    const card = await getPublicLoyaltyCard(parrain.loyaltyToken);
    expect(card?.referral).toEqual({ salonId: f.salon.id, code: parrain.referralCode, count: 1 });
    expect(JSON.stringify(card)).not.toContain("VenuM");
    expect(JSON.stringify(card)).not.toContain("AttenteM");

    await settings(false);
    try {
      expect((await getPublicLoyaltyCard(parrain.loyaltyToken))?.referral).toBeNull();
    } finally {
      await settings(true);
    }
  });

  it("fiche client : parrain, filleuls avec statut, libellés du carnet", async () => {
    const parrain = await newCustomer("ParrainN");
    const venu = await newCustomer("VenuN", parrain.id);
    await newCustomer("AttenteN", parrain.id);
    await sell(venu.id);

    const p = await getCustomerLoyalty(f.salon.id, parrain.id);
    const byName = Object.fromEntries(p!.referral.filleuls.map((x) => [x.firstName, x]));
    expect(byName.VenuN.cameAt).toBeInstanceOf(Date);
    expect(byName.AttenteN.cameAt).toBeNull();
    expect(p!.referral.code).toBe(parrain.referralCode);
    expect(p!.entries.find((e) => e.kind === "REFERRAL")).toMatchObject({
      referralSide: "PARRAIN",
      otherFirstName: "VenuN",
    });

    const v = await getCustomerLoyalty(f.salon.id, venu.id);
    expect(v!.referral.referrer?.firstName).toBe("ParrainN");
    expect(v!.referral.qualified).toBe(true);
    expect(v!.entries.find((e) => e.kind === "REFERRAL")).toMatchObject({
      referralSide: "FILLEUL",
      otherFirstName: "ParrainN",
    });
  });

  it("page d'inscription : prénom du parrain seulement pour un code valide", async () => {
    const parrain = await newCustomer("ParrainO");
    expect(await getReferrerFirstName(f.salon.id, parrain.referralCode)).toBe("ParrainO");
    expect(await getReferrerFirstName(f.salon.id, "0000000000")).toBeNull();
    expect(await getReferrerFirstName(f.salon.id, "n'importe")).toBeNull();
  });
});
