import { ArrowLeft, Printer } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  CancelSaleButton,
  CorrectSaleButton,
  RefundSaleButton,
  SettleDueButton,
} from "@/components/sales/sale-actions";
import { Money } from "@/components/shared/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AUDIT_LABELS } from "@/lib/audit-labels";
import { PAYMENT_METHOD_LABELS, SALE_STATUS_LABELS } from "@/lib/domain/constants";
import { can, canAny, needsApproval } from "@/lib/domain/permissions";
import { formatDate, formatNumber, formatPercentBps, formatPhone, formatSaleNumber } from "@/lib/format";
import { requirePageAuth } from "@/server/auth/guard";
import { getPosCatalog, getSaleDetail } from "@/server/queries/records";
import { PaymentMethodIcon } from "@/components/shared/payment-method-icon";

const statusVariant = {
  COMPLETED: "success",
  PARTIALLY_REFUNDED: "warning",
  REFUNDED: "warning",
  CANCELLED: "destructive",
} as const;

export default async function SaleDetailPage({ params }: PageProps<"/ventes/[id]">) {
  const { user, salon } = await requirePageAuth(["sales.view", "sales.viewOwn"]);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const sale = await getSaleDetail(salon.id, id);
  if (!sale) notFound();
  const ownOnly = !can(user.role, "sales.view");
  if (ownOnly && !sale.items.some((i) => i.employeeId === user.employeeId)) notFound();
  const tz = salon.timezone;
  const currency = salon.currency;
  const catalog = can(user.role, "sales.correct") ? await getPosCatalog(salon.id) : null;
  const active = sale.status !== "CANCELLED";
  const due = active ? sale.amountDue : 0;
  const refundable = sale.total - sale.amountDue - sale.refundedAmount;

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <Button asChild variant="ghost" size="sm" className="self-start">
        <Link href="/ventes">
          <ArrowLeft /> Transactions
        </Link>
      </Button>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="kicker mb-2">{formatSaleNumber(sale.number)}</div>
          <h1 className="text-[26px] font-bold tracking-[-0.02em] sm:text-3xl">
            {sale.customerName ?? "Client de passage"}
          </h1>
          <p className="text-muted-foreground mt-1 text-[15px] capitalize italic">
            {formatDate(sale.createdAt, "EEEE d MMMM yyyy 'à' HH:mm", tz)} · encaissée par {sale.cashierName}
          </p>
        </div>
        {due > 0 ? (
          <Badge variant="warning" className="self-start px-3 py-1 text-sm sm:self-auto">
            En attente de paiement
          </Badge>
        ) : (
          <Badge variant={statusVariant[sale.status]} className="self-start px-3 py-1 text-sm sm:self-auto">
            {SALE_STATUS_LABELS[sale.status]}
          </Badge>
        )}
      </div>

      {due > 0 && (
        <div className="bg-warning-soft text-warning flex flex-col gap-3 rounded-[10px] px-4 py-3 text-[15px] sm:flex-row sm:items-center sm:justify-between">
          <span>
            <b>
              Reste à payer : {formatNumber(due)} {currency}
            </b>{" "}
            — le client paiera plus tard.
          </span>
          {can(user.role, "pos.use") && <SettleDueButton saleId={sale.id} due={due} currency={currency} />}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline">
          <a href={`/recu/${sale.id}?print=1`} target="_blank" rel="noopener">
            <Printer /> Imprimer le reçu
          </a>
        </Button>
        {active && can(user.role, "sales.correct") && catalog && (
          <CorrectSaleButton
            saleId={sale.id}
            items={sale.items
              .filter((i) => i.itemType === "SERVICE")
              .map((i) => ({ id: i.id, name: i.name, employeeId: i.employeeId }))}
            employees={catalog.employees}
          />
        )}
        {active && refundable > 0 && canAny(user.role, ["sales.refund", "pos.use"]) && (
          <RefundSaleButton
            saleId={sale.id}
            refundable={refundable}
            currency={currency}
            needsPin={needsApproval(user.role)}
          />
        )}
        {active && sale.refundedAmount === 0 && canAny(user.role, ["sales.cancel", "pos.use"]) && (
          <CancelSaleButton
            saleId={sale.id}
            total={sale.total}
            currency={currency}
            needsPin={needsApproval(user.role)}
          />
        )}
      </div>

      {sale.status === "CANCELLED" && (
        <div className="bg-destructive-soft text-destructive rounded-[10px] px-4 py-3 text-[15px]">
          <b>Vente annulée</b> {sale.cancelledAt && <>le {formatDate(sale.cancelledAt, "d MMM yyyy 'à' HH:mm", tz)}</>}{" "}
          {sale.cancelledByName && <>par {sale.cancelledByName}</>} — motif : « {sale.cancelReason} »
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Prestations</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="divide-border divide-y">
            {sale.items.map((i) => (
              <li key={i.id} className="flex items-start justify-between gap-4 py-3">
                <div className="min-w-0">
                  <div className="font-bold">
                    {i.name} {i.quantity > 1 && <span className="text-muted-foreground">×{i.quantity}</span>}
                    {i.itemType === "CARD" && (
                      <Badge variant="brand" className="ml-2">
                        Forfait prépayé
                      </Badge>
                    )}
                    {i.customerCardId && (
                      <Badge variant="brand" className="ml-2">
                        Réglé par forfait
                      </Badge>
                    )}
                    {i.offeredValue > 0 && (
                      <Badge variant="brand" className="ml-2" data-testid="item-offered">
                        Offert · valeur {formatNumber(i.offeredValue)} {currency}
                      </Badge>
                    )}
                  </div>
                  <div className="text-muted-foreground text-sm">
                    {i.employeeName ? <span className="italic">{i.employeeName}</span> : "Non attribué"}
                    {i.commissionAmount > 0 && (
                      <>
                        {" "}
                        · commission {formatPercentBps(i.commissionRate)} = {formatNumber(i.commissionAmount)}{" "}
                        {currency}
                      </>
                    )}
                  </div>
                  {i.discountAmount > 0 && (
                    <div className="text-muted-foreground text-xs">
                      {formatNumber(i.lineSubtotal)} − réduction {formatNumber(i.discountAmount)}
                    </div>
                  )}
                </div>
                <div className="text-right">
                  <Money amount={i.lineTotal} currency={currency} />
                  {i.refundedAmount > 0 && (
                    <div className="text-warning text-xs">remb. {formatNumber(i.refundedAmount)}</div>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <div className="border-border mt-2 flex flex-col gap-1.5 border-t border-dashed pt-4 text-[15px]">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Sous-total</span>
              <span className="tabular font-semibold">
                {formatNumber(sale.subtotal)} {currency}
              </span>
            </div>
            {sale.discountAmount > 0 && (
              <div className="text-brand flex justify-between">
                <span>
                  Réduction {sale.discountType === "PERCENT" ? `(${formatPercentBps(sale.discountValue)})` : ""}
                </span>
                <span className="tabular font-semibold">
                  − {formatNumber(sale.discountAmount)} {currency}
                </span>
              </div>
            )}
            {sale.atHome && (
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">
                  Déplacement à domicile
                  {sale.homeAddress && <span className="block text-xs italic">{sale.homeAddress}</span>}
                </span>
                <span className="tabular font-semibold">
                  + {formatNumber(sale.travelFee)} {currency}
                </span>
              </div>
            )}
            <div className="flex items-baseline justify-between">
              <span className="kicker-muted">{due > 0 ? "Total" : "Total encaissé"}</span>
              <Money amount={sale.total} currency={currency} className="text-2xl" />
            </div>
            {sale.tipAmount > 0 && (
              <div className="flex justify-between gap-3" data-testid="sale-tip-row">
                <span className="text-muted-foreground">
                  Bonus du client{sale.tipEmployeeName && <> pour {sale.tipEmployeeName}</>}
                  <span className="block text-xs italic">
                    Encaissé en plus, hors chiffre d&apos;affaires, versé avec la paie
                  </span>
                </span>
                <span className="tabular font-semibold">
                  + {formatNumber(sale.tipAmount)} {currency}
                </span>
              </div>
            )}
            {sale.refundedAmount > 0 && (
              <div className="text-warning flex justify-between">
                <span>Remboursé</span>
                <span className="tabular font-semibold">
                  − {formatNumber(sale.refundedAmount)} {currency}
                </span>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Paiements</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-border divide-y">
              {sale.payments.map((p) => (
                <li key={p.id} className="flex items-start justify-between gap-3 py-3 text-[15px]">
                  <PaymentMethodIcon method={p.method} className="mt-0.5 size-7" />
                  <div className="flex-1">
                    <div className="font-bold">
                      {p.kind === "REFUND" ? "Remboursement · " : ""}
                      {PAYMENT_METHOD_LABELS[p.method]}
                    </div>
                    <div className="text-muted-foreground text-sm">
                      {formatDate(p.createdAt, "d MMM HH:mm", tz)}
                      {p.reference && <> · {p.reference}</>}
                      {p.amountReceived !== null && p.changeGiven > 0 && (
                        <>
                          {" "}
                          · reçu {formatNumber(p.amountReceived)}, rendu {formatNumber(p.changeGiven)}
                        </>
                      )}
                    </div>
                  </div>
                  <Money amount={p.amount} currency={currency} className={p.amount < 0 ? "text-destructive" : ""} />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Client & historique</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 text-[15px]">
            {sale.customerId ? (
              <Link
                href={`/clients/${sale.customerId}`}
                className="border-border hover:bg-muted/50 rounded-[10px] border p-3"
              >
                <div className="font-bold">{sale.customerName}</div>
                <div className="text-muted-foreground text-sm">{formatPhone(sale.customerPhone)}</div>
              </Link>
            ) : (
              <p className="text-muted-foreground">Client de passage</p>
            )}
            <ol className="border-border flex flex-col gap-3 border-l-2 pl-4">
              {sale.history.map((h) => (
                <li key={h.id}>
                  <div className="font-semibold">{AUDIT_LABELS[h.action] ?? h.action}</div>
                  <div className="text-muted-foreground text-sm">
                    {formatDate(h.createdAt, "d MMM yyyy HH:mm", tz)} · {h.userName}
                    {typeof h.metadata?.reason === "string" && <> — « {h.metadata.reason} »</>}
                  </div>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
