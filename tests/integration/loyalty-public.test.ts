import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { customers } from "@/server/db/schema";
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

  it("un jeton inconnu ou mal formé ne renvoie rien", async () => {
    expect(await getPublicLoyaltyCard("nope")).toBeNull();
    expect(await getPublicLoyaltyCard("0".repeat(32))).toBeNull();
  });
});
