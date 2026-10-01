/**
 * Identifiant de connexion : numéro de téléphone, nom d'utilisateur ou e-mail.
 * Tout le monde n'a pas d'e-mail ; l'app n'en envoie jamais, l'identifiant sert
 * uniquement à se connecter. Il est stocké normalisé dans `users.email`.
 */

/** Numéro sénégalais : les préfixes +221 / 00221 et les séparateurs sont retirés. */
function normalizePhone(v: string): string | null {
  const compact = v.replace(/[\s.\-()]/g, "");
  if (!/^\+?\d{7,15}$/.test(compact)) return null;
  const digits = compact.replace(/^\+/, "");
  if (digits.length === 12 && digits.startsWith("221")) return digits.slice(3);
  if (digits.length === 14 && digits.startsWith("00221")) return digits.slice(5);
  return digits;
}

/** Forme unique d'un identifiant saisi, ou null s'il n'est pas valable. */
export function normalizeLoginId(raw: string): string | null {
  const v = raw.trim().toLowerCase();
  if (!v) return null;
  if (v.includes("@")) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : null;
  const phone = normalizePhone(v);
  if (phone) return phone;
  return /^[a-z0-9][a-z0-9._-]{2,39}$/.test(v) ? v : null;
}
