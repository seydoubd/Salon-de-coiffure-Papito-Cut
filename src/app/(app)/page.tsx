import type { Metadata } from "next";
import { can } from "@/lib/domain/permissions";
import { requirePageAuth } from "@/server/auth/guard";
import { param } from "@/server/period";
import { ManagerDashboard } from "@/components/dashboard/manager-dashboard";
import { CashierDashboard } from "@/components/dashboard/cashier-dashboard";
import { StylistDashboard } from "@/components/dashboard/stylist-dashboard";
import { AccessDeniedNotice } from "@/components/dashboard/access-denied-notice";

export const metadata: Metadata = { title: "Tableau de bord" };

export default async function DashboardPage({ searchParams }: PageProps<"/">) {
  const auth = await requirePageAuth(["dashboard.view"]);
  const denied = param(await searchParams, "refus") === "1";
  const role = auth.user.role;
  return (
    <>
      {denied && <AccessDeniedNotice />}
      {can(role, "dashboard.financials") ? (
        <ManagerDashboard auth={auth} />
      ) : can(role, "pos.use") ? (
        <CashierDashboard auth={auth} />
      ) : (
        <StylistDashboard auth={auth} />
      )}
    </>
  );
}
