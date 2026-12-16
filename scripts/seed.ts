/**
 * Données de démonstration réalistes : salon, équipe, prestations, clientes,
 * ~6 semaines de ventes (caisse ouverte/fermée chaque jour), dépenses et rendez-vous.
 *
 * Usage : npm run db:seed   (refuse de s'exécuter si un salon existe déjà)
 */
import "dotenv/config";
import { TZDate } from "@date-fns/tz";
import { addDays, addMinutes, format, startOfDay, subDays } from "date-fns";
import { count, eq } from "drizzle-orm";
import { db } from "@/server/db";
import {
  customerCards,
  customers,
  employees,
  expenseCategories,
  productCategories,
  salons,
  serviceCategories,
  services,
  users,
} from "@/server/db/schema";
import { hashPassword } from "@/server/auth/password";
import { saveAppointment } from "@/server/services/appointments";
import { closeRegister, getOpenRegisterRow, getRegisterDetail, openRegister } from "@/server/services/cash";
import type { ServiceContext } from "@/server/services/context";
import { createExpense } from "@/server/services/expenses";
import { payEmployee } from "@/server/services/payroll";
import { setUserPin } from "@/server/services/approval";
import { createSale } from "@/server/services/sales";
import { updateLoyaltySettings } from "@/server/services/loyalty";
import { saveCardPlan } from "@/server/services/cards";
import { saveProduct } from "@/server/services/stock";
import { setupSalon } from "@/server/services/settings";
import type { PaymentMethod } from "@/lib/domain/constants";
import { computeCart } from "@/lib/domain/cart";

const TZ = "Africa/Dakar";
const PASSWORD = "demo1234";
const DAYS = 42;

// Générateur pseudo-aléatoire déterministe (mulberry32) : même jeu de données à chaque seed.
let state = 20260929;
function rand() {
  state |= 0;
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)];
const between = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
function weighted<T>(entries: Array<[T, number]>): T {
  const total = entries.reduce((a, [, w]) => a + w, 0);
  let r = rand() * total;
  for (const [v, w] of entries) {
    if ((r -= w) <= 0) return v;
  }
  return entries[0][0];
}

async function main() {
  const [{ value }] = await db.select({ value: count() }).from(salons);
  if (value > 0) {
    console.error("✗ La base contient déjà un salon. Utilisez `npm run db:reset` en local pour repartir de zéro.");
    process.exit(1);
  }

  console.log("→ Création du salon et du compte propriétaire");
  const { salon, owner } = await setupSalon(db, {
    salonName: "Salon Élégance",
    salonPhone: "33 820 45 67",
    salonAddress: "Route des Almadies, Dakar",
    fullName: "Aminata Diallo",
    email: "proprietaire@salon.demo",
    password: PASSWORD,
  });
  const ownerCtx: ServiceContext = {
    db,
    salonId: salon.id,
    userId: owner.id,
    userName: owner.fullName,
    role: "OWNER",
    employeeId: null,
    timezone: TZ,
  };

  console.log("→ Équipe");
  const staff = await db
    .insert(employees)
    .values([
      {
        salonId: salon.id,
        firstName: "Awa",
        lastName: "Ndiaye",
        phone: "77 451 22 10",
        jobTitle: "Coiffeuse — tresses",
        compensationType: "COMMISSION",
        commissionRate: 3000,
        hireDate: "2023-03-01",
        color: "#B4694A",
      },
      {
        salonId: salon.id,
        firstName: "Fatou",
        lastName: "Sow",
        phone: "76 220 18 44",
        jobTitle: "Coiffeuse — soins",
        compensationType: "MIXED",
        fixedSalary: 100000,
        commissionRate: 1000,
        hireDate: "2022-09-15",
        color: "#6B8F71",
      },
      {
        salonId: salon.id,
        firstName: "Mariama",
        lastName: "Ba",
        phone: "78 310 55 09",
        jobTitle: "Coiffeuse",
        compensationType: "FIXED",
        fixedSalary: 150000,
        hireDate: "2024-01-10",
        color: "#7A6FA8",
      },
      {
        salonId: salon.id,
        firstName: "Khady",
        lastName: "Fall",
        phone: "77 908 41 23",
        jobTitle: "Coiffeuse — tresses",
        compensationType: "COMMISSION",
        commissionRate: 2500,
        hireDate: "2024-06-03",
        color: "#C49A3A",
      },
    ])
    .returning();
  const [awa, fatou, mariama, khady] = staff;

  const cashierHash = await hashPassword(PASSWORD);
  const [manager, cashier] = await db
    .insert(users)
    .values([
      {
        salonId: salon.id,
        email: "manager@salon.demo",
        fullName: "Ibrahima Sarr",
        role: "MANAGER",
        passwordHash: cashierHash,
      },
      {
        salonId: salon.id,
        email: "caisse@salon.demo",
        fullName: "Ndeye Diop",
        role: "CASHIER",
        passwordHash: cashierHash,
      },
      {
        salonId: salon.id,
        email: "awa@salon.demo",
        fullName: "Awa Ndiaye",
        role: "STYLIST",
        employeeId: awa.id,
        passwordHash: cashierHash,
      },
    ])
    .returning();
  void manager;
  const cashierCtx: ServiceContext = { ...ownerCtx, userId: cashier.id, userName: cashier.fullName, role: "CASHIER" };
  // Code PIN du propriétaire (validation des réductions, annulations… en caisse).
  await setUserPin(ownerCtx, ownerCtx.userId, "1234");

  console.log("→ Prestations");
  const cats = Object.fromEntries((await db.select().from(serviceCategories)).map((c) => [c.name, c.id])) as Record<
    string,
    string
  >;
  const catalog = await db
    .insert(services)
    .values(
      [
        {
          name: "Knotless Braids",
          categoryId: cats["Tresses"],
          price: 30000,
          durationMinutes: 180,
          commissionRate: 3000,
          sortOrder: 1,
        },
        {
          name: "Box Braids",
          categoryId: cats["Tresses"],
          price: 25000,
          durationMinutes: 240,
          commissionRate: 3000,
          sortOrder: 2,
        },
        {
          name: "Cornrows",
          categoryId: cats["Tresses"],
          price: 15000,
          durationMinutes: 90,
          commissionRate: 2500,
          sortOrder: 3,
        },
        {
          name: "Fulani Braids",
          categoryId: cats["Tresses"],
          price: 25000,
          durationMinutes: 180,
          commissionRate: 3000,
          sortOrder: 4,
        },
        {
          name: "Brushing",
          categoryId: cats["Coiffure"],
          price: 5000,
          durationMinutes: 45,
          commissionRate: 2000,
          sortOrder: 1,
        },
        {
          name: "Coupe",
          categoryId: cats["Coiffure"],
          price: 5000,
          durationMinutes: 30,
          commissionRate: 2000,
          grantsStamp: true,
          sortOrder: 2,
        },
        {
          name: "Mise en plis",
          categoryId: cats["Coiffure"],
          price: 7000,
          durationMinutes: 60,
          commissionRate: 2000,
          sortOrder: 3,
        },
        {
          name: "Soin profond",
          categoryId: cats["Soins"],
          price: 7000,
          durationMinutes: 45,
          commissionRate: 2500,
          sortOrder: 1,
        },
        {
          name: "Masque",
          categoryId: cats["Soins"],
          price: 5000,
          durationMinutes: 30,
          commissionRate: 2500,
          sortOrder: 2,
        },
        { name: "Shampoing", categoryId: cats["Soins"], price: 3000, durationMinutes: 20, sortOrder: 3 },
        {
          name: "Coloration complète",
          categoryId: cats["Coloration"],
          price: 20000,
          durationMinutes: 120,
          commissionRate: 2500,
          sortOrder: 1,
        },
        {
          name: "Pose perruque",
          categoryId: cats["Pose"],
          price: 10000,
          durationMinutes: 60,
          commissionRate: 2500,
          sortOrder: 1,
        },
      ].map((s) => ({ ...s, salonId: salon.id, description: null })),
    )
    .returning();
  const byName = Object.fromEntries(catalog.map((s) => [s.name, s]));

  console.log("→ Carte fidélité");
  await db.transaction((tx) =>
    updateLoyaltySettings({ ...ownerCtx, db: tx }, { enabled: true, stampsForReward: 10, rewardCap: 3000 }),
  );

  console.log("→ Produits en vente");
  const productCats = Object.fromEntries(
    (await db.select().from(productCategories)).map((c) => [c.name, c.id]),
  ) as Record<string, string>;
  for (const p of [
    { name: "Gel coiffant", cat: "Produits coiffure", salePrice: 3500, purchasePrice: 2000, stock: 12, alert: 5 },
    { name: "Huile à barbe", cat: "Produits coiffure", salePrice: 5000, purchasePrice: 3000, stock: 3, alert: 4 },
    { name: "Bissap", cat: "Boissons", salePrice: 500, purchasePrice: 250, stock: 24, alert: 6 },
    { name: "Jus de bouye", cat: "Boissons", salePrice: 1000, purchasePrice: 500, stock: 20, alert: 6 },
    { name: "Eau minérale", cat: "Boissons", salePrice: 300, purchasePrice: 150, stock: 30, alert: 10 },
  ]) {
    await saveProduct(ownerCtx, {
      name: p.name,
      categoryId: productCats[p.cat],
      salePrice: p.salePrice,
      purchasePrice: p.purchasePrice,
      alertThreshold: p.alert,
      sku: null,
      commissionPercent: null,
      isActive: true,
      initialStock: p.stock,
    });
  }

  console.log("→ Clients");
  const clients = await db
    .insert(customers)
    .values(
      [
        {
          firstName: "Aïssatou",
          lastName: "Ndiaye",
          phone: "77 123 45 67",
          notes: "Préfère les tresses fines. Cuir chevelu sensible.",
          birthDate: "1994-05-18",
          marketingConsent: true,
        },
        {
          firstName: "Mame Diarra",
          lastName: "Sarr",
          phone: "76 555 12 90",
          notes: null,
          birthDate: null,
          marketingConsent: true,
        },
        {
          firstName: "Coumba",
          lastName: "Diop",
          phone: "78 402 77 31",
          notes: "Vient toujours le samedi matin.",
          birthDate: "1989-11-02",
          marketingConsent: false,
        },
        {
          firstName: "Ndeye Fatou",
          lastName: "Gueye",
          phone: "77 640 08 15",
          notes: null,
          birthDate: null,
          marketingConsent: true,
        },
        {
          firstName: "Rokhaya",
          lastName: "Mbaye",
          phone: "70 118 93 26",
          notes: "Allergie à l'ammoniaque : coloration sans ammoniaque uniquement.",
          birthDate: "2000-02-27",
          marketingConsent: false,
        },
      ].map((c) => ({ ...c, salonId: salon.id })),
    )
    .returning();
  // Parrainage de démo : Mame Diarra est venue grâce à Aïssatou. Les ventes de démo sont antérieures
  // au lancement de la fidélité : son parrainage reste « pas encore de visite comptée ».
  await db.update(customers).set({ referredById: clients[0].id }).where(eq(customers.id, clients[1].id));

  console.log("→ Forfaits prépayés");
  const coiffures = await db.transaction((tx) =>
    saveCardPlan(
      { ...ownerCtx, db: tx },
      {
        name: "Forfait 6 coiffures",
        description: "Brushing, coupe ou mise en plis.",
        price: 20000,
        sessions: 6,
        validityDays: 180,
        serviceIds: [byName["Brushing"].id, byName["Coupe"].id, byName["Mise en plis"].id],
        isActive: true,
      },
    ),
  );
  await db.transaction((tx) =>
    saveCardPlan(
      { ...ownerCtx, db: tx },
      {
        name: "Forfait 5 soins",
        description: "Soin profond ou masque.",
        price: 25000,
        sessions: 5,
        validityDays: 120,
        serviceIds: [byName["Soin profond"].id, byName["Masque"].id],
        isActive: true,
      },
    ),
  );
  // Coumba achète une carte au début de l'historique et vient chaque samedi.
  const subscriber = clients[2];
  let subscriberCardId: string | null = null;
  let subscriberVisits = 0;

  const expenseCats = Object.fromEntries(
    (await db.select().from(expenseCategories)).map((c) => [c.code, c.id]),
  ) as Record<string, string>;

  // Qui fait quoi : spécialités réalistes.
  const performers: Record<string, typeof staff> = {
    Tresses: [awa, khady, awa, khady, mariama],
    Coiffure: [mariama, fatou, mariama],
    Soins: [fatou, fatou, mariama],
    Coloration: [fatou, mariama],
    Pose: [khady, mariama],
  };
  const menus: Array<[string[], number]> = [
    [["Knotless Braids"], 10],
    [["Knotless Braids", "Soin profond"], 6],
    [["Box Braids"], 7],
    [["Cornrows"], 6],
    [["Fulani Braids"], 5],
    [["Brushing"], 10],
    [["Shampoing", "Brushing"], 8],
    [["Coupe"], 5],
    [["Mise en plis"], 4],
    [["Soin profond", "Brushing"], 6],
    [["Masque", "Brushing"], 4],
    [["Coloration complète"], 3],
    [["Pose perruque"], 3],
    [["Cornrows", "Masque"], 3],
  ];

  const now = new Date();
  const todayStart = startOfDay(new TZDate(now.getTime(), TZ));
  let salesCount = 0;

  console.log(`→ Ventes, caisse et dépenses sur ${DAYS} jours`);
  for (let d = DAYS; d >= 0; d--) {
    const day = subDays(todayStart, d);
    const isToday = d === 0;
    const weekday = day.getDay(); // 0 = dimanche
    if (weekday === 0 && !isToday) continue; // fermé le dimanche
    const ymd = format(day, "yyyy-MM-dd");
    const openAt = addMinutes(day, 9 * 60);
    const openingAt = isToday && now < openAt ? addMinutes(now, -60) : openAt;
    await db.transaction((tx) => openRegister({ ...cashierCtx, db: tx }, { openingFloat: 50000 }, { at: openingAt }));

    const busy = weekday === 6 ? 1.6 : weekday === 5 ? 1.3 : 1;
    let n = Math.round(between(3, 7) * busy);
    let times: Date[];
    if (isToday) {
      n = 5;
      times = Array.from({ length: n }, (_, i) => addMinutes(now, -(n - i) * 35));
      times = times.map((t) => (t < openingAt ? addMinutes(openingAt, 5) : t));
    } else {
      times = Array.from({ length: n }, () => addMinutes(day, between(9 * 60 + 30, 19 * 60 + 30))).sort(
        (a, b) => a.getTime() - b.getTime(),
      );
    }

    if (d === DAYS - 3) {
      await db.transaction((tx) =>
        createSale(
          { ...cashierCtx, db: tx },
          {
            customerId: subscriber.id,
            items: [{ cardPlanId: coiffures.id, quantity: 1 }],
            payments: [{ method: "WAVE", amount: 20000, reference: `TX${between(100000, 999999)}` }],
          },
          { at: addMinutes(day, 10 * 60) },
        ),
      );
      const [card] = await db.select().from(customerCards).where(eq(customerCards.customerId, subscriber.id));
      subscriberCardId = card.id;
      salesCount++;
    }
    if (subscriberCardId && weekday === 6 && subscriberVisits < 4) {
      await db.transaction((tx) =>
        createSale(
          { ...cashierCtx, db: tx },
          {
            customerId: subscriber.id,
            items: [
              {
                serviceId: byName["Brushing"].id,
                quantity: 1,
                employeeId: mariama.id,
                customerCardId: subscriberCardId,
              },
            ],
            payments: [],
          },
          { at: addMinutes(day, 9 * 60 + 45) },
        ),
      );
      subscriberVisits++;
      salesCount++;
    }

    for (const at of times) {
      const menu = weighted(menus);
      const items = menu.map((name) => {
        const svc = byName[name];
        const catName = Object.entries(cats).find(([, id]) => id === svc.categoryId)?.[0] ?? "Coiffure";
        return { serviceId: svc.id, quantity: 1, employeeId: pick(performers[catName] ?? staff).id };
      });
      const customer = rand() < 0.45 ? pick(clients) : null;
      const discount = rand() < 0.08 ? ({ type: "PERCENT", value: 1000 } as const) : null;
      const total = computeCart(
        items.map((i) => ({ unitPrice: catalog.find((s) => s.id === i.serviceId)!.price, quantity: 1 })),
        discount,
      ).total;
      const method = weighted<PaymentMethod | "MIXED">([
        ["WAVE", 40],
        ["CASH", 33],
        ["ORANGE_MONEY", 15],
        ["CARD", 6],
        ["MIXED", 6],
      ]);
      const payments =
        method === "MIXED"
          ? [
              { method: "CASH" as const, amount: Math.round(total / 2 / 1000) * 1000 },
              { method: "WAVE" as const, amount: total - Math.round(total / 2 / 1000) * 1000 },
            ]
          : method === "CASH"
            ? [{ method, amount: total, amountReceived: Math.ceil(total / 5000) * 5000 + (rand() < 0.3 ? 5000 : 0) }]
            : [{ method, amount: total, reference: method === "CARD" ? null : `TX${between(100000, 999999)}` }];
      await db.transaction((tx) =>
        createSale(
          { ...cashierCtx, db: tx },
          { customerId: customer?.id ?? null, items, discount, payments, approvalPin: discount ? "1234" : null },
          { at },
        ),
      );
      salesCount++;
    }

    // Petites dépenses payées en espèces depuis la caisse.
    if (rand() < 0.35 && !isToday) {
      await db.transaction((tx) =>
        createExpense(
          { ...cashierCtx, db: tx },
          {
            categoryId: expenseCats[pick(["TRANSPORT", "PRODUCTS", "OTHER"])],
            amount: pick([1500, 2000, 3000, 5000]),
            date: ymd,
            description: pick(["Taxi livraison", "Eau minérale", "Mèches d'appoint", "Sacs poubelle"]),
            paymentMethod: "CASH",
            paidFromRegister: true,
          },
          null,
          { at: addMinutes(day, 13 * 60) },
        ),
      );
    }

    if (!isToday) {
      const register = await getOpenRegisterRow({ db, salonId: salon.id });
      const detail = await getRegisterDetail({ db, salonId: salon.id }, register!.id);
      const off = rand() < 0.12 ? -pick([500, 1000, 2000]) : 0;
      await db.transaction((tx) =>
        closeRegister(
          { ...cashierCtx, db: tx },
          { countedAmount: detail!.expected + off, note: off ? "Erreur de rendu de monnaie" : null },
          { at: addMinutes(day, 20 * 60) },
        ),
      );
    }
  }

  console.log("→ Charges mensuelles");
  const months = [subDays(todayStart, DAYS), todayStart];
  const monthStarts = [...new Set(months.map((m) => format(m, "yyyy-MM")))];
  for (const ym of monthStarts) {
    const fixed: Array<[string, number, string, "WAVE" | "BANK_TRANSFER" | "ORANGE_MONEY" | "CARD", number]> = [
      ["RENT", 150000, "Loyer du local", "BANK_TRANSFER", 1],
      ["ELECTRICITY", 38000, "Facture Senelec", "WAVE", 5],
      ["WATER", 9000, "Facture SEN'EAU", "WAVE", 5],
      ["INTERNET", 20000, "Box Internet", "ORANGE_MONEY", 3],
      ["PRODUCTS", 65000, "Commande shampoings et soins", "WAVE", 8],
      ["PRODUCTS", 45000, "Mèches et extensions", "WAVE", 18],
      ["MARKETING", 15000, "Sponsorisation Instagram", "CARD", 12],
      ["SALARIES", 150000, "Salaire Mariama", "BANK_TRANSFER", 28],
      ["SALARIES", 100000, "Salaire fixe Fatou", "BANK_TRANSFER", 28],
    ];
    for (const [code, amount, description, paymentMethod, dayOfMonth] of fixed) {
      const date = `${ym}-${String(dayOfMonth).padStart(2, "0")}`;
      if (date > format(todayStart, "yyyy-MM-dd")) continue;
      if (date < format(subDays(todayStart, DAYS), "yyyy-MM-dd")) continue;
      await createExpense(ownerCtx, {
        categoryId: expenseCats[code],
        amount,
        date,
        description,
        paymentMethod,
        paidFromRegister: false,
      });
    }
  }

  console.log("→ Paiement des commissions du mois précédent");
  const prevMonthEnd = subDays(new TZDate(todayStart.getFullYear(), todayStart.getMonth(), 1, TZ), 1);
  const prevMonthStart = new TZDate(prevMonthEnd.getFullYear(), prevMonthEnd.getMonth(), 1, TZ);
  for (const e of [awa, khady]) {
    try {
      await db.transaction((tx) =>
        payEmployee(
          { ...ownerCtx, db: tx },
          {
            employeeId: e.id,
            from: format(prevMonthStart, "yyyy-MM-dd"),
            to: format(prevMonthEnd, "yyyy-MM-dd"),
            fixedAmount: e.compensationType === "COMMISSION" ? 0 : e.fixedSalary,
            paymentMethod: "WAVE",
          },
        ),
      );
    } catch {
      // Pas de commission sur la période : rien à payer.
    }
  }

  console.log("→ Rendez-vous");
  const slots: Array<[number, string, string, string, number, "SCHEDULED" | "CONFIRMED" | "ARRIVED"]> = [
    [0, "10:00", "Knotless Braids", "Awa", 0, "ARRIVED"],
    [0, "15:00", "Soin profond", "Fatou", 1, "CONFIRMED"],
    [0, "17:30", "Brushing", "Mariama", 2, "SCHEDULED"],
    [1, "09:30", "Box Braids", "Khady", 3, "CONFIRMED"],
    [1, "11:00", "Coloration complète", "Fatou", 4, "SCHEDULED"],
    [1, "14:00", "Cornrows", "Awa", 1, "SCHEDULED"],
    [2, "10:00", "Fulani Braids", "Awa", 2, "SCHEDULED"],
    [3, "16:00", "Mise en plis", "Mariama", 0, "SCHEDULED"],
    [4, "09:00", "Knotless Braids", "Khady", 3, "CONFIRMED"],
    [5, "11:30", "Pose perruque", "Khady", 4, "SCHEDULED"],
  ];
  const staffByName = Object.fromEntries(staff.map((e) => [e.firstName, e]));
  for (const [offset, time, svc, who, clientIdx, status] of slots) {
    const date = format(addDays(todayStart, offset), "yyyy-MM-dd");
    await saveAppointment(cashierCtx, {
      customerId: clients[clientIdx].id,
      serviceId: byName[svc].id,
      employeeId: staffByName[who].id,
      date,
      time,
      durationMinutes: byName[svc].durationMinutes,
      status,
      notes: null,
    }).catch(() => undefined);
  }

  // Clientes absentes, pour la page « À relancer » (ajoutées après l'historique : aucune vente ne les rajeunit).
  // Deux fiches : le test de bout en bout en relance une par format d'écran.
  await db.insert(customers).values(
    [
      { firstName: "Astou", lastName: "Fall", phone: "76 208 44 19" },
      { firstName: "Yacine", lastName: "Thiam", phone: "76 208 44 20" },
    ].map((c) => ({ ...c, salonId: salon.id, marketingConsent: true, lastVisitAt: subDays(new Date(), 45) })),
  );

  console.log(`\n✓ Données de démonstration créées : ${salesCount} ventes.`);
  console.log("\nComptes (mot de passe : demo1234)");
  console.log("  Propriétaire : proprietaire@salon.demo (code PIN 1234)");
  console.log("  Manager      : manager@salon.demo");
  console.log("  Caisse       : caisse@salon.demo");
  console.log("  Coiffeuse    : awa@salon.demo");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
