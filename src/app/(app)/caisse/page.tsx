import type { Metadata } from "next";
import { DrawerBar } from "@/components/pos/drawer-bar";
import { OpenRegister } from "@/components/pos/open-register";
import { PosTerminal, type PosInitial } from "@/components/pos/pos-terminal";
import { serviceLine } from "@/components/pos/cart-model";
import { formatDate } from "@/lib/format";
import { toYmd } from "@/lib/domain/dates";
import { can, needsApproval } from "@/lib/domain/permissions";
import { requirePageAuth } from "@/server/auth/guard";
import { db } from "@/server/db";
import { param } from "@/server/period";
import { getCurrentCash, getRegisterPayments } from "@/server/queries/analytics";
import { listCardPlans } from "@/server/queries/cards";
import { listProducts } from "@/server/queries/stock";
import { getSuggestedOpeningFloat } from "@/server/services/cash";
import { getTicket } from "@/server/services/queue";
import {
  getAppointment,
  getCustomerBrief,
  getPosCatalog,
  getRecentServiceIds,
  getSalonProfile,
  listExpenseCategories,
} from "@/server/queries/records";

export const metadata: Metadata = { title: "Caisse" };

export default async function PosPage({ searchParams }: PageProps<"/caisse">) {
  const { user, salon } = await requirePageAuth(["pos.use"]);
  const sp = await searchParams;
  const [cash, catalog, plans, products, profile, expenseCategories, recentServiceIds] = await Promise.all([
    getCurrentCash({ salonId: salon.id, tz: salon.timezone }),
    getPosCatalog(salon.id),
    listCardPlans(salon.id, true),
    listProducts(salon.id, { activeOnly: true }),
    getSalonProfile(salon.id),
    can(user.role, "expenses.create") ? listExpenseCategories(salon.id) : Promise.resolve([]),
    getRecentServiceIds(salon.id),
  ]);
  if (!cash) {
    const suggested = await getSuggestedOpeningFloat({ db, salonId: salon.id });
    return <OpenRegister currency={salon.currency} suggested={suggested} />;
  }
  const registerPayments = await getRegisterPayments({ salonId: salon.id }, cash.id);

  // Encaissement d'un rendez-vous : client, prestation et coiffeur pré-remplis.
  let initial: PosInitial = null;
  const rdv = param(sp, "rdv");
  if (rdv && /^[0-9a-f-]{36}$/.test(rdv)) {
    const row = await getAppointment(salon.id, rdv);
    const service = catalog.services.find((s) => s.id === row?.appointment.serviceId);
    if (row && !row.appointment.saleId && service) {
      initial = {
        appointmentId: row.appointment.id,
        customer: row.customer
          ? {
              id: row.customer.id,
              firstName: row.customer.firstName,
              lastName: row.customer.lastName,
              phone: row.customer.phone,
              lastVisitAt: row.customer.lastVisitAt,
            }
          : null,
        lines: [serviceLine(service, row.appointment.employeeId, "rdv")],
        home: row.appointment.atHome
          ? { travelFee: profile?.settings.homeTravelFee ?? 0, address: row.appointment.address ?? "" }
          : null,
      };
    }
  }

  // Encaissement d'un ticket de la file d'attente : client, prestation et coiffeur pré-remplis.
  const ticketId = param(sp, "ticket");
  if (!initial && ticketId && /^[0-9a-f-]{36}$/.test(ticketId)) {
    const ticket = await getTicket({ db, salonId: salon.id }, ticketId).catch(() => null);
    if (ticket && !ticket.saleId) {
      const service = catalog.services.find((s) => s.id === ticket.serviceId);
      const customer = ticket.customerId ? await getCustomerBrief(salon.id, ticket.customerId) : null;
      initial = {
        appointmentId: null,
        queueTicketId: ticket.id,
        customer: customer ?? null,
        lines: service ? [serviceLine(service, ticket.employeeId, "file")] : [],
      };
    }
  }

  // Encaissement depuis une fiche client : client présélectionné.
  const client = param(sp, "client");
  if (!initial && client && /^[0-9a-f-]{36}$/.test(client)) {
    const customer = await getCustomerBrief(salon.id, client);
    if (customer) initial = { appointmentId: null, customer, lines: [] };
  }

  return (
    <PosTerminal
      key={initial?.appointmentId ?? initial?.queueTicketId ?? initial?.customer?.id ?? "pos"}
      categories={catalog.categories}
      services={catalog.services}
      recentServiceIds={recentServiceIds}
      plans={plans.map((p) => ({
        id: p.id,
        name: p.name,
        price: p.price,
        sessions: p.sessions,
        validityDays: p.validityDays,
        serviceIds: p.serviceIds,
      }))}
      products={products
        .filter((p) => p.salePrice !== null)
        .map((p) => ({
          id: p.id,
          name: p.name,
          price: p.salePrice!,
          stock: p.stockQuantity,
          categoryId: p.categoryId,
          categoryColor: p.categoryColor,
          commissionable: (p.commissionRate ?? 0) > 0,
        }))}
      employees={catalog.employees}
      currency={salon.currency}
      tz={salon.timezone}
      drawer={
        <DrawerBar
          expected={cash.expected}
          openedAtLabel={formatDate(cash.openedAt, "HH:mm", salon.timezone)}
          currency={salon.currency}
          noteRequired={profile?.settings.varianceNoteRequiredFor.includes(user.role) ?? false}
          openingFloat={can(user.role, "cash.history") ? cash.openingFloat : undefined}
          payments={registerPayments}
          tz={salon.timezone}
          expense={
            expenseCategories.length > 0
              ? {
                  categories: expenseCategories.map((c) => ({ id: c.id, name: c.name, code: c.code })),
                  products: products.map((p) => ({ id: p.id, name: p.name, stockQuantity: p.stockQuantity })),
                  today: toYmd(new Date(), salon.timezone),
                  reserveAllowed: can(user.role, "expenses.view"),
                  drawerCash: cash.expected,
                }
              : undefined
          }
        />
      }
      initial={initial}
      homeTravelFee={profile?.settings.homeTravelFee ?? 0}
      needsApproval={needsApproval(user.role)}
    />
  );
}
