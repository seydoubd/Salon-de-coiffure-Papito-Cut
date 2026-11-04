import "server-only";
import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { cardState, sessionValue } from "@/lib/domain/cards";
import type { DateRange } from "@/lib/domain/dates";
import { db } from "@/server/db";
import {
  cardAdjustments,
  cardPlans,
  cardRedemptions,
  customerCards,
  customers,
  saleItems,
  sales,
  salons,
  users,
} from "@/server/db/schema";

const n = (v: unknown) => Number(v ?? 0);

export async function listCardPlans(salonId: string, onlyActive = false) {
  return db
    .select()
    .from(cardPlans)
    .where(
      and(
        eq(cardPlans.salonId, salonId),
        isNull(cardPlans.deletedAt),
        onlyActive ? eq(cardPlans.isActive, true) : undefined,
      ),
    )
    .orderBy(asc(cardPlans.sortOrder), asc(cardPlans.price));
}
export type CardPlanRow = Awaited<ReturnType<typeof listCardPlans>>[number];

/** Cartes d'un client avec leur état et l'historique des séances. */
export async function getCustomerCards(salonId: string, customerId: string) {
  const cards = await db
    .select({ card: customerCards, saleNumber: sales.number })
    .from(customerCards)
    .leftJoin(sales, eq(sales.id, customerCards.saleId))
    .where(and(eq(customerCards.salonId, salonId), eq(customerCards.customerId, customerId)))
    .orderBy(desc(customerCards.purchasedAt));
  if (!cards.length) return [];
  const uses = await db
    .select({
      id: cardRedemptions.id,
      cardId: cardRedemptions.cardId,
      sessions: cardRedemptions.sessions,
      createdAt: cardRedemptions.createdAt,
      reversedAt: cardRedemptions.reversedAt,
      saleId: cardRedemptions.saleId,
      saleNumber: sales.number,
      serviceName: saleItems.name,
      employeeName: saleItems.employeeName,
    })
    .from(cardRedemptions)
    .innerJoin(sales, eq(sales.id, cardRedemptions.saleId))
    .innerJoin(saleItems, eq(saleItems.id, cardRedemptions.saleItemId))
    .where(
      inArray(
        cardRedemptions.cardId,
        cards.map((c) => c.card.id),
      ),
    )
    .orderBy(desc(cardRedemptions.createdAt));
  const adjustments = await db
    .select({
      id: cardAdjustments.id,
      cardId: cardAdjustments.cardId,
      previousSessions: cardAdjustments.previousSessions,
      newSessions: cardAdjustments.newSessions,
      reason: cardAdjustments.reason,
      createdAt: cardAdjustments.createdAt,
      userName: users.fullName,
    })
    .from(cardAdjustments)
    .leftJoin(users, eq(users.id, cardAdjustments.createdById))
    .where(
      inArray(
        cardAdjustments.cardId,
        cards.map((c) => c.card.id),
      ),
    )
    .orderBy(desc(cardAdjustments.createdAt));
  const now = new Date();
  return cards.map(({ card, saleNumber }) => ({
    ...card,
    saleNumber,
    state: cardState(card, now),
    sessionValue: sessionValue(card.pricePaid, card.totalSessions),
    uses: uses.filter((u) => u.cardId === card.id),
    adjustments: adjustments.filter((a) => a.cardId === card.id),
  }));
}
export type CustomerCardRow = Awaited<ReturnType<typeof getCustomerCards>>[number];

/** Cartes utilisables en caisse pour un client (actives, non expirées, avec séances). */
export async function getUsableCards(salonId: string, customerId: string) {
  const rows = await db
    .select({
      id: customerCards.id,
      planId: customerCards.planId,
      name: customerCards.name,
      remainingSessions: customerCards.remainingSessions,
      totalSessions: customerCards.totalSessions,
      serviceIds: customerCards.serviceIds,
      expiresAt: customerCards.expiresAt,
    })
    .from(customerCards)
    .where(
      and(
        eq(customerCards.salonId, salonId),
        eq(customerCards.customerId, customerId),
        eq(customerCards.status, "ACTIVE"),
        sql`${customerCards.remainingSessions} > 0`,
        sql`(${customerCards.expiresAt} is null or ${customerCards.expiresAt} > now())`,
      ),
    )
    .orderBy(asc(customerCards.expiresAt), asc(customerCards.purchasedAt));
  return rows;
}
export type UsableCard = Awaited<ReturnType<typeof getUsableCards>>[number];

/** Synthèse des cartes sur une période : ventes, séances consommées, séances restant dues. */
export async function getCardsReport(salonId: string, range: DateRange) {
  const [[sold], [used], [outstanding], byPlan] = await Promise.all([
    db
      .select({
        count: sql`coalesce(sum(${saleItems.quantity}), 0)`.mapWith(n),
        revenue: sql`coalesce(sum(${saleItems.lineTotal} - ${saleItems.refundedAmount}), 0)`.mapWith(n),
      })
      .from(saleItems)
      .innerJoin(sales, eq(sales.id, saleItems.saleId))
      .where(
        and(
          eq(saleItems.salonId, salonId),
          eq(saleItems.itemType, "CARD"),
          ne(sales.status, "CANCELLED"),
          gte(sales.createdAt, range.start),
          lt(sales.createdAt, range.end),
        ),
      ),
    db
      .select({
        sessions: sql`coalesce(sum(${cardRedemptions.sessions}), 0)`.mapWith(n),
        value: sql`coalesce(sum(${cardRedemptions.value}), 0)`.mapWith(n),
      })
      .from(cardRedemptions)
      .where(
        and(
          eq(cardRedemptions.salonId, salonId),
          isNull(cardRedemptions.reversedAt),
          gte(cardRedemptions.createdAt, range.start),
          lt(cardRedemptions.createdAt, range.end),
        ),
      ),
    // Séances encore dues (toutes cartes actives, non expirées) et leur valeur.
    db
      .select({
        cards: sql`count(*)`.mapWith(n),
        sessions: sql`coalesce(sum(${customerCards.remainingSessions}), 0)`.mapWith(n),
        value:
          sql`coalesce(sum(round(${customerCards.pricePaid}::numeric * ${customerCards.remainingSessions} / ${customerCards.totalSessions})), 0)`.mapWith(
            n,
          ),
      })
      .from(customerCards)
      .where(
        and(
          eq(customerCards.salonId, salonId),
          eq(customerCards.status, "ACTIVE"),
          sql`${customerCards.remainingSessions} > 0`,
          sql`(${customerCards.expiresAt} is null or ${customerCards.expiresAt} > now())`,
        ),
      ),
    db
      .select({
        name: saleItems.name,
        count: sql`sum(${saleItems.quantity})`.mapWith(n),
        revenue: sql`sum(${saleItems.lineTotal} - ${saleItems.refundedAmount})`.mapWith(n),
      })
      .from(saleItems)
      .innerJoin(sales, eq(sales.id, saleItems.saleId))
      .where(
        and(
          eq(saleItems.salonId, salonId),
          eq(saleItems.itemType, "CARD"),
          ne(sales.status, "CANCELLED"),
          gte(sales.createdAt, range.start),
          lt(sales.createdAt, range.end),
        ),
      )
      .groupBy(saleItems.name)
      .orderBy(desc(sql`sum(${saleItems.lineTotal})`)),
  ]);
  return { sold, used, outstanding, byPlan };
}

/** Clients détenteurs d'une carte active (pour la liste Clients). */
export async function customersWithActiveCards(salonId: string, customerIds: string[]) {
  if (!customerIds.length) return new Map<string, number>();
  const rows = await db
    .select({ customerId: customerCards.customerId, sessions: sql`sum(${customerCards.remainingSessions})`.mapWith(n) })
    .from(customerCards)
    .innerJoin(customers, eq(customers.id, customerCards.customerId))
    .where(
      and(
        eq(customerCards.salonId, salonId),
        inArray(customerCards.customerId, customerIds),
        eq(customerCards.status, "ACTIVE"),
        sql`${customerCards.remainingSessions} > 0`,
        sql`(${customerCards.expiresAt} is null or ${customerCards.expiresAt} > now())`,
      ),
    )
    .groupBy(customerCards.customerId);
  return new Map(rows.map((r) => [r.customerId, r.sessions]));
}

/**
 * Forfait vu par le client via son lien personnel (page publique, lecture seule).
 * Ne renvoie que le strict nécessaire : prénom, séances, dates et prestations.
 */
export async function getSharedCard(token: string) {
  if (!/^[0-9a-f]{32}$/.test(token)) return null;
  const [row] = await db
    .select({
      card: customerCards,
      firstName: customers.firstName,
      salonName: salons.name,
      salonPhone: salons.phone,
      salonAddress: salons.address,
      timezone: salons.timezone,
    })
    .from(customerCards)
    .innerJoin(customers, eq(customers.id, customerCards.customerId))
    .innerJoin(salons, eq(salons.id, customerCards.salonId))
    .where(eq(customerCards.shareToken, token));
  if (!row) return null;
  const uses = await db
    .select({ createdAt: cardRedemptions.createdAt, sessions: cardRedemptions.sessions, serviceName: saleItems.name })
    .from(cardRedemptions)
    .innerJoin(saleItems, eq(saleItems.id, cardRedemptions.saleItemId))
    .where(and(eq(cardRedemptions.cardId, row.card.id), isNull(cardRedemptions.reversedAt)))
    .orderBy(desc(cardRedemptions.createdAt));
  const c = row.card;
  return {
    name: c.name,
    firstName: row.firstName,
    remainingSessions: c.remainingSessions,
    totalSessions: c.totalSessions,
    purchasedAt: c.purchasedAt,
    expiresAt: c.expiresAt,
    state: cardState(c),
    salon: { name: row.salonName, phone: row.salonPhone, address: row.salonAddress, timezone: row.timezone },
    uses,
  };
}
