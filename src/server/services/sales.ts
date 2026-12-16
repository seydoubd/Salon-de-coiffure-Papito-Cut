import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { backdatedAt } from "@/lib/domain/dates";
import { z } from "zod";
import { computeCart } from "@/lib/domain/cart";
import {
  CARD_CATEGORY_NAME,
  CardError,
  assertRedeemable,
  computeExpiry,
  sessionValue,
  sessionsByCard,
} from "@/lib/domain/cards";
import { supplierSharePer } from "@/lib/domain/consignment";
import { computeCommission, resolveCommissionRate, resolveProductCommissionRate } from "@/lib/domain/commissions";
import { allocateProportionally, applyRate } from "@/lib/domain/money";
import { cashPortion, settlePayments } from "@/lib/domain/payments";
import { rewardDiscount } from "@/lib/domain/loyalty";
import { formatNumber, formatSaleNumber, fullName } from "@/lib/format";
import {
  appointments,
  cardPlans,
  cardRedemptions,
  cashMovements,
  commissions,
  counters,
  customerCards,
  customers,
  employees,
  payments,
  productCategories,
  products,
  saleItems,
  sales,
  serviceCategories,
  services,
  type CustomerCard,
} from "@/server/db/schema";
import { audit } from "./audit";
import { getOpenRegisterRow } from "./cash";
import { requireApproval } from "./approval";
import { completeTicketWithSale } from "./queue";
import { getLoyaltyConfig, redeemReward, reverseSaleReward, saleHasReward, syncSaleStamp } from "./loyalty";
import { applySaleStock, restoreSaleStock } from "./stock";
import { DomainError, type EffectiveAt, type ServiceContext } from "./context";
import {
  cancelSaleSchema,
  correctSaleSchema,
  createSaleSchema,
  refundSaleSchema,
  settleDueSchema,
} from "@/lib/validators/sales";

export type CreateSaleInput = z.input<typeof createSaleSchema>;

async function nextCounter(ctx: ServiceContext, key: string): Promise<number> {
  const [row] = await ctx.db
    .insert(counters)
    .values({ salonId: ctx.salonId, key, value: 1 })
    .onConflictDoUpdate({
      target: [counters.salonId, counters.key],
      set: { value: sql`${counters.value} + 1` },
    })
    .returning({ value: counters.value });
  return row.value;
}

/**
 * Enregistre une vente complète : lignes (prix figés), attribution des coiffeurs,
 * réduction répartie, paiements, commissions, mouvement de caisse, historique client.
 * Doit être appelé dans une transaction.
 */
export async function createSale(ctx: ServiceContext, raw: CreateSaleInput, opts: EffectiveAt = {}) {
  const input = createSaleSchema.parse(raw);
  // Vente oubliée : enregistrée au jour choisi en caisse (au plus quelques jours en arrière).
  let at: Date;
  try {
    at = backdatedAt(input.saleDate, ctx.timezone, opts.at ?? new Date());
  } catch (err) {
    if (err instanceof RangeError) throw new DomainError(err.message);
    throw err;
  }
  const stamp = { createdAt: at };

  const register = await getOpenRegisterRow(ctx);
  if (!register) throw new DomainError("La caisse est fermée. Ouvrez la caisse avant d'encaisser.");

  // Prestations et formules : le prix vient toujours de la base, jamais du client.
  const serviceIds = [...new Set(input.items.map((i) => i.serviceId).filter((v): v is string => !!v))];
  const serviceRows = serviceIds.length
    ? await ctx.db
        .select({
          id: services.id,
          name: services.name,
          price: services.price,
          commissionRate: services.commissionRate,
          isActive: services.isActive,
          grantsStamp: services.grantsStamp,
          categoryName: serviceCategories.name,
        })
        .from(services)
        .leftJoin(serviceCategories, eq(serviceCategories.id, services.categoryId))
        .where(and(eq(services.salonId, ctx.salonId), inArray(services.id, serviceIds), isNull(services.deletedAt)))
    : [];
  const serviceMap = new Map(serviceRows.map((s) => [s.id, s]));
  for (const id of serviceIds) {
    const s = serviceMap.get(id);
    if (!s) throw new DomainError("Une prestation du panier n'existe plus.");
    if (!s.isActive) throw new DomainError(`La prestation « ${s.name} » est désactivée.`);
  }

  const planIds = [...new Set(input.items.map((i) => i.cardPlanId).filter((v): v is string => !!v))];
  const planRows = planIds.length
    ? await ctx.db
        .select()
        .from(cardPlans)
        .where(and(eq(cardPlans.salonId, ctx.salonId), inArray(cardPlans.id, planIds), isNull(cardPlans.deletedAt)))
    : [];
  const planMap = new Map(planRows.map((p) => [p.id, p]));
  for (const id of planIds) {
    const p = planMap.get(id);
    if (!p) throw new DomainError("Un forfait du panier n'existe plus.");
    if (!p.isActive) throw new DomainError(`Le forfait « ${p.name} » n'est plus proposé.`);
  }
  if (planIds.length && !input.customerId) {
    throw new DomainError("Choisissez le client qui paie le forfait prépayé.");
  }
  // Première séance réglée avec le forfait acheté dans cette même vente.
  const newCardUsage = new Map<string, number>();
  for (const item of input.items) {
    if (!item.newCardPlanId) continue;
    const plan = planMap.get(item.newCardPlanId);
    if (!plan) throw new DomainError("Ajoutez le forfait au panier pour l'utiliser dans cette vente.");
    if (plan.serviceIds.length && !plan.serviceIds.includes(item.serviceId!)) {
      throw new DomainError(`Cette prestation n'est pas incluse dans le forfait « ${plan.name} ».`);
    }
    newCardUsage.set(plan.id, (newCardUsage.get(plan.id) ?? 0) + item.quantity);
  }
  for (const [planId, used] of newCardUsage) {
    const plan = planMap.get(planId)!;
    if (used > plan.sessions)
      throw new DomainError(`Le forfait « ${plan.name} » ne compte que ${plan.sessions} séance(s).`);
  }

  // Cartes utilisées pour régler des prestations : verrouillées le temps de la vente.
  const usage = sessionsByCard(input.items);
  const cardRows = usage.size
    ? await ctx.db
        .select()
        .from(customerCards)
        .where(and(eq(customerCards.salonId, ctx.salonId), inArray(customerCards.id, [...usage.keys()])))
        .for("update")
    : [];
  const cardMap = new Map(cardRows.map((c) => [c.id, c]));
  try {
    for (const item of input.items) {
      if (!item.customerCardId) continue;
      const card = cardMap.get(item.customerCardId);
      if (!card) throw new CardError("Forfait prépayé introuvable.");
      assertRedeemable(card, {
        customerId: input.customerId ?? null,
        serviceId: item.serviceId!,
        sessions: usage.get(card.id)!,
        now: at,
      });
    }
  } catch (e) {
    if (e instanceof CardError) throw new DomainError(e.message);
    throw e;
  }

  // Produits : prix de vente et coût d'achat lus en base (le stock peut devenir négatif, il est signalé).
  const productIds = [...new Set(input.items.map((i) => i.productId).filter((v): v is string => !!v))];
  const productRows = productIds.length
    ? await ctx.db
        .select({
          id: products.id,
          name: products.name,
          salePrice: products.salePrice,
          purchasePrice: products.purchasePrice,
          commissionRate: products.commissionRate,
          isActive: products.isActive,
          categoryName: productCategories.name,
          consignment: products.consignment,
          supplierId: products.supplierId,
          supplierShareAmount: products.supplierShareAmount,
          supplierShareRate: products.supplierShareRate,
        })
        .from(products)
        .leftJoin(productCategories, eq(productCategories.id, products.categoryId))
        .where(and(eq(products.salonId, ctx.salonId), inArray(products.id, productIds), isNull(products.deletedAt)))
    : [];
  const productMap = new Map(productRows.map((p) => [p.id, p]));
  for (const id of productIds) {
    const p = productMap.get(id);
    if (!p) throw new DomainError("Un produit du panier n'existe plus.");
    if (!p.isActive || p.salePrice === null) throw new DomainError(`Le produit « ${p.name} » n'est plus en vente.`);
  }

  const employeeIds = [
    ...new Set([...input.items.map((i) => i.employeeId), input.tip?.employeeId].filter((v): v is string => !!v)),
  ];
  const employeeRows = employeeIds.length
    ? await ctx.db
        .select()
        .from(employees)
        .where(and(eq(employees.salonId, ctx.salonId), inArray(employees.id, employeeIds), isNull(employees.deletedAt)))
    : [];
  const employeeMap = new Map(employeeRows.map((e) => [e.id, e]));
  for (const id of employeeIds) {
    if (!employeeMap.has(id)) throw new DomainError("Un coiffeur sélectionné est introuvable.");
  }

  let customerName: string | null = null;
  if (input.customerId) {
    const [c] = await ctx.db
      .select()
      .from(customers)
      .where(and(eq(customers.id, input.customerId), eq(customers.salonId, ctx.salonId), isNull(customers.deletedAt)));
    if (!c) throw new DomainError("Client introuvable.");
    customerName = fullName(c);
  }

  const loyalty = await getLoyaltyConfig(ctx);
  const rewardCount = input.items.filter((i) => i.loyaltyReward).length;
  if (rewardCount > 1) throw new DomainError("Une seule coupe offerte par vente.");
  if (rewardCount && !input.customerId) throw new DomainError("Choisissez le client pour utiliser sa coupe offerte.");
  if (rewardCount && !loyalty.enabled) throw new DomainError("La carte de fidélité est désactivée.");

  const lines = input.items.map((item) => {
    const service = item.serviceId ? serviceMap.get(item.serviceId)! : null;
    const plan = item.cardPlanId ? planMap.get(item.cardPlanId)! : null;
    const card = item.customerCardId ? cardMap.get(item.customerCardId)! : null;
    const newPlan = item.newCardPlanId ? planMap.get(item.newCardPlanId)! : null;
    const product = item.productId ? productMap.get(item.productId)! : null;
    // Une prestation réglée par carte est facturée 0 : la carte a été payée à l'achat.
    const listPrice = plan ? plan.price : product ? product.salePrice! : card || newPlan ? 0 : service!.price;
    // Coupe offerte par la fidélité : remise plafonnée, sur une prestation à tampon uniquement.
    const reward = !!item.loyaltyReward && !!service && !card && !newPlan;
    if (reward && !service!.grantsStamp) {
      throw new DomainError(`« ${service!.name} » ne donne pas droit à la coupe offerte.`);
    }
    const loyaltyDiscount = reward ? rewardDiscount(listPrice, loyalty.rewardCap) : 0;
    if (reward && loyaltyDiscount === 0) {
      throw new DomainError("Cette prestation ne peut pas être offerte avec la fidélité.");
    }
    // Offert : ligne à 0, la valeur habituelle est gardée. Validé plus bas par un responsable.
    const offered = !!item.offered && !reward && !plan && !card && !newPlan && listPrice > 0;
    // Prix modifié en caisse : prestation ou produit seulement, validé plus bas par un responsable.
    const override =
      !offered && !reward && item.unitPrice !== undefined && !plan && !card && !newPlan && item.unitPrice !== listPrice
        ? item.unitPrice
        : null;
    const unitPrice = offered ? 0 : reward ? listPrice - loyaltyDiscount : (override ?? listPrice);
    return {
      ...item,
      service,
      plan,
      card,
      newPlan,
      product,
      listPrice,
      override,
      offered,
      reward,
      loyaltyDiscount,
      unitPrice,
    };
  });
  const totals = computeCart(
    lines.map((l) => ({ unitPrice: l.unitPrice, quantity: l.quantity })),
    input.discount,
  );
  const overrides = lines.filter((l) => l.override !== null);
  const gifts = lines.filter((l) => l.offered);
  const discounted = totals.discountAmount > 0;
  const controls = [
    discounted && "une réduction",
    overrides.length && "un changement de prix",
    gifts.length &&
      (gifts.length > 1 ? "des prestations offertes" : `offrir « ${(gifts[0].service ?? gifts[0].product)!.name} »`),
  ].filter((v): v is string => !!v);
  const approver = controls.length ? await requireApproval(ctx, input.approvalPin, controls.join(" et ")) : null;
  const travelFee = input.home?.travelFee ?? 0;
  const total = totals.total + travelFee;
  // Le bonus du client s'ajoute à ce qui est encaissé, sans entrer dans le total de la vente.
  const tip = input.tip ?? null;
  const tipEmployee = tip ? employeeMap.get(tip.employeeId)! : null;
  // Payer plus tard : seul l'acompte éventuel est encaissé, le reste est dû par le client.
  let amountDue = 0;
  let settled;
  if (input.payLater && total > 0) {
    if (!input.customerId) throw new DomainError("Choisissez le client qui paiera plus tard.");
    if (tip) throw new DomainError("Le bonus du coiffeur s'encaisse avec un paiement complet.");
    const advance = input.payments.reduce((a, p) => a + (p.amount > 0 ? p.amount : 0), 0);
    if (advance >= total) throw new DomainError("L'acompte couvre déjà le total : encaissez normalement.");
    settled = advance > 0 ? settlePayments(advance, input.payments) : [];
    amountDue = total - advance;
  } else {
    settled = settlePayments(total + (tip?.amount ?? 0), input.payments);
  }

  // Valeur d'une séance des forfaits vendus ici (prix payé de la première carte ÷ séances).
  const newPlanSessionValue = new Map<string, number>();
  lines.forEach((l, i) => {
    if (!l.plan || newPlanSessionValue.has(l.plan.id)) return;
    const [first] = allocateProportionally(
      totals.lines[i].lineTotal,
      Array.from({ length: l.quantity }, () => 1),
    );
    newPlanSessionValue.set(l.plan.id, sessionValue(first, l.plan.sessions));
  });

  const number = await nextCounter(ctx, "sale");
  const [sale] = await ctx.db
    .insert(sales)
    .values({
      salonId: ctx.salonId,
      number,
      customerId: input.customerId ?? null,
      customerName,
      cashierId: ctx.userId,
      cashRegisterId: register.id,
      appointmentId: input.appointmentId ?? null,
      subtotal: totals.subtotal,
      discountType: input.discount && totals.discountAmount > 0 ? input.discount.type : null,
      discountValue: input.discount && totals.discountAmount > 0 ? input.discount.value : 0,
      discountAmount: totals.discountAmount,
      total,
      atHome: !!input.home,
      travelFee,
      homeAddress: input.home?.address ?? null,
      tipAmount: tip?.amount ?? 0,
      tipEmployeeId: tipEmployee?.id ?? null,
      tipEmployeeName: tipEmployee ? fullName(tipEmployee) : null,
      amountDue,
      note: input.note ?? null,
      ...stamp,
      updatedAt: at,
    })
    .returning();

  const itemValues = lines.map((l, i) => {
    const t = totals.lines[i];
    const common = {
      saleId: sale.id,
      salonId: ctx.salonId,
      unitPrice: l.unitPrice,
      quantity: l.quantity,
      lineSubtotal: t.lineSubtotal,
      discountAmount: t.discountAmount,
      lineTotal: t.lineTotal,
      offeredValue: l.offered ? l.listPrice * l.quantity : 0,
      ...stamp,
    };
    if (l.plan) {
      return {
        ...common,
        itemType: "CARD" as const,
        cardPlanId: l.plan.id,
        name: l.plan.name,
        categoryName: CARD_CATEGORY_NAME,
      };
    }
    const employee = l.employeeId ? employeeMap.get(l.employeeId)! : null;
    if (l.product) {
      const rate = resolveProductCommissionRate(employee, l.product.commissionRate);
      // Dépôt-vente : la part du fournisseur tient lieu de coût d'achat.
      const share = l.product.consignment ? supplierSharePer(l.product, l.unitPrice) : null;
      return {
        ...common,
        itemType: "PRODUCT" as const,
        productId: l.product.id,
        unitCost: share ?? l.product.purchasePrice,
        supplierId: share !== null ? l.product.supplierId : null,
        supplierShare: share !== null ? share * l.quantity : null,
        name: l.product.name,
        categoryName: l.product.categoryName,
        employeeId: employee?.id ?? null,
        employeeName: employee ? fullName(employee) : null,
        commissionBase: t.lineTotal,
        commissionRate: rate,
        commissionAmount: computeCommission(t.lineTotal, rate),
      };
    }
    const rate = resolveCommissionRate(employee, l.service!.commissionRate);
    // Le coiffeur touche sa commission sur la valeur habituelle d'une prestation offerte (geste ou coupe offerte
    // par la fidélité), comme pour une séance de forfait.
    const base = l.card
      ? sessionValue(l.card.pricePaid, l.card.totalSessions) * l.quantity
      : l.newPlan
        ? newPlanSessionValue.get(l.newPlan.id)! * l.quantity
        : l.offered || l.reward
          ? l.listPrice * l.quantity
          : t.lineTotal;
    return {
      ...common,
      serviceId: l.service!.id,
      customerCardId: l.card?.id ?? null,
      grantsStamp: l.service!.grantsStamp,
      loyaltyDiscount: l.loyaltyDiscount,
      name: l.service!.name,
      categoryName: l.service!.categoryName,
      employeeId: employee?.id ?? null,
      employeeName: employee ? fullName(employee) : null,
      commissionBase: base,
      commissionRate: rate,
      commissionAmount: computeCommission(base, rate),
    };
  });
  const insertedItems = await ctx.db.insert(saleItems).values(itemValues).returning();

  await applySaleStock(ctx, sale.id, insertedItems, opts);

  // Cartes vendues : une carte par unité, prix payé réparti si plusieurs.
  const firstCardByPlan = new Map<string, CustomerCard>();
  for (const [i, it] of insertedItems.entries()) {
    const plan = lines[i].plan;
    if (!plan) continue;
    const shares = allocateProportionally(
      it.lineTotal,
      Array.from({ length: it.quantity }, () => 1),
    );
    const created = await ctx.db
      .insert(customerCards)
      .values(
        shares.map((pricePaid) => ({
          salonId: ctx.salonId,
          customerId: input.customerId!,
          planId: plan.id,
          name: plan.name,
          pricePaid,
          totalSessions: plan.sessions,
          remainingSessions: plan.sessions,
          serviceIds: plan.serviceIds,
          saleId: sale.id,
          saleItemId: it.id,
          purchasedAt: at,
          expiresAt: computeExpiry(at, plan.validityDays),
          ...stamp,
        })),
      )
      .returning();
    if (!firstCardByPlan.has(plan.id)) firstCardByPlan.set(plan.id, created[0]);
  }
  // Prestations réglées avec le forfait tout juste acheté : rattachées à la nouvelle carte.
  for (const [i, it] of insertedItems.entries()) {
    const newPlan = lines[i].newPlan;
    if (!newPlan) continue;
    const card = firstCardByPlan.get(newPlan.id)!;
    await ctx.db.update(saleItems).set({ customerCardId: card.id }).where(eq(saleItems.id, it.id));
    it.customerCardId = card.id;
    lines[i].card = card;
  }

  // Séances consommées.
  for (const [i, it] of insertedItems.entries()) {
    const card = lines[i].card;
    if (!card) continue;
    await ctx.db.insert(cardRedemptions).values({
      salonId: ctx.salonId,
      cardId: card.id,
      saleId: sale.id,
      saleItemId: it.id,
      sessions: it.quantity,
      value: it.commissionBase,
      ...stamp,
    });
    await ctx.db
      .update(customerCards)
      .set({ remainingSessions: sql`${customerCards.remainingSessions} - ${it.quantity}` })
      .where(eq(customerCards.id, card.id));
  }

  const commissionValues = insertedItems
    .filter((it) => it.employeeId && it.commissionAmount !== 0)
    .map((it) => ({
      salonId: ctx.salonId,
      saleItemId: it.id,
      employeeId: it.employeeId!,
      baseAmount: it.commissionBase,
      rate: it.commissionRate,
      amount: it.commissionAmount,
      ...stamp,
    }));
  if (commissionValues.length) await ctx.db.insert(commissions).values(commissionValues);

  if (settled.length) {
    await ctx.db.insert(payments).values(
      settled.map((p) => ({
        saleId: sale.id,
        salonId: ctx.salonId,
        method: p.method,
        amount: p.amount,
        amountReceived: p.amountReceived,
        changeGiven: p.changeGiven,
        reference: p.reference,
        createdById: ctx.userId,
        ...stamp,
      })),
    );
  }

  const cash = cashPortion(settled);
  if (cash > 0) {
    await ctx.db.insert(cashMovements).values({
      salonId: ctx.salonId,
      cashRegisterId: register.id,
      type: "SALE",
      amount: cash,
      description: `Vente ${formatSaleNumber(number)}`,
      saleId: sale.id,
      createdById: ctx.userId,
      ...stamp,
    });
  }

  if (input.customerId) {
    await ctx.db
      .update(customers)
      .set({
        lastVisitAt: sql`greatest(coalesce(${customers.lastVisitAt}, ${at.toISOString()}::timestamptz), ${at.toISOString()}::timestamptz)`,
      })
      .where(eq(customers.id, input.customerId));
  }

  const rewardLine = lines.find((l) => l.reward);
  if (rewardLine) {
    await redeemReward(ctx, {
      customerId: input.customerId!,
      saleId: sale.id,
      at,
      stampsForReward: loyalty.stampsForReward,
    });
    await audit(
      ctx,
      "sale.loyalty_reward",
      "sale",
      sale.id,
      { number, service: rewardLine.service!.name, amount: rewardLine.loyaltyDiscount },
      at,
    );
  }
  await syncSaleStamp(ctx, sale.id);

  if (input.appointmentId) {
    await ctx.db
      .update(appointments)
      .set({ status: "COMPLETED", saleId: sale.id })
      .where(and(eq(appointments.id, input.appointmentId), eq(appointments.salonId, ctx.salonId)));
  }

  if (input.queueTicketId) await completeTicketWithSale(ctx, input.queueTicketId, sale.id, at);

  await audit(
    ctx,
    "sale.create",
    "sale",
    sale.id,
    {
      number,
      total,
      ...(amountDue ? { amountDue } : {}),
      ...(tip ? { tip: tip.amount, tipFor: fullName(tipEmployee!) } : {}),
    },
    at,
  );
  if (approver && gifts.length) {
    await audit(
      ctx,
      "sale.gift",
      "sale",
      sale.id,
      {
        number,
        amount: gifts.reduce((a, l) => a + l.listPrice * l.quantity, 0),
        items: gifts.map((l) => (l.quantity > 1 ? `${l.quantity} × ` : "") + (l.service ?? l.product)!.name).join(", "),
        approvedBy: approver.name,
      },
      at,
    );
  }
  if (approver && discounted) {
    await audit(
      ctx,
      "sale.discount",
      "sale",
      sale.id,
      { number, amount: totals.discountAmount, total, approvedBy: approver.name },
      at,
    );
  }
  if (approver && overrides.length) {
    await audit(
      ctx,
      "sale.price_override",
      "sale",
      sale.id,
      {
        number,
        amount: overrides.reduce((a, l) => a + (l.listPrice - l.unitPrice) * l.quantity, 0),
        items: overrides.map((l) => `${(l.service ?? l.product)!.name} ${l.listPrice} → ${l.unitPrice}`).join(", "),
        approvedBy: approver.name,
      },
      at,
    );
  }

  return { id: sale.id, number, total, amountDue };
}

/** Encaisse tout ou partie du reste dû d'une vente « payer plus tard ». Soldée quand le reste atteint 0. */
export async function settleSaleDue(ctx: ServiceContext, raw: z.input<typeof settleDueSchema>) {
  const input = settleDueSchema.parse(raw);
  const sale = await loadSaleForUpdate(ctx, input.saleId);
  if (sale.status === "CANCELLED") throw new DomainError("Cette vente est annulée.");
  if (sale.amountDue <= 0) throw new DomainError("Cette vente est déjà entièrement payée.");
  if (input.amount > sale.amountDue) {
    throw new DomainError(`Le montant dépasse le reste à payer (${formatNumber(sale.amountDue)} FCFA).`);
  }
  const [p] = settlePayments(input.amount, [input]);
  const register = await getOpenRegisterRow(ctx);
  if (p.method === "CASH" && !register) throw new DomainError("Ouvrez la caisse pour encaisser des espèces.");

  await ctx.db.insert(payments).values({
    saleId: sale.id,
    salonId: ctx.salonId,
    method: p.method,
    amount: p.amount,
    amountReceived: p.amountReceived,
    changeGiven: p.changeGiven,
    reference: p.reference,
    createdById: ctx.userId,
  });
  if (p.method === "CASH" && register) {
    await ctx.db.insert(cashMovements).values({
      salonId: ctx.salonId,
      cashRegisterId: register.id,
      type: "SALE",
      amount: p.amount,
      description: `Règlement ${formatSaleNumber(sale.number)}`,
      saleId: sale.id,
      createdById: ctx.userId,
    });
  }
  const amountDue = sale.amountDue - p.amount;
  await ctx.db.update(sales).set({ amountDue, updatedAt: new Date() }).where(eq(sales.id, sale.id));
  await audit(ctx, "sale.settle", "sale", sale.id, {
    number: sale.number,
    amount: p.amount,
    method: p.method,
    amountDue,
  });
  // Vente soldée : le tampon de fidélité, attendu jusque-là, est donné.
  if (amountDue === 0) await syncSaleStamp(ctx, sale.id);
  return { amountDue };
}

/**
 * La vente ne compte plus pour ce client (annulée ou réattribuée) : si sa dernière visite venait d'elle,
 * elle revient à sa vente non annulée la plus récente (aucune : nulle). À appeler après la mise à jour de la vente.
 * La comparaison se fait en base, pour garder la précision des horodatages.
 */
async function rewindLastVisit(ctx: ServiceContext, customerId: string, saleId: string) {
  await ctx.db
    .update(customers)
    .set({
      lastVisitAt: sql`(select max(s.created_at) from sales s where s.customer_id = ${customerId} and s.salon_id = ${ctx.salonId} and s.status <> 'CANCELLED')`,
    })
    .where(
      and(
        eq(customers.id, customerId),
        eq(customers.salonId, ctx.salonId),
        sql`${customers.lastVisitAt} = (select s.created_at from sales s where s.id = ${saleId})`,
      ),
    );
}

async function loadSaleForUpdate(ctx: ServiceContext, saleId: string) {
  const [sale] = await ctx.db
    .select()
    .from(sales)
    .where(and(eq(sales.id, saleId), eq(sales.salonId, ctx.salonId)))
    .for("update");
  if (!sale) throw new DomainError("Transaction introuvable.");
  return sale;
}

/** Annulation complète d'une vente (jamais de suppression). */
export async function cancelSale(ctx: ServiceContext, raw: z.input<typeof cancelSaleSchema>) {
  const input = cancelSaleSchema.parse(raw);
  const approver = await requireApproval(ctx, input.approvalPin, "annuler une vente");
  const sale = await loadSaleForUpdate(ctx, input.saleId);
  if (sale.status === "CANCELLED") throw new DomainError("Cette vente est déjà annulée.");
  if (sale.refundedAmount > 0) {
    throw new DomainError("Cette vente a déjà été remboursée en partie : utilisez le remboursement.");
  }
  await assertSoldCardsUnused(ctx, sale.id);

  const salePayments = await ctx.db.select().from(payments).where(eq(payments.saleId, sale.id));
  const cash = cashPortion(salePayments.filter((p) => p.kind === "PAYMENT"));
  if (cash > 0) {
    const register = await getOpenRegisterRow(ctx);
    if (!register) throw new DomainError("Ouvrez la caisse pour rendre les espèces de cette vente.");
    await ctx.db.insert(cashMovements).values({
      salonId: ctx.salonId,
      cashRegisterId: register.id,
      type: "CANCELLATION",
      amount: -cash,
      description: `Annulation ${formatSaleNumber(sale.number)}`,
      saleId: sale.id,
      createdById: ctx.userId,
    });
  }

  await ctx.db
    .update(sales)
    .set({
      status: "CANCELLED",
      amountDue: 0,
      cancelledAt: new Date(),
      cancelledById: ctx.userId,
      cancelReason: input.reason,
    })
    .where(eq(sales.id, sale.id));
  if (sale.customerId) await rewindLastVisit(ctx, sale.customerId, sale.id);

  await reverseCommissions(ctx, sale.id);
  await reverseCardEffects(ctx, sale.id);
  await reverseSaleReward(ctx, sale.id);
  await syncSaleStamp(ctx, sale.id);
  await restoreSaleStock(ctx, sale.id);

  await ctx.db
    .update(appointments)
    .set({ status: "ARRIVED", saleId: null })
    .where(and(eq(appointments.saleId, sale.id), eq(appointments.salonId, ctx.salonId)));

  await audit(ctx, "sale.cancel", "sale", sale.id, {
    number: sale.number,
    amount: sale.total,
    reason: input.reason,
    ...(approver.self ? {} : { approvedBy: approver.name }),
  });
}

/** Une carte vendue ne peut plus être annulée une fois des séances consommées. */
async function assertSoldCardsUnused(ctx: ServiceContext, saleId: string) {
  const [used] = await ctx.db
    .select({ id: cardRedemptions.id })
    .from(cardRedemptions)
    .innerJoin(customerCards, eq(customerCards.id, cardRedemptions.cardId))
    .where(
      and(eq(customerCards.saleId, saleId), isNull(cardRedemptions.reversedAt), ne(cardRedemptions.saleId, saleId)),
    )
    .limit(1);
  if (used) {
    throw new DomainError(
      "Le forfait payé dans cette transaction a déjà été utilisé : annulez d'abord les ventes qui l'utilisent, ou faites un remboursement.",
    );
  }
}

/** Annulation : recrédite les séances utilisées et annule les cartes vendues. */
async function reverseCardEffects(ctx: ServiceContext, saleId: string) {
  const used = await ctx.db
    .select()
    .from(cardRedemptions)
    .where(and(eq(cardRedemptions.saleId, saleId), isNull(cardRedemptions.reversedAt)));
  for (const r of used) {
    await ctx.db
      .update(customerCards)
      .set({ remainingSessions: sql`${customerCards.remainingSessions} + ${r.sessions}` })
      .where(eq(customerCards.id, r.cardId));
  }
  if (used.length) {
    await ctx.db
      .update(cardRedemptions)
      .set({ reversedAt: new Date() })
      .where(
        inArray(
          cardRedemptions.id,
          used.map((r) => r.id),
        ),
      );
  }
  await cancelCards(ctx, and(eq(customerCards.saleId, saleId), eq(customerCards.status, "ACTIVE")));
}

async function cancelCards(ctx: ServiceContext, where: ReturnType<typeof and>) {
  await ctx.db
    .update(customerCards)
    .set({ status: "CANCELLED", cancelledAt: new Date() })
    .where(and(eq(customerCards.salonId, ctx.salonId), where));
}

/** Annule les commissions en attente et compense celles déjà payées. */
async function reverseCommissions(ctx: ServiceContext, saleId: string, saleItemIds?: string[]) {
  const items = await ctx.db
    .select({ id: saleItems.id })
    .from(saleItems)
    .where(and(eq(saleItems.saleId, saleId), saleItemIds ? inArray(saleItems.id, saleItemIds) : undefined));
  const ids = items.map((i) => i.id);
  if (!ids.length) return;
  const rows = await ctx.db
    .select()
    .from(commissions)
    .where(and(inArray(commissions.saleItemId, ids), ne(commissions.status, "CANCELLED")));
  const pending = rows.filter((r) => r.status === "PENDING").map((r) => r.id);
  if (pending.length) {
    await ctx.db.update(commissions).set({ status: "CANCELLED" }).where(inArray(commissions.id, pending));
  }
  const paid = rows.filter((r) => r.status === "PAID");
  if (paid.length) {
    await ctx.db.insert(commissions).values(
      paid.map((r) => ({
        salonId: ctx.salonId,
        saleItemId: r.saleItemId,
        employeeId: r.employeeId,
        baseAmount: -r.baseAmount,
        rate: r.rate,
        amount: -r.amount,
      })),
    );
  }
}

/** Remboursement partiel ou total. */
export async function refundSale(ctx: ServiceContext, raw: z.input<typeof refundSaleSchema>) {
  const input = refundSaleSchema.parse(raw);
  const approver = await requireApproval(ctx, input.approvalPin, "un remboursement");
  const sale = await loadSaleForUpdate(ctx, input.saleId);
  if (sale.status === "CANCELLED") throw new DomainError("Impossible de rembourser une vente annulée.");
  // Seule la part réellement payée peut être remboursée.
  const refundable = sale.total - sale.amountDue - sale.refundedAmount;
  if (refundable <= 0) throw new DomainError("Rien à rembourser sur cette vente.");
  if (input.amount > refundable) {
    throw new DomainError(`Le remboursement ne peut pas dépasser ${refundable}.`);
  }

  if (input.method === "CASH") {
    const register = await getOpenRegisterRow(ctx);
    if (!register) throw new DomainError("Ouvrez la caisse pour rembourser en espèces.");
    await ctx.db.insert(cashMovements).values({
      salonId: ctx.salonId,
      cashRegisterId: register.id,
      type: "REFUND",
      amount: -input.amount,
      description: `Remboursement ${formatSaleNumber(sale.number)}`,
      saleId: sale.id,
      createdById: ctx.userId,
    });
  }

  await ctx.db.insert(payments).values({
    saleId: sale.id,
    salonId: ctx.salonId,
    kind: "REFUND",
    method: input.method,
    amount: -input.amount,
    reference: input.reason,
    createdById: ctx.userId,
  });

  // Répartition du remboursement sur les lignes (au prorata du restant).
  const items = await ctx.db.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
  // Les frais de déplacement forment un poste à part : leur part n'est imputée à aucune ligne.
  const itemsRefunded = items.reduce((a, i) => a + i.refundedAmount, 0);
  const feeRemaining = Math.max(0, sale.travelFee - (sale.refundedAmount - itemsRefunded));
  const allocations = allocateProportionally(input.amount, [
    ...items.map((i) => i.lineTotal - i.refundedAmount),
    feeRemaining,
  ]);
  for (const [idx, item] of items.entries()) {
    const part = allocations[idx];
    if (part <= 0) continue;
    await ctx.db
      .update(saleItems)
      .set({ refundedAmount: item.refundedAmount + part })
      .where(eq(saleItems.id, item.id));
    // Carte d'abonnement intégralement remboursée : elle n'est plus utilisable.
    if (item.itemType === "CARD" && item.refundedAmount + part >= item.lineTotal) {
      await cancelCards(ctx, and(eq(customerCards.saleItemId, item.id), eq(customerCards.status, "ACTIVE")));
    }
    // Produit intégralement remboursé : il revient en rayon.
    if (item.itemType === "PRODUCT" && item.refundedAmount + part >= item.lineTotal) {
      await restoreSaleStock(ctx, sale.id, [item.id]);
    }
    if (item.employeeId && item.commissionRate > 0) {
      await ctx.db.insert(commissions).values({
        salonId: ctx.salonId,
        saleItemId: item.id,
        employeeId: item.employeeId,
        baseAmount: -part,
        rate: item.commissionRate,
        amount: -applyRate(part, item.commissionRate),
      });
    }
  }

  const refunded = sale.refundedAmount + input.amount;
  await ctx.db
    .update(sales)
    .set({ refundedAmount: refunded, status: refunded >= sale.total ? "REFUNDED" : "PARTIALLY_REFUNDED" })
    .where(eq(sales.id, sale.id));
  // Le tampon ne part que si toutes les lignes qui le donnaient sont entièrement remboursées ; la coupe offerte reste utilisée.
  await syncSaleStamp(ctx, sale.id);

  await audit(ctx, "sale.refund", "sale", sale.id, {
    number: sale.number,
    amount: input.amount,
    method: input.method,
    reason: input.reason,
    ...(approver.self ? {} : { approvedBy: approver.name }),
  });
}

/** Correction : client et/ou coiffeur attribué à chaque ligne. Les montants restent inchangés. */
export async function correctSale(ctx: ServiceContext, raw: z.input<typeof correctSaleSchema>) {
  const input = correctSaleSchema.parse(raw);
  const sale = await loadSaleForUpdate(ctx, input.saleId);
  if (sale.status === "CANCELLED") throw new DomainError("Impossible de corriger une vente annulée.");
  const changes: Record<string, unknown>[] = [];

  if (input.customerId !== undefined && input.customerId !== sale.customerId) {
    const [withCard] = await ctx.db
      .select({ id: saleItems.id })
      .from(saleItems)
      .where(
        and(
          eq(saleItems.saleId, sale.id),
          sql`(${saleItems.itemType} = 'CARD' or ${saleItems.customerCardId} is not null)`,
        ),
      )
      .limit(1);
    if (withCard) {
      throw new DomainError("Cette vente comporte un forfait prépayé : le client ne peut pas être modifié.");
    }
    if (await saleHasReward(ctx, sale.id)) {
      throw new DomainError("Cette vente a utilisé une coupe offerte : le client ne peut pas être modifié.");
    }
    let customerName: string | null = null;
    if (input.customerId) {
      const [c] = await ctx.db
        .select()
        .from(customers)
        .where(and(eq(customers.id, input.customerId), eq(customers.salonId, ctx.salonId)));
      if (!c) throw new DomainError("Client introuvable.");
      customerName = fullName(c);
      await ctx.db
        .update(customers)
        .set({
          lastVisitAt: sql`greatest(coalesce(${customers.lastVisitAt}, ${sale.createdAt.toISOString()}::timestamptz), ${sale.createdAt.toISOString()}::timestamptz)`,
        })
        .where(eq(customers.id, c.id));
    }
    await ctx.db.update(sales).set({ customerId: input.customerId, customerName }).where(eq(sales.id, sale.id));
    if (sale.customerId) await rewindLastVisit(ctx, sale.customerId, sale.id);
    changes.push({ field: "customer", from: sale.customerName, to: customerName });
    // Le tampon suit le client de la vente.
    await syncSaleStamp(ctx, sale.id);
  }

  if (input.items?.length) {
    const items = await ctx.db.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
    for (const change of input.items) {
      const item = items.find((i) => i.id === change.saleItemId);
      if (!item) throw new DomainError("Ligne de vente introuvable.");
      if (item.employeeId === change.employeeId) continue;
      if (item.itemType === "CARD") throw new DomainError("Le paiement d'un forfait n'est pas attribué à un coiffeur.");
      const [employee] = change.employeeId
        ? await ctx.db
            .select()
            .from(employees)
            .where(and(eq(employees.id, change.employeeId), eq(employees.salonId, ctx.salonId)))
        : [null];
      if (change.employeeId && !employee) throw new DomainError("Coiffeur introuvable.");
      const [service] = item.serviceId
        ? await ctx.db
            .select({ commissionRate: services.commissionRate })
            .from(services)
            .where(eq(services.id, item.serviceId))
        : [null];
      const [product] = item.productId
        ? await ctx.db
            .select({ commissionRate: products.commissionRate })
            .from(products)
            .where(eq(products.id, item.productId))
        : [null];
      const rate =
        item.itemType === "PRODUCT"
          ? resolveProductCommissionRate(employee ?? null, product?.commissionRate ?? null)
          : resolveCommissionRate(employee ?? null, service?.commissionRate ?? null);
      // Séance de carte : la base reste la valeur des séances. Coupe offerte par la fidélité : la valeur
      // habituelle moins ce qui a été remboursé (la commission reprise au remboursement ne revient pas).
      // Sinon le montant net encaissé.
      const fixedBase = !!item.customerCardId || item.loyaltyDiscount > 0;
      const net = item.customerCardId
        ? item.commissionBase
        : item.loyaltyDiscount > 0
          ? Math.max(0, item.commissionBase - item.refundedAmount)
          : item.lineTotal - item.refundedAmount;

      await reverseCommissions(ctx, sale.id, [item.id]);
      await ctx.db
        .update(saleItems)
        .set({
          employeeId: employee?.id ?? null,
          employeeName: employee ? fullName(employee) : null,
          commissionRate: rate,
          commissionAmount: computeCommission(fixedBase ? item.commissionBase : item.lineTotal, rate),
        })
        .where(eq(saleItems.id, item.id));
      if (employee && rate > 0 && net > 0) {
        await ctx.db.insert(commissions).values({
          salonId: ctx.salonId,
          saleItemId: item.id,
          employeeId: employee.id,
          baseAmount: net,
          rate,
          amount: computeCommission(net, rate),
        });
      }
      changes.push({
        field: "employee",
        item: item.name,
        from: item.employeeName,
        to: employee ? fullName(employee) : null,
      });
    }
  }

  if (input.note !== undefined) {
    await ctx.db.update(sales).set({ note: input.note }).where(eq(sales.id, sale.id));
  }

  await audit(ctx, "sale.correct", "sale", sale.id, { number: sale.number, changes, reason: input.reason });
}
