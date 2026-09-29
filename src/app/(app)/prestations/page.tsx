import type { Metadata } from "next";
import { CardPlanAdmin } from "@/components/cards/card-plan-admin";
import { PageHeader } from "@/components/shared/page-header";
import { ServiceAdmin } from "@/components/services/service-admin";
import { can } from "@/lib/domain/permissions";
import { requirePageAuth } from "@/server/auth/guard";
import { listCardPlans } from "@/server/queries/cards";
import { listServicesAdmin } from "@/server/queries/records";

export const metadata: Metadata = { title: "Prestations" };

export default async function ServicesPage() {
  const { user, salon } = await requirePageAuth(["services.view"]);
  const [{ categories, services }, plans] = await Promise.all([listServicesAdmin(salon.id), listCardPlans(salon.id)]);
  const canManage = can(user.role, "services.manage");
  return (
    <div className="flex flex-col gap-10">
      <PageHeader
        className="mb-0 sm:mb-0"
        kicker="Catalogue"
        title="Prestations"
        description={`${services.filter((s) => s.isActive).length} prestation(s) visibles en caisse`}
      />
      <ServiceAdmin
        services={services}
        categories={categories}
        canManage={canManage}
        currency={salon.currency}
      />
      <CardPlanAdmin
        plans={plans}
        services={services.map((s) => ({ id: s.id, name: s.name }))}
        canManage={canManage}
        currency={salon.currency}
      />
    </div>
  );
}
