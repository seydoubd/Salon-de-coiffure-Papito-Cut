# Carte de fidélité à tampons — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chaque coupe payée donne un tampon ; 10 tampons donnent une coupe offerte (plafond 3 000 FCFA), suivie par le client sur une page publique, sans application.

**Architecture:** Un carnet (`loyalty_entries`) enregistre chaque mouvement ; le solde est la somme des lignes. Les règles pures vivent dans `src/lib/domain/loyalty.ts`. Le service `src/server/services/loyalty.ts` écrit dans le carnet depuis les fonctions de vente existantes (`createSale`, `cancelSale`, `refundSale`, `correctSale`), dans la même transaction. Une fonction idempotente `syncSaleStamp` recalcule l'effet « tampon » d'une vente à chaque changement.

**Tech Stack:** Next.js 16 (App Router), TypeScript strict, Drizzle ORM + PostgreSQL, Zod 4, TanStack Query, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-carte-fidelite-design.md`

**Écart assumé par rapport au spec :** l'indicateur « Coût de la fidélité » s'affiche dans le récapitulatif du journal de caisse (même endroit que « Bonus » et « Offerts »), pas dans l'onglet Rapports.

---

## Carte des fichiers

| Fichier | Rôle |
| --- | --- |
| `src/lib/domain/loyalty.ts` (créé) | Règles pures : config, éligibilité d'une vente, remise, progression, clé de téléphone |
| `src/server/db/schema.ts` (modifié) | Table `loyalty_entries`, table `loyalty_signups`, colonnes `grants_stamp`, `loyalty_discount`, `loyalty_token`, type `SalonSettings.loyalty` |
| `drizzle/0014_fidelite.sql` (généré) | Migration additive |
| `src/lib/validators/loyalty.ts` (créé) | Schémas Zod : réglages, ajustement, inscription publique |
| `src/server/queries/loyalty.ts` (créé) | Lectures : solde, fiche client, carte publique, reçu |
| `src/server/services/loyalty.ts` (créé) | Écritures : réglages, `syncSaleStamp`, coupe offerte, ajustement, lien, inscription |
| `src/server/services/sales.ts` (modifié) | Branchement du carnet dans vente / annulation / remboursement / correction |
| `src/server/services/settings.ts` (modifié) | `updateSalonSettings` ne doit plus écraser `settings.loyalty` |
| `src/lib/validators/sales.ts`, `services.ts` (modifiés) | `loyaltyReward` sur une ligne de vente, `grantsStamp` sur une prestation |
| `src/lib/domain/permissions.ts` (modifié) | Permission `loyalty.adjust` |
| `src/server/actions/loyalty.ts`, `loyalty-public.ts` (créés) | Server Actions (authentifiées / publique) |
| `src/app/api/customers/[id]/loyalty/route.ts` + `src/hooks/use-customer-loyalty.ts` (créés) | Solde en caisse |
| `src/components/pos/*` (modifiés) | Badge fidélité, bouton « Offrir avec la fidélité », envoi `loyaltyReward` |
| `src/lib/printing/receipt.ts`, `src/app/recu/[id]/page.tsx` (modifiés) | Bloc fidélité + QR sur le reçu |
| `src/components/loyalty/*` (créés) | Grille de tampons, bloc fiche client, réglages, formulaire d'inscription |
| `src/app/fidelite/[token]/page.tsx`, `src/app/fidelite/rejoindre/[salonId]/page.tsx` (créés) | Pages publiques |
| `src/proxy.ts` (modifié) | `/fidelite` public |
| `src/server/queries/analytics.ts`, `src/components/cash/register-summary.tsx` (modifiés) | Coût de la fidélité dans le journal de caisse |
| `tests/unit/loyalty.test.ts`, `tests/integration/loyalty*.test.ts`, `tests/e2e/fidelite.spec.ts` (créés) | Tests |

---

### Task 0: Environnement de test local

Le Mac n'a ni Postgres, ni Docker, ni `node_modules`. Les tests d'intégration exigent une base locale dont l'URL contient `localhost` et `test` (`tests/integration/helpers.ts`).

**Files:**
- Create: `scripts/test-db.ts`
- Modify: `package.json` (script), `.gitignore`

- [ ] **Step 1: Installer les dépendances et Postgres embarqué**

```bash
cd ~/Salon-de-coiffure-Papito-Cut && npm ci && npm install --save-dev embedded-postgres
```
Expected: installation sans erreur ; `node_modules/@embedded-postgres/darwin-arm64` présent.

- [ ] **Step 2: Lire les guides Next.js 16 utiles** (AGENTS.md l'exige)

```bash
ls node_modules/next/dist/docs/ && grep -ril "PageProps\|server actions\|route handlers" node_modules/next/dist/docs | head
```
Lire les guides sur les pages dynamiques (`params` est une Promise), les Server Actions et les Route Handlers avant d'écrire du code. Les fichiers existants `src/app/carte/[token]/page.tsx` et `src/app/api/customers/[id]/cards/route.ts` servent de modèles.

- [ ] **Step 3: Créer `scripts/test-db.ts`**

```ts
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";

/** Postgres local pour les tests d'intégration et e2e : npm run db:test-server (laisser tourner). */
async function main() {
  const dir = "./.pg-test";
  const fresh = !existsSync(dir);
  const pg = new EmbeddedPostgres({ databaseDir: dir, user: "postgres", password: "postgres", port: 5432, persistent: true });
  if (fresh) await pg.initialise();
  await pg.start();
  if (fresh) {
    await pg.createDatabase("salon_test");
    await pg.createDatabase("salon_e2e_test");
  }
  console.log("Postgres prêt sur localhost:5432 (salon_test, salon_e2e_test). Ctrl+C pour arrêter.");
  const stop = async () => {
    await pg.stop();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

void main();
```

- [ ] **Step 4: Script npm, gitignore et `.env`**

Dans `package.json` → `scripts`, ajouter : `"db:test-server": "tsx scripts/test-db.ts",`
Dans `.gitignore`, ajouter une ligne `/.pg-test/`.
Créer `.env` (ignoré par git) :

```
TEST_DATABASE_URL="postgresql://postgres:postgres@localhost:5432/salon_test"
```

- [ ] **Step 5: Vérifier la base de référence**

Dans un terminal séparé : `npm run db:test-server` (le laisser tourner). Puis :

```bash
npm run test
```
Expected: tous les tests existants passent (base de départ verte). Si un test échoue déjà, le noter avant de continuer.

- [ ] **Step 6: Commit**

```bash
git add scripts/test-db.ts package.json package-lock.json .gitignore
git commit -m "Tests : Postgres embarqué pour les tests locaux"
```

---

### Task 1: Règles pures de la fidélité

**Files:**
- Create: `src/lib/domain/loyalty.ts`
- Test: `tests/unit/loyalty.test.ts`

- [ ] **Step 1: Écrire les tests**

```ts
import { describe, expect, it } from "vitest";
import {
  DEFAULT_LOYALTY,
  loyaltyConfig,
  loyaltyProgress,
  phoneKey,
  rewardDiscount,
  saleEarnsStamp,
  type StampLine,
} from "@/lib/domain/loyalty";

const coupe: StampLine = { grantsStamp: true, byCard: false, offered: false, reward: false, netPaid: 3000 };
const soin: StampLine = { grantsStamp: false, byCard: false, offered: false, reward: false, netPaid: 3000 };
const launchedAt = "2026-12-01T00:00:00.000Z";
const at = new Date("2026-12-10T10:00:00.000Z");
const sale = (lines: StampLine[], o: Partial<Parameters<typeof saleEarnsStamp>[0]> = {}) =>
  saleEarnsStamp({ hasCustomer: true, cancelled: false, at, launchedAt, lines, ...o });

describe("loyaltyConfig", () => {
  it("complète les réglages absents avec les valeurs par défaut", () => {
    expect(loyaltyConfig(undefined)).toEqual(DEFAULT_LOYALTY);
    expect(loyaltyConfig({ enabled: true })).toEqual({ ...DEFAULT_LOYALTY, enabled: true });
  });
});

describe("saleEarnsStamp", () => {
  it("une coupe payée donne un tampon", () => expect(sale([coupe])).toBe(true));
  it("une prestation sans tampon ne donne rien", () => expect(sale([soin])).toBe(false));
  it("coupe + soin : un tampon (la règle ne compte pas les lignes)", () => expect(sale([coupe, soin])).toBe(true));
  it("pas de client : pas de tampon", () => expect(sale([coupe], { hasCustomer: false })).toBe(false));
  it("vente annulée : pas de tampon", () => expect(sale([coupe], { cancelled: true })).toBe(false));
  it("programme jamais lancé : pas de tampon", () => expect(sale([coupe], { launchedAt: null })).toBe(false));
  it("vente antérieure au lancement : pas de tampon", () =>
    expect(sale([coupe], { at: new Date("2026-11-30T23:00:00.000Z") })).toBe(false));
  it("séance de forfait : pas de tampon", () => expect(sale([{ ...coupe, byCard: true, netPaid: 0 }])).toBe(false));
  it("geste offert : pas de tampon", () => expect(sale([{ ...coupe, offered: true, netPaid: 0 }])).toBe(false));
  it("visite de récompense : pas de tampon, même avec une autre coupe payée", () =>
    expect(sale([{ ...coupe, reward: true, netPaid: 2000 }, coupe])).toBe(false));
  it("coupe entièrement remboursée : plus de tampon", () => expect(sale([{ ...coupe, netPaid: 0 }])).toBe(false));
  it("coupe partiellement remboursée : le tampon reste", () => expect(sale([{ ...coupe, netPaid: 1 }])).toBe(true));
});

describe("rewardDiscount", () => {
  it("plafonne la remise", () => {
    expect(rewardDiscount(5000, 3000)).toBe(3000);
    expect(rewardDiscount(3000, 3000)).toBe(3000);
    expect(rewardDiscount(2000, 3000)).toBe(2000);
  });
});

describe("loyaltyProgress", () => {
  it("compte les tampons et les coupes offertes", () => {
    expect(loyaltyProgress(0, 10)).toEqual({ balance: 0, rewards: 0, stamps: 0, toNext: 10 });
    expect(loyaltyProgress(7, 10)).toEqual({ balance: 7, rewards: 0, stamps: 7, toNext: 3 });
    expect(loyaltyProgress(10, 10)).toEqual({ balance: 10, rewards: 1, stamps: 0, toNext: 10 });
    expect(loyaltyProgress(23, 10)).toEqual({ balance: 23, rewards: 2, stamps: 3, toNext: 7 });
  });
  it("solde négatif : aucune case remplie, le retard s'ajoute", () => {
    expect(loyaltyProgress(-1, 10)).toEqual({ balance: -1, rewards: 0, stamps: 0, toNext: 11 });
  });
});

describe("phoneKey", () => {
  it("ramène les saisies sénégalaises à 9 chiffres", () => {
    expect(phoneKey("77 123 45 67")).toBe("771234567");
    expect(phoneKey("+221 77 123 45 67")).toBe("771234567");
    expect(phoneKey("00221771234567")).toBe("771234567");
    expect(phoneKey("221771234567")).toBe("771234567");
  });
  it("refuse une saisie trop courte ou vide", () => {
    expect(phoneKey("12")).toBeNull();
    expect(phoneKey("")).toBeNull();
    expect(phoneKey(null)).toBeNull();
  });
});
```

- [ ] **Step 2: Vérifier l'échec**

Run: `npx vitest run tests/unit/loyalty.test.ts`
Expected: FAIL (module `@/lib/domain/loyalty` introuvable).

- [ ] **Step 3: Écrire `src/lib/domain/loyalty.ts`**

```ts
/**
 * Carte de fidélité à tampons : règles pures, sans accès à la base.
 * Une coupe payée = un tampon (un seul par vente) ; `stampsForReward` tampons = une coupe offerte,
 * dont la remise est plafonnée à `rewardCap`.
 */

export type LoyaltyConfig = {
  enabled: boolean;
  stampsForReward: number;
  /** Remise maximale de la coupe offerte (FCFA). */
  rewardCap: number;
  /** Date ISO de la première activation : seules les ventes postérieures comptent. */
  launchedAt: string | null;
};

export const DEFAULT_LOYALTY: LoyaltyConfig = {
  enabled: false,
  stampsForReward: 10,
  rewardCap: 3000,
  launchedAt: null,
};

export function loyaltyConfig(raw: Partial<LoyaltyConfig> | null | undefined): LoyaltyConfig {
  return { ...DEFAULT_LOYALTY, ...(raw ?? {}) };
}

/** Ligne de vente vue par la fidélité. */
export type StampLine = {
  /** Prestation cochée « Donne un tampon » (figée au moment de la vente). */
  grantsStamp: boolean;
  /** Réglée par une séance de forfait prépayé. */
  byCard: boolean;
  /** Geste offert (ligne à 0). */
  offered: boolean;
  /** Ligne portant la coupe offerte par la fidélité. */
  reward: boolean;
  /** Montant encaissé encore acquis (total de la ligne moins les remboursements). */
  netPaid: number;
};

/** La vente donne-t-elle (encore) son tampon ? */
export function saleEarnsStamp(sale: {
  hasCustomer: boolean;
  cancelled: boolean;
  at: Date;
  launchedAt: string | null;
  lines: StampLine[];
}): boolean {
  if (!sale.hasCustomer || sale.cancelled || !sale.launchedAt) return false;
  if (sale.at.getTime() < new Date(sale.launchedAt).getTime()) return false;
  // La visite où la coupe offerte est utilisée ne compte jamais.
  if (sale.lines.some((l) => l.reward)) return false;
  return sale.lines.some((l) => l.grantsStamp && !l.byCard && !l.offered && l.netPaid > 0);
}

/** Remise de la coupe offerte : la prestation, dans la limite du plafond. */
export function rewardDiscount(listPrice: number, cap: number): number {
  return Math.max(0, Math.min(listPrice, cap));
}

export type LoyaltyProgress = {
  balance: number;
  /** Coupes offertes disponibles. */
  rewards: number;
  /** Cases remplies sur la carte en cours. */
  stamps: number;
  /** Tampons manquants avant la prochaine coupe offerte. */
  toNext: number;
};

export function loyaltyProgress(balance: number, stampsForReward: number): LoyaltyProgress {
  const n = Math.max(1, stampsForReward);
  if (balance <= 0) return { balance, rewards: 0, stamps: 0, toNext: n - balance };
  const stamps = balance % n;
  return { balance, rewards: Math.floor(balance / n), stamps, toNext: n - stamps };
}

/** Numéro sénégalais ramené à ses chiffres nationaux, pour reconnaître un client quelle que soit la saisie. */
export function phoneKey(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00221")) digits = digits.slice(5);
  else if (digits.length === 12 && digits.startsWith("221")) digits = digits.slice(3);
  return digits.length >= 7 && digits.length <= 15 ? digits : null;
}
```

- [ ] **Step 4: Vérifier le succès**

Run: `npx vitest run tests/unit/loyalty.test.ts`
Expected: PASS (tous les tests).

- [ ] **Step 5: Commit**

```bash
git add src/lib/domain/loyalty.ts tests/unit/loyalty.test.ts
git commit -m "Fidélité : règles pures (tampon, remise, progression)"
```

---

### Task 2: Schéma et migration

**Files:**
- Modify: `src/server/db/schema.ts`
- Create (généré): `drizzle/0014_fidelite.sql`, `drizzle/meta/0014_snapshot.json`

- [ ] **Step 1: Type des réglages**

En haut de `src/server/db/schema.ts`, ajouter l'import :

```ts
import type { LoyaltyConfig } from "@/lib/domain/loyalty";
```

Dans `export type SalonSettings = { ... }`, ajouter avant la fermeture :

```ts
  /** Carte de fidélité à tampons (absente = programme jamais configuré). */
  loyalty?: LoyaltyConfig;
```

- [ ] **Step 2: Colonnes**

Dans `customers` (après `marketingConsent`) :

```ts
    /** Jeton du lien personnel de la carte de fidélité (page publique). */
    loyaltyToken: text("loyalty_token")
      .notNull()
      .default(sql`replace(gen_random_uuid()::text, '-', '')`),
```

et dans la liste d'index de `customers` :

```ts
    uniqueIndex("customers_loyalty_token_unique").on(t.loyaltyToken),
```

Dans `services` (après `commissionRate`) :

```ts
    /** Une vente payée de cette prestation donne un tampon de fidélité. */
    grantsStamp: boolean("grants_stamp").notNull().default(false),
```

Dans `saleItems` (après `offeredValue`) :

```ts
    /** Prestation à tampon au moment de la vente (figé, comme le prix). */
    grantsStamp: boolean("grants_stamp").notNull().default(false),
    /** Coupe offerte par la fidélité : remise appliquée sur la ligne (hors remises manuelles). */
    loyaltyDiscount: integer("loyalty_discount").notNull().default(0),
```

- [ ] **Step 3: Tables du carnet et des inscriptions**

À la fin de `schema.ts` :

```ts
/* ─────────────────────────────── Fidélité ─────────────────────────────── */

export const loyaltyEntryKind = pgEnum("loyalty_entry_kind", [
  "EARN",
  "EARN_REVERSAL",
  "REDEEM",
  "REDEEM_REVERSAL",
  "ADJUST",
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
    /** Date d'effet : celle de la vente pour un tampon gagné. */
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("loyalty_entries_customer_idx").on(t.salonId, t.customerId),
    index("loyalty_entries_sale_idx").on(t.saleId),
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
  (t) => [index("loyalty_signups_ip_idx").on(t.ipHash, t.createdAt)],
);

export type LoyaltyEntry = typeof loyaltyEntries.$inferSelect;
```

- [ ] **Step 4: Générer la migration**

```bash
npx drizzle-kit generate --name fidelite
```
Expected: `drizzle/0014_fidelite.sql` créé. L'ouvrir et vérifier qu'il ne contient que des `CREATE TYPE`, `CREATE TABLE`, `ALTER TABLE ... ADD COLUMN`, `CREATE INDEX` / `CREATE UNIQUE INDEX` et des clés étrangères — aucun `DROP`. La colonne `loyalty_token` a un défaut volatil : Postgres calcule un jeton distinct pour chaque client existant.

- [ ] **Step 5: Vérifier types et migrations**

```bash
npm run typecheck && npx vitest run tests/integration/cards.test.ts
```
Expected: typecheck OK ; le test d'intégration repart d'une base neuve avec la migration 0014 et passe.

- [ ] **Step 6: Commit**

```bash
git add src/server/db/schema.ts drizzle/
git commit -m "Fidélité : carnet, colonnes et migration"
```

---

### Task 3: Réglages de la fidélité

**Files:**
- Create: `src/lib/validators/loyalty.ts`, `src/server/services/loyalty.ts`, `src/server/queries/loyalty.ts`
- Modify: `src/server/services/settings.ts:105-131`, `src/lib/audit-labels.ts`
- Test: `tests/integration/loyalty.test.ts`

- [ ] **Step 1: Validateurs** — créer `src/lib/validators/loyalty.ts`

```ts
import { z } from "zod";
import { requiredText, uuid } from "./common";

export const loyaltySettingsSchema = z.object({
  enabled: z.boolean(),
  stampsForReward: z.coerce
    .number()
    .int()
    .min(2, { error: "2 tampons minimum" })
    .max(50, { error: "50 tampons maximum" }),
  rewardCap: z.coerce.number().int().min(0).max(1_000_000),
});
export type LoyaltySettingsInput = z.input<typeof loyaltySettingsSchema>;

export const adjustLoyaltySchema = z.object({
  customerId: uuid,
  delta: z
    .number()
    .int()
    .min(-100)
    .max(100)
    .refine((v) => v !== 0, { error: "Indiquez un nombre de tampons" }),
  note: z.string().trim().min(3, { error: "Indiquez le motif" }).max(200),
});

export const joinLoyaltySchema = z.object({
  salonId: uuid,
  firstName: requiredText("Prénom", 60),
  phone: z.string().trim().min(1, { error: "Numéro requis" }).max(30),
  consent: z.boolean().default(false),
  /** Champ piège invisible : rempli uniquement par les robots. */
  website: z.string().max(200).optional(),
});
```

- [ ] **Step 2: Test d'intégration (réglages)** — créer `tests/integration/loyalty.test.ts` avec le squelette commun aux tâches 3 à 7

```ts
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
function sell(items: Item[], pay: number, opts: { customerId?: string | null; saleDate?: string; approvalPin?: string } = {}) {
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
    await inTx(f.ownerCtx, (ctx) => updateLoyaltySettings(ctx, { enabled: true, stampsForReward: 10, rewardCap: 3000 }));
    const [s1] = await db.select({ settings: salons.settings }).from(salons).where(eq(salons.id, f.salon.id));
    expect(s1.settings.loyalty?.enabled).toBe(true);
    const launchedAt = s1.settings.loyalty?.launchedAt;
    expect(launchedAt).toBeTruthy();

    await inTx(f.ownerCtx, (ctx) => updateLoyaltySettings(ctx, { enabled: true, stampsForReward: 10, rewardCap: 3000 }));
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
```

Les imports non encore utilisés (`and`, `shiftYmd`, `toYmd`, `commissions`, `customers`, `loyaltyEntries`, `saleItems`, `saveCardPlan`, `adjustLoyalty`, `cancelSale`, `correctSale`, `refundSale`) servent aux tâches 4 à 7 ; les laisser.

Si `before.openingHours` est `null` dans la fixture, utiliser `DEFAULT_OPENING_HOURS` importé de `@/server/services/settings`.

- [ ] **Step 3: Vérifier l'échec**

Run: `npx vitest run tests/integration/loyalty.test.ts`
Expected: FAIL (modules `@/server/queries/loyalty` et `@/server/services/loyalty` introuvables).

- [ ] **Step 4: Requêtes** — créer `src/server/queries/loyalty.ts` (première version, complétée en tâches 9 à 12)

```ts
import { and, eq, sql } from "drizzle-orm";
import { loyaltyConfig, type LoyaltyConfig } from "@/lib/domain/loyalty";
import { db, type Executor } from "@/server/db";
import { loyaltyEntries, salons } from "@/server/db/schema";

/** Solde de tampons d'un client (somme du carnet). */
export async function loyaltyBalance(x: Executor, salonId: string, customerId: string): Promise<number> {
  const [row] = await x
    .select({ total: sql`coalesce(sum(${loyaltyEntries.delta}), 0)`.mapWith(Number) })
    .from(loyaltyEntries)
    .where(and(eq(loyaltyEntries.salonId, salonId), eq(loyaltyEntries.customerId, customerId)));
  return row?.total ?? 0;
}

export async function getLoyaltySettings(salonId: string, x: Executor = db): Promise<LoyaltyConfig> {
  const [row] = await x.select({ settings: salons.settings }).from(salons).where(eq(salons.id, salonId));
  return loyaltyConfig(row?.settings.loyalty);
}
```

- [ ] **Step 5: Service** — créer `src/server/services/loyalty.ts` (première version)

```ts
import { eq, sql } from "drizzle-orm";
import { loyaltyConfig, type LoyaltyConfig } from "@/lib/domain/loyalty";
import { loyaltySettingsSchema, type LoyaltySettingsInput } from "@/lib/validators/loyalty";
import { getLoyaltySettings } from "@/server/queries/loyalty";
import { salons } from "@/server/db/schema";
import { audit } from "./audit";
import type { ServiceContext } from "./context";

export function getLoyaltyConfig(ctx: ServiceContext): Promise<LoyaltyConfig> {
  return getLoyaltySettings(ctx.salonId, ctx.db);
}

/** Réglages (propriétaire). La date de lancement est fixée à la première activation et ne bouge plus. */
export async function updateLoyaltySettings(ctx: ServiceContext, raw: LoyaltySettingsInput) {
  const input = loyaltySettingsSchema.parse(raw);
  const current = await getLoyaltyConfig(ctx);
  const loyalty: LoyaltyConfig = loyaltyConfig({
    ...input,
    launchedAt: current.launchedAt ?? (input.enabled ? new Date().toISOString() : null),
  });
  await ctx.db
    .update(salons)
    .set({ settings: sql`${salons.settings} || ${JSON.stringify({ loyalty })}::jsonb` })
    .where(eq(salons.id, ctx.salonId));
  await audit(ctx, "loyalty.settings", "salon", ctx.salonId, {
    enabled: loyalty.enabled,
    stampsForReward: loyalty.stampsForReward,
    rewardCap: loyalty.rewardCap,
  });
  return loyalty;
}
```

- [ ] **Step 6: Ne plus écraser les réglages** — dans `src/server/services/settings.ts`, `updateSalonSettings`, remplacer le bloc `settings: { ... },` par une fusion JSON :

```ts
      // Fusion : les réglages gérés ailleurs (fidélité) sont conservés.
      settings: sql`${salons.settings} || ${JSON.stringify({
        receiptFooter: input.receiptFooter,
        receiptWidth: input.receiptWidth,
        homeTravelFee: input.homeTravelFee,
        varianceNoteRequiredFor: input.varianceNoteRequiredFor,
      })}::jsonb`,
```
Ajouter `sql` à l'import `drizzle-orm` du fichier s'il n'y est pas.

- [ ] **Step 7: Libellés d'audit** — dans `src/lib/audit-labels.ts`, ajouter dans l'objet des libellés :

```ts
  "loyalty.settings": "Réglages de la carte fidélité",
  "loyalty.adjust": "Ajustement de tampons",
  "loyalty.link": "Nouveau lien de carte fidélité",
  "sale.loyalty_reward": "Coupe offerte (fidélité)",
```

- [ ] **Step 8: Vérifier le succès**

Run: `npx vitest run tests/integration/loyalty.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add src/lib/validators/loyalty.ts src/server/queries/loyalty.ts src/server/services/loyalty.ts src/server/services/settings.ts src/lib/audit-labels.ts tests/integration/loyalty.test.ts
git commit -m "Fidélité : réglages (lancement figé, fusion des paramètres du salon)"
```

---

### Task 4: Case « Donne un tampon » sur les prestations

**Files:**
- Modify: `src/lib/validators/services.ts`, `src/server/services/catalog.ts:125-160`, `src/components/services/service-form.tsx`, `src/components/services/service-admin.tsx:43-66`, `src/server/queries/records.ts:40-46`, `src/components/pos/cart-model.ts`

- [ ] **Step 1: Validateur** — dans `serviceSchema` (`src/lib/validators/services.ts`), après `isActive` :

```ts
  /** Une vente payée de cette prestation donne un tampon de fidélité. */
  grantsStamp: z.boolean().default(false),
```

- [ ] **Step 2: Enregistrement** — dans `saveService` (`src/server/services/catalog.ts`), ajouter à `values` :

```ts
    grantsStamp: input.grantsStamp,
```

- [ ] **Step 3: Formulaire** — dans `src/components/services/service-form.tsx` :
  - dans `defaultValues` du `useForm`, ajouter `grantsStamp: false,` avant `...defaultValues` ;
  - sous `const isActiveValue = ...`, ajouter `const grantsStampValue = useWatch({ control: form.control, name: "grantsStamp" });` ;
  - juste avant le `<label>` « Visible en caisse », ajouter :

```tsx
      <label className="border-border flex items-center justify-between gap-4 rounded-[10px] border p-4">
        <span>
          <span className="block text-sm font-semibold">Donne un tampon de fidélité</span>
          <span className="text-muted-foreground block text-sm">
            Chaque vente payée de cette prestation ajoute un tampon sur la carte du client.
          </span>
        </span>
        <Switch
          checked={!!grantsStampValue}
          onCheckedChange={(v) => form.setValue("grantsStamp", v)}
          data-testid="service-grants-stamp"
        />
      </label>
```

- [ ] **Step 4: Écran d'administration** — dans `src/components/services/service-admin.tsx`, ajouter `grantsStamp: boolean;` au type `AdminService` et `grantsStamp: s.grantsStamp,` dans `toInput`. `listServicesAdmin` fait `select()` de toute la table : la colonne est déjà renvoyée.

- [ ] **Step 5: Catalogue de caisse** — dans `src/server/queries/records.ts` (select des prestations de la caisse, vers la ligne 40), ajouter `grantsStamp: services.grantsStamp,`. Dans `src/components/pos/cart-model.ts`, ajouter à `PosService` :

```ts
  /** Donne un tampon de fidélité (et ouvre droit à la coupe offerte). */
  grantsStamp: boolean;
```

et faire suivre le drapeau dans `CartLine` / `serviceLine` :

```ts
// dans CartLine
  /** Prestation à tampon : la coupe offerte de la fidélité peut s'y appliquer. */
  grantsStamp?: boolean;
  /** Coupe offerte par la fidélité (remise plafonnée, recalculée par le serveur). */
  loyaltyReward?: boolean;
```

```ts
export function serviceLine(
  service: Pick<PosService, "id" | "name" | "price"> & { grantsStamp?: boolean },
  employeeId: string | null,
  key = newKey(),
): CartLine {
  return {
    key,
    kind: "SERVICE",
    serviceId: service.id,
    cardPlanId: null,
    customerCardId: null,
    grantsStamp: service.grantsStamp ?? false,
    name: service.name,
    listPrice: service.price,
    unitPrice: service.price,
    quantity: 1,
    employeeId,
  };
}
```

- [ ] **Step 6: Vérifier**

Run: `npm run typecheck && npm run lint && npx vitest run tests/unit`
Expected: OK. Corriger les endroits que le typecheck signale (objets `PosService` construits à la main, par ex. pré-remplissage depuis un rendez-vous : y ajouter `grantsStamp`).

- [ ] **Step 7: Commit**

```bash
git add -A src/lib/validators/services.ts src/server/services/catalog.ts src/components/services src/server/queries/records.ts src/components/pos/cart-model.ts
git commit -m "Prestations : case « Donne un tampon de fidélité »"
```

---

### Task 5: Le carnet et le tampon gagné à l'encaissement

**Files:**
- Modify: `src/server/services/loyalty.ts`, `src/server/services/sales.ts`
- Test: `tests/integration/loyalty.test.ts`

- [ ] **Step 1: Tests** — ajouter à `tests/integration/loyalty.test.ts` :

```ts
describe("tampons gagnés", () => {
  it("une coupe payée donne un tampon", async () => {
    const before = await balance();
    await sell([{ serviceId: coupe.id, quantity: 1 }], 3000);
    expect(await balance()).toBe(before + 1);
  });

  it("un seul tampon par vente, même avec deux coupes", async () => {
    const before = await balance();
    await sell([{ serviceId: coupe.id, quantity: 2 }, { serviceId: degrade.id, quantity: 1 }], 11000);
    expect(await balance()).toBe(before + 1);
  });

  it("une prestation sans tampon ne donne rien", async () => {
    const before = await balance();
    await sell([{ serviceId: f.services.brushing.id, quantity: 1 }], 5000);
    expect(await balance()).toBe(before);
  });

  it("une vente sans client ne donne rien", async () => {
    const res = await sell([{ serviceId: coupe.id, quantity: 1 }], 3000, { customerId: null });
    const entries = await db.select().from(loyaltyEntries).where(eq(loyaltyEntries.saleId, res.id));
    expect(entries).toHaveLength(0);
  });

  it("le geste offert ne donne pas de tampon", async () => {
    const before = await balance();
    await sell([{ serviceId: coupe.id, quantity: 1, offered: true }], 0, { approvalPin: "2468" });
    expect(await balance()).toBe(before);
  });

  it("la séance de forfait ne donne pas de tampon", async () => {
    const plan = await inTx(f.ownerCtx, (ctx) =>
      saveCardPlan(ctx, { name: "3 coupes", price: 8000, sessions: 3, validityDays: null, serviceIds: [coupe.id], isActive: true }),
    );
    const before = await balance();
    await sell([{ cardPlanId: plan.id, quantity: 1, employeeId: null }], 8000);
    const [card] = await db.query.customerCards.findMany({ where: (c, { eq: e }) => e(c.planId, plan.id) });
    await sell([{ serviceId: coupe.id, quantity: 1, customerCardId: card.id }], 0);
    expect(await balance()).toBe(before);
  });

  it("une vente antérieure au lancement ne compte pas", async () => {
    const before = await balance();
    const yesterday = shiftYmd(toYmd(new Date(), tz), -1);
    await sell([{ serviceId: coupe.id, quantity: 1 }], 3000, { saleDate: yesterday });
    expect(await balance()).toBe(before);
  });
});
```

Si `db.query.customerCards` n'est pas disponible (schéma non enregistré pour l'API relationnelle), remplacer par `getUsableCards(f.salon.id, f.customer.id)` importé de `@/server/queries/cards` et prendre la carte dont `planId === plan.id`.

- [ ] **Step 2: Vérifier l'échec**

Run: `npx vitest run tests/integration/loyalty.test.ts`
Expected: FAIL (« une coupe payée donne un tampon » : solde inchangé).

- [ ] **Step 3: `syncSaleStamp` et helpers** — compléter `src/server/services/loyalty.ts`

Imports à ajouter :

```ts
import { and, eq, inArray, sql } from "drizzle-orm";
import { saleEarnsStamp } from "@/lib/domain/loyalty";
import { loyaltyEntries, saleItems, sales, salons } from "@/server/db/schema";
import { DomainError, type ServiceContext } from "./context";
```
(fusionner avec les imports existants, sans doublon.)

Code :

```ts
type EntryKind = (typeof loyaltyEntries.$inferInsert)["kind"];

async function addEntry(
  ctx: ServiceContext,
  v: { customerId: string; delta: number; kind: EntryKind; occurredAt: Date; saleId?: string | null; note?: string | null },
) {
  await ctx.db.insert(loyaltyEntries).values({
    salonId: ctx.salonId,
    customerId: v.customerId,
    delta: v.delta,
    kind: v.kind,
    saleId: v.saleId ?? null,
    note: v.note ?? null,
    createdById: ctx.userId,
    occurredAt: v.occurredAt,
  });
}

/**
 * Remet le tampon d'une vente en accord avec son état actuel (idempotent).
 * Appelée après chaque création, annulation, remboursement ou correction :
 * - vente éligible et tampon absent → +1 (si le programme est actif) ;
 * - tampon tenu par un client qui ne devrait plus l'avoir → contrepassation.
 */
export async function syncSaleStamp(ctx: ServiceContext, saleId: string) {
  const [sale] = await ctx.db
    .select()
    .from(sales)
    .where(and(eq(sales.id, saleId), eq(sales.salonId, ctx.salonId)));
  if (!sale) return;
  const config = await getLoyaltyConfig(ctx);
  const items = await ctx.db.select().from(saleItems).where(eq(saleItems.saleId, saleId));
  const eligible = saleEarnsStamp({
    hasCustomer: !!sale.customerId,
    cancelled: sale.status === "CANCELLED",
    at: sale.createdAt,
    launchedAt: config.launchedAt,
    lines: items.map((i) => ({
      grantsStamp: i.grantsStamp,
      byCard: !!i.customerCardId,
      offered: i.offeredValue > 0,
      reward: i.loyaltyDiscount > 0,
      netPaid: i.lineTotal - i.refundedAmount,
    })),
  });
  const target = eligible ? sale.customerId : null;
  const held = await ctx.db
    .select({
      customerId: loyaltyEntries.customerId,
      net: sql`coalesce(sum(${loyaltyEntries.delta}), 0)`.mapWith(Number),
    })
    .from(loyaltyEntries)
    .where(and(eq(loyaltyEntries.saleId, saleId), inArray(loyaltyEntries.kind, ["EARN", "EARN_REVERSAL"])))
    .groupBy(loyaltyEntries.customerId);

  const now = new Date();
  for (const h of held) {
    if (h.net > 0 && h.customerId !== target) {
      await addEntry(ctx, { customerId: h.customerId, delta: -h.net, kind: "EARN_REVERSAL", saleId, occurredAt: now });
    }
  }
  const alreadyHeld = held.some((h) => h.customerId === target && h.net > 0);
  if (target && !alreadyHeld && config.enabled) {
    await addEntry(ctx, { customerId: target, delta: 1, kind: "EARN", saleId, occurredAt: sale.createdAt });
  }
}
```

- [ ] **Step 4: Brancher dans `createSale`** (`src/server/services/sales.ts`)
  - import : `import { syncSaleStamp } from "./loyalty";`
  - dans le select des prestations (vers la ligne 84), ajouter `grantsStamp: services.grantsStamp,` ;
  - dans `itemValues`, branche prestation (le `return { ...common, serviceId: ... }` final), ajouter `grantsStamp: l.service!.grantsStamp,` ;
  - juste après le bloc `if (input.customerId) { ... lastVisitAt ... }`, ajouter :

```ts
  await syncSaleStamp(ctx, sale.id);
```

- [ ] **Step 5: Vérifier le succès**

Run: `npx vitest run tests/integration/loyalty.test.ts tests/integration/cards.test.ts tests/integration/offline.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/server/services/loyalty.ts src/server/services/sales.ts tests/integration/loyalty.test.ts
git commit -m "Fidélité : tampon gagné à l'encaissement"
```

---

### Task 6: La coupe offerte en caisse (serveur)

**Files:**
- Modify: `src/lib/validators/sales.ts`, `src/server/services/sales.ts`, `src/server/services/loyalty.ts`
- Test: `tests/integration/loyalty.test.ts`

- [ ] **Step 1: Tests** — ajouter :

```ts
describe("coupe offerte", () => {
  async function setBalance(target: number) {
    const now = await balance();
    if (now !== target) {
      await inTx(f.ownerCtx, (ctx) =>
        adjustLoyalty(ctx, { customerId: f.customer.id, delta: target - now, note: "Préparation du test" }),
      );
    }
  }

  it("refuse sans coupe offerte disponible", async () => {
    await setBalance(9);
    await expect(sell([{ serviceId: coupe.id, quantity: 1, loyaltyReward: true }], 0)).rejects.toThrow(/coupe offerte/);
  });

  it("coupe à 5 000 : le client paie 2 000, commission sur 5 000, pas de tampon", async () => {
    await setBalance(10);
    const res = await sell([{ serviceId: degrade.id, quantity: 1, loyaltyReward: true }], 2000);
    expect(res.total).toBe(2000);
    const [item] = await db.select().from(saleItems).where(eq(saleItems.saleId, res.id));
    expect(item.loyaltyDiscount).toBe(3000);
    expect(item.lineTotal).toBe(2000);
    expect(item.commissionBase).toBe(5000);
    expect(item.commissionAmount).toBe(1000); // 20 % d'Awa
    const [com] = await db.select().from(commissions).where(eq(commissions.saleItemId, item.id));
    expect(com.amount).toBe(1000);
    expect(await balance()).toBe(0); // −10, et la visite récompense ne donne rien
  });

  it("coupe à 3 000 : entièrement offerte, sans paiement", async () => {
    await setBalance(10);
    const res = await sell([{ serviceId: coupe.id, quantity: 1, loyaltyReward: true }], 0);
    expect(res.total).toBe(0);
    expect(await balance()).toBe(0);
  });

  it("refuse sur une prestation sans tampon", async () => {
    await setBalance(10);
    await expect(
      sell([{ serviceId: f.services.brushing.id, quantity: 1, loyaltyReward: true }], 2000),
    ).rejects.toThrow(/coupe offerte/);
  });

  it("une seule coupe offerte par vente", async () => {
    await setBalance(20);
    await expect(
      sell(
        [
          { serviceId: coupe.id, quantity: 1, loyaltyReward: true },
          { serviceId: degrade.id, quantity: 1, loyaltyReward: true },
        ],
        2000,
      ),
    ).rejects.toThrow(/Une seule coupe offerte/);
  });
});
```

- [ ] **Step 2: Vérifier l'échec**

Run: `npx vitest run tests/integration/loyalty.test.ts`
Expected: FAIL (`adjustLoyalty` n'existe pas ; `loyaltyReward` est ignoré par le schéma).

- [ ] **Step 3: Validateur** — dans `createSaleSchema` (`src/lib/validators/sales.ts`), ajouter au `z.object` des lignes, après `offered` :

```ts
          /** Coupe offerte par la carte de fidélité : remise plafonnée, calculée par le serveur. */
          loyaltyReward: z.boolean().optional(),
```

et une refinement de ligne à la suite des autres :

```ts
        .refine(
          (i) =>
            !i.loyaltyReward ||
            (!!i.serviceId &&
              !i.customerCardId &&
              !i.newCardPlanId &&
              !i.offered &&
              i.unitPrice === undefined &&
              i.quantity === 1),
          { error: "La coupe offerte s'applique à une seule prestation payante" },
        ),
```

- [ ] **Step 4: Service** — ajouter à `src/server/services/loyalty.ts` :

```ts
import { customers } from "@/server/db/schema"; // fusionner avec l'import existant
import { adjustLoyaltySchema } from "@/lib/validators/loyalty"; // fusionner
import { loyaltyBalance } from "@/server/queries/loyalty"; // fusionner
import type { z } from "zod";

/** Utilise une coupe offerte. Le client est verrouillé : deux caisses ne peuvent pas dépenser les mêmes tampons. */
export async function redeemReward(
  ctx: ServiceContext,
  v: { customerId: string; saleId: string; at: Date; stampsForReward: number },
) {
  await ctx.db.select({ id: customers.id }).from(customers).where(eq(customers.id, v.customerId)).for("update");
  const balance = await loyaltyBalance(ctx.db, ctx.salonId, v.customerId);
  if (balance < v.stampsForReward) throw new DomainError("Ce client n'a pas encore de coupe offerte.");
  await addEntry(ctx, {
    customerId: v.customerId,
    delta: -v.stampsForReward,
    kind: "REDEEM",
    saleId: v.saleId,
    occurredAt: v.at,
  });
}

/** Annulation d'une vente qui portait la coupe offerte : la récompense est rendue (une seule fois). */
export async function reverseSaleReward(ctx: ServiceContext, saleId: string) {
  const rows = await ctx.db
    .select()
    .from(loyaltyEntries)
    .where(and(eq(loyaltyEntries.saleId, saleId), inArray(loyaltyEntries.kind, ["REDEEM", "REDEEM_REVERSAL"])));
  const redeem = rows.find((r) => r.kind === "REDEEM");
  if (!redeem || rows.some((r) => r.kind === "REDEEM_REVERSAL")) return;
  await addEntry(ctx, {
    customerId: redeem.customerId,
    delta: -redeem.delta,
    kind: "REDEEM_REVERSAL",
    saleId,
    occurredAt: new Date(),
  });
}

/** La vente a-t-elle utilisé une coupe offerte ? */
export async function saleHasReward(ctx: ServiceContext, saleId: string): Promise<boolean> {
  const [row] = await ctx.db
    .select({ id: loyaltyEntries.id })
    .from(loyaltyEntries)
    .where(and(eq(loyaltyEntries.saleId, saleId), eq(loyaltyEntries.kind, "REDEEM")))
    .limit(1);
  return !!row;
}

/** Ajustement manuel (propriétaire ou gérant), motif obligatoire, tracé dans le journal. */
export async function adjustLoyalty(ctx: ServiceContext, raw: z.input<typeof adjustLoyaltySchema>) {
  const input = adjustLoyaltySchema.parse(raw);
  const [c] = await ctx.db
    .select({ id: customers.id, firstName: customers.firstName })
    .from(customers)
    .where(and(eq(customers.id, input.customerId), eq(customers.salonId, ctx.salonId)));
  if (!c) throw new DomainError("Client introuvable.");
  await addEntry(ctx, {
    customerId: c.id,
    delta: input.delta,
    kind: "ADJUST",
    note: input.note,
    occurredAt: new Date(),
  });
  await audit(ctx, "loyalty.adjust", "customer", c.id, { customer: c.firstName, delta: input.delta, note: input.note });
}
```

- [ ] **Step 5: `createSale`** (`src/server/services/sales.ts`)
  - imports : `import { rewardDiscount } from "@/lib/domain/loyalty";` et compléter `import { getLoyaltyConfig, redeemReward, syncSaleStamp } from "./loyalty";`
  - juste après le bloc `let customerName ... if (input.customerId) { ... }`, ajouter :

```ts
  const loyalty = await getLoyaltyConfig(ctx);
  const rewardCount = input.items.filter((i) => i.loyaltyReward).length;
  if (rewardCount > 1) throw new DomainError("Une seule coupe offerte par vente.");
  if (rewardCount && !input.customerId) throw new DomainError("Choisissez le client pour utiliser sa coupe offerte.");
  if (rewardCount && !loyalty.enabled) throw new DomainError("La carte de fidélité est désactivée.");
```

  - dans `const lines = input.items.map((item) => { ... })`, remplacer la fin (à partir de `const offered = ...`) par :

```ts
    // Coupe offerte par la fidélité : remise plafonnée, sur une prestation à tampon uniquement.
    const reward = !!item.loyaltyReward && !!service && !card && !newPlan;
    if (reward && !service!.grantsStamp) {
      throw new DomainError(`« ${service!.name} » ne donne pas droit à la coupe offerte.`);
    }
    const loyaltyDiscount = reward ? rewardDiscount(listPrice, loyalty.rewardCap) : 0;
    // Offert : ligne à 0, la valeur habituelle est gardée. Validé plus bas par un responsable.
    const offered = !!item.offered && !reward && !plan && !card && !newPlan && listPrice > 0;
    // Prix modifié en caisse : prestation ou produit seulement, validé plus bas par un responsable.
    const override =
      !offered && !reward && item.unitPrice !== undefined && !plan && !card && !newPlan && item.unitPrice !== listPrice
        ? item.unitPrice
        : null;
    const unitPrice = offered ? 0 : reward ? listPrice - loyaltyDiscount : (override ?? listPrice);
    return { ...item, service, plan, card, newPlan, product, listPrice, override, offered, reward, loyaltyDiscount, unitPrice };
```

  - dans `itemValues`, branche prestation : remplacer le calcul de `base` par

```ts
    // Commission sur la valeur habituelle d'une prestation offerte ou de la coupe offerte par la fidélité.
    const base = l.card
      ? sessionValue(l.card.pricePaid, l.card.totalSessions) * l.quantity
      : l.newPlan
        ? newPlanSessionValue.get(l.newPlan.id)! * l.quantity
        : l.offered || l.reward
          ? l.listPrice * l.quantity
          : t.lineTotal;
```

    et ajouter `loyaltyDiscount: l.loyaltyDiscount,` à l'objet retourné (à côté de `grantsStamp`).

  - remplacer `await syncSaleStamp(ctx, sale.id);` (ajouté en tâche 5) par :

```ts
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
```

- [ ] **Step 6: Vérifier le succès**

Run: `npx vitest run tests/integration && npm run typecheck`
Expected: PASS (tous les tests d'intégration, y compris les anciens).

- [ ] **Step 7: Commit**

```bash
git add src/lib/validators/sales.ts src/server/services/sales.ts src/server/services/loyalty.ts tests/integration/loyalty.test.ts
git commit -m "Fidélité : coupe offerte plafonnée en caisse, commission sur le prix normal"
```

---

### Task 7: Annulation, remboursement, correction

**Files:**
- Modify: `src/server/services/sales.ts` (`cancelSale`, `refundSale`, `correctSale`)
- Test: `tests/integration/loyalty.test.ts`

- [ ] **Step 1: Tests** — ajouter :

```ts
describe("corrections de ventes", () => {
  it("annuler retire le tampon", async () => {
    const before = await balance();
    const res = await sell([{ serviceId: coupe.id, quantity: 1 }], 3000);
    expect(await balance()).toBe(before + 1);
    await inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId: res.id, reason: "Erreur de saisie" }));
    expect(await balance()).toBe(before);
  });

  it("annuler la vente de la coupe offerte rend la récompense", async () => {
    const now = await balance();
    await inTx(f.ownerCtx, (ctx) =>
      adjustLoyalty(ctx, { customerId: f.customer.id, delta: 10 - now, note: "Préparation du test" }),
    );
    const res = await sell([{ serviceId: degrade.id, quantity: 1, loyaltyReward: true }], 2000);
    expect(await balance()).toBe(0);
    await inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId: res.id, reason: "Client parti" }));
    expect(await balance()).toBe(10);
    // Une seconde contrepassation est impossible : la vente est déjà annulée.
    await expect(inTx(f.ownerCtx, (ctx) => cancelSale(ctx, { saleId: res.id, reason: "Encore" }))).rejects.toThrow();
    expect(await balance()).toBe(10);
  });

  it("remboursement partiel : le tampon reste ; total : il part", async () => {
    const before = await balance();
    const res = await sell([{ serviceId: coupe.id, quantity: 1 }, { serviceId: f.services.brushing.id, quantity: 1 }], 8000);
    expect(await balance()).toBe(before + 1);
    await inTx(f.ownerCtx, (ctx) => refundSale(ctx, { saleId: res.id, amount: 5000, method: "CASH", reason: "Geste" }));
    expect(await balance()).toBe(before + 1);
    await inTx(f.ownerCtx, (ctx) => refundSale(ctx, { saleId: res.id, amount: 3000, method: "CASH", reason: "Solde" }));
    expect(await balance()).toBe(before);
  });

  it("changer le client d'une vente déplace le tampon", async () => {
    const [other] = await db
      .insert(customers)
      .values({ salonId: f.salon.id, firstName: "Mehdi", phone: "70 000 00 01" })
      .returning();
    const before = await balance();
    const res = await sell([{ serviceId: coupe.id, quantity: 1 }], 3000);
    await inTx(f.ownerCtx, (ctx) => correctSale(ctx, { saleId: res.id, customerId: other.id, reason: "Mauvais client" }));
    expect(await balance()).toBe(before);
    expect(await balance(other.id)).toBe(1);
  });

  it("le client d'une vente avec coupe offerte ne peut pas être changé", async () => {
    const now = await balance();
    await inTx(f.ownerCtx, (ctx) =>
      adjustLoyalty(ctx, { customerId: f.customer.id, delta: 10 - now, note: "Préparation du test" }),
    );
    const res = await sell([{ serviceId: coupe.id, quantity: 1, loyaltyReward: true }], 0);
    const [other] = await db.select().from(customers).where(and(eq(customers.salonId, f.salon.id), eq(customers.firstName, "Mehdi")));
    await expect(
      inTx(f.ownerCtx, (ctx) => correctSale(ctx, { saleId: res.id, customerId: other.id, reason: "Test" })),
    ).rejects.toThrow(/coupe offerte/);
  });
});
```

Si `refundSaleSchema` ou `correctSaleSchema` exigent d'autres champs (ex. `approvalPin`), les ajouter à `null`.

- [ ] **Step 2: Vérifier l'échec**

Run: `npx vitest run tests/integration/loyalty.test.ts`
Expected: FAIL sur les quatre premiers cas.

- [ ] **Step 3: Brancher** (`src/server/services/sales.ts`)
  - import : compléter `import { getLoyaltyConfig, redeemReward, reverseSaleReward, saleHasReward, syncSaleStamp } from "./loyalty";`
  - `cancelSale` : après `await reverseCardEffects(ctx, sale.id);`, ajouter

```ts
  await reverseSaleReward(ctx, sale.id);
  await syncSaleStamp(ctx, sale.id);
```

  - `refundSale` : après le `await ctx.db.update(sales).set({ refundedAmount: refunded, ... })`, ajouter

```ts
  await syncSaleStamp(ctx, sale.id);
```

  - `correctSale` : au début du bloc `if (input.customerId !== undefined && input.customerId !== sale.customerId) {`, juste après la vérification `withCard`, ajouter

```ts
    if (await saleHasReward(ctx, sale.id)) {
      throw new DomainError("Cette vente a utilisé une coupe offerte : le client ne peut pas être modifié.");
    }
```

    et à la fin du même bloc (après `changes.push({ field: "customer", ... })`) :

```ts
    await syncSaleStamp(ctx, sale.id);
```

  - `correctSale`, partie coiffeur : la coupe offerte garde sa base de commission. Remplacer

```ts
      const net = item.customerCardId ? item.commissionBase : item.lineTotal - item.refundedAmount;
```
    par
```ts
      const fixedBase = !!item.customerCardId || item.loyaltyDiscount > 0;
      // Coupe offerte : valeur habituelle moins le remboursé, pour ne pas rendre la commission reprise.
      const net = item.customerCardId
        ? item.commissionBase
        : item.loyaltyDiscount > 0
          ? Math.max(0, item.commissionBase - item.refundedAmount)
          : item.lineTotal - item.refundedAmount;
```
    et dans le `.set({ ... commissionAmount: computeCommission(item.customerCardId ? item.commissionBase : item.lineTotal, rate) })`, remplacer `item.customerCardId ?` par `fixedBase ?`.

- [ ] **Step 4: Vérifier le succès**

Run: `npx vitest run tests/integration && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/services/sales.ts tests/integration/loyalty.test.ts
git commit -m "Fidélité : annulation, remboursement et correction tiennent le carnet à jour"
```

---

### Task 8: Permission, lien personnel et actions

**Files:**
- Modify: `src/lib/domain/permissions.ts`, `src/server/services/loyalty.ts`, `src/server/app-url.ts`
- Create: `src/server/actions/loyalty.ts`
- Test: `tests/unit/permissions.test.ts`, `tests/integration/loyalty.test.ts`

- [ ] **Step 1: Tests**

Dans `tests/unit/permissions.test.ts`, ajouter :

```ts
it("seuls le propriétaire et le gérant ajustent les tampons", () => {
  expect(can("OWNER", "loyalty.adjust")).toBe(true);
  expect(can("MANAGER", "loyalty.adjust")).toBe(true);
  expect(can("CASHIER", "loyalty.adjust")).toBe(false);
  expect(can("STYLIST", "loyalty.adjust")).toBe(false);
});
```
(importer `can` depuis `@/lib/domain/permissions` si le fichier ne l'importe pas déjà.)

Dans `tests/integration/loyalty.test.ts` (ajouter `regenerateLoyaltyToken` à l'import de `@/server/services/loyalty`) :

```ts
describe("lien personnel", () => {
  it("chaque client a un jeton ; le régénérer invalide l'ancien", async () => {
    const [before] = await db.select().from(customers).where(eq(customers.id, f.customer.id));
    expect(before.loyaltyToken).toMatch(/^[0-9a-f]{32}$/);
    const token = await inTx(f.ownerCtx, (ctx) => regenerateLoyaltyToken(ctx, f.customer.id));
    expect(token).toMatch(/^[0-9a-f]{32}$/);
    expect(token).not.toBe(before.loyaltyToken);
  });
});
```

- [ ] **Step 2: Vérifier l'échec**

Run: `npx vitest run tests/unit/permissions.test.ts tests/integration/loyalty.test.ts`
Expected: FAIL.

- [ ] **Step 3: Permission** — dans `PERMISSIONS` (`src/lib/domain/permissions.ts`), ajouter `"loyalty.adjust",` après `"customers.manage",`. Le gérant l'obtient via `ALL` ; ne pas l'ajouter à `CASHIER` ni `STYLIST`.

- [ ] **Step 4: Service** — ajouter à `src/server/services/loyalty.ts` :

```ts
/** Nouveau lien de carte : l'ancien cesse de fonctionner. */
export async function regenerateLoyaltyToken(ctx: ServiceContext, customerId: string): Promise<string> {
  const [row] = await ctx.db
    .update(customers)
    .set({ loyaltyToken: sql`replace(gen_random_uuid()::text, '-', '')` })
    .where(and(eq(customers.id, customerId), eq(customers.salonId, ctx.salonId)))
    .returning({ token: customers.loyaltyToken, firstName: customers.firstName });
  if (!row) throw new DomainError("Client introuvable.");
  await audit(ctx, "loyalty.link", "customer", customerId, { customer: row.firstName });
  return row.token;
}
```

- [ ] **Step 5: URL** — dans `src/server/app-url.ts`, ajouter :

```ts
/** Lien personnel de la carte de fidélité d'un client. */
export function loyaltyUrl(base: string, token: string): string {
  return `${base}/fidelite/${token}`;
}

/** Lien du QR du comptoir (inscription à la carte de fidélité). */
export function loyaltyJoinUrl(base: string, salonId: string): string {
  return `${base}/fidelite/rejoindre/${salonId}`;
}
```

- [ ] **Step 6: Actions** — créer `src/server/actions/loyalty.ts`

```ts
"use server";
import type { z } from "zod";
import type { adjustLoyaltySchema, LoyaltySettingsInput } from "@/lib/validators/loyalty";
import { adjustLoyalty, regenerateLoyaltyToken, updateLoyaltySettings } from "@/server/services/loyalty";
import { runAction } from "./run";

export async function adjustLoyaltyAction(input: z.input<typeof adjustLoyaltySchema>) {
  return runAction("loyalty.adjust", (ctx) => adjustLoyalty(ctx, input));
}

export async function regenerateLoyaltyLinkAction(customerId: string) {
  return runAction("loyalty.adjust", (ctx) => regenerateLoyaltyToken(ctx, customerId));
}

export async function saveLoyaltySettingsAction(input: LoyaltySettingsInput) {
  return runAction("settings.salon", (ctx) => updateLoyaltySettings(ctx, input));
}
```

- [ ] **Step 7: Vérifier le succès**

Run: `npx vitest run tests/unit/permissions.test.ts tests/integration/loyalty.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add src/lib/domain/permissions.ts src/server/services/loyalty.ts src/server/app-url.ts src/server/actions/loyalty.ts tests
git commit -m "Fidélité : permission d'ajustement, lien régénérable, actions serveur"
```

---

### Task 9: En caisse — badge et bouton « Offrir avec la fidélité »

**Files:**
- Create: `src/app/api/customers/[id]/loyalty/route.ts`, `src/hooks/use-customer-loyalty.ts`
- Modify: `src/server/queries/loyalty.ts`, `src/components/pos/cart-model.ts`, `src/components/pos/use-cart.ts`, `src/components/pos/cart-panel.tsx`, `src/components/pos/payment-dialog.tsx:141-165`
- Test: `tests/unit/customer-cards-pos.test.ts` (ou nouveau `tests/unit/loyalty-pos.test.ts`)

- [ ] **Step 1: Requête** — ajouter à `src/server/queries/loyalty.ts` :

```ts
import { loyaltyProgress } from "@/lib/domain/loyalty"; // fusionner

/** Ce que la caisse doit savoir du client sélectionné. */
export async function getPosLoyalty(salonId: string, customerId: string) {
  const config = await getLoyaltySettings(salonId);
  const progress = loyaltyProgress(await loyaltyBalance(db, salonId, customerId), config.stampsForReward);
  return {
    enabled: config.enabled,
    stampsForReward: config.stampsForReward,
    rewardCap: config.rewardCap,
    ...progress,
  };
}
```

- [ ] **Step 2: Route** — créer `src/app/api/customers/[id]/loyalty/route.ts` (calquée sur `.../cards/route.ts`)

```ts
import { NextResponse, type NextRequest } from "next/server";
import { AuthError, requireAuth } from "@/server/auth/guard";
import { getPosLoyalty } from "@/server/queries/loyalty";

/** Solde de fidélité du client sélectionné en caisse. */
export async function GET(_request: NextRequest, { params }: RouteContext<"/api/customers/[id]/loyalty">) {
  try {
    const auth = await requireAuth("pos.use");
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: "Identifiant invalide" }, { status: 400 });
    const loyalty = await getPosLoyalty(auth.salon.id, id);
    return NextResponse.json({ loyalty }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.code === "UNAUTHENTICATED" ? 401 : 403 });
    }
    console.error(err);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
```

- [ ] **Step 3: Hook** — créer `src/hooks/use-customer-loyalty.ts`

```ts
"use client";
import { useQuery } from "@tanstack/react-query";

export type PosLoyaltyDto = {
  enabled: boolean;
  stampsForReward: number;
  rewardCap: number;
  balance: number;
  rewards: number;
  stamps: number;
  toNext: number;
};

/** Carte de fidélité du client sélectionné en caisse. */
export function useCustomerLoyalty(customerId: string | null | undefined) {
  return useQuery({
    queryKey: ["customers", customerId, "loyalty"],
    enabled: !!customerId,
    queryFn: async ({ signal }) => {
      const res = await fetch(`/api/customers/${customerId}/loyalty`, { signal });
      if (!res.ok) throw new Error("Fidélité indisponible");
      return ((await res.json()) as { loyalty: PosLoyaltyDto }).loyalty;
    },
    staleTime: 0,
  });
}
```

- [ ] **Step 4: Tests du panier** — créer `tests/unit/loyalty-pos.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { applyLoyaltyReward, serviceLine } from "@/components/pos/cart-model";

const coupe = serviceLine({ id: "s1", name: "Dégradé", price: 5000, grantsStamp: true }, "e1", "a");
const soin = serviceLine({ id: "s2", name: "Soin", price: 3000, grantsStamp: false }, "e1", "b");

describe("applyLoyaltyReward", () => {
  it("applique la remise plafonnée sur une prestation à tampon", () => {
    const [l] = applyLoyaltyReward([coupe], "a", true, 3000);
    expect(l.loyaltyReward).toBe(true);
    expect(l.unitPrice).toBe(2000);
  });
  it("ignore une prestation sans tampon", () => {
    const [l] = applyLoyaltyReward([soin], "b", true, 3000);
    expect(l.loyaltyReward).toBeFalsy();
    expect(l.unitPrice).toBe(3000);
  });
  it("une seule ligne à la fois", () => {
    const other = { ...coupe, key: "c" };
    const lines = applyLoyaltyReward(applyLoyaltyReward([coupe, other], "a", true, 3000), "c", true, 3000);
    expect(lines.filter((l) => l.loyaltyReward).map((l) => l.key)).toEqual(["c"]);
    expect(lines.find((l) => l.key === "a")!.unitPrice).toBe(5000);
  });
  it("retirer remet le prix normal", () => {
    const [l] = applyLoyaltyReward(applyLoyaltyReward([coupe], "a", true, 3000), "a", false, 3000);
    expect(l.loyaltyReward).toBe(false);
    expect(l.unitPrice).toBe(5000);
  });
});
```

Run: `npx vitest run tests/unit/loyalty-pos.test.ts` → Expected: FAIL (`applyLoyaltyReward` absent).

- [ ] **Step 5: Modèle du panier** — ajouter à `src/components/pos/cart-model.ts` :

```ts
/**
 * Coupe offerte par la fidélité : une seule ligne du panier à la fois, prestation à tampon
 * payante (ni forfait, ni offerte). La remise est plafonnée ; le serveur la recalcule.
 */
export function applyLoyaltyReward(lines: CartLine[], key: string, on: boolean, cap: number): CartLine[] {
  return lines.map((l) => {
    if (on && l.key === key && l.kind === "SERVICE" && l.grantsStamp && !l.customerCardId && !l.newCardPlanId) {
      return {
        ...l,
        loyaltyReward: true,
        offered: false,
        priceOverride: null,
        quantity: 1,
        unitPrice: l.listPrice - Math.min(l.listPrice, cap),
      };
    }
    if (l.loyaltyReward && (l.key === key || on)) return { ...l, loyaltyReward: false, unitPrice: l.listPrice };
    return l;
  });
}
```

Dans `applyCustomerCards`, ajouter `l.loyaltyReward ||` dans la condition qui laisse une ligne intacte (à côté de `l.offered ||`), pour que le forfait ne remplace jamais une coupe offerte.

Run: `npx vitest run tests/unit/loyalty-pos.test.ts tests/unit/customer-cards-pos.test.ts` → Expected: PASS.

- [ ] **Step 6: Réducteur** — dans `src/components/pos/use-cart.ts` :
  - importer `applyLoyaltyReward` depuis `./cart-model` ;
  - ajouter à `Action` : `| { type: "loyaltyReward"; key: string; on: boolean; cap: number }` ;
  - ajouter le cas :

```ts
    case "loyaltyReward":
      return { ...state, lines: applyLoyaltyReward(state.lines, action.key, action.on, action.cap), lastAddedKey: null };
```

  - dans les cas `useCard`, `useNewCard`, `price`, `offer` : ajouter `loyaltyReward: false,` dans l'objet de la ligne modifiée ;
  - dans `quantity` : sur la ligne visée, si `l.loyaltyReward`, rendre `{ ...l, quantity: ..., loyaltyReward: false, unitPrice: l.listPrice }` (changer la quantité annule la coupe offerte) ;
  - dans `customer` : quand le client change, ajouter au `map` l'annulation de la coupe offerte :

```ts
            : state.lines.map((l) =>
                l.customerCardId || l.cardDeclined || l.loyaltyReward
                  ? {
                      ...l,
                      customerCardId: null,
                      cardDeclined: false,
                      loyaltyReward: false,
                      unitPrice: l.priceOverride ?? l.listPrice,
                    }
                  : l,
              ),
```

- [ ] **Step 7: Envoi au serveur** — dans `src/components/pos/payment-dialog.tsx`, branche prestation de `items`, remplacer le spread conditionnel par :

```ts
                ...(l.customerCardId || l.newCardPlanId
                  ? {}
                  : l.loyaltyReward
                    ? { loyaltyReward: true }
                    : l.offered
                      ? { offered: true }
                      : l.priceOverride != null
                        ? { unitPrice: l.priceOverride }
                        : {}),
```

Après un encaissement réussi, invalider le solde : là où le dialogue invalide déjà des requêtes (chercher `invalidateQueries`), ajouter `queryClient.invalidateQueries({ queryKey: ["customers"] })` si ce n'est pas déjà couvert.

- [ ] **Step 8: Panneau** — dans `src/components/pos/cart-panel.tsx` :
  - imports : `import { Gift } from "lucide-react";` (ajouter à l'import existant) et `import { useCustomerLoyalty } from "@/hooks/use-customer-loyalty";`
  - après `const { data: cards = [] } = useCustomerCards(...)` :

```ts
  const { data: loyalty } = useCustomerLoyalty(state.customer?.id);
  const rewardInCart = state.lines.some((l) => l.loyaltyReward);
  const rewardAvailable = !!loyalty?.enabled && loyalty.rewards > 0;
```

  - sous le bloc `{cards.length > 0 && (...)}` du client, ajouter le badge :

```tsx
        {loyalty?.enabled && (
          <div
            className={cn(
              "mt-2 flex items-center gap-2 rounded-[10px] px-3 py-2 text-sm",
              rewardAvailable ? "bg-brand text-white" : "bg-muted",
            )}
            data-testid="pos-loyalty"
          >
            <Gift className="size-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate font-semibold">
              {rewardAvailable
                ? `Coupe offerte disponible${loyalty.rewards > 1 ? ` (${loyalty.rewards})` : ""}`
                : "Fidélité"}
            </span>
            <span className="tabular shrink-0 font-bold">
              {loyalty.stamps}/{loyalty.stampsForReward}
            </span>
          </div>
        )}
```

  - dans le `map` des lignes, calculer :

```ts
              const canReward =
                line.kind === "SERVICE" &&
                !!line.grantsStamp &&
                !line.customerCardId &&
                !line.newCardPlanId &&
                (line.loyaltyReward || (rewardAvailable && !rewardInCart));
```

  - dans l'affichage du prix, avant la branche forfait, traiter la coupe offerte :

```tsx
                        {line.loyaltyReward ? (
                          <>
                            <span className="text-brand">Fidélité</span>{" "}
                            <span className="line-through opacity-60">{formatNumber(line.listPrice)}</span>{" "}
                            {formatNumber(line.unitPrice)} {currency}
                          </>
                        ) : line.customerCardId || line.newCardPlanId ? (
```
    (et fermer la parenthèse conditionnelle correspondante en conservant l'existant.)

  - remplacer la condition du bloc de puces `{(usable.length > 0 || usedCard || newPlans.length > 0) && (` par `{(usable.length > 0 || usedCard || newPlans.length > 0 || canReward) && (` et ajouter en tête du bloc :

```tsx
                      {canReward && (
                        <button
                          onClick={() =>
                            dispatch({
                              type: "loyaltyReward",
                              key: line.key,
                              on: !line.loyaltyReward,
                              cap: loyalty!.rewardCap,
                            })
                          }
                          aria-pressed={!!line.loyaltyReward}
                          className={cn(
                            "flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition active:scale-95",
                            line.loyaltyReward
                              ? "border-brand bg-brand text-white"
                              : "border-brand/40 bg-brand-soft/50 text-accent-foreground hover:border-brand",
                          )}
                          data-testid="use-loyalty-reward"
                        >
                          <Gift className="size-3.5" />
                          {line.loyaltyReward ? "Coupe offerte (fidélité)" : "Offrir avec la fidélité"}
                        </button>
                      )}
```

- [ ] **Step 9: Vérifier**

Run: `npm run check`
Expected: typecheck, lint et tests unitaires OK.

- [ ] **Step 10: Commit**

```bash
git add src/app/api/customers src/hooks/use-customer-loyalty.ts src/server/queries/loyalty.ts src/components/pos tests/unit/loyalty-pos.test.ts
git commit -m "Caisse : badge fidélité et bouton « Offrir avec la fidélité »"
```

---

### Task 10: Le reçu

**Files:**
- Modify: `src/lib/printing/receipt.ts`, `src/server/queries/loyalty.ts`, `src/app/recu/[id]/page.tsx`
- Test: `tests/unit/printing.test.ts`

- [ ] **Step 1: Test** — dans `tests/unit/printing.test.ts`, en réutilisant l'entrée de reçu déjà construite dans ce fichier (variable de base des autres tests, ici appelée `input`) :

```ts
it("affiche la carte de fidélité et la remise de la coupe offerte", () => {
  const r = buildReceipt({
    ...input,
    sale: {
      ...input.sale,
      items: [{ name: "Dégradé", quantity: 1, lineSubtotal: 2000, employeeName: null, loyaltyDiscount: 3000 }],
      loyalty: { stamps: 8, target: 10, rewards: 0, url: "https://x/fidelite/abc" },
    },
  });
  const texts = r.lines.filter((l) => l.kind === "text").map((l) => (l as { text: string }).text);
  expect(texts).toContain("  Coupe offerte fidélité (-3 000)");
  expect(texts).toContain("CARTE FIDÉLITÉ");
  expect(texts).toContain("8/10 tampons - plus que 2");
  expect(r.lines).toContainEqual({ kind: "qr", data: "https://x/fidelite/abc" });
});
```

Adapter le nom de la variable de base à celui du fichier et le format de `formatNumber` (espace insécable possible : comparer avec `formatNumber(3000)` si besoin).

Run: `npx vitest run tests/unit/printing.test.ts` → Expected: FAIL.

- [ ] **Step 2: Builder** — dans `src/lib/printing/receipt.ts` :
  - dans `ReceiptInput.sale.items`, ajouter `loyaltyDiscount?: number;` ;
  - dans `ReceiptInput.sale`, ajouter :

```ts
    /** Carte de fidélité du client après cette vente. */
    loyalty?: { stamps: number; target: number; rewards: number; url: string } | null;
```

  - dans la boucle des lignes, après `if (i.employeeName) ...` :

```ts
    if (i.loyaltyDiscount) text(`  Coupe offerte fidélité (-${formatNumber(i.loyaltyDiscount)})`, { small: true });
```

  - après la boucle des forfaits (`for (const c of ... sale.cards ...)`), ajouter :

```ts
  if (sale.loyalty && sale.status !== "CANCELLED") {
    const l = sale.loyalty;
    rule();
    text("CARTE FIDÉLITÉ", { align: "center", bold: true });
    text(
      l.rewards > 0
        ? `Coupe offerte disponible${l.rewards > 1 ? ` (${l.rewards})` : ""}`
        : `${l.stamps}/${l.target} tampons - plus que ${l.target - l.stamps}`,
      { align: "center" },
    );
    lines.push({ kind: "qr", data: l.url });
    text("Scannez pour voir votre carte", { align: "center", small: true });
  }
```

- [ ] **Step 3: Données** — ajouter à `src/server/queries/loyalty.ts` :

```ts
import { customers } from "@/server/db/schema"; // fusionner

/** Carte de fidélité du client d'une vente, pour le reçu (null si pas de client ou programme inactif). */
export async function getReceiptLoyalty(salonId: string, customerId: string | null) {
  if (!customerId) return null;
  const config = await getLoyaltySettings(salonId);
  if (!config.enabled) return null;
  const [c] = await db
    .select({ token: customers.loyaltyToken })
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.salonId, salonId)));
  if (!c) return null;
  const p = loyaltyProgress(await loyaltyBalance(db, salonId, customerId), config.stampsForReward);
  return { stamps: p.stamps, target: config.stampsForReward, rewards: p.rewards, token: c.token };
}
```

- [ ] **Step 4: Page du reçu** — dans `src/app/recu/[id]/page.tsx` : importer `loyaltyUrl` (avec `cardUrl`) et `getReceiptLoyalty` ; après le chargement de `sale` :

```ts
  const loyalty = await getReceiptLoyalty(salon.id, sale.customerId);
```

et dans `sale: { ... }` passé à `buildReceipt`, ajouter :

```ts
      loyalty: loyalty ? { stamps: loyalty.stamps, target: loyalty.target, rewards: loyalty.rewards, url: loyaltyUrl(base, loyalty.token) } : null,
```

`sale.items` vient de `select()` de `saleItems` : `loyaltyDiscount` y est déjà.

- [ ] **Step 5: Vérifier**

Run: `npx vitest run tests/unit/printing.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/printing/receipt.ts src/server/queries/loyalty.ts "src/app/recu/[id]/page.tsx" tests/unit/printing.test.ts
git commit -m "Reçu : bloc carte fidélité avec QR et remise de la coupe offerte"
```

---

### Task 11: Le bloc Fidélité de la fiche client

**Files:**
- Create: `src/components/loyalty/stamp-grid.tsx`, `src/components/loyalty/loyalty-panel.tsx`
- Modify: `src/server/queries/loyalty.ts`, `src/app/(app)/clients/[id]/page.tsx`

- [ ] **Step 1: Requête** — ajouter à `src/server/queries/loyalty.ts` :

```ts
import { desc } from "drizzle-orm"; // fusionner
import { sales, users } from "@/server/db/schema"; // fusionner

/** Bloc Fidélité de la fiche client : solde, lien, 50 derniers mouvements. */
export async function getCustomerLoyalty(salonId: string, customerId: string) {
  const config = await getLoyaltySettings(salonId);
  const [c] = await db
    .select({ token: customers.loyaltyToken })
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.salonId, salonId)));
  if (!c) return null;
  const entries = await db
    .select({
      id: loyaltyEntries.id,
      kind: loyaltyEntries.kind,
      delta: loyaltyEntries.delta,
      note: loyaltyEntries.note,
      occurredAt: loyaltyEntries.occurredAt,
      saleId: loyaltyEntries.saleId,
      saleNumber: sales.number,
      userName: users.fullName,
    })
    .from(loyaltyEntries)
    .leftJoin(sales, eq(sales.id, loyaltyEntries.saleId))
    .leftJoin(users, eq(users.id, loyaltyEntries.createdById))
    .where(and(eq(loyaltyEntries.salonId, salonId), eq(loyaltyEntries.customerId, customerId)))
    .orderBy(desc(loyaltyEntries.occurredAt), desc(loyaltyEntries.createdAt))
    .limit(50);
  return {
    config,
    token: c.token,
    progress: loyaltyProgress(await loyaltyBalance(db, salonId, customerId), config.stampsForReward),
    entries,
  };
}
export type CustomerLoyalty = NonNullable<Awaited<ReturnType<typeof getCustomerLoyalty>>>;
```

- [ ] **Step 2: Grille de tampons** (partagée avec la page publique) — créer `src/components/loyalty/stamp-grid.tsx`

```tsx
import { Scissors } from "lucide-react";
import { cn } from "@/lib/utils";

/** Cases de la carte : `filled` tampons sur `total`. */
export function StampGrid({ filled, total, className }: { filled: number; total: number; className?: string }) {
  return (
    <div className={cn("grid grid-cols-5 gap-2", className)} data-testid="stamp-grid">
      {Array.from({ length: total }, (_, i) => (
        <div
          key={i}
          className={cn(
            "flex aspect-square items-center justify-center rounded-full border-2",
            i < filled ? "border-brand bg-brand text-white" : "border-border border-dashed",
          )}
          data-filled={i < filled}
        >
          {i < filled && <Scissors className="size-4" />}
        </div>
      ))}
    </div>
  );
}
```

- [ ] **Step 3: Bloc client** — créer `src/components/loyalty/loyalty-panel.tsx`

```tsx
"use client";
import { Gift, Link2, MessageCircle, Pencil } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useServerAction } from "@/hooks/use-server-action";
import { formatDate } from "@/lib/format";
import { adjustLoyaltyAction, regenerateLoyaltyLinkAction } from "@/server/actions/loyalty";
import type { CustomerLoyalty } from "@/server/queries/loyalty";
import { StampGrid } from "./stamp-grid";

const KIND_LABELS = {
  EARN: "Tampon gagné",
  EARN_REVERSAL: "Tampon retiré",
  REDEEM: "Coupe offerte utilisée",
  REDEEM_REVERSAL: "Coupe offerte rendue",
  ADJUST: "Ajustement",
} as const;

function whatsappHref(phone: string, text: string) {
  const digits = phone.replace(/\D/g, "");
  return `https://wa.me/${digits.length === 9 ? `221${digits}` : digits}?text=${encodeURIComponent(text)}`;
}

export function LoyaltyPanel({
  customerId,
  firstName,
  phone,
  salonName,
  baseUrl,
  data,
  canAdjust,
  tz,
}: {
  customerId: string;
  firstName: string;
  phone: string | null;
  salonName: string;
  baseUrl: string;
  data: CustomerLoyalty;
  canAdjust: boolean;
  tz: string;
}) {
  const { progress, config } = data;
  const url = `${baseUrl}/fidelite/${data.token}`;
  const message =
    progress.rewards > 0
      ? `Bonjour ${firstName}, ta coupe offerte t'attend chez ${salonName} ! Ta carte : ${url}`
      : `Bonjour ${firstName}, voici ta carte fidélité ${salonName} : ${progress.stamps}/${config.stampsForReward} tampons. ${url}`;
  const { pending, run } = useServerAction();

  return (
    <Card data-testid="loyalty-panel">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2">
          <Gift className="text-brand size-5" /> Carte fidélité
        </CardTitle>
        {!config.enabled && <span className="text-muted-foreground text-xs">Programme désactivé</span>}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <StampGrid filled={progress.stamps} total={config.stampsForReward} className="max-w-xs" />
        <p className="text-sm font-semibold" data-testid="loyalty-status">
          {progress.rewards > 0
            ? `Coupe offerte disponible${progress.rewards > 1 ? ` (${progress.rewards})` : ""}`
            : `${progress.stamps}/${config.stampsForReward} tampons, plus que ${progress.toNext}`}
        </p>
        <div className="flex flex-wrap gap-2">
          {phone && (
            <Button asChild variant="brand" size="sm">
              <a href={whatsappHref(phone, message)} target="_blank" rel="noreferrer" data-testid="loyalty-whatsapp">
                <MessageCircle /> Envoyer sa carte sur WhatsApp
              </a>
            </Button>
          )}
          {canAdjust && <AdjustLoyaltyButton customerId={customerId} />}
          {canAdjust && (
            <Button
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() =>
                run(() => regenerateLoyaltyLinkAction(customerId), {
                  success: "Nouveau lien créé : l'ancien ne fonctionne plus",
                })
              }
            >
              <Link2 /> Nouveau lien
            </Button>
          )}
        </div>
        {data.entries.length > 0 && (
          <ul className="divide-border divide-y text-sm" data-testid="loyalty-entries">
            {data.entries.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="font-semibold">{KIND_LABELS[e.kind]}</span>
                  {e.saleNumber !== null && <span className="text-muted-foreground"> · vente n°{e.saleNumber}</span>}
                  {e.note && <span className="text-muted-foreground block truncate">{e.note}</span>}
                </span>
                <span className="text-muted-foreground shrink-0 text-xs">{formatDate(e.occurredAt, "d MMM yyyy", tz)}</span>
                <span className="tabular w-10 shrink-0 text-right font-bold">{e.delta > 0 ? `+${e.delta}` : e.delta}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function AdjustLoyaltyButton({ customerId }: { customerId: string }) {
  const [open, setOpen] = useState(false);
  const [delta, setDelta] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();
  const { pending, run } = useServerAction();

  function save() {
    const n = Number(delta);
    if (!Number.isInteger(n) || n === 0) return setError("Indiquez un nombre, par exemple 1 ou -1.");
    if (note.trim().length < 3) return setError("Indiquez le motif.");
    run(() => adjustLoyaltyAction({ customerId, delta: n, note: note.trim() }), {
      success: "Tampons ajustés",
      onSuccess: () => setOpen(false),
      onError: (r) => setError(r.error),
    });
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setDelta("");
          setNote("");
          setError(undefined);
          setOpen(true);
        }}
        data-testid="loyalty-adjust"
      >
        <Pencil /> Ajuster
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <DialogHeader>
              <DialogTitle>Ajuster les tampons</DialogTitle>
              <DialogDescription>Ajoutez (ex. 1) ou retirez (ex. -1) des tampons. Le motif est gardé.</DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-4">
              <Field label="Tampons" htmlFor="l-delta" error={error}>
                <Input
                  id="l-delta"
                  inputMode="numeric"
                  value={delta}
                  onChange={(e) => setDelta(e.target.value.replace(/[^\d-]/g, "").slice(0, 4))}
                  data-testid="loyalty-delta"
                />
              </Field>
              <Field label="Motif" htmlFor="l-note">
                <Input
                  id="l-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Ex. oubli de tampon le 12/12"
                  data-testid="loyalty-note"
                />
              </Field>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" disabled={pending} data-testid="loyalty-adjust-save">
                {pending ? "Enregistrement…" : "Enregistrer"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
```

Vérifier que `useServerAction().run` accepte `onSuccess` / `onError` comme dans `card-actions.tsx` (c'est le cas).

- [ ] **Step 4: Page** — dans `src/app/(app)/clients/[id]/page.tsx` :
  - importer `LoyaltyPanel` et `getCustomerLoyalty` ;
  - ajouter `getCustomerLoyalty(salon.id, id)` au `Promise.all` (`const [data, cards, loyalty] = ...`) ;
  - `const base = await appBaseUrl();` (déjà importé) ;
  - placer, à côté du bloc des forfaits (`<CustomerCards ... />`) :

```tsx
      {loyalty && (loyalty.config.enabled || loyalty.entries.length > 0) && (
        <LoyaltyPanel
          customerId={c.id}
          firstName={c.firstName}
          phone={c.phone}
          salonName={salon.name}
          baseUrl={base}
          data={loyalty}
          canAdjust={can(user.role, "loyalty.adjust")}
          tz={tz}
        />
      )}
```
  (si `salon.name` n'existe pas sur l'objet `salon` de `requirePageAuth`, utiliser le nom déjà passé à `CustomerCards`.)

- [ ] **Step 5: Vérifier**

Run: `npm run check`
Expected: OK.

- [ ] **Step 6: Commit**

```bash
git add src/components/loyalty src/server/queries/loyalty.ts "src/app/(app)/clients/[id]/page.tsx"
git commit -m "Fiche client : bloc carte fidélité (solde, historique, WhatsApp, ajustement)"
```

---

### Task 12: Pages publiques — la carte et le QR du comptoir

**Files:**
- Create: `src/app/fidelite/[token]/page.tsx`, `src/app/fidelite/rejoindre/[salonId]/page.tsx`, `src/components/loyalty/join-form.tsx`, `src/server/actions/loyalty-public.ts`
- Modify: `src/proxy.ts`, `src/server/queries/loyalty.ts`, `src/server/services/loyalty.ts`
- Test: `tests/integration/loyalty-public.test.ts`

- [ ] **Step 1: Tests** — créer `tests/integration/loyalty-public.test.ts`

```ts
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
    await inTx(f.ownerCtx, (ctx) => updateLoyaltySettings(ctx, { enabled: true, stampsForReward: 10, rewardCap: 3000 }));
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
      joinLoyalty(tx, { salonId: f.salon.id, firstName: "Bot", phone: "75 999 99 99", consent: false, ipHash: "ip-d", website: "spam" }),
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
```

Run: `npx vitest run tests/integration/loyalty-public.test.ts` → Expected: FAIL.

- [ ] **Step 2: Requête publique** — ajouter à `src/server/queries/loyalty.ts` :

```ts
/**
 * Carte vue par le client via son lien : prénom, tampons, dernières visites.
 * Jamais de montant, de téléphone ni de nom de famille.
 */
export async function getPublicLoyaltyCard(token: string) {
  if (!/^[0-9a-f]{32}$/.test(token)) return null;
  const [row] = await db
    .select({
      id: customers.id,
      firstName: customers.firstName,
      salonId: salons.id,
      salonName: salons.name,
      salonAddress: salons.address,
      timezone: salons.timezone,
    })
    .from(customers)
    .innerJoin(salons, eq(salons.id, customers.salonId))
    .where(and(eq(customers.loyaltyToken, token), isNull(customers.deletedAt)));
  if (!row) return null;
  const config = await getLoyaltySettings(row.salonId);
  const visits = await db
    .select({ at: loyaltyEntries.occurredAt })
    .from(loyaltyEntries)
    .where(and(eq(loyaltyEntries.customerId, row.id), eq(loyaltyEntries.kind, "EARN")))
    .orderBy(desc(loyaltyEntries.occurredAt))
    .limit(5);
  return {
    firstName: row.firstName,
    salon: { name: row.salonName, address: row.salonAddress, timezone: row.timezone },
    enabled: config.enabled,
    stampsForReward: config.stampsForReward,
    progress: loyaltyProgress(await loyaltyBalance(db, row.salonId, row.id), config.stampsForReward),
    visits: visits.map((v) => v.at),
  };
}
```
(ajouter `isNull` à l'import `drizzle-orm`.)

- [ ] **Step 3: Service d'inscription** — ajouter à `src/server/services/loyalty.ts` :

```ts
import { gt } from "drizzle-orm"; // fusionner avec l'import drizzle-orm
import { loyaltySignups } from "@/server/db/schema"; // fusionner
import { phoneKey } from "@/lib/domain/loyalty"; // fusionner
import { joinLoyaltySchema } from "@/lib/validators/loyalty"; // fusionner
import { formatPhone } from "@/lib/format";
import type { Executor } from "@/server/db";

const SIGNUP_WINDOW_MS = 10 * 60 * 1000;
const SIGNUP_MAX = 5;

/**
 * Inscription publique (QR du comptoir). Un numéro déjà connu ne donne jamais accès à la carte :
 * le client la demande au comptoir. Pas de contexte utilisateur : appelée par une action publique.
 */
export async function joinLoyalty(
  x: Executor,
  raw: z.input<typeof joinLoyaltySchema> & { ipHash: string },
): Promise<{ status: "created"; token: string } | { status: "existing" }> {
  const input = joinLoyaltySchema.parse(raw);
  // Robot : on fait comme si de rien n'était.
  if (input.website) return { status: "existing" };
  const key = phoneKey(input.phone);
  if (!key) throw new DomainError("Numéro de téléphone invalide.");

  const [salon] = await x.select({ settings: salons.settings }).from(salons).where(eq(salons.id, input.salonId));
  if (!salon || !loyaltyConfig(salon.settings.loyalty).enabled) {
    throw new DomainError("Ce salon n'a pas de carte de fidélité active.");
  }

  const [recent] = await x
    .select({ n: sql`count(*)`.mapWith(Number) })
    .from(loyaltySignups)
    .where(and(eq(loyaltySignups.ipHash, raw.ipHash), gt(loyaltySignups.createdAt, new Date(Date.now() - SIGNUP_WINDOW_MS))));
  if ((recent?.n ?? 0) >= SIGNUP_MAX) {
    throw new DomainError("Trop d'inscriptions depuis cet appareil. Réessayez dans quelques minutes.");
  }
  await x.insert(loyaltySignups).values({ salonId: input.salonId, ipHash: raw.ipHash });

  const [existing] = await x
    .select({ id: customers.id })
    .from(customers)
    .where(
      and(
        eq(customers.salonId, input.salonId),
        isNull(customers.deletedAt),
        sql`regexp_replace(coalesce(${customers.phone}, ''), '\\D', '', 'g') in (${key}, ${"221" + key}, ${"00221" + key})`,
      ),
    )
    .limit(1);
  if (existing) return { status: "existing" };

  const [created] = await x
    .insert(customers)
    .values({
      salonId: input.salonId,
      firstName: input.firstName,
      phone: formatPhone(key),
      marketingConsent: input.consent,
    })
    .returning({ token: customers.loyaltyToken });
  return { status: "created", token: created.token };
}
```
(ajouter `isNull` à l'import `drizzle-orm` du fichier.)

Run: `npx vitest run tests/integration/loyalty-public.test.ts` → Expected: PASS.

- [ ] **Step 4: Action publique** — créer `src/server/actions/loyalty-public.ts`

```ts
"use server";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { db } from "@/server/db";
import { toActionError } from "./run";
import { joinLoyalty } from "@/server/services/loyalty";

/** Inscription depuis le QR du comptoir : sans compte, limitée par appareil. */
export async function joinLoyaltyAction(input: {
  salonId: string;
  firstName: string;
  phone: string;
  consent: boolean;
  website?: string;
}) {
  try {
    const h = await headers();
    const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "inconnue";
    const ipHash = createHash("sha256").update(ip).digest("hex");
    const data = await db.transaction((tx) => joinLoyalty(tx, { ...input, ipHash }));
    return { ok: true as const, data };
  } catch (err) {
    return toActionError(err);
  }
}
```

- [ ] **Step 5: Routes publiques** — dans `src/proxy.ts` : `const PUBLIC_PATHS = ["/login", "/setup", "/carte", "/fidelite"];`

- [ ] **Step 6: Page carte** — créer `src/app/fidelite/[token]/page.tsx` (calquée sur `src/app/carte/[token]/page.tsx`)

```tsx
import { Gift } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StampGrid } from "@/components/loyalty/stamp-grid";
import { formatDate } from "@/lib/format";
import { getPublicLoyaltyCard } from "@/server/queries/loyalty";

export const metadata: Metadata = { title: "Ma carte fidélité", robots: { index: false, follow: false } };

/** Carte de fidélité vue par le client : page publique en lecture seule, ouverte via son lien ou le QR du reçu. */
export default async function LoyaltyCardPage({ params }: PageProps<"/fidelite/[token]">) {
  const { token } = await params;
  const card = await getPublicLoyaltyCard(token);
  if (!card) notFound();
  const { progress } = card;

  return (
    <main className="bg-muted min-h-dvh px-4 py-8">
      <div className="mx-auto flex max-w-md flex-col gap-4">
        <div className="text-center">
          <div className="text-xl font-black tracking-[0.04em] uppercase">{card.salon.name}</div>
          {card.salon.address && <div className="text-muted-foreground text-sm">{card.salon.address}</div>}
        </div>
        <section className="rounded-asym bg-card border p-6 shadow-sm" data-testid="public-loyalty">
          <div className="kicker">Carte fidélité de {card.firstName}</div>
          <h1 className="mt-1 flex items-center gap-2 text-lg font-extrabold uppercase">
            <Gift className="text-brand size-5 shrink-0" />
            {progress.rewards > 0 ? "Ta coupe offerte t'attend !" : `Plus que ${progress.toNext} coupe${progress.toNext > 1 ? "s" : ""}`}
          </h1>
          <StampGrid filled={progress.stamps} total={card.stampsForReward} className="mt-6" />
          {progress.rewards > 1 && (
            <p className="mt-4 text-center font-semibold">{progress.rewards} coupes offertes disponibles</p>
          )}
          {!card.enabled && (
            <p className="text-muted-foreground mt-4 text-center text-sm">Le programme est en pause pour le moment.</p>
          )}
        </section>
        {card.visits.length > 0 && (
          <section className="rounded-asym bg-card border p-6">
            <div className="kicker-muted mb-2">Dernières visites</div>
            <ul className="text-sm">
              {card.visits.map((v) => (
                <li key={v.toISOString()}>{formatDate(v, "EEEE d MMMM yyyy", card.salon.timezone)}</li>
              ))}
            </ul>
          </section>
        )}
        <p className="text-muted-foreground text-center text-xs">
          Astuce : ajoutez cette page à l&apos;écran d&apos;accueil de votre téléphone (menu Partager, puis « Sur
          l&apos;écran d&apos;accueil ») pour l&apos;ouvrir comme une application.
        </p>
      </div>
    </main>
  );
}
```

- [ ] **Step 7: Formulaire d'inscription** — créer `src/components/loyalty/join-form.tsx`

```tsx
"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { joinLoyaltyAction } from "@/server/actions/loyalty-public";

export function JoinLoyaltyForm({ salonId }: { salonId: string }) {
  const router = useRouter();
  const [firstName, setFirstName] = useState("");
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState("");
  const [error, setError] = useState<string>();
  const [existing, setExisting] = useState(false);
  const [pending, start] = useTransition();

  if (existing) {
    return (
      <p className="text-center font-semibold" data-testid="join-existing">
        Tu as déjà une carte chez nous. Demande-la au comptoir : on te l&apos;envoie sur WhatsApp.
      </p>
    );
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError(undefined);
        start(async () => {
          const r = await joinLoyaltyAction({ salonId, firstName, phone, consent, website });
          if (!r.ok) return setError(r.error);
          if (r.data.status === "existing") return setExisting(true);
          router.push(`/fidelite/${r.data.token}`);
        });
      }}
    >
      <Field label="Prénom" htmlFor="j-first">
        <Input id="j-first" value={firstName} onChange={(e) => setFirstName(e.target.value)} autoComplete="given-name" required />
      </Field>
      <Field label="Numéro de téléphone" htmlFor="j-phone" error={error}>
        <Input id="j-phone" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" required />
      </Field>
      {/* Champ piège : invisible pour les humains. */}
      <input
        type="text"
        name="website"
        tabIndex={-1}
        autoComplete="off"
        value={website}
        onChange={(e) => setWebsite(e.target.value)}
        className="hidden"
        aria-hidden="true"
      />
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1" />
        <span>J&apos;accepte de recevoir des messages du salon.</span>
      </label>
      <Button type="submit" size="lg" variant="brand" disabled={pending} data-testid="join-submit">
        {pending ? "Un instant…" : "Obtenir ma carte"}
      </Button>
    </form>
  );
}
```

- [ ] **Step 8: Page d'inscription** — créer `src/app/fidelite/rejoindre/[salonId]/page.tsx`

```tsx
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { JoinLoyaltyForm } from "@/components/loyalty/join-form";
import { loyaltyConfig } from "@/lib/domain/loyalty";
import { db } from "@/server/db";
import { salons } from "@/server/db/schema";

export const metadata: Metadata = { title: "Carte fidélité", robots: { index: false, follow: false } };

/** Page ouverte par le QR du comptoir : le client se crée une carte avec son prénom et son numéro. */
export default async function JoinLoyaltyPage({ params }: PageProps<"/fidelite/rejoindre/[salonId]">) {
  const { salonId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(salonId)) notFound();
  const [salon] = await db.select({ name: salons.name, settings: salons.settings }).from(salons).where(eq(salons.id, salonId));
  if (!salon) notFound();
  const config = loyaltyConfig(salon.settings.loyalty);

  return (
    <main className="bg-muted min-h-dvh px-4 py-8">
      <div className="rounded-asym bg-card mx-auto flex max-w-md flex-col gap-5 border p-6 shadow-sm">
        <div className="text-center">
          <div className="text-xl font-black tracking-[0.04em] uppercase">{salon.name}</div>
          <h1 className="mt-2 text-lg font-extrabold">Rejoins la carte fidélité</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Chaque coupe = 1 tampon. {config.stampsForReward} tampons = ta coupe offerte.
          </p>
        </div>
        {config.enabled ? (
          <JoinLoyaltyForm salonId={salonId} />
        ) : (
          <p className="text-muted-foreground text-center">La carte fidélité n&apos;est pas encore ouverte.</p>
        )}
      </div>
    </main>
  );
}
```

- [ ] **Step 9: Vérifier**

Run: `npm run check && npx vitest run tests/integration/loyalty-public.test.ts`
Expected: OK.

- [ ] **Step 10: Commit**

```bash
git add src/app/fidelite src/components/loyalty src/server/actions/loyalty-public.ts src/server/queries/loyalty.ts src/server/services/loyalty.ts src/proxy.ts tests/integration/loyalty-public.test.ts
git commit -m "Fidélité : carte publique et inscription par le QR du comptoir"
```

---

### Task 13: Onglet « Fidélité » des Paramètres

**Files:**
- Create: `src/components/loyalty/loyalty-settings-form.tsx`
- Modify: `src/app/(app)/parametres/page.tsx`

- [ ] **Step 1: Formulaire** — créer `src/components/loyalty/loyalty-settings-form.tsx`

```tsx
"use client";
import { Printer } from "lucide-react";
import { useState } from "react";
import { QrCode } from "@/components/printing/qr-code";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useServerAction } from "@/hooks/use-server-action";
import type { LoyaltyConfig } from "@/lib/domain/loyalty";
import { saveLoyaltySettingsAction } from "@/server/actions/loyalty";

export function LoyaltySettingsForm({
  config,
  joinUrl,
  salonName,
}: {
  config: LoyaltyConfig;
  joinUrl: string;
  salonName: string;
}) {
  const [enabled, setEnabled] = useState(config.enabled);
  const [stamps, setStamps] = useState(String(config.stampsForReward));
  const [cap, setCap] = useState(String(config.rewardCap));
  const { pending, run } = useServerAction();

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
      <Card>
        <CardHeader>
          <CardTitle>Carte fidélité à tampons</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () => saveLoyaltySettingsAction({ enabled, stampsForReward: Number(stamps), rewardCap: Number(cap) }),
                { success: "Réglages enregistrés" },
              );
            }}
          >
            <label className="border-border flex items-center justify-between gap-4 rounded-[10px] border p-4">
              <span>
                <span className="block text-sm font-semibold">Programme activé</span>
                <span className="text-muted-foreground block text-sm">
                  {config.launchedAt
                    ? "Seules les ventes faites depuis le lancement comptent."
                    : "À l'activation, tous les clients démarrent à zéro."}
                </span>
              </span>
              <Switch checked={enabled} onCheckedChange={setEnabled} data-testid="loyalty-enabled" />
            </label>
            <Field label="Tampons pour une coupe offerte" htmlFor="l-stamps">
              <Input id="l-stamps" inputMode="numeric" value={stamps} onChange={(e) => setStamps(e.target.value.replace(/\D/g, ""))} />
            </Field>
            <Field label="Plafond de la coupe offerte (FCFA)" htmlFor="l-cap" hint="Au-delà, le client paie la différence.">
              <Input id="l-cap" inputMode="numeric" value={cap} onChange={(e) => setCap(e.target.value.replace(/\D/g, ""))} />
            </Field>
            <p className="text-muted-foreground text-sm">
              Les prestations qui donnent un tampon se choisissent dans Prestations (case « Donne un tampon de fidélité »).
            </p>
            <Button type="submit" disabled={pending} data-testid="loyalty-save">
              {pending ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </form>
        </CardContent>
      </Card>
      <Card className="print:border-0 print:shadow-none" data-testid="loyalty-counter-qr">
        <CardHeader className="print:text-center">
          <CardTitle>QR du comptoir</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col items-center gap-3 text-center">
          <div className="text-lg font-black uppercase">{salonName}</div>
          <QrCode value={joinUrl} className="w-56" label="QR d'inscription à la carte fidélité" />
          <div className="font-bold">Scanne et récupère ta carte fidélité</div>
          <Button variant="outline" onClick={() => window.print()} className="print:hidden">
            <Printer /> Imprimer
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
```

- [ ] **Step 2: Onglet** — dans `src/app/(app)/parametres/page.tsx` :
  - ajouter à `TABS` : `{ key: "fidelite", label: "Fidélité", permission: "settings.salon" },`
  - imports : `LoyaltySettingsForm`, `getLoyaltySettings` (de `@/server/queries/loyalty`), `appBaseUrl, loyaltyJoinUrl` (de `@/server/app-url`) ;
  - rendu : `{tab.key === "fidelite" && <LoyaltyTab salonId={salon.id} salonName={salon.name} />}`
  - composant :

```tsx
async function LoyaltyTab({ salonId, salonName }: { salonId: string; salonName: string }) {
  const [config, base] = await Promise.all([getLoyaltySettings(salonId), appBaseUrl()]);
  return <LoyaltySettingsForm config={config} joinUrl={loyaltyJoinUrl(base, salonId)} salonName={salonName} />;
}
```
(si `salon.name` n'est pas disponible depuis `requirePageAuth`, lire le nom via `getSalonProfile(salonId)` dans `LoyaltyTab`.)

- [ ] **Step 3: Vérifier**

Run: `npm run check`
Expected: OK.

- [ ] **Step 4: Commit**

```bash
git add src/components/loyalty/loyalty-settings-form.tsx "src/app/(app)/parametres/page.tsx"
git commit -m "Paramètres : onglet Fidélité et QR du comptoir imprimable"
```

---

### Task 14: Coût de la fidélité dans le journal de caisse

**Files:**
- Modify: `src/server/queries/analytics.ts:421-450`, `src/components/cash/register-summary.tsx`
- Test: `tests/integration/loyalty.test.ts`

- [ ] **Step 1: Test** — ajouter à `tests/integration/loyalty.test.ts` (importer `getTipsAndGifts` de `@/server/queries/analytics` et `resolvePeriod` de `@/lib/domain/dates`) :

```ts
describe("coût de la fidélité", () => {
  it("additionne les remises et les commissions des coupes offertes", async () => {
    const r = await getTipsAndGifts({ salonId: f.salon.id, tz }, { range: resolvePeriod("today", tz) });
    const rows = await db
      .select()
      .from(saleItems)
      .where(and(eq(saleItems.salonId, f.salon.id)));
    const live = rows.filter((i) => i.loyaltyDiscount > 0);
    expect(r.loyaltyCount).toBeGreaterThan(0);
    expect(r.loyaltyValue).toBeLessThanOrEqual(live.reduce((a, i) => a + i.loyaltyDiscount, 0));
    expect(r.loyaltyCommissions).toBeGreaterThan(0);
  });
});
```
(les ventes annulées sont exclues par la fenêtre du journal, d'où le `<=`.)

Run: `npx vitest run tests/integration/loyalty.test.ts` → Expected: FAIL.

- [ ] **Step 2: Requête** — dans `getTipsAndGifts`, ajouter une troisième requête au `Promise.all` :

```ts
    x
      .select({
        value: sql`coalesce(sum(${saleItems.loyaltyDiscount}), 0)`.mapWith(n),
        commissions: sql`coalesce(sum(${saleItems.commissionAmount}), 0)`.mapWith(n),
        count: sql`count(*)`.mapWith(n),
      })
      .from(saleItems)
      .innerJoin(sales, eq(sales.id, saleItems.saleId))
      .where(and(window, sql`${saleItems.loyaltyDiscount} > 0`)),
```

déstructurer `const [[tips], [gifts], [loyalty]] = await Promise.all([...])` et ajouter au retour :

```ts
    loyaltyValue: loyalty.value,
    loyaltyCommissions: loyalty.commissions,
    loyaltyCount: loyalty.count,
```

- [ ] **Step 3: Affichage** — dans `src/components/cash/register-summary.tsx`, étendre le type `Extras` avec `loyaltyValue: number; loyaltyCommissions: number; loyaltyCount: number;` et ajouter après la tuile « Offerts » :

```tsx
          {extras.loyaltyCount > 0 && (
            <div className="rounded-asym-sm border-border bg-card border p-4" data-testid="loyalty-cost">
              <div className="text-muted-foreground text-xs font-semibold">
                Coût de la fidélité ({extras.loyaltyCount} coupe{extras.loyaltyCount > 1 ? "s" : ""} offerte
                {extras.loyaltyCount > 1 ? "s" : ""})
              </div>
              <Money amount={extras.loyaltyValue + extras.loyaltyCommissions} currency={currency} className="mt-1 block text-lg" />
              <div className="text-muted-foreground mt-1 text-xs">
                Remises {extras.loyaltyValue} + commissions des coiffeurs {extras.loyaltyCommissions}.
              </div>
            </div>
          )}
```
Vérifier aussi la condition d'affichage du bloc parent (elle teste peut-être `tips || giftsCount`) et y ajouter `|| extras.loyaltyCount > 0`.

- [ ] **Step 4: Vérifier**

Run: `npm run check && npx vitest run tests/integration`
Expected: OK.

- [ ] **Step 5: Commit**

```bash
git add src/server/queries/analytics.ts src/components/cash/register-summary.tsx tests/integration/loyalty.test.ts
git commit -m "Journal de caisse : coût de la fidélité"
```

---

### Task 15: Données de démo, test de bout en bout, documentation

**Files:**
- Modify: `scripts/seed.ts`, `README.md`
- Create: `tests/e2e/fidelite.spec.ts`, `docs/fidelite.md`

- [ ] **Step 1: Données de démo** — dans `scripts/seed.ts` :
  - sur la prestation « Coupe » (vers la ligne 223), ajouter `grantsStamp: true,` ;
  - après la création des prestations, activer le programme :

```ts
  console.log("→ Carte fidélité");
  await db.transaction((tx) =>
    updateLoyaltySettings({ ...ownerCtx, db: tx }, { enabled: true, stampsForReward: 10, rewardCap: 3000 }),
  );
```
  (importer `updateLoyaltySettings` de `@/server/services/loyalty`.) Les ventes historiques du seed sont antérieures au lancement : aucun tampon, comme en vrai.

- [ ] **Step 2: Test e2e** — créer `tests/e2e/fidelite.spec.ts`

```ts
import { expect, test } from "@playwright/test";
import { ensureRegisterOpen, isMobile, login } from "./helpers";

test("coupe offerte par la fidélité : remise plafonnée, reçu et carte publique", async ({ page }) => {
  await login(page, "proprietaire@salon.demo");
  await page.goto("/caisse");
  await ensureRegisterOpen(page);

  // Rokhaya Mbaye n'a pas de forfait : on lui donne 10 tampons à la main.
  await page.goto("/clients?q=Rokhaya");
  await page.getByRole("link", { name: /Rokhaya Mbaye/ }).first().click();
  await page.getByTestId("loyalty-adjust").click();
  await page.getByTestId("loyalty-delta").fill("10");
  await page.getByTestId("loyalty-note").fill("Test de bout en bout");
  await page.getByTestId("loyalty-adjust-save").click();
  await expect(page.getByTestId("loyalty-status")).toContainText("Coupe offerte disponible");

  await page.getByRole("link", { name: /Encaisser/ }).first().click();
  await page.waitForURL(/\/caisse\?client=/);
  await page.getByTestId("service-tile").filter({ hasText: "Coupe" }).first().click();
  if (isMobile(page)) await page.getByTestId("mobile-cart").click();
  await expect(page.locator("[data-testid=pos-loyalty]:visible")).toContainText("Coupe offerte disponible");
  await page.locator("[data-testid=use-loyalty-reward]:visible").first().click();
  await page.locator("[role=radio]:visible", { hasText: "Mariama" }).first().click();
  // Coupe à 5 000, plafond 3 000 : reste 2 000.
  await expect(page.locator("[data-testid=cart-total]:visible")).toContainText("2");
  await page.locator("[data-testid=checkout]:visible").click();
  await page.getByTestId("validate-payment").click();
  await expect(page.getByTestId("payment-success")).toBeVisible();

  // Fiche client : la coupe offerte est consommée.
  await page.goto("/clients?q=Rokhaya");
  await page.getByRole("link", { name: /Rokhaya Mbaye/ }).first().click();
  await expect(page.getByTestId("loyalty-status")).toContainText("0/10");

  // Carte publique : accessible sans session via le lien WhatsApp.
  const href = await page.getByTestId("loyalty-whatsapp").getAttribute("href");
  const url = decodeURIComponent(href ?? "").match(/https?:\/\/\S+\/fidelite\/[0-9a-f]{32}/)?.[0];
  expect(url).toBeTruthy();
  await page.context().clearCookies();
  await page.goto(url!);
  await expect(page.getByTestId("public-loyalty")).toContainText("Rokhaya");
  await expect(page.getByTestId("stamp-grid")).toBeVisible();
});
```

Lancer (Postgres de test démarré, base e2e dédiée) :

```bash
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/salon_e2e_test" DIRECT_URL="postgresql://postgres:postgres@localhost:5432/salon_e2e_test" sh -c 'npm run db:reset && npm run db:seed && npx playwright test tests/e2e/fidelite.spec.ts --project=ordinateur'
```
Expected: PASS. (Si `db:reset` refuse une URL locale, lire `scripts/reset.ts` et suivre sa garde.) Le serveur `npm run dev` lancé par Playwright doit voir les mêmes variables : les exporter dans le même shell.

- [ ] **Step 3: Documentation** — créer `docs/fidelite.md`

```markdown
# Carte de fidélité

Chaque coupe payée donne **un tampon**. Au bout de **10 tampons**, le client a droit à une **coupe offerte**, plafonnée à **3 000 FCFA** (au-delà, il paie la différence). Les réglages sont dans **Paramètres → Fidélité** (propriétaire).

## Ce qui donne un tampon

- Une vente avec un client, contenant au moins une prestation cochée « Donne un tampon de fidélité » (écran Prestations), **payée**.
- Un seul tampon par vente.
- Pas de tampon : séance de forfait prépayé, geste offert, vente où la coupe offerte est utilisée, vente antérieure au lancement.
- Rien n'expire.

## En caisse

Le badge « Fidélité 7/10 » apparaît sous le client. Avec 10 tampons : « Coupe offerte disponible » et un bouton **Offrir avec la fidélité** sur chaque coupe. Une seule par vente ; le client peut la garder pour plus tard. Le coiffeur touche sa commission sur le prix normal.

## Corrections

- Annuler une vente retire son tampon, et rend la coupe offerte si elle avait été utilisée.
- Un remboursement retire le tampon seulement si toutes les coupes à tampon de la vente sont entièrement remboursées. Il ne rend jamais la coupe offerte.
- Changer le client d'une vente déplace son tampon (impossible si la vente a utilisé une coupe offerte).
- Le propriétaire et le gérant peuvent **ajuster** les tampons depuis la fiche client, avec un motif (gardé dans l'historique et le journal d'activité).

## Côté client

- Lien personnel `/fidelite/…` : envoyé sur WhatsApp depuis la fiche client, ou via le QR du reçu.
- QR du comptoir (Paramètres → Fidélité → Imprimer) : un nouveau client s'inscrit avec son prénom et son numéro. Un numéro déjà connu ne donne pas accès à la carte : le client la demande au comptoir.
- Un lien qui a circulé peut être remplacé (« Nouveau lien » sur la fiche client).
```

Dans `README.md`, ajouter une ligne au tableau des modules :

```markdown
| Carte de fidélité à tampons (caisse, reçu, fiche client, page client publique) | `/parametres?onglet=fidelite`, `/fidelite/[token]` | ✅ |
```

- [ ] **Step 4: Vérification finale**

```bash
npm run check && npm run test && npm run format:check
```
Expected: tout est vert. Corriger le formatage avec `npm run format` si besoin.

- [ ] **Step 5: Commit**

```bash
git add scripts/seed.ts tests/e2e/fidelite.spec.ts docs/fidelite.md README.md
git commit -m "Fidélité : données de démo, test de bout en bout, documentation"
```

---

## Couverture du spec

| Exigence du spec | Tâche |
| --- | --- |
| 10 tampons, plafond 3 000, réglables | 3, 13 |
| 1 tampon par vente, prestations cochées | 1, 4, 5 |
| Pas de tampon : forfait, geste offert, récompense, avant lancement | 1, 5, 6 |
| Adhésion automatique, tous à zéro | 2 (jeton pour tous), 3 (lancement), 5 |
| Rien n'expire | 1 (aucune règle d'expiration) |
| Commission sur prix normal | 6, 7 |
| Carnet, solde = somme | 2, 5 |
| Annulation / remboursement / correction | 7 |
| Ajustement manuel motivé, propriétaire/gérant | 6, 8, 11 |
| Caisse : badge, bouton, une par vente, choix du client | 9 |
| Remise distincte (`loyalty_discount`) + coût | 2, 6, 14 |
| Reçu : progression + QR | 10 |
| Fiche client : solde, historique, WhatsApp, lien régénérable | 8, 11 |
| Carte publique sans données sensibles | 12 |
| QR du comptoir, numéro connu = pas d'accès, normalisation, anti-abus | 12, 13 |
| Journal d'audit | 3, 6, 8 |
| Tests unitaires, intégration, e2e, `npm run check` | 1, 3-12, 14, 15 |
