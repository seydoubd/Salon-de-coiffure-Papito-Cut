import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { ServiceAdmin } from "@/components/services/service-admin";
import { can } from "@/lib/domain/permissions";
import { requirePageAuth } from "@/server/auth/guard";
import { listServicesAdmin } from "@/server/queries/records";

export const metadata: Metadata = { title: "Prestations" };

export default async function ServicesPage() {
  const { user, salon } = await requirePageAuth(["services.view"]);
  const { categories, services } = await listServicesAdmin(salon.id);
  return (
    <div className="flex flex-col">
      <PageHeader
        kicker="Catalogue"
        title="Prestations"
        description={`${services.filter((s) => s.isActive).length} prestation(s) visibles en caisse`}
      />
      <ServiceAdmin
        services={services}
        categories={categories}
        canManage={can(user.role, "services.manage")}
        currency={salon.currency}
      />
    </div>
  );
}
