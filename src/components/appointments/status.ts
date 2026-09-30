import type { AppointmentStatus } from "@/lib/domain/constants";

export const STATUS_BADGE: Record<
  AppointmentStatus,
  "default" | "brand" | "success" | "warning" | "destructive" | "outline"
> = {
  SCHEDULED: "outline",
  CONFIRMED: "brand",
  ARRIVED: "warning",
  COMPLETED: "success",
  CANCELLED: "destructive",
  NO_SHOW: "destructive",
};

/** Transitions proposées depuis chaque statut. */
export const NEXT_STATUSES: Record<AppointmentStatus, AppointmentStatus[]> = {
  SCHEDULED: ["CONFIRMED", "ARRIVED", "CANCELLED", "NO_SHOW"],
  CONFIRMED: ["ARRIVED", "CANCELLED", "NO_SHOW"],
  ARRIVED: ["COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: ["SCHEDULED"],
  NO_SHOW: ["SCHEDULED"],
};

/** Statuts qu'un coiffeur peut appliquer à ses propres rendez-vous. */
export const OWN_STATUSES: AppointmentStatus[] = ["CONFIRMED", "ARRIVED", "COMPLETED"];

export const STATUS_ACTION_LABELS: Record<AppointmentStatus, string> = {
  SCHEDULED: "Remettre au planning",
  CONFIRMED: "Confirmer",
  ARRIVED: "Client arrivé",
  COMPLETED: "Terminer",
  CANCELLED: "Annuler le RDV",
  NO_SHOW: "Client absent",
};

export function isInactive(status: AppointmentStatus) {
  return status === "CANCELLED" || status === "NO_SHOW";
}
