import { AppShell } from "@/components/layout/app-shell";
import { can } from "@/lib/domain/permissions";
import { navForRole } from "@/lib/navigation";
import { requirePageAuth } from "@/server/auth/guard";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, salon } = await requirePageAuth();
  return (
    <AppShell
      nav={navForRole(user.role)}
      user={{ id: user.id, fullName: user.fullName, role: user.role }}
      salonName={salon.name}
      canSearchCustomers={can(user.role, "customers.view")}
    >
      {children}
    </AppShell>
  );
}
