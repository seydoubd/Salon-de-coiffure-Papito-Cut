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
  /** Parrainage : +1 tampon au parrain et au filleul à la 1re visite payée du filleul. */
  referralEnabled: boolean;
  /** Date ISO de la dernière mise en route du parrainage : les visites antérieures ne le déclenchent pas. */
  referralEnabledAt: string | null;
};

export const DEFAULT_LOYALTY: LoyaltyConfig = {
  enabled: false,
  stampsForReward: 10,
  rewardCap: 3000,
  launchedAt: null,
  referralEnabled: true,
  referralEnabledAt: null,
};

export function loyaltyConfig(raw: Partial<LoyaltyConfig> | null | undefined): LoyaltyConfig {
  const defined = Object.fromEntries(Object.entries(raw ?? {}).filter(([, v]) => v !== undefined && v !== null));
  const cfg = { ...DEFAULT_LOYALTY, ...defined };
  // Date illisible : on la traite comme absente (repli sur la date de lancement).
  if (cfg.referralEnabledAt && Number.isNaN(new Date(cfg.referralEnabledAt).getTime())) cfg.referralEnabledAt = null;
  return cfg;
}

/** Les visites avant cette date ne déclenchent pas le parrainage (mise en route du parrainage, sinon lancement). */
export function referralSince(config: Pick<LoyaltyConfig, "referralEnabledAt" | "launchedAt">): Date | null {
  const iso = config.referralEnabledAt ?? config.launchedAt;
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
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
  /** Vente « payer plus tard » pas encore soldée : le tampon attend le dernier règlement. */
  unpaid?: boolean;
  at: Date;
  launchedAt: string | null;
  lines: StampLine[];
}): boolean {
  if (!sale.hasCustomer || sale.cancelled || sale.unpaid || !sale.launchedAt) return false;
  const launched = new Date(sale.launchedAt).getTime();
  // Date de lancement illisible : on ne donne aucun tampon plutôt que d'en donner à tort.
  if (Number.isNaN(launched)) return false;
  if (sale.at.getTime() < launched) return false;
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
