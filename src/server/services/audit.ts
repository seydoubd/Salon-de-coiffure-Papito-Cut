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

export { AUDIT_LABELS } from "@/lib/audit-labels";
