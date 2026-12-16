/** Lien WhatsApp vers le numéro d'un client (numéro sénégalais à 9 chiffres complété par 221). */
export function whatsappHref(phone: string, text: string) {
  const digits = phone.replace(/\D/g, "");
  return `https://wa.me/${digits.length === 9 ? `221${digits}` : digits}?text=${encodeURIComponent(text)}`;
}
