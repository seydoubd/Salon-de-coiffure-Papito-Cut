/** Constantes et libellés métier partagés entre client et serveur. */

export const ROLES = ["OWNER", "MANAGER", "CASHIER", "STYLIST"] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABELS: Record<Role, string> = {
  OWNER: "Propriétaire",
  MANAGER: "Manager",
  CASHIER: "Caissier",
  STYLIST: "Coiffeur·se",
};

export const PAYMENT_METHODS = ["CASH", "WAVE", "ORANGE_MONEY", "CARD"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
/** Choix fait dans le panier avant l'encaissement ("MIXED" = plusieurs moyens). */
export type CheckoutMethod = PaymentMethod | "MIXED";
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: "Espèces",
  WAVE: "Wave",
  ORANGE_MONEY: "Orange Money",
  CARD: "Carte",
};

export const EXPENSE_PAYMENT_METHODS = ["CASH", "WAVE", "ORANGE_MONEY", "CARD", "BANK_TRANSFER"] as const;
export type ExpensePaymentMethod = (typeof EXPENSE_PAYMENT_METHODS)[number];
export const EXPENSE_PAYMENT_METHOD_LABELS: Record<ExpensePaymentMethod, string> = {
  ...PAYMENT_METHOD_LABELS,
  BANK_TRANSFER: "Virement",
};

export const COMPENSATION_TYPES = ["FIXED", "COMMISSION", "MIXED"] as const;
export type CompensationType = (typeof COMPENSATION_TYPES)[number];
export const COMPENSATION_LABELS: Record<CompensationType, string> = {
  FIXED: "Salaire fixe",
  COMMISSION: "Commission",
  MIXED: "Mixte (fixe + commission)",
};

export const APPOINTMENT_STATUSES = ["SCHEDULED", "CONFIRMED", "ARRIVED", "COMPLETED", "CANCELLED", "NO_SHOW"] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];
export const APPOINTMENT_STATUS_LABELS: Record<AppointmentStatus, string> = {
  SCHEDULED: "Prévu",
  CONFIRMED: "Confirmé",
  ARRIVED: "Arrivé",
  COMPLETED: "Terminé",
  CANCELLED: "Annulé",
  NO_SHOW: "Absent",
};

export const QUEUE_STATUSES = ["WAITING", "IN_PROGRESS", "DONE", "LEFT"] as const;
export type QueueStatus = (typeof QUEUE_STATUSES)[number];
export const QUEUE_STATUS_LABELS: Record<QueueStatus, string> = {
  WAITING: "En attente",
  IN_PROGRESS: "En cours",
  DONE: "Terminé",
  LEFT: "Parti",
};

export const SALE_STATUSES = ["COMPLETED", "PARTIALLY_REFUNDED", "REFUNDED", "CANCELLED"] as const;
export type SaleStatus = (typeof SALE_STATUSES)[number];
export const SALE_STATUS_LABELS: Record<SaleStatus, string> = {
  COMPLETED: "Payée",
  PARTIALLY_REFUNDED: "Remb. partiel",
  REFUNDED: "Remboursée",
  CANCELLED: "Annulée",
};

export const CASH_MOVEMENT_LABELS = {
  SALE: "Vente espèces",
  REFUND: "Remboursement",
  CANCELLATION: "Annulation de vente",
  IN: "Entrée",
  OUT: "Sortie",
  EXPENSE: "Dépense",
} as const;

export const DEFAULT_EXPENSE_CATEGORIES = [
  { code: "PRODUCTS", name: "Produits" },
  { code: "SALARIES", name: "Salaires" },
  { code: "RENT", name: "Loyer" },
  { code: "ELECTRICITY", name: "Électricité" },
  { code: "WATER", name: "Eau" },
  { code: "INTERNET", name: "Internet" },
  { code: "EQUIPMENT", name: "Matériel" },
  { code: "MARKETING", name: "Marketing" },
  { code: "TRANSPORT", name: "Transport" },
  { code: "OTHER", name: "Autres" },
] as const;

export const DEFAULT_SERVICE_CATEGORIES = ["Tresses", "Coiffure", "Soins", "Coloration", "Pose", "Autres"] as const;
