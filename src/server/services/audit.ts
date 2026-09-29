import { auditLogs } from "@/server/db/schema";
import type { ServiceContext } from "./context";

export async function audit(
  ctx: ServiceContext,
  action: string,
  entityType: string,
  entityId: string | null,
  metadata?: Record<string, unknown>,
  at?: Date,
) {
  await ctx.db.insert(auditLogs).values({
    salonId: ctx.salonId,
    userId: ctx.userId,
    userName: ctx.userName,
    action,
    entityType,
    entityId,
    metadata: metadata ?? null,
    ...(at ? { createdAt: at } : {}),
  });
}

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  "auth.login": "Connexion",
  "salon.setup": "Création du salon",
  "salon.update": "Paramètres du salon modifiés",
  "user.create": "Utilisateur créé",
  "user.update": "Utilisateur modifié",
  "user.password_reset": "Mot de passe réinitialisé",
  "sale.create": "Vente enregistrée",
  "sale.cancel": "Vente annulée",
  "sale.refund": "Remboursement",
  "sale.correct": "Vente corrigée",
  "cash.open": "Ouverture de caisse",
  "cash.close": "Fermeture de caisse",
  "cash.movement": "Mouvement de caisse",
  "expense.create": "Dépense enregistrée",
  "expense.delete": "Dépense supprimée",
  "commission.payout": "Commissions payées",
  "service.create": "Prestation créée",
  "service.update": "Prestation modifiée",
  "service.price_change": "Prix modifié",
  "employee.create": "Employé créé",
  "employee.update": "Employé modifié",
  "customer.create": "Cliente créée",
  "customer.update": "Cliente modifiée",
  "customer.delete": "Cliente supprimée",
};
