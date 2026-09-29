import type { Metadata } from "next";
import { OpenRegister } from "@/components/pos/open-register";
import { PosTerminal, type PosInitial } from "@/components/pos/pos-terminal";
import { formatDate } from "@/lib/format";
import { requirePageAuth } from "@/server/auth/guard";
import { param } from "@/server/period";
import { getCurrentCash } from "@/server/queries/analytics";
import { getAppointment, getPosCatalog } from "@/server/queries/records";

export const metadata: Metadata = { title: "Caisse" };

export default async function PosPage({ searchParams }: PageProps<"/caisse">) {
  const { salon } = await requirePageAuth(["pos.use"]);
  const sp = await searchParams;
  const [cash, catalog] = await Promise.all([getCurrentCash({ salonId: salon.id, tz: salon.timezone }), getPosCatalog(salon.id)]);
  if (!cash) return <OpenRegister currency={salon.currency} suggested={50000} />;

  // Encaissement d'un rendez-vous : cliente, prestation et coiffeur pré-remplis.
  let initial: PosInitial = null;
  const rdv = param(sp, "rdv");
  if (rdv && /^[0-9a-f-]{36}$/.test(rdv)) {
    const row = await getAppointment(salon.id, rdv);
    const service = catalog.services.find((s) => s.id === row?.appointment.serviceId);
    if (row && !row.appointment.saleId && service) {
      initial = {
        appointmentId: row.appointment.id,
        customer: row.customer
          ? { id: row.customer.id, firstName: row.customer.firstName, lastName: row.customer.lastName, phone: row.customer.phone, lastVisitAt: row.customer.lastVisitAt }
          : null,
        lines: [
          { key: "rdv", serviceId: service.id, name: service.name, unitPrice: service.price, quantity: 1, employeeId: row.appointment.employeeId },
        ],
      };
    }
  }

  return (
    <PosTerminal
      key={initial?.appointmentId ?? "pos"}
      categories={catalog.categories}
      services={catalog.services}
      employees={catalog.employees}
      currency={salon.currency}
      tz={salon.timezone}
      cashLabel={`depuis ${formatDate(cash.openedAt, "HH:mm", salon.timezone)}`}
      initial={initial}
    />
  );
}
