/**
 * Schéma de base de données (PostgreSQL / Supabase).
 *
 * Conventions :
 * - UUID partout, timestamps `created_at` / `updated_at`.
 * - Tous les montants sont des entiers en unité de devise (FCFA n'a pas de décimales).
 * - Les taux (commissions, réductions %) sont stockés en points de base : 30 % = 3000.
 * - Toutes les tables métier portent `salon_id` : l'application est prête pour le multi-salon.
 * - Les données financières ne sont jamais supprimées : annulation / remboursement + audit.
 */
import { sql } from "drizzle-orm";
import type { LoyaltyConfig } from "@/lib/domain/loyalty";
import type { ReminderSettings } from "@/lib/domain/reminders";
import type { ReferralSide } from "@/lib/domain/referral";
import {
  type AnyPgColumn,
  bigint,
  check,
  boolean,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
const deletedAt = () => timestamp("deleted_at", { withTimezone: true });
const salonRef = () =>
  uuid("salon_id")
    .notNull()
    .references(() => salons.id, { onDelete: "cascade" });

/* ─────────────────────────────── Enums ─────────────────────────────── */

export const userRole = pgEnum("user_role", ["OWNER", "MANAGER", "CASHIER", "STYLIST"]);
export const employeeStatus = pgEnum("employee_status", ["ACTIVE", "INACTIVE"]);
export const compensationType = pgEnum("compensation_type", ["FIXED", "COMMISSION", "MIXED"]);
export const appointmentStatus = pgEnum("appointment_status", [
  "SCHEDULED",
  "CONFIRMED",
  "ARRIVED",
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
]);
export const saleStatus = pgEnum("sale_status", ["COMPLETED", "PARTIALLY_REFUNDED", "REFUNDED", "CANCELLED"]);
export const discountType = pgEnum("discount_type", ["AMOUNT", "PERCENT"]);
export const saleItemType = pgEnum("sale_item_type", ["SERVICE", "PRODUCT", "CARD"]);
export const customerCardStatus = pgEnum("customer_card_status", ["ACTIVE", "CANCELLED"]);
export const paymentMethod = pgEnum("payment_method", ["CASH", "WAVE", "ORANGE_MONEY", "CARD"]);
export const paymentKind = pgEnum("payment_kind", ["PAYMENT", "REFUND"]);
export const expensePaymentMethod = pgEnum("expense_payment_method", [
  "CASH",
  "WAVE",
  "ORANGE_MONEY",
  "CARD",
  "BANK_TRANSFER",
]);
export const cashRegisterStatus = pgEnum("cash_register_status", ["OPEN", "CLOSED"]);
export const cashMovementType = pgEnum("cash_movement_type", [
  "SALE",
  "REFUND",
  "CANCELLATION",
  "IN",
  "OUT",
  "EXPENSE",
]);
export const commissionStatus = pgEnum("commission_status", ["PENDING", "PAID", "CANCELLED"]);
export const queueTicketStatus = pgEnum("queue_ticket_status", ["WAITING", "IN_PROGRESS", "DONE", "LEFT"]);
export const stockMovementType = pgEnum("stock_movement_type", ["PURCHASE", "SALE", "USAGE", "ADJUSTMENT", "RETURN"]);

/* ─────────────────────────────── Salon ─────────────────────────────── */

export type OpeningHours = Record<
  "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun",
  { open: string; close: string; closed: boolean }
>;

export type SalonSettings = {
  /** Rôles devant obligatoirement justifier un écart de caisse. */
  varianceNoteRequiredFor: Array<"OWNER" | "MANAGER" | "CASHIER" | "STYLIST">;
  /** Texte affiché en bas des reçus. */
  receiptFooter: string;
  /** Largeur du rouleau de l'imprimante thermique, en mm (80 par défaut). */
  receiptWidth?: 58 | 80;
  /** Frais de déplacement proposés pour une prestation à domicile (modifiables à chaque vente). */
  homeTravelFee?: number;
  /** Carte de fidélité à tampons (absente = programme jamais configuré). */
  loyalty?: LoyaltyConfig;
  /** Relances des clients absents (absent = valeurs par défaut). */
  reminders?: ReminderSettings;
};

export const salons = pgTable("salons", {
  id: id(),
  name: text("name").notNull(),
  address: text("address"),
  phone: text("phone"),
  email: text("email"),
  currency: text("currency").notNull().default("FCFA"),
  timezone: text("timezone").notNull().default("Africa/Dakar"),
  logoFileId: uuid("logo_file_id"),
  openingHours: jsonb("opening_hours").$type<OpeningHours>(),
  settings: jsonb("settings")
    .$type<SalonSettings>()
    .notNull()
    .default({ varianceNoteRequiredFor: ["CASHIER"], receiptFooter: "Merci de votre visite !", receiptWidth: 80 }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/* ─────────────────────────── Utilisateurs & sessions ─────────────────────────── */

export const users = pgTable(
  "users",
  {
    id: id(),
    salonId: salonRef(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    fullName: text("full_name").notNull(),
    role: userRole("role").notNull(),
    /** Lien facultatif vers la fiche employé (obligatoire pour le rôle STYLIST). */
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "set null" }),
    isActive: boolean("is_active").notNull().default(true),
    /** Code PIN (haché) du propriétaire ou du gérant pour valider les opérations sensibles en caisse. */
    pinHash: text("pin_hash"),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("users_email_unique").on(sql`lower(${t.email})`), index("users_salon_idx").on(t.salonId)],
);

export const sessions = pgTable(
  "sessions",
  {
    /** SHA-256 du jeton de session : le jeton brut n'est jamais stocké. */
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/* ─────────────────────────────── Employés ─────────────────────────────── */

export const employees = pgTable(
  "employees",
  {
    id: id(),
    salonId: salonRef(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull().default(""),
    phone: text("phone"),
    jobTitle: text("job_title").notNull().default("Coiffeur"),
    status: employeeStatus("status").notNull().default("ACTIVE"),
    hireDate: date("hire_date"),
    compensationType: compensationType("compensation_type").notNull().default("COMMISSION"),
    /** Salaire fixe mensuel. */
    fixedSalary: integer("fixed_salary").notNull().default(0),
    /** Taux de commission par défaut (points de base). */
    commissionRate: integer("commission_rate").notNull().default(0),
    color: text("color").notNull().default("#B4694A"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [index("employees_salon_idx").on(t.salonId)],
);

/* ─────────────────────────────── Clients ─────────────────────────────── */

export const customers = pgTable(
  "customers",
  {
    id: id(),
    salonId: salonRef(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull().default(""),
    phone: text("phone"),
    email: text("email"),
    birthDate: date("birth_date"),
    notes: text("notes"),
    lastVisitAt: timestamp("last_visit_at", { withTimezone: true }),
    /** Dernière relance WhatsApp d'un client absent. */
    lastRemindedAt: timestamp("last_reminded_at", { withTimezone: true }),
    /** Préparation fidélité / relances WhatsApp & SMS. */
    loyaltyPoints: integer("loyalty_points").notNull().default(0),
    marketingConsent: boolean("marketing_consent").notNull().default(false),
    /** Jeton du lien personnel de la carte de fidélité (page publique). */
    loyaltyToken: text("loyalty_token")
      .notNull()
      .default(sql`replace(gen_random_uuid()::text, '-', '')`),
    /** Parrainage : le client qui l'a fait venir. */
    referredById: uuid("referred_by_id").references((): AnyPgColumn => customers.id, { onDelete: "set null" }),
    /** Code du lien de parrainage (unique dans le salon). */
    referralCode: text("referral_code")
      .notNull()
      .default(sql`substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [
    index("customers_salon_idx").on(t.salonId),
    index("customers_phone_idx").on(t.salonId, t.phone),
    uniqueIndex("customers_loyalty_token_unique").on(t.loyaltyToken),
    uniqueIndex("customers_referral_code_unique").on(t.salonId, t.referralCode),
    index("customers_referred_by_idx").on(t.salonId, t.referredById),
  ],
);

/* ─────────────────────────────── Prestations ─────────────────────────────── */

export const serviceCategories = pgTable(
  "service_categories",
  {
    id: id(),
    salonId: salonRef(),
    name: text("name").notNull(),
    /** Couleur de repère en caisse (bande des tuiles, pastille des onglets). */
    color: text("color").notNull().default("#8A7866"),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("service_categories_salon_idx").on(t.salonId)],
);

export const services = pgTable(
  "services",
  {
    id: id(),
    salonId: salonRef(),
    categoryId: uuid("category_id").references(() => serviceCategories.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    description: text("description"),
    price: integer("price").notNull(),
    durationMinutes: integer("duration_minutes").notNull().default(30),
    /** Commission spécifique à la prestation (points de base). Null = taux de l'employé. */
    commissionRate: integer("commission_rate"),
    /** Une vente payée de cette prestation donne un tampon de fidélité. */
    grantsStamp: boolean("grants_stamp").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [index("services_salon_idx").on(t.salonId, t.categoryId)],
);

/* ─────────────────────────────── Cartes d'abonnement ─────────────────────────────── */

/** Formule de carte prépayée : ex. « 6 coiffures » vendue 20 000 FCFA. */
export const cardPlans = pgTable(
  "card_plans",
  {
    id: id(),
    salonId: salonRef(),
    name: text("name").notNull(),
    description: text("description"),
    price: integer("price").notNull(),
    sessions: integer("sessions").notNull(),
    /** Durée de validité en jours après l'achat ; null = sans limite. */
    validityDays: integer("validity_days"),
    /** Prestations utilisables avec la carte ; vide = toutes. */
    serviceIds: uuid("service_ids")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [index("card_plans_salon_idx").on(t.salonId)],
);

/** Carte détenue par un client (conditions figées au moment de l'achat). */
export const customerCards = pgTable(
  "customer_cards",
  {
    id: id(),
    salonId: salonRef(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    planId: uuid("plan_id").references(() => cardPlans.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    /** Montant réellement payé (après réduction éventuelle). */
    pricePaid: integer("price_paid").notNull(),
    totalSessions: integer("total_sessions").notNull(),
    remainingSessions: integer("remaining_sessions").notNull(),
    serviceIds: uuid("service_ids")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    saleId: uuid("sale_id").references(() => sales.id),
    saleItemId: uuid("sale_item_id"),
    purchasedAt: timestamp("purchased_at", { withTimezone: true }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    status: customerCardStatus("status").notNull().default("ACTIVE"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    /** Jeton du lien personnel envoyé au client (page publique en lecture seule). */
    shareToken: text("share_token")
      .notNull()
      .default(sql`replace(gen_random_uuid()::text, '-', '')`),
    createdAt: createdAt(),
  },
  (t) => [
    index("customer_cards_customer_idx").on(t.salonId, t.customerId),
    uniqueIndex("customer_cards_share_token_unique").on(t.shareToken),
  ],
);

/** Correction manuelle du nombre de séances restantes (patron ou gérant, avec motif). */
export const cardAdjustments = pgTable(
  "card_adjustments",
  {
    id: id(),
    salonId: salonRef(),
    cardId: uuid("card_id")
      .notNull()
      .references(() => customerCards.id),
    previousSessions: integer("previous_sessions").notNull(),
    newSessions: integer("new_sessions").notNull(),
    reason: text("reason").notNull(),
    createdById: uuid("created_by_id").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("card_adjustments_card_idx").on(t.cardId)],
);

/** Séance consommée sur une carte, rattachée à la ligne de vente qui l'utilise. */
export const cardRedemptions = pgTable(
  "card_redemptions",
  {
    id: id(),
    salonId: salonRef(),
    cardId: uuid("card_id")
      .notNull()
      .references(() => customerCards.id),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id),
    saleItemId: uuid("sale_item_id").notNull(),
    sessions: integer("sessions").notNull(),
    /** Valeur des séances (prix payé / nombre de séances), base des commissions. */
    value: integer("value").notNull(),
    /** Renseigné si la vente a été annulée : les séances sont recréditées. */
    reversedAt: timestamp("reversed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("card_redemptions_card_idx").on(t.cardId)],
);

/* ─────────────────────────────── Caisse physique ─────────────────────────────── */

export const cashRegisters = pgTable(
  "cash_registers",
  {
    id: id(),
    salonId: salonRef(),
    status: cashRegisterStatus("status").notNull().default("OPEN"),
    openingFloat: integer("opening_float").notNull(),
    openedById: uuid("opened_by_id")
      .notNull()
      .references(() => users.id),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
    closedById: uuid("closed_by_id").references(() => users.id),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    expectedAmount: integer("expected_amount"),
    countedAmount: integer("counted_amount"),
    variance: integer("variance"),
    closingNote: text("closing_note"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("cash_registers_salon_idx").on(t.salonId, t.openedAt),
    // Une seule caisse ouverte à la fois par salon.
    uniqueIndex("cash_registers_one_open")
      .on(t.salonId)
      .where(sql`${t.status} = 'OPEN'`),
  ],
);

/* ─────────────────────────────── Ventes ─────────────────────────────── */

export const sales = pgTable(
  "sales",
  {
    id: id(),
    salonId: salonRef(),
    /** Numéro lisible, séquentiel par salon. */
    number: integer("number").notNull(),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    customerName: text("customer_name"),
    cashierId: uuid("cashier_id")
      .notNull()
      .references(() => users.id),
    cashRegisterId: uuid("cash_register_id").references(() => cashRegisters.id),
    appointmentId: uuid("appointment_id"),
    status: saleStatus("status").notNull().default("COMPLETED"),
    subtotal: integer("subtotal").notNull(),
    discountType: discountType("discount_type"),
    /** Valeur saisie : montant, ou points de base pour un pourcentage. */
    discountValue: integer("discount_value").notNull().default(0),
    discountAmount: integer("discount_amount").notNull().default(0),
    total: integer("total").notNull(),
    refundedAmount: integer("refunded_amount").notNull().default(0),
    /** Reste à payer par le client (vente « payer plus tard ») ; 0 = vente soldée. */
    amountDue: integer("amount_due").notNull().default(0),
    /** Prestation à domicile : frais de déplacement inclus dans le total, hors commissions. */
    atHome: boolean("at_home").notNull().default(false),
    travelFee: integer("travel_fee").notNull().default(0),
    homeAddress: text("home_address"),
    /** Bonus laissé par le client pour un coiffeur : encaissé en plus du total, hors chiffre d'affaires, versé avec la paie. */
    tipAmount: integer("tip_amount").notNull().default(0),
    tipEmployeeId: uuid("tip_employee_id").references(() => employees.id, { onDelete: "set null" }),
    tipEmployeeName: text("tip_employee_name"),
    tipPayoutId: uuid("tip_payout_id"),
    note: text("note"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledById: uuid("cancelled_by_id").references(() => users.id),
    cancelReason: text("cancel_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("sales_salon_number_unique").on(t.salonId, t.number),
    index("sales_salon_created_idx").on(t.salonId, t.createdAt),
    index("sales_customer_idx").on(t.customerId),
  ],
);

export const saleItems = pgTable(
  "sale_items",
  {
    id: id(),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "cascade" }),
    salonId: salonRef(),
    itemType: saleItemType("item_type").notNull().default("SERVICE"),
    serviceId: uuid("service_id").references(() => services.id, { onDelete: "set null" }),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    /** Coût d'achat unitaire au moment de la vente (produits) : sert au calcul de la marge. */
    unitCost: integer("unit_cost"),
    /** Dépôt-vente : fournisseur et part qui lui revient sur la ligne. */
    supplierId: uuid("supplier_id").references(() => suppliers.id, { onDelete: "set null" }),
    supplierShare: integer("supplier_share"),
    /** Instantanés : le prix et les noms vendus sont figés dans la vente. */
    name: text("name").notNull(),
    categoryName: text("category_name"),
    unitPrice: integer("unit_price").notNull(),
    quantity: integer("quantity").notNull().default(1),
    lineSubtotal: integer("line_subtotal").notNull(),
    discountAmount: integer("discount_amount").notNull().default(0),
    lineTotal: integer("line_total").notNull(),
    refundedAmount: integer("refunded_amount").notNull().default(0),
    /** Vente d'une carte : formule vendue. */
    cardPlanId: uuid("card_plan_id"),
    /** Prestation réglée avec une carte : carte utilisée (ligne à 0). */
    customerCardId: uuid("customer_card_id"),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "set null" }),
    employeeName: text("employee_name"),
    /** Base de calcul de la commission (montant net, ou valeur des séances de carte). */
    commissionBase: integer("commission_base").notNull().default(0),
    commissionRate: integer("commission_rate").notNull().default(0),
    commissionAmount: integer("commission_amount").notNull().default(0),
    /** Prestation ou produit offert : ligne à 0, valeur habituelle gardée pour le suivi des gestes offerts. */
    offeredValue: integer("offered_value").notNull().default(0),
    /** Prestation à tampon au moment de la vente (figé, comme le prix). */
    grantsStamp: boolean("grants_stamp").notNull().default(false),
    /** Coupe offerte par la fidélité : remise appliquée sur la ligne (hors remises manuelles). */
    loyaltyDiscount: integer("loyalty_discount").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    index("sale_items_sale_idx").on(t.saleId),
    index("sale_items_employee_idx").on(t.salonId, t.employeeId),
    index("sale_items_service_idx").on(t.salonId, t.serviceId),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: id(),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "cascade" }),
    salonId: salonRef(),
    kind: paymentKind("kind").notNull().default("PAYMENT"),
    method: paymentMethod("method").notNull(),
    /** Montant affecté à la vente (négatif pour un remboursement). */
    amount: integer("amount").notNull(),
    /** Espèces : montant remis par le client et monnaie rendue. */
    amountReceived: integer("amount_received"),
    changeGiven: integer("change_given").notNull().default(0),
    reference: text("reference"),
    createdById: uuid("created_by_id").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("payments_sale_idx").on(t.saleId), index("payments_salon_created_idx").on(t.salonId, t.createdAt)],
);

export const commissions = pgTable(
  "commissions",
  {
    id: id(),
    salonId: salonRef(),
    saleItemId: uuid("sale_item_id")
      .notNull()
      .references(() => saleItems.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    baseAmount: integer("base_amount").notNull(),
    rate: integer("rate").notNull(),
    /** Montant (négatif pour un ajustement suite à remboursement). */
    amount: integer("amount").notNull(),
    status: commissionStatus("status").notNull().default("PENDING"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    payoutExpenseId: uuid("payout_expense_id"),
    payoutId: uuid("payout_id"),
    createdAt: createdAt(),
  },
  (t) => [index("commissions_employee_idx").on(t.salonId, t.employeeId, t.createdAt)],
);

export const cashMovements = pgTable(
  "cash_movements",
  {
    id: id(),
    salonId: salonRef(),
    cashRegisterId: uuid("cash_register_id")
      .notNull()
      .references(() => cashRegisters.id),
    type: cashMovementType("type").notNull(),
    /** Montant signé : positif = entrée, négatif = sortie. */
    amount: integer("amount").notNull(),
    description: text("description"),
    saleId: uuid("sale_id").references(() => sales.id),
    expenseId: uuid("expense_id"),
    createdById: uuid("created_by_id").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("cash_movements_register_idx").on(t.cashRegisterId)],
);

/* ─────────────────────────────── Dépenses ─────────────────────────────── */

export const expenseCategories = pgTable(
  "expense_categories",
  {
    id: id(),
    salonId: salonRef(),
    name: text("name").notNull(),
    code: text("code").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("expense_categories_code_unique").on(t.salonId, t.code)],
);

export const files = pgTable("files", {
  id: id(),
  salonId: salonRef(),
  filename: text("filename").notNull(),
  mimeType: text("mime_type").notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  createdById: uuid("created_by_id").references(() => users.id),
  createdAt: createdAt(),
});

export const expenses = pgTable(
  "expenses",
  {
    id: id(),
    salonId: salonRef(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => expenseCategories.id),
    amount: integer("amount").notNull(),
    date: date("date").notNull(),
    description: text("description"),
    paymentMethod: expensePaymentMethod("payment_method").notNull().default("CASH"),
    /** Payée depuis la caisse physique ouverte (génère un mouvement de caisse). */
    paidFromRegister: boolean("paid_from_register").notNull().default(false),
    attachmentId: uuid("attachment_id").references(() => files.id, { onDelete: "set null" }),
    createdById: uuid("created_by_id").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
    deletedById: uuid("deleted_by_id").references(() => users.id),
  },
  (t) => [index("expenses_salon_date_idx").on(t.salonId, t.date)],
);

/* ─────────────────────────────── Rendez-vous ─────────────────────────────── */

export const appointments = pgTable(
  "appointments",
  {
    id: id(),
    salonId: salonRef(),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    serviceId: uuid("service_id").references(() => services.id, { onDelete: "set null" }),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "set null" }),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    durationMinutes: integer("duration_minutes").notNull(),
    status: appointmentStatus("status").notNull().default("SCHEDULED"),
    notes: text("notes"),
    /** Rendez-vous à domicile, avec l'adresse du client. */
    atHome: boolean("at_home").notNull().default(false),
    address: text("address"),
    saleId: uuid("sale_id").references(() => sales.id, { onDelete: "set null" }),
    /** Préparation des rappels WhatsApp / SMS. */
    reminderSentAt: timestamp("reminder_sent_at", { withTimezone: true }),
    createdById: uuid("created_by_id").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("appointments_salon_start_idx").on(t.salonId, t.startsAt),
    index("appointments_employee_idx").on(t.employeeId, t.startsAt),
  ],
);

/* ─────────────────────────── File d'attente ─────────────────────────── */

/** Tickets numérotés des jours d'affluence ; la numérotation repart à 1 chaque jour. */
export const queueTickets = pgTable(
  "queue_tickets",
  {
    id: id(),
    salonId: salonRef(),
    /** Jour du ticket dans le fuseau du salon. */
    day: date("day").notNull(),
    number: integer("number").notNull(),
    customerName: text("customer_name"),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    serviceId: uuid("service_id").references(() => services.id, { onDelete: "set null" }),
    /** Coiffeur demandé par le client (facultatif). */
    preferredEmployeeId: uuid("preferred_employee_id").references(() => employees.id, { onDelete: "set null" }),
    /** Coiffeur qui a pris le client. */
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "set null" }),
    status: queueTicketStatus("status").notNull().default("WAITING"),
    calledAt: timestamp("called_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    saleId: uuid("sale_id").references(() => sales.id, { onDelete: "set null" }),
    createdById: uuid("created_by_id").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("queue_tickets_salon_day_number_unique").on(t.salonId, t.day, t.number),
    index("queue_tickets_salon_day_idx").on(t.salonId, t.day),
  ],
);

/* ─────────────────────────────── Audit ─────────────────────────────── */

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    salonId: salonRef(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    userName: text("user_name"),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [index("audit_logs_salon_created_idx").on(t.salonId, t.createdAt)],
);

export const counters = pgTable(
  "counters",
  {
    salonId: salonRef(),
    key: text("key").notNull(),
    value: bigint("value", { mode: "number" }).notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.salonId, t.key] })],
);

/* ─────────────────────────────── Stock ─────────────────────────────── */

export const suppliers = pgTable("suppliers", {
  id: id(),
  salonId: salonRef(),
  name: text("name").notNull(),
  phone: text("phone"),
  notes: text("notes"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: deletedAt(),
});

/** Versement au fournisseur de sa part sur les ventes en dépôt-vente (enregistré en dépense). */
export const supplierPayouts = pgTable(
  "supplier_payouts",
  {
    id: id(),
    salonId: salonRef(),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    amount: integer("amount").notNull(),
    expenseId: uuid("expense_id").references(() => expenses.id),
    createdById: uuid("created_by_id").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("supplier_payouts_supplier_idx").on(t.salonId, t.supplierId)],
);

/** Rayons des produits vendus : produits coiffure, boissons, autres… */
export const productCategories = pgTable(
  "product_categories",
  {
    id: id(),
    salonId: salonRef(),
    name: text("name").notNull(),
    color: text("color").notNull().default("#8A7866"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("product_categories_salon_idx").on(t.salonId)],
);

export const products = pgTable(
  "products",
  {
    id: id(),
    salonId: salonRef(),
    categoryId: uuid("category_id").references(() => productCategories.id, { onDelete: "set null" }),
    supplierId: uuid("supplier_id").references(() => suppliers.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    /** Code-barres ou référence. */
    sku: text("sku"),
    unit: text("unit").notNull().default("unité"),
    /** Dernier coût d'achat unitaire connu. */
    purchasePrice: integer("purchase_price").notNull().default(0),
    salePrice: integer("sale_price"),
    stockQuantity: integer("stock_quantity").notNull().default(0),
    alertThreshold: integer("alert_threshold").notNull().default(0),
    /** Commission du vendeur sur ce produit (points de base). Null = aucune. */
    commissionRate: integer("commission_rate"),
    /** Dépôt-vente : la marchandise appartient au fournisseur, payé à la vente. */
    consignment: boolean("consignment").notNull().default(false),
    /** Part du fournisseur par unité vendue : montant fixe (FCFA)… */
    supplierShareAmount: integer("supplier_share_amount"),
    /** …ou pourcentage du prix de vente (points de base). */
    supplierShareRate: integer("supplier_share_rate"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [index("products_salon_idx").on(t.salonId, t.categoryId)],
);

export const stockMovements = pgTable(
  "stock_movements",
  {
    id: id(),
    salonId: salonRef(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id),
    type: stockMovementType("type").notNull(),
    /** Quantité signée. */
    quantity: integer("quantity").notNull(),
    unitCost: integer("unit_cost"),
    saleItemId: uuid("sale_item_id").references(() => saleItems.id),
    saleId: uuid("sale_id").references(() => sales.id),
    /** Réception enregistrée aussi en dépense. */
    expenseId: uuid("expense_id").references(() => expenses.id),
    supplier: text("supplier"),
    note: text("note"),
    createdById: uuid("created_by_id").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("stock_movements_salon_idx").on(t.salonId, t.createdAt)],
);

/* ─────────────────────────────── Types ─────────────────────────────── */

export type Salon = typeof salons.$inferSelect;
export type User = typeof users.$inferSelect;
export type Role = (typeof userRole.enumValues)[number];
export type Employee = typeof employees.$inferSelect;
export type Customer = typeof customers.$inferSelect;
export type Service = typeof services.$inferSelect;
export type ServiceCategory = typeof serviceCategories.$inferSelect;
export type Sale = typeof sales.$inferSelect;
export type SaleItem = typeof saleItems.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type PaymentMethod = (typeof paymentMethod.enumValues)[number];
export type ExpensePaymentMethod = (typeof expensePaymentMethod.enumValues)[number];
export type CashRegister = typeof cashRegisters.$inferSelect;
export type CashMovement = typeof cashMovements.$inferSelect;
export type Expense = typeof expenses.$inferSelect;
export type ExpenseCategory = typeof expenseCategories.$inferSelect;
export type Appointment = typeof appointments.$inferSelect;
export type AppointmentStatus = (typeof appointmentStatus.enumValues)[number];
export type CompensationType = (typeof compensationType.enumValues)[number];
/**
 * Opérations envoyées par la caisse (en ligne ou après une coupure d'internet) :
 * l'identifiant généré sur l'appareil garantit qu'une même vente n'est jamais enregistrée deux fois.
 */
export const offlineOps = pgTable(
  "offline_ops",
  {
    id: uuid("id").primaryKey(),
    salonId: salonRef(),
    kind: text("kind").notNull(),
    resultId: uuid("result_id"),
    createdAt: createdAt(),
  },
  (t) => [index("offline_ops_salon_idx").on(t.salonId)],
);

/* ─────────────────────────────── Paie des coiffeurs ─────────────────────────────── */

/**
 * Avance donnée à un coiffeur (enregistrée en dépense « Salaires »), déduite à sa prochaine paie.
 * `payoutId` : paie qui l'a réglée. Une avance sans dépense est un reste reporté d'une paie précédente.
 */
export const employeeAdvances = pgTable(
  "employee_advances",
  {
    id: id(),
    salonId: salonRef(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    amount: integer("amount").notNull(),
    date: date("date").notNull(),
    note: text("note"),
    paymentMethod: expensePaymentMethod("payment_method").notNull().default("CASH"),
    expenseId: uuid("expense_id").references(() => expenses.id),
    payoutId: uuid("payout_id"),
    createdById: uuid("created_by_id").references(() => users.id),
    createdAt: createdAt(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  },
  (t) => [index("employee_advances_employee_idx").on(t.salonId, t.employeeId)],
);

/** Paie d'un coiffeur sur une période : commissions + fixe − avances = net versé. */
export const employeePayouts = pgTable(
  "employee_payouts",
  {
    id: id(),
    salonId: salonRef(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    periodFrom: date("period_from").notNull(),
    periodTo: date("period_to").notNull(),
    commissionsAmount: integer("commissions_amount").notNull(),
    fixedAmount: integer("fixed_amount").notNull().default(0),
    advancesAmount: integer("advances_amount").notNull().default(0),
    /** Bonus des clients versés avec cette paie. */
    tipsAmount: integer("tips_amount").notNull().default(0),
    netAmount: integer("net_amount").notNull(),
    /** Avances non couvertes par cette paie, reportées sur la suivante. */
    carriedOver: integer("carried_over").notNull().default(0),
    paymentMethod: expensePaymentMethod("payment_method").notNull().default("CASH"),
    expenseId: uuid("expense_id").references(() => expenses.id),
    note: text("note"),
    createdById: uuid("created_by_id").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("employee_payouts_employee_idx").on(t.salonId, t.employeeId, t.createdAt)],
);

export type SaleStatus = (typeof saleStatus.enumValues)[number];
export type CardPlan = typeof cardPlans.$inferSelect;
export type CustomerCard = typeof customerCards.$inferSelect;
export type CardRedemption = typeof cardRedemptions.$inferSelect;
export type Product = typeof products.$inferSelect;
export type ProductCategory = typeof productCategories.$inferSelect;
export type StockMovement = typeof stockMovements.$inferSelect;
export type StockMovementType = (typeof stockMovementType.enumValues)[number];
export type Supplier = typeof suppliers.$inferSelect;
export type EmployeeAdvance = typeof employeeAdvances.$inferSelect;
export type EmployeePayout = typeof employeePayouts.$inferSelect;

/* ─────────────────────────────── Fidélité ─────────────────────────────── */

export const loyaltyEntryKind = pgEnum("loyalty_entry_kind", [
  "EARN",
  "EARN_REVERSAL",
  "REDEEM",
  "REDEEM_REVERSAL",
  "ADJUST",
  "REFERRAL",
  "REFERRAL_REVERSAL",
]);

/** Carnet de fidélité : une ligne par mouvement, jamais modifiée ni supprimée. Solde = somme des delta. */
export const loyaltyEntries = pgTable(
  "loyalty_entries",
  {
    id: id(),
    salonId: salonRef(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    delta: integer("delta").notNull(),
    kind: loyaltyEntryKind("kind").notNull(),
    saleId: uuid("sale_id").references(() => sales.id),
    /** Motif d'un ajustement manuel. */
    note: text("note"),
    createdById: uuid("created_by_id").references(() => users.id),
    /** Parrainage : l'autre personne (le filleul chez le parrain, le parrain chez le filleul). */
    referralCustomerId: uuid("referral_customer_id").references(() => customers.id, { onDelete: "set null" }),
    /** Parrainage : ligne du parrain ou du filleul. Nul pour les autres types. */
    referralSide: text("referral_side").$type<ReferralSide>(),
    /** Date d'effet : celle de la vente pour un tampon gagné. */
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("loyalty_entries_customer_idx").on(t.salonId, t.customerId),
    index("loyalty_entries_sale_idx").on(t.saleId),
    uniqueIndex("loyalty_entries_redeem_unique")
      .on(t.saleId)
      .where(sql`kind = 'REDEEM'`),
    uniqueIndex("loyalty_entries_redeem_reversal_unique")
      .on(t.saleId)
      .where(sql`kind = 'REDEEM_REVERSAL'`),
    check("loyalty_entries_delta_nonzero", sql`delta <> 0`),
    // `kind::text` : les valeurs REFERRAL* sont ajoutées dans la même transaction de migration,
    // et PostgreSQL refuse d'y comparer l'enum à une valeur toute neuve.
    check(
      "loyalty_entries_delta_sign",
      sql`(kind::text IN ('EARN', 'REDEEM_REVERSAL', 'REFERRAL') AND delta > 0) OR (kind::text IN ('EARN_REVERSAL', 'REDEEM', 'REFERRAL_REVERSAL') AND delta < 0) OR kind::text = 'ADJUST'`,
    ),
    check("loyalty_entries_sale_required", sql`kind = 'ADJUST' OR sale_id IS NOT NULL`),
    check("loyalty_entries_adjust_note", sql`kind <> 'ADJUST' OR note IS NOT NULL`),
    check(
      "loyalty_entries_referral_side",
      sql`(kind::text IN ('REFERRAL', 'REFERRAL_REVERSAL')) = (referral_side IS NOT NULL) AND (referral_side IS NULL OR referral_side IN ('PARRAIN', 'FILLEUL'))`,
    ),
  ],
);

/** Inscriptions via le QR du comptoir : sert à limiter les abus (adresse IP hachée, jamais en clair). */
export const loyaltySignups = pgTable(
  "loyalty_signups",
  {
    id: id(),
    salonId: salonRef(),
    ipHash: text("ip_hash").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("loyalty_signups_ip_idx").on(t.ipHash, t.createdAt),
    index("loyalty_signups_salon_idx").on(t.salonId, t.createdAt),
  ],
);

export type LoyaltyEntry = typeof loyaltyEntries.$inferSelect;
