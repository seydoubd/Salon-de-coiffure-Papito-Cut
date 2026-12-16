import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { shiftYmd, toYmd } from "@/lib/domain/dates";
import { db } from "@/server/db";
import { commissions, customers, loyaltyEntries, saleItems, salons, services } from "@/server/db/schema";
import { loyaltyBalance } from "@/server/queries/loyalty";
import { setUserPin } from "@/server/services/approval";
import { saveCardPlan } from "@/server/services/cards";
import { openRegister } from "@/server/services/cash";
import { adjustLoyalty, updateLoyaltySettings } from "@/server/services/loyalty";
import { updateSalonSettings } from "@/server/services/settings";
import { cancelSale, correctSale, createSale, refundSale } from "@/server/services/sales";
import { createFixture, inTx, resetDatabase } from "./helpers";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
let f: Fixture;
let coupe: typeof services.$inferSelect; // 3 000, donne un tampon
let degrade: typeof services.$inferSelect; // 5 000, donne un tampon
const tz = "Africa/Dakar";

const balance = (customerId = f.customer.id) => loyaltyBalance(db, f.salon.id, customerId);

type Item = Parameters<typeof createSale>[1]["items"][number];
function sell(
  items: Item[],
  pay: number,
  opts: { customerId?: string | null; saleDate?: string; approvalPin?: string } = {},
) {
  return inTx(f.cashierCtx, (ctx) =>
    createSale(ctx, {
      customerId: opts.customerId === undefined ? f.customer.id : opts.customerId,
      items: items.map((i) => ({ employeeId: f.employees.awa.id, ...i })),
      payments: pay > 0 ? [{ method: "CASH", amount: pay }] : [],
      saleDate: opts.saleDate ?? null,
      approvalPin: opts.approvalPin ?? null,
    }),
  );
}

beforeAll(async () => {
  await resetDatabase();
  f = await createFixture();
  await inTx(f.ownerCtx, (ctx) => setUserPin(ctx, f.ownerCtx.userId, "2468"));
  await inTx(f.cashierCtx, (ctx) => openRegister(ctx, { openingFloat: 0 }));
  [coupe, degrade] = await db
    .insert(services)
    .values([
      { salonId: f.salon.id, name: "Coupe", price: 3000, durationMinutes: 30, grantsStamp: true },
      { salonId: f.salon.id, name: "Dégradé", price: 5000, durationMinutes: 30, grantsStamp: true },
    ])
    .returning();
});

describe("réglages", () => {
  it("activer fixe la date de lancement une seule fois", async () => {
    await inTx(f.ownerCtx, (ctx) =>
      updateLoyaltySettings(ctx, { enabled: true, stampsForReward: 10, rewardCap: 3000 }),
    );
    const [s1] = await db.select({ settings: salons.settings }).from(salons).where(eq(salons.id, f.salon.id));
    expect(s1.settings.loyalty?.enabled).toBe(true);
    const launchedAt = s1.settings.loyalty?.launchedAt;
    expect(launchedAt).toBeTruthy();

    await inTx(f.ownerCtx, (ctx) =>
      updateLoyaltySettings(ctx, { enabled: true, stampsForReward: 10, rewardCap: 3000 }),
    );
    const [s2] = await db.select({ settings: salons.settings }).from(salons).where(eq(salons.id, f.salon.id));
    expect(s2.settings.loyalty?.launchedAt).toBe(launchedAt);
  });

  it("enregistrer les paramètres du salon ne perd pas la fidélité", async () => {
    const [before] = await db.select().from(salons).where(eq(salons.id, f.salon.id));
    await inTx(f.ownerCtx, (ctx) =>
      updateSalonSettings(ctx, {
        name: before.name,
        address: before.address,
        phone: before.phone,
        email: before.email,
        currency: before.currency,
        timezone: before.timezone,
        receiptFooter: "Merci !",
        receiptWidth: 80,
        homeTravelFee: 0,
        varianceNoteRequiredFor: ["CASHIER"],
        openingHours: before.openingHours!,
      }),
    );
    const [after] = await db.select({ settings: salons.settings }).from(salons).where(eq(salons.id, f.salon.id));
    expect(after.settings.receiptFooter).toBe("Merci !");
    expect(after.settings.loyalty?.enabled).toBe(true);
  });
});
