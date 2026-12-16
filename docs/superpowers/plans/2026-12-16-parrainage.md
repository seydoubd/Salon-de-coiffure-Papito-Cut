# Parrainage — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Quand un ami venu avec le lien d'un client (le filleul) paie sa première visite, le parrain gagne 1 tampon et le filleul gagne 1 tampon en plus de son tampon normal.

**Architecture:** Le parrainage s'écrit dans le carnet existant (`loyalty_entries`) avec deux nouveaux types de ligne, `REFERRAL` et `REFERRAL_REVERSAL`, toujours rattachés à la vente qualifiante. Une fonction idempotente `syncReferral(ctx, filleulId)` (nouveau service `src/server/services/referral.ts`) recalcule l'état voulu et écrit les écarts ; elle est appelée à la fin de `syncSaleStamp` (donc par toutes les fonctions de vente, sans toucher `sales.ts`) et après chaque changement de « Parrainé par ». Les règles pures (boucle, libellés, message WhatsApp) vivent dans `src/lib/domain/referral.ts`.

**Tech Stack:** Next.js 16 (App Router), TypeScript strict, Drizzle ORM + PostgreSQL, Zod 4, TanStack Query, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-parrainage-design.md` (construit sur `2026-12-16-carte-fidelite-design.md` et son plan `docs/superpowers/plans/2026-12-16-carte-fidelite.md`).

**Écarts assumés par rapport au spec (décisions prises en écrivant le plan) :**

1. **Colonne `referral_side` en plus de `referral_customer_id`.** Avec la seule colonne « l'autre personne », on ne peut pas distinguer, chez un client qui est à la fois filleul (de A) et parrain (de G), ses lignes « filleul » de ses lignes « parrain ». `syncReferral` doit pourtant retrouver exactement les lignes d'un parrainage. `referral_side` vaut `PARRAIN` ou `FILLEUL`, obligatoire sur les lignes de parrainage, nul sur les autres (contrainte CHECK).
2. **Les CHECK utilisent `kind::text`.** Le migrateur Drizzle applique toutes les migrations en attente dans **une seule transaction** ; or PostgreSQL refuse d'utiliser une valeur d'enum ajoutée (`ALTER TYPE ... ADD VALUE`) dans la transaction qui l'ajoute (« unsafe use of new value »). Comparer `kind::text` à des chaînes contourne le problème (vérifié sur la base de test). `drizzle-kit generate` produit bien le `DROP CONSTRAINT` + `ADD CONSTRAINT` (vérifié).
3. **`setReferrerAction` prend un objet** `{ customerId, referrerId, note? }`, comme `adjustLoyaltyAction`.
4. **Un parrain supprimé après coup ne fait pas perdre le parrainage déjà donné** : les garde-fous « non supprimé » s'appliquent quand on choisit le parrain (comptoir ou lien), pas au recalcul.
5. **Le lien rattache le filleul même si le parrainage est désactivé** (aucun tampon n'est alors donné, la mention « Invité par » n'est pas affichée) : cela reste inoffensif et garde l'information.
6. **Compteur à zéro** : « Tes parrainages : aucun ami venu pour l'instant ».
7. **Données de démo** : Mame Diarra est parrainée par Aïssatou. Les ventes de démo étant antérieures au lancement de la fidélité, son parrainage apparaît « en attente de sa 1re visite ».

---

## Carte des fichiers

| Fichier | Rôle |
| --- | --- |
| `src/lib/domain/referral.ts` (créé) | Règles pures : boucle, code, lien, message WhatsApp, compteur, libellés du carnet, nom court |
| `src/lib/domain/loyalty.ts` (modifié) | `referralEnabled` dans `LoyaltyConfig` (défaut `true`) |
| `src/lib/validators/loyalty.ts` (modifié) | `referralEnabled` dans les réglages, `referralCode` à l'inscription, `setReferrerSchema` |
| `src/server/db/schema.ts` (modifié) | `customers.referred_by_id`, `customers.referral_code`, `loyalty_entries.referral_customer_id`, `loyalty_entries.referral_side`, enum et CHECK étendus |
| `drizzle/0015_parrainage.sql` + `drizzle/meta/*` (générés) | Migration additive |
| `src/server/services/loyalty-ledger.ts` (créé) | `addEntry` partagé (sorti de `loyalty.ts`) |
| `src/server/services/referral.ts` (créé) | `syncReferral`, `setReferrer`, `regenerateReferralCode` |
| `src/server/services/loyalty.ts` (modifié) | `syncSaleStamp` appelle `syncReferral` ; réglage `referralEnabled` ; `joinLoyalty` lit le code parrain |
| `src/server/queries/loyalty.ts` (modifié) | `qualifyingSale`, `referralCount`, `referralGranted`, `getReferrerFirstName` ; parrainage dans caisse, fiche, carte publique |
| `src/server/actions/loyalty.ts`, `loyalty-public.ts` (modifiés) | `setReferrerAction`, `regenerateReferralCodeAction`, `referralCode` à l'inscription |
| `src/app/api/customers/[id]/loyalty/route.ts`, `src/hooks/use-customer-loyalty.ts` (modifiés) | `referralPending`, `canSetReferrer` |
| `src/lib/audit-labels.ts` (modifié) | Libellés `loyalty.referrer`, `loyalty.referral_code` |
| `src/components/customers/customer-search-dialog.tsx` (créé) | Fenêtre de recherche de client réutilisable |
| `src/components/loyalty/whatsapp.ts` (créé) | `whatsappHref` (sorti de `loyalty-panel.tsx`) |
| `src/components/loyalty/referral-section.tsx` (créé) | Bloc parrainage de la fiche client |
| `src/components/loyalty/loyalty-panel.tsx` (modifié) | Libellés du carnet, bloc parrainage |
| `src/components/loyalty/join-form.tsx`, `loyalty-settings-form.tsx` (modifiés) | Code parrain, interrupteur « Parrainage activé » |
| `src/components/pos/referrer-quick-pick.tsx` (créé), `cart-panel.tsx` (modifié) | « Parrainé par ? » et badge « 1re visite » en caisse |
| `src/app/fidelite/[token]/page.tsx`, `src/app/fidelite/rejoindre/[salonId]/page.tsx`, `src/app/(app)/clients/[id]/page.tsx` (modifiés) | Pages |
| `tests/unit/referral.test.ts`, `tests/integration/referral.test.ts`, `tests/e2e/parrainage.spec.ts` (créés), `tests/integration/loyalty-public.test.ts` (modifié) | Tests |
| `scripts/seed.ts`, `docs/fidelite.md` (modifiés) | Démo, documentation |

**Lots pour l'exécution par sous-agents :** Lot A = Tâches 1-2 ; Lot B = Tâches 3-4 ; Lot C = Tâches 5-6 ; Lot D = Tâches 7-8 ; Lot E = Tâches 9-11. Chaque lot ne dépend que des précédents.

**Commandes de référence :**
- Tests unitaires + intégration : `npx vitest run tests/unit tests/integration` (Postgres de test sur `localhost:5432`, `TEST_DATABASE_URL` dans `.env`).
- Types : `npx next typegen && npm run typecheck` (les erreurs dans `papito-main-fichiers-modifies/` existaient avant : les ignorer).
- Lire `AGENTS.md` : Next.js 16 diffère de la version connue (`params` et `searchParams` des pages sont des Promise ; voir `node_modules/next/dist/docs/01-app/01-getting-started/03-layouts-and-pages.md`).

---

### Task 1: Règles pures du parrainage et réglage `referralEnabled`

**Files:**
- Create: `src/lib/domain/referral.ts`
- Modify: `src/lib/domain/loyalty.ts:7-21`, `src/lib/validators/loyalty.ts`, `src/server/services/loyalty.ts:21-39`
- Test: `tests/unit/referral.test.ts`

- [ ] **Step 1: Écrire les tests** — créer `tests/unit/referral.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { DEFAULT_LOYALTY, loyaltyConfig } from "@/lib/domain/loyalty";
import {
  loyaltyEntryLabel,
  REFERRAL_CODE_RE,
  referralCountLabel,
  referralJoinPath,
  referralLoop,
  referralShareHref,
  referralShareMessage,
  shortName,
} from "@/lib/domain/referral";
import { joinLoyaltySchema, loyaltySettingsSchema } from "@/lib/validators/loyalty";

describe("referralLoop", () => {
  it("se parrainer soi-même est une boucle", () => expect(referralLoop("a", ["a"])).toBe(true));
  it("le client plus haut dans la chaîne du parrain est une boucle", () =>
    expect(referralLoop("a", ["c", "b", "a"])).toBe(true));
  it("une chaîne sans le client n'est pas une boucle", () => expect(referralLoop("a", ["c", "b"])).toBe(false));
  it("un parrain sans parrain n'est pas une boucle", () => expect(referralLoop("a", ["b"])).toBe(false));
});

describe("loyaltyEntryLabel", () => {
  it("garde les libellés des tampons", () => {
    expect(loyaltyEntryLabel({ kind: "EARN", referralSide: null, otherFirstName: null })).toBe("Tampon gagné");
    expect(loyaltyEntryLabel({ kind: "ADJUST", referralSide: null, otherFirstName: null })).toBe("Ajustement");
  });
  it("chez le parrain", () => {
    expect(loyaltyEntryLabel({ kind: "REFERRAL", referralSide: "PARRAIN", otherFirstName: "Moussa" })).toBe(
      "Parrainage de Moussa",
    );
    expect(
      loyaltyEntryLabel({ kind: "REFERRAL_REVERSAL", referralSide: "PARRAIN", otherFirstName: "Moussa" }),
    ).toBe("Parrainage de Moussa retiré");
  });
  it("chez le filleul", () => {
    expect(loyaltyEntryLabel({ kind: "REFERRAL", referralSide: "FILLEUL", otherFirstName: "Awa" })).toBe(
      "Bienvenue, parrainé par Awa",
    );
    expect(loyaltyEntryLabel({ kind: "REFERRAL_REVERSAL", referralSide: "FILLEUL", otherFirstName: "Awa" })).toBe(
      "Bienvenue retirée (parrainé par Awa)",
    );
  });
  it("l'autre personne effacée", () =>
    expect(loyaltyEntryLabel({ kind: "REFERRAL", referralSide: "PARRAIN", otherFirstName: null })).toBe(
      "Parrainage de un client",
    ));
});

describe("message WhatsApp", () => {
  const link = "https://salon.test/fidelite/rejoindre/s1?parrain=0123456789";
  it("contient le salon et le lien", () =>
    expect(referralShareMessage("Papito Cut", link)).toBe(
      `Viens te faire couper chez Papito Cut avec mon lien : tu gagnes un tampon fidélité en plus à ta première coupe, et moi aussi. ${link}`,
    ));
  it("ouvre WhatsApp sans destinataire, texte encodé", () => {
    const href = referralShareHref("Papito Cut", link);
    expect(href.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(href.slice("https://wa.me/?text=".length))).toBe(referralShareMessage("Papito Cut", link));
  });
});

describe("referralCountLabel", () => {
  it("0, 1 et plusieurs", () => {
    expect(referralCountLabel(0)).toBe("Tes parrainages : aucun ami venu pour l'instant");
    expect(referralCountLabel(1)).toBe("Tes parrainages : 1 ami venu");
    expect(referralCountLabel(3)).toBe("Tes parrainages : 3 amis venus");
  });
});

describe("lien et nom", () => {
  it("chemin du lien de parrainage", () =>
    expect(referralJoinPath("s1", "0123456789")).toBe("/fidelite/rejoindre/s1?parrain=0123456789"));
  it("code : 10 caractères hexadécimaux", () => {
    expect(REFERRAL_CODE_RE.test("0123456789")).toBe(true);
    expect(REFERRAL_CODE_RE.test("abcdef012")).toBe(false);
    expect(REFERRAL_CODE_RE.test("ABCDEF0123")).toBe(false);
  });
  it("prénom et initiale du nom", () => {
    expect(shortName({ firstName: "Awa", lastName: "Diop" })).toBe("Awa D.");
    expect(shortName({ firstName: "Awa", lastName: "" })).toBe("Awa");
  });
});

describe("réglages", () => {
  it("le parrainage est activé par défaut", () => {
    expect(DEFAULT_LOYALTY.referralEnabled).toBe(true);
    expect(loyaltyConfig({ enabled: true }).referralEnabled).toBe(true);
    expect(loyaltyConfig({ referralEnabled: false }).referralEnabled).toBe(false);
    expect(loyaltySettingsSchema.parse({ enabled: true, stampsForReward: 10, rewardCap: 3000 }).referralEnabled).toBe(
      true,
    );
  });
  it("un code parrain illisible est ignoré à l'inscription, jamais bloquant", () => {
    const base = { salonId: "5f0c6c3e-7d1a-4a57-9a43-1b2c3d4e5f60", firstName: "Ali", phone: "70 000 00 00" };
    expect(joinLoyaltySchema.parse({ ...base, referralCode: "pas un code" }).referralCode).toBeUndefined();
    expect(joinLoyaltySchema.parse({ ...base, referralCode: " 0123456789 " }).referralCode).toBe("0123456789");
    expect(joinLoyaltySchema.parse(base).referralCode).toBeUndefined();
    expect(joinLoyaltySchema.parse({ ...base, referralCode: "ABCDEF0123" }).referralCode).toBe("abcdef0123");
  });
});
```

- [ ] **Step 2: Vérifier l'échec**

Run: `npx vitest run tests/unit/referral.test.ts`
Expected: FAIL (« Cannot find module '@/lib/domain/referral' »).

- [ ] **Step 3: Créer `src/lib/domain/referral.ts`**

```ts
/**
 * Parrainage : règles pures, sans accès à la base.
 * Quand le filleul paie sa 1re visite (sa vente « qualifiante »), le parrain et le filleul gagnent chacun 1 tampon.
 */

/** Côté d'une ligne de parrainage dans le carnet : chez le parrain ou chez le filleul. */
export type ReferralSide = "PARRAIN" | "FILLEUL";

export type LoyaltyEntryKind =
  | "EARN"
  | "EARN_REVERSAL"
  | "REDEEM"
  | "REDEEM_REVERSAL"
  | "ADJUST"
  | "REFERRAL"
  | "REFERRAL_REVERSAL";

/** Code de parrainage : 10 caractères hexadécimaux minuscules. */
export const REFERRAL_CODE_RE = /^[0-9a-f]{10}$/;

/**
 * Choisir ce parrain créerait-il une boucle ?
 * `referrerChain` = le parrain proposé, puis son parrain, et ainsi de suite.
 */
export function referralLoop(customerId: string, referrerChain: readonly string[]): boolean {
  return referrerChain.includes(customerId);
}

/** Chemin de la page d'inscription avec le code du parrain. */
export function referralJoinPath(salonId: string, code: string): string {
  return `/fidelite/rejoindre/${salonId}?parrain=${code}`;
}

export function referralShareMessage(salonName: string, link: string): string {
  return `Viens te faire couper chez ${salonName} avec mon lien : tu gagnes un tampon fidélité en plus à ta première coupe, et moi aussi. ${link}`;
}

/** Lien WhatsApp sans destinataire : le client choisit l'ami à qui l'envoyer. */
export function referralShareHref(salonName: string, link: string): string {
  return `https://wa.me/?text=${encodeURIComponent(referralShareMessage(salonName, link))}`;
}

export function referralCountLabel(n: number): string {
  if (n <= 0) return "Tes parrainages : aucun ami venu pour l'instant";
  return n === 1 ? "Tes parrainages : 1 ami venu" : `Tes parrainages : ${n} amis venus`;
}

/** « Awa D. » : prénom et initiale du nom. */
export function shortName(p: { firstName: string; lastName?: string | null }): string {
  const initial = p.lastName?.trim()[0];
  return initial ? `${p.firstName} ${initial.toUpperCase()}.` : p.firstName;
}

const KIND_LABELS: Record<Exclude<LoyaltyEntryKind, "REFERRAL" | "REFERRAL_REVERSAL">, string> = {
  EARN: "Tampon gagné",
  EARN_REVERSAL: "Tampon retiré",
  REDEEM: "Coupe offerte utilisée",
  REDEEM_REVERSAL: "Coupe offerte rendue",
  ADJUST: "Ajustement",
};

/** Libellé d'une ligne du carnet (fiche client). */
export function loyaltyEntryLabel(e: {
  kind: LoyaltyEntryKind;
  referralSide: ReferralSide | null;
  otherFirstName: string | null;
}): string {
  const other = e.otherFirstName ?? "un client";
  if (e.kind === "REFERRAL") {
    return e.referralSide === "PARRAIN" ? `Parrainage de ${other}` : `Bienvenue, parrainé par ${other}`;
  }
  if (e.kind === "REFERRAL_REVERSAL") {
    return e.referralSide === "PARRAIN"
      ? `Parrainage de ${other} retiré`
      : `Bienvenue retirée (parrainé par ${other})`;
  }
  return KIND_LABELS[e.kind];
}
```

- [ ] **Step 4: Ajouter `referralEnabled` à la config** — dans `src/lib/domain/loyalty.ts`

Remplacer :

```ts
  /** Date ISO de la première activation : seules les ventes postérieures comptent. */
  launchedAt: string | null;
};

export const DEFAULT_LOYALTY: LoyaltyConfig = {
  enabled: false,
  stampsForReward: 10,
  rewardCap: 3000,
  launchedAt: null,
};
```

par :

```ts
  /** Date ISO de la première activation : seules les ventes postérieures comptent. */
  launchedAt: string | null;
  /** Parrainage : +1 tampon au parrain et au filleul à la 1re visite payée du filleul. */
  referralEnabled: boolean;
};

export const DEFAULT_LOYALTY: LoyaltyConfig = {
  enabled: false,
  stampsForReward: 10,
  rewardCap: 3000,
  launchedAt: null,
  referralEnabled: true,
};
```

- [ ] **Step 5: Validateurs** — remplacer tout le contenu de `src/lib/validators/loyalty.ts` par :

```ts
import { z } from "zod";
import { REFERRAL_CODE_RE } from "@/lib/domain/referral";
import { requiredText, uuid } from "./common";

export const loyaltySettingsSchema = z.object({
  enabled: z.boolean(),
  stampsForReward: z.coerce
    .number()
    .int()
    .min(2, { error: "2 tampons minimum" })
    .max(50, { error: "50 tampons maximum" }),
  rewardCap: z.coerce.number().int().min(1, { error: "Le plafond doit être d'au moins 1 FCFA" }).max(1_000_000),
  referralEnabled: z.boolean().default(true),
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
  /** Code du parrain (lien de parrainage). Un code illisible est ignoré, jamais bloquant. */
  referralCode: z.string().trim().toLowerCase().regex(REFERRAL_CODE_RE).optional().catch(undefined),
});

/** « Parrainé par » : `referrerId` nul retire le parrain. Le motif devient obligatoire après la 1re visite. */
export const setReferrerSchema = z.object({
  customerId: uuid,
  referrerId: uuid.nullable(),
  note: z.string().trim().max(200).optional(),
});
```

- [ ] **Step 6: Enregistrer le réglage** — dans `src/server/services/loyalty.ts`, fonction `updateLoyaltySettings`, remplacer :

```ts
  await audit(ctx, "loyalty.settings", "salon", ctx.salonId, {
    enabled: loyalty.enabled,
    stampsForReward: loyalty.stampsForReward,
    rewardCap: loyalty.rewardCap,
  });
```

par :

```ts
  await audit(ctx, "loyalty.settings", "salon", ctx.salonId, {
    enabled: loyalty.enabled,
    stampsForReward: loyalty.stampsForReward,
    rewardCap: loyalty.rewardCap,
    referralEnabled: loyalty.referralEnabled,
  });
```

(`input` contient déjà `referralEnabled` grâce au défaut Zod ; `loyaltyConfig({...input, launchedAt})` le garde.)

- [ ] **Step 7: Vérifier le succès**

Run: `npx vitest run tests/unit`
Expected: PASS (dont `tests/unit/loyalty.test.ts` : `loyaltyConfig({ enabled: true })` vaut toujours `{ ...DEFAULT_LOYALTY, enabled: true }`).

- [ ] **Step 8: Commit**

```bash
git add src/lib/domain/referral.ts src/lib/domain/loyalty.ts src/lib/validators/loyalty.ts src/server/services/loyalty.ts tests/unit/referral.test.ts
git commit -m "Parrainage : règles pures et réglage d'activation" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Schéma et migration `0015_parrainage`

**Files:**
- Modify: `src/server/db/schema.ts` (imports, `customers`, `loyaltyEntryKind`, `loyaltyEntries`)
- Create (généré): `drizzle/0015_parrainage.sql`, `drizzle/meta/0015_snapshot.json`, `drizzle/meta/_journal.json`
- Modify: `src/components/loyalty/loyalty-panel.tsx` (garder la compilation)

- [ ] **Step 1: Imports du schéma** — dans `src/server/db/schema.ts`, remplacer :

```ts
import type { LoyaltyConfig } from "@/lib/domain/loyalty";
import {
  bigint,
```

par :

```ts
import type { LoyaltyConfig } from "@/lib/domain/loyalty";
import type { ReferralSide } from "@/lib/domain/referral";
import {
  type AnyPgColumn,
  bigint,
```

- [ ] **Step 2: Colonnes du client** — dans la table `customers`, remplacer :

```ts
      .default(sql`replace(gen_random_uuid()::text, '-', '')`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [
    index("customers_salon_idx").on(t.salonId),
    index("customers_phone_idx").on(t.salonId, t.phone),
    uniqueIndex("customers_loyalty_token_unique").on(t.loyaltyToken),
  ],
```

par :

```ts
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
```

- [ ] **Step 3: Types de ligne du carnet** — remplacer :

```ts
  "REDEEM_REVERSAL",
  "ADJUST",
]);
```

par :

```ts
  "REDEEM_REVERSAL",
  "ADJUST",
  "REFERRAL",
  "REFERRAL_REVERSAL",
]);
```

- [ ] **Step 4: Colonnes et contraintes du carnet** — dans `loyaltyEntries`, remplacer :

```ts
    createdById: uuid("created_by_id").references(() => users.id),
    /** Date d'effet : celle de la vente pour un tampon gagné. */
```

par :

```ts
    createdById: uuid("created_by_id").references(() => users.id),
    /** Parrainage : l'autre personne (le filleul chez le parrain, le parrain chez le filleul). */
    referralCustomerId: uuid("referral_customer_id").references(() => customers.id, { onDelete: "set null" }),
    /** Parrainage : ligne du parrain ou du filleul. Nul pour les autres types. */
    referralSide: text("referral_side").$type<ReferralSide>(),
    /** Date d'effet : celle de la vente pour un tampon gagné. */
```

puis remplacer :

```ts
    check(
      "loyalty_entries_delta_sign",
      sql`(kind IN ('EARN', 'REDEEM_REVERSAL') AND delta > 0) OR (kind IN ('EARN_REVERSAL', 'REDEEM') AND delta < 0) OR kind = 'ADJUST'`,
    ),
    check("loyalty_entries_sale_required", sql`kind = 'ADJUST' OR sale_id IS NOT NULL`),
    check("loyalty_entries_adjust_note", sql`kind <> 'ADJUST' OR note IS NOT NULL`),
```

par :

```ts
    // `kind::text` : les valeurs REFERRAL* sont ajoutées dans la même transaction de migration,
    // et PostgreSQL refuse d'y comparer l'enum à une valeur toute neuve.
    check(
      "loyalty_entries_delta_sign",
      sql`(kind::text IN ('EARN', 'REDEEM_REVERSAL', 'REFERRAL') AND delta > 0) OR (kind::text IN ('EARN_REVERSAL', 'REDEEM', 'REFERRAL_REVERSAL') AND delta < 0) OR kind::text = 'ADJUST'`,
    ),
    // Couvre aussi REFERRAL et REFERRAL_REVERSAL : vente obligatoire.
    check("loyalty_entries_sale_required", sql`kind = 'ADJUST' OR sale_id IS NOT NULL`),
    check("loyalty_entries_adjust_note", sql`kind <> 'ADJUST' OR note IS NOT NULL`),
    check(
      "loyalty_entries_referral_side",
      sql`(kind::text IN ('REFERRAL', 'REFERRAL_REVERSAL')) = (referral_side IS NOT NULL) AND (referral_side IS NULL OR referral_side IN ('PARRAIN', 'FILLEUL'))`,
    ),
```

- [ ] **Step 5: Générer la migration**

```bash
npx drizzle-kit generate --name parrainage
```
Expected: `drizzle/0015_parrainage.sql` créé, `drizzle/meta/0015_snapshot.json` et `_journal.json` mis à jour.

- [ ] **Step 6: Relire la migration générée**

```bash
cat drizzle/0015_parrainage.sql
```
Expected (ordre exact possible différent, contenu identique) :

```sql
ALTER TYPE "public"."loyalty_entry_kind" ADD VALUE 'REFERRAL';--> statement-breakpoint
ALTER TYPE "public"."loyalty_entry_kind" ADD VALUE 'REFERRAL_REVERSAL';--> statement-breakpoint
ALTER TABLE "loyalty_entries" DROP CONSTRAINT "loyalty_entries_delta_sign";--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "referred_by_id" uuid;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "referral_code" text DEFAULT substr(replace(gen_random_uuid()::text, '-', ''), 1, 10) NOT NULL;--> statement-breakpoint
ALTER TABLE "loyalty_entries" ADD COLUMN "referral_customer_id" uuid;--> statement-breakpoint
ALTER TABLE "loyalty_entries" ADD COLUMN "referral_side" text;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_referred_by_id_customers_id_fk" FOREIGN KEY ("referred_by_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_referral_customer_id_customers_id_fk" FOREIGN KEY ("referral_customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "customers_referral_code_unique" ON "customers" USING btree ("salon_id","referral_code");--> statement-breakpoint
CREATE INDEX "customers_referred_by_idx" ON "customers" USING btree ("salon_id","referred_by_id");--> statement-breakpoint
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_referral_side" CHECK (...);--> statement-breakpoint
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_delta_sign" CHECK (...);
```

Points à vérifier : (a) le `DROP CONSTRAINT "loyalty_entries_delta_sign"` **et** le `ADD CONSTRAINT "loyalty_entries_delta_sign"` sont présents ; (b) les CHECK contiennent `kind::text`. Si `drizzle-kit` n'a pas produit le remplacement du CHECK (ancienne version), ajouter à la main à la fin du fichier :

```sql
--> statement-breakpoint
ALTER TABLE "loyalty_entries" DROP CONSTRAINT "loyalty_entries_delta_sign";--> statement-breakpoint
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_delta_sign" CHECK ((kind::text IN ('EARN', 'REDEEM_REVERSAL', 'REFERRAL') AND delta > 0) OR (kind::text IN ('EARN_REVERSAL', 'REDEEM', 'REFERRAL_REVERSAL') AND delta < 0) OR kind::text = 'ADJUST');
```

Ne jamais écrire `kind IN ('REFERRAL', ...)` sans `::text` : l'application des migrations (une seule transaction) échouerait avec « unsafe use of new value "REFERRAL" ».

- [ ] **Step 7: Appliquer toutes les migrations d'un coup sur la base de test**

```bash
DIRECT_URL="postgresql://postgres:postgres@localhost:5432/salon_test" npx tsx scripts/reset.ts
```
Expected: `✓ Base réinitialisée` (0000 à 0015 dans une seule transaction, sans erreur).

- [ ] **Step 8: Garder la compilation de la fiche client** — le nouvel enum casse l'index `KIND_LABELS[e.kind]` de `src/components/loyalty/loyalty-panel.tsx`. Dans ce fichier, supprimer le bloc :

```ts
const KIND_LABELS = {
  EARN: "Tampon gagné",
  EARN_REVERSAL: "Tampon retiré",
  REDEEM: "Coupe offerte utilisée",
  REDEEM_REVERSAL: "Coupe offerte rendue",
  ADJUST: "Ajustement",
} as const;
```

ajouter l'import :

```ts
import { loyaltyEntryLabel } from "@/lib/domain/referral";
```

et remplacer :

```tsx
                  <span className="font-semibold">{KIND_LABELS[e.kind]}</span>
```

par :

```tsx
                  <span className="font-semibold">
                    {loyaltyEntryLabel({ kind: e.kind, referralSide: null, otherFirstName: null })}
                  </span>
```

(La Tâche 8 passera la vraie ligne une fois la requête enrichie.)

- [ ] **Step 9: Vérifier**

```bash
npx next typegen && npm run typecheck
npx vitest run tests/unit tests/integration
```
Expected: aucune nouvelle erreur de type ; tous les tests passent (les tests de fidélité existants n'utilisent pas les nouvelles colonnes).

- [ ] **Step 10: Commit**

```bash
git add src/server/db/schema.ts drizzle/0015_parrainage.sql drizzle/meta/0015_snapshot.json drizzle/meta/_journal.json src/components/loyalty/loyalty-panel.tsx
git commit -m "Parrainage : schéma et migration" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Les tampons de parrainage (`syncReferral`)

**Files:**
- Create: `src/server/services/loyalty-ledger.ts`, `src/server/services/referral.ts`
- Modify: `src/server/services/loyalty.ts` (supprimer `addEntry` local, brancher `syncReferral` dans `syncSaleStamp`), `src/server/queries/loyalty.ts` (`qualifyingSale`)
- Test: `tests/integration/referral.test.ts`

- [ ] **Step 1: Écrire les tests** — créer `tests/integration/referral.test.ts`

```ts
import { and, eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { customers, loyaltyEntries, services } from "@/server/db/schema";
import { loyaltyBalance } from "@/server/queries/loyalty";
import { openRegister } from "@/server/services/cash";
import { adjustLoyalty, updateLoyaltySettings } from "@/server/services/loyalty";
import { syncReferral } from "@/server/services/referral";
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
      and(
        eq(loyaltyEntries.customerId, customerId),
        inArray(loyaltyEntries.kind, ["REFERRAL", "REFERRAL_REVERSAL"]),
      ),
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
    await inTx(f.ownerCtx, (ctx) =>
      correctSale(ctx, { saleId: s.id, customerId: autre.id, reason: "Mauvais client" }),
    );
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
```

- [ ] **Step 2: Vérifier l'échec**

Run: `npx vitest run tests/integration/referral.test.ts`
Expected: FAIL (« Cannot find module '@/server/services/referral' »).

- [ ] **Step 3: Carnet partagé** — créer `src/server/services/loyalty-ledger.ts`

```ts
import type { ReferralSide } from "@/lib/domain/referral";
import { loyaltyEntries } from "@/server/db/schema";
import type { ServiceContext } from "./context";

export type EntryKind = (typeof loyaltyEntries.$inferInsert)["kind"];

/** Écrit une ligne du carnet de fidélité (jamais modifiée ni supprimée ensuite). */
export async function addEntry(
  ctx: ServiceContext,
  v: {
    customerId: string;
    delta: number;
    kind: EntryKind;
    occurredAt: Date;
    saleId?: string | null;
    note?: string | null;
    referralCustomerId?: string | null;
    referralSide?: ReferralSide | null;
  },
) {
  await ctx.db.insert(loyaltyEntries).values({
    salonId: ctx.salonId,
    customerId: v.customerId,
    delta: v.delta,
    kind: v.kind,
    saleId: v.saleId ?? null,
    note: v.note ?? null,
    referralCustomerId: v.referralCustomerId ?? null,
    referralSide: v.referralSide ?? null,
    createdById: ctx.userId,
    occurredAt: v.occurredAt,
  });
}
```

- [ ] **Step 4: Vente qualifiante** — dans `src/server/queries/loyalty.ts`, remplacer la première ligne d'import :

```ts
import { and, desc, eq, isNull, sql } from "drizzle-orm";
```

par :

```ts
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
```

puis ajouter, juste après `getLoyaltySettings` :

```ts
/**
 * Vente qualifiante du parrainage : la plus ancienne vente du client dont le tampon est actuellement acquis
 * (EARN − EARN_REVERSAL > 0). Une vente annulée, remboursée ou réattribuée n'en est plus une.
 */
export async function qualifyingSale(
  x: Executor,
  salonId: string,
  customerId: string,
): Promise<{ id: string; createdAt: Date } | null> {
  const [row] = await x
    .select({ id: sales.id, createdAt: sales.createdAt })
    .from(loyaltyEntries)
    .innerJoin(sales, eq(sales.id, loyaltyEntries.saleId))
    .where(
      and(
        eq(loyaltyEntries.salonId, salonId),
        eq(loyaltyEntries.customerId, customerId),
        inArray(loyaltyEntries.kind, ["EARN", "EARN_REVERSAL"]),
      ),
    )
    .groupBy(sales.id, sales.createdAt)
    .having(sql`sum(${loyaltyEntries.delta}) > 0`)
    .orderBy(asc(sales.createdAt), asc(sales.id))
    .limit(1);
  return row ?? null;
}
```

- [ ] **Step 5: Le recalcul** — créer `src/server/services/referral.ts`

```ts
import { and, eq, inArray, or, sql } from "drizzle-orm";
import type { ReferralSide } from "@/lib/domain/referral";
import { customers, loyaltyEntries } from "@/server/db/schema";
import { getLoyaltySettings, qualifyingSale } from "@/server/queries/loyalty";
import type { ServiceContext } from "./context";
import { addEntry } from "./loyalty-ledger";

type ReferralKey = { customerId: string; saleId: string | null; side: ReferralSide | null; otherId: string | null };
const keyOf = (k: ReferralKey) => `${k.customerId}|${k.saleId}|${k.side}|${k.otherId}`;

/**
 * Remet le parrainage d'un filleul en accord avec son état actuel (idempotent).
 * État voulu : si le filleul a un parrain et une vente qualifiante, +1 au parrain et +1 au filleul sur cette vente.
 * Les lignes en trop sont contrepassées ; les manquantes sont écrites si le programme et le parrainage sont actifs,
 * ou si le parrainage était déjà donné (il se déplace, il n'est jamais créé programme coupé).
 */
export async function syncReferral(ctx: ServiceContext, filleulId: string) {
  // Deux recalculs simultanés du même filleul ne donnent pas deux fois les tampons.
  await ctx.db.execute(sql`select pg_advisory_xact_lock(hashtext(${"referral:" + filleulId}))`);

  const [filleul] = await ctx.db
    .select({ id: customers.id, referredById: customers.referredById })
    .from(customers)
    .where(and(eq(customers.id, filleulId), eq(customers.salonId, ctx.salonId)));
  if (!filleul) return;

  // Parrain valide = client du même salon. Supprimé après coup, il garde le parrainage déjà donné.
  let parrainId: string | null = null;
  if (filleul.referredById) {
    const [p] = await ctx.db
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.id, filleul.referredById), eq(customers.salonId, ctx.salonId)));
    parrainId = p?.id ?? null;
  }
  const sale = parrainId ? await qualifyingSale(ctx.db, ctx.salonId, filleulId) : null;
  const wanted: ReferralKey[] =
    parrainId && sale
      ? [
          { customerId: parrainId, saleId: sale.id, side: "PARRAIN", otherId: filleulId },
          { customerId: filleulId, saleId: sale.id, side: "FILLEUL", otherId: parrainId },
        ]
      : [];

  // Lignes de ce parrainage : celles du filleul côté FILLEUL, et celles de ses parrains (actuel ou anciens) côté PARRAIN.
  const held = await ctx.db
    .select({
      customerId: loyaltyEntries.customerId,
      saleId: loyaltyEntries.saleId,
      side: loyaltyEntries.referralSide,
      otherId: loyaltyEntries.referralCustomerId,
      net: sql`coalesce(sum(${loyaltyEntries.delta}), 0)`.mapWith(Number),
    })
    .from(loyaltyEntries)
    .where(
      and(
        eq(loyaltyEntries.salonId, ctx.salonId),
        inArray(loyaltyEntries.kind, ["REFERRAL", "REFERRAL_REVERSAL"]),
        or(
          and(eq(loyaltyEntries.customerId, filleulId), eq(loyaltyEntries.referralSide, "FILLEUL")),
          and(eq(loyaltyEntries.referralCustomerId, filleulId), eq(loyaltyEntries.referralSide, "PARRAIN")),
        ),
      ),
    )
    .groupBy(
      loyaltyEntries.customerId,
      loyaltyEntries.saleId,
      loyaltyEntries.referralSide,
      loyaltyEntries.referralCustomerId,
    );

  const now = new Date();
  const wantedKeys = new Set(wanted.map(keyOf));
  for (const h of held) {
    if (h.net > 0 && !wantedKeys.has(keyOf(h))) {
      await addEntry(ctx, {
        customerId: h.customerId,
        delta: -h.net,
        kind: "REFERRAL_REVERSAL",
        saleId: h.saleId,
        occurredAt: now,
        referralSide: h.side,
        referralCustomerId: h.otherId,
      });
    }
  }

  if (!sale || wanted.length === 0) return;
  const config = await getLoyaltySettings(ctx.salonId, ctx.db);
  const alreadyGranted = held.some((h) => h.net > 0);
  if (!(config.enabled && config.referralEnabled) && !alreadyGranted) return;
  for (const w of wanted) {
    if (held.some((h) => h.net > 0 && keyOf(h) === keyOf(w))) continue;
    await addEntry(ctx, {
      customerId: w.customerId,
      delta: 1,
      kind: "REFERRAL",
      saleId: w.saleId,
      occurredAt: sale.createdAt,
      referralSide: w.side,
      referralCustomerId: w.otherId,
    });
  }
}
```

- [ ] **Step 6: Brancher dans `syncSaleStamp`** — dans `src/server/services/loyalty.ts` :

(a) Supprimer le bloc local, de `type EntryKind = (typeof loyaltyEntries.$inferInsert)["kind"];` jusqu'à la fin de la fonction `async function addEntry(...) { ... }` inclus.

(b) Ajouter aux imports :

```ts
import { addEntry } from "./loyalty-ledger";
import { syncReferral } from "./referral";
```

(c) À la fin de `syncSaleStamp`, remplacer :

```ts
  if (target && !alreadyHeld && (config.enabled || movesExisting)) {
    await addEntry(ctx, { customerId: target, delta: 1, kind: "EARN", saleId, occurredAt: sale.createdAt });
  }
}
```

par :

```ts
  if (target && !alreadyHeld && (config.enabled || movesExisting)) {
    await addEntry(ctx, { customerId: target, delta: 1, kind: "EARN", saleId, occurredAt: sale.createdAt });
  }

  // Parrainage : la vente qualifiante du client actuel, ou de l'ancien client d'une correction, a pu changer.
  // Ordre stable des verrous : pas d'interblocage entre deux corrections croisées.
  const touched = new Set(held.map((h) => h.customerId));
  if (sale.customerId) touched.add(sale.customerId);
  for (const customerId of [...touched].sort()) await syncReferral(ctx, customerId);
}
```

(`loyaltyEntries` reste importé : `syncSaleStamp`, `reverseSaleReward` et `saleHasReward` l'utilisent.)

- [ ] **Step 7: Vérifier le succès**

Run: `npx vitest run tests/integration/referral.test.ts tests/integration/loyalty.test.ts`
Expected: PASS (les tests de fidélité existants restent verts).

- [ ] **Step 8: Commit**

```bash
git add src/server/services/loyalty-ledger.ts src/server/services/referral.ts src/server/services/loyalty.ts src/server/queries/loyalty.ts tests/integration/referral.test.ts
git commit -m "Parrainage : un tampon au parrain et au filleul à la 1re visite payée" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Choisir le parrain, régénérer le code, actions

**Files:**
- Modify: `src/server/services/referral.ts` (imports, `setReferrer`, `referrerChain`, `regenerateReferralCode`), `src/server/actions/loyalty.ts`, `src/lib/audit-labels.ts`
- Test: `tests/integration/referral.test.ts` (nouveau `describe`)

- [ ] **Step 1: Écrire les tests** — dans `tests/integration/referral.test.ts`, remplacer les imports :

```ts
import { and, eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { customers, loyaltyEntries, services } from "@/server/db/schema";
import { loyaltyBalance } from "@/server/queries/loyalty";
import { openRegister } from "@/server/services/cash";
import { adjustLoyalty, updateLoyaltySettings } from "@/server/services/loyalty";
import { syncReferral } from "@/server/services/referral";
```

par :

```ts
import { and, desc, eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { auditLogs, customers, loyaltyEntries, salons, services } from "@/server/db/schema";
import { loyaltyBalance } from "@/server/queries/loyalty";
import { openRegister } from "@/server/services/cash";
import { adjustLoyalty, updateLoyaltySettings } from "@/server/services/loyalty";
import { regenerateReferralCode, setReferrer, syncReferral } from "@/server/services/referral";
```

puis ajouter à la fin du fichier :

```ts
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
    await expect(
      inTx(f.cashierCtx, (ctx) => setReferrer(ctx, { customerId: c.id, referrerId: c.id })),
    ).rejects.toThrow(/propre parrain/);
  });

  it("refuse une boucle dans la chaîne des parrains", async () => {
    const a = await newCustomer("BoucleA");
    const b = await newCustomer("BoucleB", a.id);
    const c = await newCustomer("BoucleC", b.id);
    await expect(
      inTx(f.cashierCtx, (ctx) => setReferrer(ctx, { customerId: a.id, referrerId: c.id })),
    ).rejects.toThrow(/boucle/);
  });

  it("refuse un parrain supprimé ou d'un autre salon", async () => {
    const filleul = await newCustomer("FilleulD");
    const supprime = await newCustomer("Supprime");
    await db.update(customers).set({ deletedAt: new Date() }).where(eq(customers.id, supprime.id));
    await expect(
      inTx(f.cashierCtx, (ctx) => setReferrer(ctx, { customerId: filleul.id, referrerId: supprime.id })),
    ).rejects.toThrow(/Parrain introuvable/);
    const [autreSalon] = await db.insert(salons).values({ name: "Autre salon" }).returning();
    const [ailleurs] = await db
      .insert(customers)
      .values({ salonId: autreSalon.id, firstName: "Ailleurs" })
      .returning();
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

  it("parrainage désactivé : changer le parrain déplace quand même le tampon déjà donné", async () => {
    const a = await newCustomer("ParrainE");
    const b = await newCustomer("ParrainF");
    const filleul = await newCustomer("FilleulE", a.id);
    await sell(filleul.id);
    await settings(false);
    try {
      await inTx(f.ownerCtx, (ctx) =>
        setReferrer(ctx, { customerId: filleul.id, referrerId: b.id, note: "Erreur au comptoir" }),
      );
      expect(await balance(a.id)).toBe(0);
      expect(await balance(b.id)).toBe(1);
      expect(await balance(filleul.id)).toBe(2);
    } finally {
      await settings(true);
    }
  });

  it("un nouveau code de parrainage remplace l'ancien", async () => {
    const c = await newCustomer("CodeA");
    const code = await inTx(f.ownerCtx, (ctx) => regenerateReferralCode(ctx, c.id));
    expect(code).toMatch(/^[0-9a-f]{10}$/);
    expect(code).not.toBe(c.referralCode);
  });
});
```

- [ ] **Step 2: Vérifier l'échec**

Run: `npx vitest run tests/integration/referral.test.ts`
Expected: FAIL (`setReferrer` et `regenerateReferralCode` ne sont pas exportés).

- [ ] **Step 3: Imports du service** — dans `src/server/services/referral.ts`, remplacer le bloc d'imports par :

```ts
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { z } from "zod";
import { can } from "@/lib/domain/permissions";
import { referralLoop, type ReferralSide } from "@/lib/domain/referral";
import { setReferrerSchema } from "@/lib/validators/loyalty";
import type { Executor } from "@/server/db";
import { customers, loyaltyEntries } from "@/server/db/schema";
import { getLoyaltySettings, qualifyingSale } from "@/server/queries/loyalty";
import { audit } from "./audit";
import { DomainError, type ServiceContext } from "./context";
import { addEntry } from "./loyalty-ledger";
```

- [ ] **Step 4: Ajouter à la fin de `src/server/services/referral.ts`**

```ts
/** Le parrain proposé, puis son parrain, et ainsi de suite (100 niveaux au plus). */
async function referrerChain(x: Executor, salonId: string, startId: string): Promise<string[]> {
  const rows = await x.execute<{ id: string }>(sql`
    with recursive chain(id, depth) as (
      select ${startId}::uuid, 0
      union all
      select c.referred_by_id, chain.depth + 1
      from customers c join chain on c.id = chain.id
      where c.salon_id = ${salonId} and c.referred_by_id is not null and chain.depth < 100
    )
    select id from chain`);
  return Array.from(rows, (r) => r.id);
}

/**
 * « Parrainé par » (choisir, changer ou retirer).
 * Tant que le client n'a aucune vente qualifiante : toute personne avec `customers.manage` (contrôlé par l'action).
 * Ensuite : propriétaire ou gérant (`loyalty.adjust`), motif obligatoire ; les tampons de parrainage suivent.
 */
export async function setReferrer(ctx: ServiceContext, raw: z.input<typeof setReferrerSchema>) {
  const input = setReferrerSchema.parse(raw);
  const [c] = await ctx.db
    .select({ id: customers.id, firstName: customers.firstName, referredById: customers.referredById })
    .from(customers)
    .where(and(eq(customers.id, input.customerId), eq(customers.salonId, ctx.salonId), isNull(customers.deletedAt)))
    .for("update");
  if (!c) throw new DomainError("Client introuvable.");
  if ((c.referredById ?? null) === input.referrerId) return;

  let referrerName: string | null = null;
  if (input.referrerId) {
    if (input.referrerId === c.id) throw new DomainError("Un client ne peut pas être son propre parrain.");
    const [p] = await ctx.db
      .select({ id: customers.id, firstName: customers.firstName })
      .from(customers)
      .where(
        and(eq(customers.id, input.referrerId), eq(customers.salonId, ctx.salonId), isNull(customers.deletedAt)),
      );
    if (!p) throw new DomainError("Parrain introuvable.");
    if (referralLoop(c.id, await referrerChain(ctx.db, ctx.salonId, p.id))) {
      throw new DomainError(`${p.firstName} a déjà été parrainé, directement ou non, par ce client : boucle impossible.`);
    }
    referrerName = p.firstName;
  }

  const note = input.note?.trim() || null;
  if (await qualifyingSale(ctx.db, ctx.salonId, c.id)) {
    if (!can(ctx.role, "loyalty.adjust")) {
      throw new DomainError("Ce client est déjà venu : seul le propriétaire ou le gérant peut changer son parrain.");
    }
    if (!note || note.length < 3) throw new DomainError("Indiquez le motif du changement.");
  }

  let previousName: string | null = null;
  if (c.referredById) {
    const [prev] = await ctx.db
      .select({ firstName: customers.firstName })
      .from(customers)
      .where(eq(customers.id, c.referredById));
    previousName = prev?.firstName ?? null;
  }

  await ctx.db
    .update(customers)
    .set({ referredById: input.referrerId })
    .where(eq(customers.id, c.id));
  await audit(ctx, "loyalty.referrer", "customer", c.id, {
    customer: c.firstName,
    from: previousName,
    to: referrerName,
    note,
  });
  await syncReferral(ctx, c.id);
}

/** Nouveau code de parrainage : l'ancien lien ne rattache plus personne. */
export async function regenerateReferralCode(ctx: ServiceContext, customerId: string): Promise<string> {
  const [row] = await ctx.db
    .update(customers)
    .set({ referralCode: sql`substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)` })
    .where(and(eq(customers.id, customerId), eq(customers.salonId, ctx.salonId)))
    .returning({ code: customers.referralCode, firstName: customers.firstName });
  if (!row) throw new DomainError("Client introuvable.");
  await audit(ctx, "loyalty.referral_code", "customer", customerId, { customer: row.firstName });
  return row.code;
}
```

- [ ] **Step 5: Actions** — remplacer tout le contenu de `src/server/actions/loyalty.ts` par :

```ts
"use server";
import type { z } from "zod";
import type { adjustLoyaltySchema, LoyaltySettingsInput, setReferrerSchema } from "@/lib/validators/loyalty";
import { adjustLoyalty, regenerateLoyaltyToken, updateLoyaltySettings } from "@/server/services/loyalty";
import { regenerateReferralCode, setReferrer } from "@/server/services/referral";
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

/** « Parrainé par » : `customers.manage` ici ; après la 1re visite, le service exige en plus `loyalty.adjust` et un motif. */
export async function setReferrerAction(input: z.input<typeof setReferrerSchema>) {
  return runAction("customers.manage", (ctx) => setReferrer(ctx, input));
}

export async function regenerateReferralCodeAction(customerId: string) {
  return runAction("loyalty.adjust", (ctx) => regenerateReferralCode(ctx, customerId));
}
```

- [ ] **Step 6: Libellés du journal** — dans `src/lib/audit-labels.ts`, remplacer :

```ts
  "loyalty.link": "Nouveau lien de carte fidélité",
```

par :

```ts
  "loyalty.link": "Nouveau lien de carte fidélité",
  "loyalty.referrer": "Parrain modifié",
  "loyalty.referral_code": "Nouveau code de parrainage",
```

- [ ] **Step 7: Vérifier le succès**

Run: `npx vitest run tests/integration/referral.test.ts && npx next typegen && npm run typecheck`
Expected: PASS ; aucune nouvelle erreur de type.

- [ ] **Step 8: Commit**

```bash
git add src/server/services/referral.ts src/server/actions/loyalty.ts src/lib/audit-labels.ts tests/integration/referral.test.ts
git commit -m "Parrainage : choisir le parrain, garde-fous et code régénérable" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Inscription par le lien de parrainage (serveur)

**Files:**
- Modify: `src/server/services/loyalty.ts` (`joinLoyalty`), `src/server/actions/loyalty-public.ts`
- Test: `tests/integration/loyalty-public.test.ts`

- [ ] **Step 1: Écrire les tests** — dans `tests/integration/loyalty-public.test.ts`, remplacer la première ligne :

```ts
import { eq, sql } from "drizzle-orm";
```

par :

```ts
import { and, eq, sql } from "drizzle-orm";
```

puis ajouter à la fin du fichier :

```ts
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
});
```

- [ ] **Step 2: Vérifier l'échec**

Run: `npx vitest run tests/integration/loyalty-public.test.ts`
Expected: FAIL sur « un nouveau numéro est rattaché au parrain » (`referredById` vaut `null`).

- [ ] **Step 3: Lire le code dans `joinLoyalty`** — dans `src/server/services/loyalty.ts`, remplacer :

```ts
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
```

par :

```ts
  if (existing) return { status: "existing" };

  // Lien de parrainage : un code inconnu ou d'un client supprimé ne rattache simplement à personne.
  let referredById: string | null = null;
  if (input.referralCode) {
    const [referrer] = await x
      .select({ id: customers.id })
      .from(customers)
      .where(
        and(
          eq(customers.salonId, input.salonId),
          eq(customers.referralCode, input.referralCode),
          isNull(customers.deletedAt),
        ),
      )
      .limit(1);
    referredById = referrer?.id ?? null;
  }

  const [created] = await x
    .insert(customers)
    .values({
      salonId: input.salonId,
      firstName: input.firstName,
      phone: formatPhone(key),
      marketingConsent: input.consent,
      referredById,
    })
    .returning({ token: customers.loyaltyToken });
```

- [ ] **Step 4: Action publique** — dans `src/server/actions/loyalty-public.ts`, remplacer :

```ts
  consent: boolean;
  website?: string;
}) {
```

par :

```ts
  consent: boolean;
  website?: string;
  /** Code du parrain lu dans le lien (`?parrain=`). */
  referralCode?: string;
}) {
```

- [ ] **Step 5: Vérifier le succès**

Run: `npx vitest run tests/integration/loyalty-public.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/server/services/loyalty.ts src/server/actions/loyalty-public.ts tests/integration/loyalty-public.test.ts
git commit -m "Parrainage : inscription par le lien du parrain" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Lectures — caisse, fiche client, carte publique

**Files:**
- Modify: `src/server/queries/loyalty.ts`, `src/app/api/customers/[id]/loyalty/route.ts`, `src/hooks/use-customer-loyalty.ts`
- Test: `tests/integration/referral.test.ts` (nouveau `describe`)

- [ ] **Step 1: Écrire les tests** — dans `tests/integration/referral.test.ts`, remplacer :

```ts
import { loyaltyBalance } from "@/server/queries/loyalty";
```

par :

```ts
import {
  getCustomerLoyalty,
  getPosLoyalty,
  getPublicLoyaltyCard,
  getReferrerFirstName,
  loyaltyBalance,
} from "@/server/queries/loyalty";
```

puis ajouter à la fin du fichier :

```ts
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
```

- [ ] **Step 2: Vérifier l'échec**

Run: `npx vitest run tests/integration/referral.test.ts`
Expected: FAIL (`getReferrerFirstName` absent ; `getPosLoyalty` n'a pas de `canSetReferrer`).

- [ ] **Step 3: Imports des requêtes** — dans `src/server/queries/loyalty.ts`, remplacer le bloc d'imports par :

```ts
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Role } from "@/lib/domain/constants";
import { loyaltyConfig, loyaltyProgress, type LoyaltyConfig } from "@/lib/domain/loyalty";
import { can } from "@/lib/domain/permissions";
import { REFERRAL_CODE_RE } from "@/lib/domain/referral";
import { db, type Executor } from "@/server/db";
import { customers, loyaltyEntries, sales, salons, users } from "@/server/db/schema";
```

- [ ] **Step 4: Petites lectures du parrainage** — ajouter après `qualifyingSale` :

```ts
/** Nombre de filleuls dont le parrainage est actuellement donné à ce parrain. */
export async function referralCount(x: Executor, salonId: string, parrainId: string): Promise<number> {
  const rows = await x
    .select({ filleulId: loyaltyEntries.referralCustomerId })
    .from(loyaltyEntries)
    .where(
      and(
        eq(loyaltyEntries.salonId, salonId),
        eq(loyaltyEntries.customerId, parrainId),
        eq(loyaltyEntries.referralSide, "PARRAIN"),
      ),
    )
    .groupBy(loyaltyEntries.referralCustomerId)
    .having(sql`sum(${loyaltyEntries.delta}) > 0`);
  return rows.length;
}

/** Le filleul a-t-il actuellement son tampon de bienvenue ? */
export async function referralGranted(x: Executor, salonId: string, filleulId: string): Promise<boolean> {
  const [row] = await x
    .select({ net: sql`coalesce(sum(${loyaltyEntries.delta}), 0)`.mapWith(Number) })
    .from(loyaltyEntries)
    .where(
      and(
        eq(loyaltyEntries.salonId, salonId),
        eq(loyaltyEntries.customerId, filleulId),
        eq(loyaltyEntries.referralSide, "FILLEUL"),
      ),
    );
  return (row?.net ?? 0) > 0;
}

/** Page d'inscription : prénom du parrain d'un code valide (jamais son nom ni son numéro). */
export async function getReferrerFirstName(salonId: string, code: string): Promise<string | null> {
  if (!REFERRAL_CODE_RE.test(code)) return null;
  const [p] = await db
    .select({ firstName: customers.firstName })
    .from(customers)
    .where(and(eq(customers.salonId, salonId), eq(customers.referralCode, code), isNull(customers.deletedAt)))
    .limit(1);
  return p?.firstName ?? null;
}
```

- [ ] **Step 5: Caisse** — remplacer toute la fonction `getPosLoyalty` par :

```ts
/** Ce que la caisse doit savoir du client sélectionné. */
export async function getPosLoyalty(salonId: string, customerId: string, role: Role) {
  const config = await getLoyaltySettings(salonId);
  const progress = loyaltyProgress(await loyaltyBalance(db, salonId, customerId), config.stampsForReward);
  const [c] = await db
    .select({ referredById: customers.referredById })
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.salonId, salonId)));
  let referralPending = false;
  let canSetReferrer = false;
  if (c && config.enabled && config.referralEnabled) {
    if (c.referredById) referralPending = !(await referralGranted(db, salonId, customerId));
    else canSetReferrer = can(role, "customers.manage") && !(await qualifyingSale(db, salonId, customerId));
  }
  return {
    enabled: config.enabled,
    stampsForReward: config.stampsForReward,
    rewardCap: config.rewardCap,
    ...progress,
    /** Filleul dont le parrainage n'est pas encore donné : « 1re visite : +1 tampon parrainage ». */
    referralPending,
    /** « Parrainé par ? » : client sans parrain et jamais venu. */
    canSetReferrer,
  };
}
```

- [ ] **Step 6: Fiche client** — remplacer toute la fonction `getCustomerLoyalty` par :

```ts
/** Bloc Fidélité de la fiche client : solde, lien, 50 derniers mouvements, parrainage. */
export async function getCustomerLoyalty(salonId: string, customerId: string) {
  const config = await getLoyaltySettings(salonId);
  const [c] = await db
    .select({
      token: customers.loyaltyToken,
      referralCode: customers.referralCode,
      referredById: customers.referredById,
    })
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.salonId, salonId)));
  if (!c) return null;
  const other = alias(customers, "other");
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
      referralSide: loyaltyEntries.referralSide,
      otherFirstName: other.firstName,
    })
    .from(loyaltyEntries)
    .leftJoin(sales, eq(sales.id, loyaltyEntries.saleId))
    .leftJoin(users, eq(users.id, loyaltyEntries.createdById))
    .leftJoin(other, eq(other.id, loyaltyEntries.referralCustomerId))
    .where(and(eq(loyaltyEntries.salonId, salonId), eq(loyaltyEntries.customerId, customerId)))
    .orderBy(desc(loyaltyEntries.occurredAt), desc(loyaltyEntries.createdAt))
    .limit(50);

  const [referrer] = c.referredById
    ? await db
        .select({ id: customers.id, firstName: customers.firstName, lastName: customers.lastName })
        .from(customers)
        .where(and(eq(customers.id, c.referredById), eq(customers.salonId, salonId)))
    : [];
  const filleuls = await db
    .select({ id: customers.id, firstName: customers.firstName, lastName: customers.lastName })
    .from(customers)
    .where(and(eq(customers.salonId, salonId), eq(customers.referredById, customerId), isNull(customers.deletedAt)))
    .orderBy(desc(customers.createdAt))
    .limit(100);
  // Date de venue = date de la vente qualifiante, pour les parrainages actuellement donnés.
  const granted = await db
    .select({
      filleulId: loyaltyEntries.referralCustomerId,
      at: sql`max(${loyaltyEntries.occurredAt}) filter (where ${loyaltyEntries.kind} = 'REFERRAL')`.mapWith(
        (v: string | Date | null) => (v ? new Date(v) : null),
      ),
    })
    .from(loyaltyEntries)
    .where(
      and(
        eq(loyaltyEntries.salonId, salonId),
        eq(loyaltyEntries.customerId, customerId),
        eq(loyaltyEntries.referralSide, "PARRAIN"),
      ),
    )
    .groupBy(loyaltyEntries.referralCustomerId)
    .having(sql`sum(${loyaltyEntries.delta}) > 0`);
  const cameAt = new Map(granted.map((g) => [g.filleulId, g.at]));

  return {
    config,
    token: c.token,
    progress: loyaltyProgress(await loyaltyBalance(db, salonId, customerId), config.stampsForReward),
    entries,
    referral: {
      salonId,
      code: c.referralCode,
      referrer: referrer ?? null,
      /** Le client a une vente qualifiante : changer son parrain est réservé au propriétaire ou au gérant. */
      qualified: !!(await qualifyingSale(db, salonId, customerId)),
      filleuls: filleuls.map((x) => ({ ...x, cameAt: cameAt.get(x.id) ?? null })),
    },
  };
}
```

- [ ] **Step 7: Carte publique** — dans `getPublicLoyaltyCard`, remplacer :

```ts
    .select({
      id: customers.id,
      firstName: customers.firstName,
      salonId: salons.id,
```

par :

```ts
    .select({
      id: customers.id,
      firstName: customers.firstName,
      referralCode: customers.referralCode,
      salonId: salons.id,
```

puis remplacer :

```ts
    progress: loyaltyProgress(await loyaltyBalance(db, row.salonId, row.id), config.stampsForReward),
    visits: visits.map((v) => v.at),
  };
}
```

par :

```ts
    progress: loyaltyProgress(await loyaltyBalance(db, row.salonId, row.id), config.stampsForReward),
    visits: visits.map((v) => v.at),
    /** Parrainage : code du lien et nombre d'amis venus. Jamais de nom ni de numéro de filleul. */
    referral:
      config.enabled && config.referralEnabled
        ? { salonId: row.salonId, code: row.referralCode, count: await referralCount(db, row.salonId, row.id) }
        : null,
  };
}
```

- [ ] **Step 8: Route de la caisse** — dans `src/app/api/customers/[id]/loyalty/route.ts`, remplacer :

```ts
    const loyalty = await getPosLoyalty(auth.salon.id, id);
```

par :

```ts
    const loyalty = await getPosLoyalty(auth.salon.id, id, auth.user.role);
```

- [ ] **Step 9: Type côté navigateur** — dans `src/hooks/use-customer-loyalty.ts`, remplacer :

```ts
  stamps: number;
  toNext: number;
};
```

par :

```ts
  stamps: number;
  toNext: number;
  referralPending: boolean;
  canSetReferrer: boolean;
};
```

- [ ] **Step 10: Vérifier le succès**

Run: `npx vitest run tests/unit tests/integration && npx next typegen && npm run typecheck`
Expected: PASS ; aucune nouvelle erreur de type.

- [ ] **Step 11: Commit**

```bash
git add src/server/queries/loyalty.ts src/app/api/customers/[id]/loyalty/route.ts src/hooks/use-customer-loyalty.ts tests/integration/referral.test.ts
git commit -m "Parrainage : lectures pour la caisse, la fiche client et la carte publique" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Pages publiques — « Parraine un ami » et « Invité par »

**Files:**
- Modify: `src/app/fidelite/[token]/page.tsx`, `src/app/fidelite/rejoindre/[salonId]/page.tsx`, `src/components/loyalty/join-form.tsx`

Pas de test automatique isolé ici : le parcours est couvert par le test de bout en bout de la Tâche 11.

- [ ] **Step 1: Carte du client** — dans `src/app/fidelite/[token]/page.tsx`, remplacer les imports :

```ts
import { Gift } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StampGrid } from "@/components/loyalty/stamp-grid";
import { formatDate } from "@/lib/format";
import { getPublicLoyaltyCard } from "@/server/queries/loyalty";
```

par :

```ts
import { Gift, MessageCircle } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StampGrid } from "@/components/loyalty/stamp-grid";
import { Button } from "@/components/ui/button";
import { referralCountLabel, referralJoinPath, referralShareHref } from "@/lib/domain/referral";
import { formatDate } from "@/lib/format";
import { appBaseUrl } from "@/server/app-url";
import { getPublicLoyaltyCard } from "@/server/queries/loyalty";
```

remplacer :

```ts
  if (!card) notFound();
  const { progress } = card;
```

par :

```ts
  if (!card) notFound();
  const { progress } = card;
  const referralLink = card.referral
    ? `${await appBaseUrl()}${referralJoinPath(card.referral.salonId, card.referral.code)}`
    : null;
```

et insérer, juste avant `{card.visits.length > 0 && (` :

```tsx
        {card.referral && referralLink && (
          <section className="rounded-asym bg-card border p-6" data-testid="public-referral">
            <div className="kicker-muted mb-2">Parrainage</div>
            <p className="text-sm">Fais venir un ami : à sa première coupe, vous gagnez chacun un tampon.</p>
            <Button asChild variant="brand" className="mt-4 w-full">
              <a
                href={referralShareHref(card.salon.name, referralLink)}
                target="_blank"
                rel="noreferrer"
                data-testid="referral-share"
              >
                <MessageCircle /> Parraine un ami
              </a>
            </Button>
            <p className="mt-3 text-center text-sm font-semibold" data-testid="referral-count">
              {referralCountLabel(card.referral.count)}
            </p>
          </section>
        )}
```

- [ ] **Step 2: Formulaire d'inscription** — dans `src/components/loyalty/join-form.tsx`, remplacer :

```tsx
export function JoinLoyaltyForm({ salonId }: { salonId: string }) {
```

par :

```tsx
export function JoinLoyaltyForm({ salonId, referralCode }: { salonId: string; referralCode?: string }) {
```

et remplacer :

```tsx
          const r = await joinLoyaltyAction({ salonId, firstName, phone, consent, website });
```

par :

```tsx
          const r = await joinLoyaltyAction({ salonId, firstName, phone, consent, website, referralCode });
```

- [ ] **Step 3: Page d'inscription** — remplacer tout le contenu de `src/app/fidelite/rejoindre/[salonId]/page.tsx` par :

```tsx
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { JoinLoyaltyForm } from "@/components/loyalty/join-form";
import { loyaltyConfig } from "@/lib/domain/loyalty";
import { db } from "@/server/db";
import { salons } from "@/server/db/schema";
import { getReferrerFirstName } from "@/server/queries/loyalty";

export const metadata: Metadata = { title: "Carte fidélité", robots: { index: false, follow: false } };

/**
 * Page ouverte par le QR du comptoir, ou par le lien de parrainage d'un client (`?parrain=<code>`) :
 * le client se crée une carte avec son prénom et son numéro.
 */
export default async function JoinLoyaltyPage({ params, searchParams }: PageProps<"/fidelite/rejoindre/[salonId]">) {
  const { salonId } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(salonId)) notFound();
  const [salon] = await db
    .select({ name: salons.name, settings: salons.settings })
    .from(salons)
    .where(eq(salons.id, salonId));
  if (!salon) notFound();
  const config = loyaltyConfig(salon.settings.loyalty);
  const referralCode = typeof sp.parrain === "string" ? sp.parrain.trim().toLowerCase() : undefined;
  // Prénom seulement, et seulement si le parrainage est actif.
  const invitedBy =
    referralCode && config.enabled && config.referralEnabled
      ? await getReferrerFirstName(salonId, referralCode)
      : null;

  return (
    <main className="bg-muted min-h-dvh px-4 py-8">
      <div className="rounded-asym bg-card mx-auto flex max-w-md flex-col gap-5 border p-6 shadow-sm">
        <div className="text-center">
          <div className="text-xl font-black tracking-[0.04em] uppercase">{salon.name}</div>
          <h1 className="mt-2 text-lg font-extrabold">Rejoins la carte fidélité</h1>
          {invitedBy && (
            <p className="text-brand mt-1 font-semibold" data-testid="join-invited-by">
              Invité par {invitedBy}
            </p>
          )}
          <p className="text-muted-foreground mt-1 text-sm">
            Chaque coupe = 1 tampon. {config.stampsForReward} tampons = ta coupe offerte.
            {invitedBy && " Et un tampon en plus à ta première coupe."}
          </p>
        </div>
        {config.enabled ? (
          <JoinLoyaltyForm salonId={salonId} referralCode={referralCode} />
        ) : (
          <p className="text-muted-foreground text-center">La carte fidélité n&apos;est pas encore ouverte.</p>
        )}
      </div>
    </main>
  );
}
```

- [ ] **Step 4: Vérifier**

```bash
npx next typegen && npm run typecheck && npm run lint
```
Expected: aucune nouvelle erreur (si `PageProps` ne connaît pas `searchParams`, relire `node_modules/next/dist/docs/01-app/01-getting-started/03-layouts-and-pages.md` ; `src/app/(app)/clients/page.tsx` sert de modèle).

- [ ] **Step 5: Commit**

```bash
git add src/app/fidelite/[token]/page.tsx src/app/fidelite/rejoindre/[salonId]/page.tsx src/components/loyalty/join-form.tsx
git commit -m "Parrainage : partage sur la carte du client et page d'inscription" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Fiche client — bloc parrainage

**Files:**
- Create: `src/components/customers/customer-search-dialog.tsx`, `src/components/loyalty/whatsapp.ts`, `src/components/loyalty/referral-section.tsx`
- Modify: `src/components/loyalty/loyalty-panel.tsx`, `src/app/(app)/clients/[id]/page.tsx`

- [ ] **Step 1: Fenêtre de recherche réutilisable** — créer `src/components/customers/customer-search-dialog.tsx`

```tsx
"use client";
import { Search } from "lucide-react";
import { useState } from "react";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useCustomerSearch, type CustomerHit } from "@/hooks/use-customer-search";
import { formatPhone, fullName } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Recherche d'un client du salon dans une fenêtre (ex. choix du parrain). */
export function CustomerSearchDialog({
  open,
  onOpenChange,
  title,
  description,
  excludeId,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  /** Client à ne pas proposer (lui-même). */
  excludeId?: string;
  onPick: (c: CustomerHit) => void;
}) {
  const [query, setQuery] = useState("");
  const { data, isFetching, isError } = useCustomerSearch(query, open);
  const hits = (data?.customers ?? []).filter((c) => c.id !== excludeId);

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v);
        if (!v) setQuery("");
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-3 pb-6">
          <div className="relative">
            <Search className="text-muted-foreground absolute top-1/2 left-3.5 size-5 -translate-y-1/2" />
            <Input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Nom ou téléphone…"
              className="h-12 pl-11 text-base"
              data-testid="customer-search-input"
            />
          </div>
          <div className="min-h-40">
            {isError ? (
              <p className="text-destructive py-6 text-center text-sm font-semibold">
                La recherche a échoué. Réessayez.
              </p>
            ) : !data && isFetching ? (
              <div className="flex flex-col gap-2 pt-1">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-14" />
                ))}
              </div>
            ) : hits.length ? (
              <ul className={cn("flex flex-col gap-1 transition-opacity", isFetching && "opacity-60")}>
                {hits.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setQuery("");
                        onPick(c);
                      }}
                      className="hover:bg-muted flex min-h-14 w-full flex-col justify-center rounded-[10px] px-3 py-2 text-left"
                      data-testid="customer-search-hit"
                    >
                      <span className="block truncate font-bold">{fullName(c)}</span>
                      <span className="text-muted-foreground block truncate text-sm">
                        {formatPhone(c.phone) || "Sans téléphone"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground py-6 text-center text-sm">
                {query ? "Aucun client trouvé." : "Aucun client enregistré."}
              </p>
            )}
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
```

- [ ] **Step 2: Lien WhatsApp partagé** — créer `src/components/loyalty/whatsapp.ts`

```ts
/** Lien WhatsApp vers le numéro d'un client (numéro sénégalais à 9 chiffres complété par 221). */
export function whatsappHref(phone: string, text: string) {
  const digits = phone.replace(/\D/g, "");
  return `https://wa.me/${digits.length === 9 ? `221${digits}` : digits}?text=${encodeURIComponent(text)}`;
}
```

- [ ] **Step 3: Bloc parrainage** — créer `src/components/loyalty/referral-section.tsx`

```tsx
"use client";
import { Link2, MessageCircle, UserRoundPlus, X } from "lucide-react";
import { useState } from "react";
import { CustomerSearchDialog } from "@/components/customers/customer-search-dialog";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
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
import { referralJoinPath, shortName } from "@/lib/domain/referral";
import { formatDate, fullName } from "@/lib/format";
import { regenerateReferralCodeAction, setReferrerAction } from "@/server/actions/loyalty";
import type { CustomerLoyalty } from "@/server/queries/loyalty";
import { whatsappHref } from "./whatsapp";

type Change = { referrerId: string | null; label: string };

/** Fiche client : « Parrainé par », filleuls, lien de parrainage. */
export function ReferralSection({
  customerId,
  firstName,
  phone,
  salonName,
  baseUrl,
  referral,
  enabled,
  canManage,
  canAdjust,
  tz,
}: {
  customerId: string;
  firstName: string;
  phone: string | null;
  salonName: string;
  baseUrl: string;
  referral: CustomerLoyalty["referral"];
  /** Programme et parrainage actifs. */
  enabled: boolean;
  /** `customers.manage`. */
  canManage: boolean;
  /** `loyalty.adjust` (propriétaire, gérant). */
  canAdjust: boolean;
  tz: string;
}) {
  const [searching, setSearching] = useState(false);
  const [change, setChange] = useState<Change | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();
  const { pending, run } = useServerAction();
  const link = `${baseUrl}${referralJoinPath(referral.salonId, referral.code)}`;
  // Après la 1re visite, seul le propriétaire ou le gérant change le parrain, avec un motif.
  const needsNote = referral.qualified;
  const canChange = enabled && canManage && (!needsNote || canAdjust);

  function apply(c: Change, why?: string) {
    run(() => setReferrerAction({ customerId, referrerId: c.referrerId, note: why }), {
      success: c.referrerId ? `Parrain enregistré : ${c.label}` : "Parrain retiré",
      onSuccess: () => setChange(null),
      onError: (r) => setError(r.error),
    });
  }

  function choose(c: Change) {
    setError(undefined);
    if (needsNote) {
      setNote("");
      setChange(c);
    } else apply(c);
  }

  return (
    <div className="border-border flex flex-col gap-3 border-t pt-4" data-testid="referral-section">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">Parrainé par :</span>
        <span data-testid="referral-referrer">{referral.referrer ? shortName(referral.referrer) : "personne"}</span>
        {canChange && (
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => setSearching(true)}
            data-testid="referral-choose"
          >
            <UserRoundPlus /> {referral.referrer ? "Changer" : "Choisir"}
          </Button>
        )}
        {canChange && referral.referrer && (
          <Button
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => choose({ referrerId: null, label: "" })}
            data-testid="referral-remove"
          >
            <X /> Retirer
          </Button>
        )}
      </div>

      {referral.filleuls.length > 0 && (
        <div>
          <div className="kicker-muted mb-1">Ses filleuls</div>
          <ul className="divide-border divide-y text-sm" data-testid="referral-filleuls">
            {referral.filleuls.map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-3 py-1.5">
                <span className="font-semibold">{fullName(x)}</span>
                <span className="text-muted-foreground shrink-0">
                  {x.cameAt ? `venu le ${formatDate(x.cameAt, "d MMM yyyy", tz)}` : "en attente de sa 1re visite"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {enabled && (
        <div className="flex flex-col gap-2">
          <div className="kicker-muted">Son lien de parrainage</div>
          <a
            href={link}
            target="_blank"
            rel="noreferrer"
            className="text-brand truncate text-sm font-semibold"
            data-testid="referral-link"
          >
            {link}
          </a>
          <div className="flex flex-wrap gap-2">
            {phone && (
              <Button asChild variant="outline" size="sm">
                <a
                  href={whatsappHref(
                    phone,
                    `Bonjour ${firstName}, voici ton lien de parrainage ${salonName} : à la 1re coupe de chaque ami venu avec ce lien, vous gagnez chacun un tampon. ${link}`,
                  )}
                  target="_blank"
                  rel="noreferrer"
                  data-testid="referral-whatsapp"
                >
                  <MessageCircle /> Envoyer son lien de parrainage
                </a>
              </Button>
            )}
            {canAdjust && (
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={() =>
                  run(() => regenerateReferralCodeAction(customerId), {
                    success: "Nouveau code de parrainage : l'ancien lien ne fonctionne plus",
                  })
                }
                data-testid="referral-regenerate"
              >
                <Link2 /> Nouveau code
              </Button>
            )}
          </div>
        </div>
      )}

      <CustomerSearchDialog
        open={searching}
        onOpenChange={setSearching}
        title="Parrainé par"
        description="Cherchez le client qui l'a fait venir."
        excludeId={customerId}
        onPick={(hit) => {
          setSearching(false);
          choose({ referrerId: hit.id, label: hit.firstName });
        }}
      />

      <Dialog open={!!change} onOpenChange={(v) => !v && setChange(null)}>
        <DialogContent className="sm:max-w-sm">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (note.trim().length < 3) return setError("Indiquez le motif.");
              if (change) apply(change, note.trim());
            }}
          >
            <DialogHeader>
              <DialogTitle>{change?.referrerId ? `Nouveau parrain : ${change.label}` : "Retirer le parrain"}</DialogTitle>
              <DialogDescription>
                Ce client est déjà venu : les tampons de parrainage suivront le changement. Le motif est gardé dans le
                journal.
              </DialogDescription>
            </DialogHeader>
            <DialogBody>
              <Field label="Motif" htmlFor="r-note" error={error}>
                <Input
                  id="r-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Ex. erreur de saisie au comptoir"
                  data-testid="referral-note"
                />
              </Field>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setChange(null)}>
                Annuler
              </Button>
              <Button type="submit" disabled={pending} data-testid="referral-note-save">
                {pending ? "Enregistrement…" : "Enregistrer"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
```

- [ ] **Step 4: Brancher dans le bloc Fidélité** — dans `src/components/loyalty/loyalty-panel.tsx` :

(a) Supprimer la fonction locale :

```ts
function whatsappHref(phone: string, text: string) {
  const digits = phone.replace(/\D/g, "");
  return `https://wa.me/${digits.length === 9 ? `221${digits}` : digits}?text=${encodeURIComponent(text)}`;
}
```

(b) Ajouter aux imports :

```ts
import { ReferralSection } from "./referral-section";
import { whatsappHref } from "./whatsapp";
```

(c) Remplacer la signature :

```tsx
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
```

par :

```tsx
  data,
  canAdjust,
  canManage,
  tz,
}: {
  customerId: string;
  firstName: string;
  phone: string | null;
  salonName: string;
  baseUrl: string;
  data: CustomerLoyalty;
  canAdjust: boolean;
  /** `customers.manage` : choisir le parrain avant la 1re visite. */
  canManage: boolean;
  tz: string;
}) {
```

(d) Remplacer le libellé provisoire de la Tâche 2 :

```tsx
                    {loyaltyEntryLabel({ kind: e.kind, referralSide: null, otherFirstName: null })}
```

par :

```tsx
                    {loyaltyEntryLabel(e)}
```

(e) Insérer, juste avant `{data.entries.length > 0 && (` :

```tsx
        {((config.enabled && config.referralEnabled) ||
          data.referral.referrer ||
          data.referral.filleuls.length > 0) && (
          <ReferralSection
            customerId={customerId}
            firstName={firstName}
            phone={phone}
            salonName={salonName}
            baseUrl={baseUrl}
            referral={data.referral}
            enabled={config.enabled && config.referralEnabled}
            canManage={canManage}
            canAdjust={canAdjust}
            tz={tz}
          />
        )}
```

- [ ] **Step 5: Page de la fiche** — dans `src/app/(app)/clients/[id]/page.tsx`, remplacer :

```tsx
          canAdjust={can(user.role, "loyalty.adjust")}
          tz={tz}
        />
      )}
```

par :

```tsx
          canAdjust={can(user.role, "loyalty.adjust")}
          canManage={manage}
          tz={tz}
        />
      )}
```

- [ ] **Step 6: Vérifier**

```bash
npx next typegen && npm run typecheck && npm run lint && npx vitest run tests/unit
```
Expected: aucune nouvelle erreur.

- [ ] **Step 7: Commit**

```bash
git add src/components/customers/customer-search-dialog.tsx src/components/loyalty/whatsapp.ts src/components/loyalty/referral-section.tsx src/components/loyalty/loyalty-panel.tsx "src/app/(app)/clients/[id]/page.tsx"
git commit -m "Parrainage : bloc de la fiche client (parrain, filleuls, lien)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Caisse — « Parrainé par ? » et badge « 1re visite »

**Files:**
- Create: `src/components/pos/referrer-quick-pick.tsx`
- Modify: `src/components/pos/cart-panel.tsx`

- [ ] **Step 1: Créer `src/components/pos/referrer-quick-pick.tsx`**

```tsx
"use client";
import { useQueryClient } from "@tanstack/react-query";
import { UserRoundPlus } from "lucide-react";
import { useState } from "react";
import { CustomerSearchDialog } from "@/components/customers/customer-search-dialog";
import { useServerAction } from "@/hooks/use-server-action";
import { setReferrerAction } from "@/server/actions/loyalty";

/** Caisse : « Parrainé par ? » enregistre le parrain tout de suite (en ligne seulement). */
export function ReferrerQuickPick({ customerId }: { customerId: string }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const { pending, run } = useServerAction();

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={pending}
        className="text-brand mt-2 inline-flex items-center gap-1.5 text-sm font-semibold hover:underline"
        data-testid="pos-set-referrer"
      >
        <UserRoundPlus className="size-4" /> Parrainé par ?
      </button>
      <CustomerSearchDialog
        open={open}
        onOpenChange={setOpen}
        title="Parrainé par"
        description="Cherchez le client qui l'a fait venir."
        excludeId={customerId}
        onPick={(hit) => {
          setOpen(false);
          run(() => setReferrerAction({ customerId, referrerId: hit.id }), {
            success: `Parrain enregistré : ${hit.firstName}`,
            refresh: false,
            onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["customers", customerId, "loyalty"] }),
          });
        }}
      />
    </>
  );
}
```

- [ ] **Step 2: Brancher dans le panier** — dans `src/components/pos/cart-panel.tsx` :

(a) Ajouter l'import après `import { PriceControl } from "./price-control";` :

```ts
import { ReferrerQuickPick } from "./referrer-quick-pick";
```

(b) Remplacer le libellé du badge :

```tsx
              {rewardAvailable
                ? `Coupe offerte disponible${loyalty.rewards > 1 ? ` (${loyalty.rewards})` : ""}`
                : "Fidélité"}
```

par :

```tsx
              {rewardAvailable
                ? `Coupe offerte disponible${loyalty.rewards > 1 ? ` (${loyalty.rewards})` : ""}`
                : loyalty.referralPending
                  ? "1re visite : +1 tampon parrainage"
                  : "Fidélité"}
```

(c) Remplacer la fin du bloc client :

```tsx
            <span className="tabular shrink-0 font-bold">
              {loyalty.stamps}/{loyalty.stampsForReward}
            </span>
          </div>
        )}
      </div>
```

par :

```tsx
            <span className="tabular shrink-0 font-bold">
              {loyalty.stamps}/{loyalty.stampsForReward}
            </span>
          </div>
        )}
        {/* Hors ligne, le parrain ne peut pas être enregistré : le lien est masqué. */}
        {online && state.customer && loyalty?.canSetReferrer && (
          <ReferrerQuickPick customerId={state.customer.id} />
        )}
      </div>
```

- [ ] **Step 3: Vérifier**

```bash
npx next typegen && npm run typecheck && npm run lint
```
Expected: aucune nouvelle erreur.

- [ ] **Step 4: Commit**

```bash
git add src/components/pos/referrer-quick-pick.tsx src/components/pos/cart-panel.tsx
git commit -m "Parrainage : « Parrainé par ? » et badge 1re visite en caisse" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Paramètres — interrupteur « Parrainage activé »

**Files:**
- Modify: `src/components/loyalty/loyalty-settings-form.tsx`

- [ ] **Step 1: État** — remplacer :

```tsx
  const [enabled, setEnabled] = useState(config.enabled);
```

par :

```tsx
  const [enabled, setEnabled] = useState(config.enabled);
  const [referralEnabled, setReferralEnabled] = useState(config.referralEnabled);
```

- [ ] **Step 2: Envoi** — remplacer :

```tsx
                () => saveLoyaltySettingsAction({ enabled, stampsForReward: Number(stamps), rewardCap: Number(cap) }),
```

par :

```tsx
                () =>
                  saveLoyaltySettingsAction({
                    enabled,
                    referralEnabled,
                    stampsForReward: Number(stamps),
                    rewardCap: Number(cap),
                  }),
```

- [ ] **Step 3: Interrupteur** — remplacer :

```tsx
              <Switch checked={enabled} onCheckedChange={setEnabled} data-testid="loyalty-enabled" />
            </label>
```

par :

```tsx
              <Switch checked={enabled} onCheckedChange={setEnabled} data-testid="loyalty-enabled" />
            </label>
            <label className="border-border flex items-center justify-between gap-4 rounded-[10px] border p-4">
              <span>
                <span className="block text-sm font-semibold">Parrainage activé</span>
                <span className="text-muted-foreground block text-sm">
                  Quand un ami venu avec le lien d&apos;un client paie sa 1re coupe, chacun gagne un tampon.
                </span>
              </span>
              <Switch
                checked={referralEnabled}
                onCheckedChange={setReferralEnabled}
                disabled={!enabled}
                data-testid="referral-enabled"
              />
            </label>
```

- [ ] **Step 4: Vérifier**

```bash
npx next typegen && npm run typecheck && npm run lint
```
Expected: aucune nouvelle erreur.

- [ ] **Step 5: Commit**

```bash
git add src/components/loyalty/loyalty-settings-form.tsx
git commit -m "Paramètres : interrupteur du parrainage" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Données de démo, test de bout en bout, documentation

**Files:**
- Modify: `scripts/seed.ts`, `docs/fidelite.md`
- Create: `tests/e2e/parrainage.spec.ts`

- [ ] **Step 1: Démo** — dans `scripts/seed.ts`, remplacer :

```ts
      ].map((c) => ({ ...c, salonId: salon.id })),
    )
    .returning();
```

par :

```ts
      ].map((c) => ({ ...c, salonId: salon.id })),
    )
    .returning();
  // Parrainage de démo : Mame Diarra est venue grâce à Aïssatou. Les ventes de démo sont antérieures
  // au lancement de la fidélité : son parrainage reste « en attente de sa 1re visite ».
  await db.update(customers).set({ referredById: clients[0].id }).where(eq(customers.id, clients[1].id));
```

- [ ] **Step 2: Test de bout en bout** — créer `tests/e2e/parrainage.spec.ts`

```ts
import { expect, test } from "@playwright/test";
import { ensureRegisterOpen, isMobile, login } from "./helpers";

/** « Tes parrainages : 3 amis venus » → 3 ; « aucun ami venu » → 0. */
const countOf = (text: string | null) => Number(text?.match(/(\d+) amis? venus?/)?.[1] ?? 0);

test("parrainage : inscription par le lien, 1re coupe payée, un tampon chacun", async ({ page }) => {
  const suffix = String(Date.now()).slice(-6);
  const filleul = `Filleul${suffix}`;

  // 1. Lien de parrainage et carte de Ndeye Fatou (la marraine), depuis sa fiche.
  await login(page, "proprietaire@salon.demo");
  await page.goto("/clients?q=Ndeye");
  await page
    .getByRole("link", { name: /Ndeye Fatou Gueye/ })
    .first()
    .click();
  const referralLink = await page.getByTestId("referral-link").getAttribute("href");
  expect(referralLink).toMatch(/\/fidelite\/rejoindre\/[0-9a-f-]{36}\?parrain=[0-9a-f]{10}$/);
  const cardHref = await page.getByTestId("loyalty-whatsapp").getAttribute("href");
  const parrainCard = decodeURIComponent(cardHref ?? "").match(/https?:\/\/\S+\/fidelite\/[0-9a-f]{32}/)?.[0];
  expect(parrainCard).toBeTruthy();

  // 2. Carte de la marraine : bouton de partage et compteur avant.
  await page.context().clearCookies();
  await page.goto(parrainCard!);
  await expect(page.getByTestId("referral-share")).toHaveAttribute("href", /^https:\/\/wa\.me\/\?text=/);
  const before = countOf(await page.getByTestId("referral-count").textContent());

  // 3. L'ami s'inscrit par le lien.
  await page.goto(referralLink!);
  await expect(page.getByTestId("join-invited-by")).toContainText("Invité par Ndeye Fatou");
  await page.fill("#j-first", filleul);
  await page.fill("#j-phone", `76 1${suffix.slice(0, 2)} ${suffix.slice(2, 4)} ${suffix.slice(4, 6)}`);
  await page.getByTestId("join-submit").click();
  await page.waitForURL(/\/fidelite\/[0-9a-f]{32}$/);
  const filleulCard = page.url();

  // 4. Sa 1re coupe, payée à la caisse.
  await login(page, "proprietaire@salon.demo");
  await page.goto("/caisse");
  await ensureRegisterOpen(page);
  await page.goto(`/clients?q=${filleul}`);
  await page
    .getByRole("link", { name: new RegExp(filleul) })
    .first()
    .click();
  await page
    .getByRole("link", { name: /Encaisser/ })
    .first()
    .click();
  await page.waitForURL(/\/caisse\?client=/);
  await page.getByTestId("service-tile").filter({ hasText: "Coupe" }).first().click();
  if (isMobile(page)) await page.getByTestId("mobile-cart").click();
  await expect(page.locator("[data-testid=pos-loyalty]:visible")).toContainText("1re visite : +1 tampon parrainage");
  await page.locator("[role=radio]:visible", { hasText: "Mariama" }).first().click();
  await page.locator("[data-testid=checkout]:visible").click();
  await page.getByTestId("validate-payment").click();
  await expect(page.getByTestId("payment-success")).toBeVisible();

  // 5. Le filleul a 2 tampons (sa coupe + le parrainage) ; la marraine compte un ami de plus.
  await page.context().clearCookies();
  await page.goto(filleulCard);
  await expect(page.locator("[data-testid=stamp-grid] [data-filled=true]")).toHaveCount(2);
  await page.goto(parrainCard!);
  const after = before + 1;
  await expect(page.getByTestId("referral-count")).toContainText(
    after === 1 ? "1 ami venu" : `${after} amis venus`,
  );
});
```

- [ ] **Step 3: Lancer le test de bout en bout** (Postgres de test démarré ; aucun autre `npm run dev` ouvert sur le port 3000 avec une autre base)

```bash
export DATABASE_URL="postgresql://postgres:postgres@localhost:5432/salon_e2e_test"
export DIRECT_URL="$DATABASE_URL"
npm run db:reset && npm run db:seed
PLAYWRIGHT_CHROMIUM_PATH="$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1217/chrome-headless-shell-mac-arm64/chrome-headless-shell" \
  npx playwright test tests/e2e/parrainage.spec.ts tests/e2e/fidelite.spec.ts --project=ordinateur
```
Expected: 2 passed. Le serveur `npm run dev` démarré par Playwright hérite des variables exportées dans le même shell.

- [ ] **Step 4: Documentation** — dans `docs/fidelite.md`, ajouter à la fin :

```markdown
## Parrainage

Un client fait venir un ami : quand l'ami (le **filleul**) paie sa **première visite**, le parrain gagne **1 tampon** et le filleul gagne **1 tampon en plus** de son tampon normal. Une seule fois par filleul ; pas de limite de filleuls par parrain.

- **Le lien** : sur sa carte en ligne, le client touche « Parraine un ami » (WhatsApp). L'ami arrive sur la page d'inscription avec « Invité par … ». Seul un numéro inconnu du salon est créé et rattaché ; un numéro connu doit demander au comptoir.
- **Au comptoir** : sur la fiche client (bloc Carte fidélité) ou à la caisse (« Parrainé par ? »), on choisit le parrain tant que le client n'a pas payé de première visite. Ensuite, seul le propriétaire ou le gérant peut le changer, avec un motif (journal d'activité) ; les tampons de parrainage suivent.
- **Première visite** = la première vente qui donne son tampon au filleul (payée, à crédit soldée ; une visite réglée uniquement par la coupe offerte ne compte pas). Le badge de la caisse affiche « 1re visite : +1 tampon parrainage » en attendant.
- **Corrections** : si cette vente est annulée, remboursée ou réattribuée, les deux tampons sont retirés, puis reportés sur la plus ancienne autre visite payée du filleul s'il y en a une.
- **Garde-fous** : pas d'auto-parrainage, pas de boucle, parrain du même salon et non supprimé. Un code inconnu n'empêche pas l'inscription.
- **Réglage** : Paramètres → Fidélité → « Parrainage activé » (allumé par défaut). Désactivé : plus aucun nouveau tampon de parrainage ; ceux déjà donnés restent.
- La fiche client montre le parrain, la liste des filleuls (« en attente de sa 1re visite » ou « venu le … ») et le lien de parrainage (envoi WhatsApp, « Nouveau code » pour le propriétaire et le gérant). La carte du client affiche seulement le nombre d'amis venus, jamais leurs noms.
```

- [ ] **Step 5: Vérification finale**

```bash
npx vitest run tests/unit tests/integration
npx next typegen && npm run typecheck && npm run lint && npm run format:check
```
Expected: tout est vert (hors erreurs de type préexistantes dans `papito-main-fichiers-modifies/`). Corriger le formatage avec `npm run format` si besoin, puis relancer `npm run format:check`.

- [ ] **Step 6: Commit**

```bash
git add scripts/seed.ts tests/e2e/parrainage.spec.ts docs/fidelite.md
git commit -m "Parrainage : démo, test de bout en bout, documentation" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Couverture du spec

| Exigence du spec | Tâche |
| --- | --- |
| Parrain = tout client non supprimé ; filleul = nouveau client | 4, 5 |
| Pas d'auto-parrainage ni de boucle | 1 (règle), 4 |
| Vente qualifiante (payée, non annulée, crédit soldé, tampon donné ; coupe offerte seule exclue) | 3 |
| +1 parrain, +1 filleul, une fois, rattachés à la vente | 3 |
| Annulation / remboursement / changement de client : retrait puis report | 3 |
| Pas de limite de filleuls | 3 (aucune règle de limite) |
| Programme ou parrainage désactivé : rien de nouveau, l'acquis reste et peut se déplacer | 3, 4 |
| « Parrainé par » : `customers.manage` avant, `loyalty.adjust` + motif + audit après | 4, 8, 9 |
| Garde-fous même salon, non supprimé ; code inconnu non bloquant ; limites anti-abus inchangées | 4, 5 |
| Carte en ligne : « Parraine un ami » (wa.me) + « Tes parrainages : N amis venus », masqués si désactivé | 6, 7 |
| Inscription `?parrain=` avec « Invité par <prénom> » | 5, 6, 7 |
| Fiche client : parrain, filleuls et statut, lien, WhatsApp, nouveau code | 6, 8 |
| Caisse : « Parrainé par ? » (masqué hors ligne), badge « 1re visite » | 6, 9 |
| Libellés du carnet | 1, 6, 8 |
| Reçu : tampons de parrainage inclus dans le total (aucun changement, le solde est la somme du carnet) | 3 |
| Paramètres : « Parrainage activé », défaut allumé | 1, 10 |
| Coût de la fidélité inchangé | aucun changement (mesuré aux coupes offertes) |
| Migration 0015 : colonnes, index, enum, CHECK remplacés | 2 |
| `syncReferral` idempotent, verrou consultatif, appelé par `syncSaleStamp` et le changement de parrain | 3, 4 |
| `regenerateReferralCode` (`loyalty.adjust`), actions | 4 |
| `/api/customers/[id]/loyalty` : `referralPending`, `canSetReferrer` | 6 |
| Tests unitaires (boucle, libellés, message WhatsApp) | 1 |
| Tests d'intégration listés au spec | 3, 4, 5, 6 |
| Test de bout en bout (lien, coupe payée, +1 chacun, compteur) | 11 |
