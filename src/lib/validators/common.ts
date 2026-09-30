import { z } from "zod";

export const uuid = z.uuid({ error: "Identifiant invalide" });
/** Montant entier positif ou nul (FCFA). */
export const money = z.coerce
  .number({ error: "Montant invalide" })
  .int({ error: "Montant sans décimales" })
  .min(0, { error: "Le montant doit être positif" })
  .max(1_000_000_000, { error: "Montant trop élevé" });
export const positiveMoney = money.refine((v) => v > 0, { error: "Le montant doit être supérieur à 0" });
/** Pourcentage saisi (0–100) avec au plus deux décimales. */
export const percent = z.coerce
  .number({ error: "Pourcentage invalide" })
  .min(0, { error: "Minimum 0 %" })
  .max(100, { error: "Maximum 100 %" });
export const optionalText = (max = 500) =>
  z
    .string()
    .trim()
    .max(max, { error: `${max} caractères maximum` })
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));
export const requiredText = (label: string, max = 120) =>
  z
    .string({ error: `${label} requis` })
    .trim()
    .min(1, { error: `${label} requis` })
    .max(max, { error: `${max} caractères maximum` });
export const phone = z
  .string()
  .trim()
  .max(30)
  .optional()
  .nullable()
  .transform((v) => (v ? v.replace(/\s+/g, " ") : null))
  .refine((v) => !v || /^[+\d][\d .-]{5,}$/.test(v), { error: "Téléphone invalide" });
export const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Date invalide" });
export const optionalYmd = z
  .string()
  .optional()
  .nullable()
  .transform((v) => (v ? v : null))
  .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), { error: "Date invalide" });
