import { describe, expect, it } from "vitest";
import {
  chooseReminderMessage,
  daysAbsent,
  DEFAULT_REMINDERS,
  fillReminder,
  reminderSettings,
} from "@/lib/domain/reminders";
import { reminderSettingsSchema } from "@/lib/validators/reminders";

describe("réglages des relances", () => {
  it("sans réglage : 28 jours et les trois messages par défaut", () => {
    expect(reminderSettings(undefined)).toEqual(DEFAULT_REMINDERS);
    expect(DEFAULT_REMINDERS.delayDays).toBe(28);
  });

  it("garde les valeurs valides", () => {
    const custom = { delayDays: 7, messageCard: "a", messageReward: "b", messagePlain: "c" };
    expect(reminderSettings(custom)).toEqual(custom);
    expect(reminderSettings({ delayDays: 365 }).delayDays).toBe(365);
  });

  it("remplace chaque valeur invalide par la valeur par défaut", () => {
    for (const delayDays of [6, 366, 30.5, "30", null]) {
      expect(reminderSettings({ delayDays }).delayDays).toBe(28);
    }
    for (const messageCard of ["", "   ", "x".repeat(501), 12, null]) {
      expect(reminderSettings({ messageCard }).messageCard).toBe(DEFAULT_REMINDERS.messageCard);
    }
  });

  it("la saisie du propriétaire est refusée hors limites", () => {
    const ok = { ...DEFAULT_REMINDERS };
    expect(reminderSettingsSchema.safeParse(ok).success).toBe(true);
    expect(reminderSettingsSchema.safeParse({ ...ok, delayDays: 6 }).success).toBe(false);
    expect(reminderSettingsSchema.safeParse({ ...ok, delayDays: 366 }).success).toBe(false);
    expect(reminderSettingsSchema.safeParse({ ...ok, messagePlain: "  " }).success).toBe(false);
    expect(reminderSettingsSchema.safeParse({ ...ok, messageReward: "x".repeat(501) }).success).toBe(false);
  });
});

describe("message", () => {
  const s = { delayDays: 28, messageCard: "carte", messageReward: "offerte", messagePlain: "simple" };

  it("fidélité désactivée, coupe offerte disponible, sinon carte", () => {
    expect(chooseReminderMessage(s, { loyaltyEnabled: false, rewards: 1 })).toBe("simple");
    expect(chooseReminderMessage(s, { loyaltyEnabled: true, rewards: 1 })).toBe("offerte");
    expect(chooseReminderMessage(s, { loyaltyEnabled: true, rewards: 0 })).toBe("carte");
  });

  it("remplace les variables connues et laisse les autres", () => {
    expect(fillReminder("{prénom} {prénom} {tampons} {inconnu} {toString}", { prénom: "Awa", tampons: "7/10" })).toBe(
      "Awa Awa 7/10 {inconnu} {toString}",
    );
  });

  it("reconnaît les variables sans tenir compte des majuscules ni des accents", () => {
    expect(fillReminder("{Prénom} {prenom} {PRENOM} {PRÉNOM} {Lien} {Inconnu}", { prénom: "Awa", lien: "x" })).toBe(
      "Awa Awa Awa Awa x {Inconnu}",
    );
  });

  it("une valeur contenant une variable n'est pas remplacée à son tour", () => {
    expect(fillReminder("{prénom}", { prénom: "{lien}", lien: "x" })).toBe("{lien}");
  });
});

describe("jours d'absence", () => {
  it("compte des jours calendaires dans le fuseau du salon", () => {
    const now = new Date("2026-12-16T00:10:00Z");
    expect(daysAbsent(new Date("2026-12-15T23:50:00Z"), "Africa/Dakar", now)).toBe(1);
    // À Tokyo (UTC+9), les deux instants sont le 16.
    expect(daysAbsent(new Date("2026-12-15T23:50:00Z"), "Asia/Tokyo", now)).toBe(0);
    expect(daysAbsent(new Date("2026-11-18T12:00:00Z"), "Africa/Dakar", now)).toBe(28);
  });
});
