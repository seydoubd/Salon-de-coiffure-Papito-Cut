/** Relances des clients absents : règles pures, sans accès à la base. */
import { differenceInCalendarDays } from "date-fns";
import { nowInTz } from "./dates";

export type ReminderSettings = {
  /** Nombre de jours d'absence avant d'apparaître dans la liste. */
  delayDays: number;
  /** Message avec la carte de fidélité. */
  messageCard: string;
  /** Message quand la coupe offerte est disponible. */
  messageReward: string;
  /** Message quand la fidélité est désactivée. */
  messagePlain: string;
};

export const REMINDER_DELAY_MIN = 7;
export const REMINDER_DELAY_MAX = 365;
export const REMINDER_MESSAGE_MAX = 500;

export const DEFAULT_REMINDERS: ReminderSettings = {
  delayDays: 28,
  messageCard:
    "Salut {prénom}, ça fait un moment ! Ta coupe commence à repousser. Tu es à {tampons} sur ta carte fidélité, plus que {reste} avant ta coupe offerte. On t'attend chez {salon} : {lien}",
  messageReward: "Salut {prénom}, ça fait un moment ! Ta coupe offerte t'attend chez {salon}. Ta carte : {lien}",
  messagePlain: "Salut {prénom}, ça fait un moment ! Ta coupe commence à repousser. On t'attend chez {salon}.",
};

/** Réglages enregistrés : chaque valeur absente ou invalide reprend la valeur par défaut. */
export function reminderSettings(raw: unknown): ReminderSettings {
  const v = (raw ?? {}) as Partial<Record<keyof ReminderSettings, unknown>>;
  const d = v.delayDays;
  const message = (value: unknown, fallback: string) =>
    typeof value === "string" && value.trim() !== "" && value.length <= REMINDER_MESSAGE_MAX ? value : fallback;
  return {
    delayDays:
      typeof d === "number" && Number.isInteger(d) && d >= REMINDER_DELAY_MIN && d <= REMINDER_DELAY_MAX
        ? d
        : DEFAULT_REMINDERS.delayDays,
    messageCard: message(v.messageCard, DEFAULT_REMINDERS.messageCard),
    messageReward: message(v.messageReward, DEFAULT_REMINDERS.messageReward),
    messagePlain: message(v.messagePlain, DEFAULT_REMINDERS.messagePlain),
  };
}

export function chooseReminderMessage(
  settings: ReminderSettings,
  client: { loyaltyEnabled: boolean; rewards: number },
): string {
  if (!client.loyaltyEnabled) return settings.messagePlain;
  return client.rewards > 0 ? settings.messageReward : settings.messageCard;
}

const variableKey = (name: string) =>
  name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/**
 * Remplace les variables `{nom}` en une seule passe, sans tenir compte des majuscules ni des accents ;
 * une variable inconnue reste telle quelle.
 */
export function fillReminder(template: string, vars: Record<string, string>): string {
  const known = new Map(Object.entries(vars).map(([name, value]) => [variableKey(name), value]));
  return template.replace(/\{([^{}]+)\}/g, (match, name: string) => known.get(variableKey(name)) ?? match);
}

/** Jours calendaires écoulés depuis la dernière visite, dans le fuseau du salon. */
export function daysAbsent(lastVisitAt: Date, tz: string, now: Date = new Date()): number {
  return differenceInCalendarDays(nowInTz(tz, now), nowInTz(tz, lastVisitAt));
}
