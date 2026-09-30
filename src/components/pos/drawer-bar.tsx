import { History } from "lucide-react";
import Link from "next/link";
import { CashMovementButton, CloseRegisterButton } from "@/components/cash/cash-actions";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";

/**
 * Tiroir-caisse affiché en haut de la caisse : espèces attendues, entrées/sorties
 * et fermeture de la journée, sans quitter l'écran de vente.
 */
export function DrawerBar({
  expected,
  openedAtLabel,
  currency,
  noteRequired,
}: {
  expected: number;
  openedAtLabel: string;
  currency: string;
  noteRequired: boolean;
}) {
  return (
    <div className="rounded-asym-sm border-border bg-muted/40 flex items-center justify-between gap-3 border px-3 py-2">
      <div className="min-w-0">
        <div className="text-muted-foreground truncate text-[11px] font-semibold">
          <span className="hidden sm:inline">Espèces dans le tiroir · ouverte à </span>
          <span className="sm:hidden">Tiroir · </span>
          {openedAtLabel}
        </div>
        <div className="tabular text-lg leading-tight font-extrabold" data-testid="expected-cash">
          {formatNumber(expected)} <span className="text-xs font-bold opacity-55">{currency}</span>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <CashMovementButton type="IN" currency={currency} compact />
        <CashMovementButton type="OUT" currency={currency} compact />
        <Button asChild variant="ghost" size="sm" aria-label="Journal de caisse">
          <Link href="/caisse/journal">
            <History />
          </Link>
        </Button>
        <CloseRegisterButton expected={expected} currency={currency} noteRequired={noteRequired} compact />
      </div>
    </div>
  );
}
