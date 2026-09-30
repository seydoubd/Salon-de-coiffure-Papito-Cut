import { beforeAll, describe, expect, it } from "vitest";
import { toYmd } from "@/lib/domain/dates";
import { listQueue } from "@/server/queries/queue";
import { openRegister } from "@/server/services/cash";
import { DomainError } from "@/server/services/context";
import { createTicket, getTicket, setTicketStatus, startTicket } from "@/server/services/queue";
import { createSale } from "@/server/services/sales";
import { db } from "@/server/db";
import { createFixture, inTx, resetDatabase } from "./helpers";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
let f: Fixture;
const tz = "Africa/Dakar";

beforeAll(async () => {
  await resetDatabase();
  f = await createFixture();
});

describe("file d'attente", () => {
  const ids: string[] = [];

  it("numérote les tickets du jour et repart à 1 le lendemain", async () => {
    const t1 = await inTx(f.cashierCtx, (ctx) => createTicket(ctx, { customerName: "Moussa" }));
    const t2 = await inTx(f.cashierCtx, (ctx) =>
      createTicket(ctx, { serviceId: f.services.brushing.id, preferredEmployeeId: f.employees.fatou.id }),
    );
    const t3 = await inTx(f.cashierCtx, (ctx) => createTicket(ctx, { serviceId: f.services.soin.id }));
    expect([t1.number, t2.number, t3.number]).toEqual([1, 2, 3]);
    ids.push(t1.id, t2.id, t3.id);

    const tomorrow = new Date(Date.now() + 24 * 3600_000);
    const next = await inTx(f.cashierCtx, (ctx) => createTicket(ctx, {}, { at: tomorrow }));
    expect(next.number).toBe(1);
    expect(next.day).toBe(toYmd(tomorrow, tz));
  });

  it("la caissière passe un ticket en cours, avec le coiffeur demandé, un autre ou aucun", async () => {
    const withPreferred = await inTx(f.cashierCtx, (ctx) => startTicket(ctx, ids[1], null));
    expect(withPreferred.employeeId).toBe(f.employees.fatou.id);
    const chosen = await inTx(f.cashierCtx, (ctx) => startTicket(ctx, ids[0], f.employees.awa.id));
    expect(chosen.employeeId).toBe(f.employees.awa.id);
    const nobody = await inTx(f.cashierCtx, (ctx) => startTicket(ctx, ids[2], null));
    expect(nobody.employeeId).toBeNull();
    await expect(inTx(f.cashierCtx, (ctx) => startTicket(ctx, ids[2], null))).rejects.toThrow(DomainError);

    const queue = await listQueue(f.salon.id, toYmd(new Date(), tz));
    expect(queue.tickets.filter((t) => t.status === "IN_PROGRESS")).toHaveLength(3);
  });

  it("un client parti peut être remis en attente", async () => {
    await inTx(f.cashierCtx, (ctx) => setTicketStatus(ctx, ids[2], "LEFT"));
    await inTx(f.cashierCtx, (ctx) => setTicketStatus(ctx, ids[2], "WAITING"));
    const t = await getTicket({ db, salonId: f.salon.id }, ids[2]);
    expect(t.status).toBe("WAITING");
    expect(t.employeeId).toBeNull();
  });

  it("l'encaissement termine le ticket et le relie à la vente", async () => {
    await inTx(f.cashierCtx, (ctx) => openRegister(ctx, { openingFloat: 0 }));
    const sale = await inTx(f.cashierCtx, (ctx) =>
      createSale(ctx, {
        queueTicketId: ids[1],
        items: [{ serviceId: f.services.brushing.id, quantity: 1, employeeId: f.employees.fatou.id }],
        payments: [{ method: "CASH", amount: f.services.brushing.price }],
      }),
    );
    const t = await getTicket({ db, salonId: f.salon.id }, ids[1]);
    expect(t.status).toBe("DONE");
    expect(t.saleId).toBe(sale.id);
    await expect(inTx(f.cashierCtx, (ctx) => setTicketStatus(ctx, ids[1], "WAITING"))).rejects.toThrow(/encaissé/);
  });
});
