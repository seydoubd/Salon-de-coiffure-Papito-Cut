/**
 * Parrainage : règles pures, sans accès à la base.
 * Quand le filleul paie sa 1re visite (sa vente « qualifiante »), le parrain et le filleul gagnent chacun 1 tampon.
 */

/** Côté d'une ligne de parrainage dans le carnet : chez le parrain ou chez le filleul. */
export type ReferralSide = "PARRAIN" | "FILLEUL";

export type LoyaltyEntryKind =
  "EARN" | "EARN_REVERSAL" | "REDEEM" | "REDEEM_REVERSAL" | "ADJUST" | "REFERRAL" | "REFERRAL_REVERSAL";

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
    return e.referralSide === "PARRAIN" ? `Parrainage de ${other} retiré` : `Bienvenue retirée (parrainé par ${other})`;
  }
  return KIND_LABELS[e.kind];
}
