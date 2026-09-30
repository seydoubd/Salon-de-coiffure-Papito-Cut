import { History } from "lucide-react";
import Link from "next/link";
import type { ExpenseCategoryOption, ExpenseProductOption } from "@/components/expenses/expense-dialogs";
import { CashMovementButton, CloseRegisterButton, CorrectFloatButton } from "@/components/cash/cash-actions";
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
  openingFloat,
  expense,
}: {
  expected: number;
  openedAtLabel: string;
  currency: string;
  noteRequired: boolean;
  /** Fond de caisse, affiché avec un bouton de correction pour le gérant et le propriétaire. */
  openingFloat?: number;
  /** Catégories de dépenses : la sortie propose alors « dépense » ou « retrait ». */
  expense?: { categories: ExpenseCategoryOption[]; products: ExpenseProductOption[]; today: string };
}) {
  return (
    <div className="rounded-asym-sm border-border bg-muted/40 flex items-center justify-between gap-3 border px-3 py-2">
      <div className="min-w-0">
        <div className="text-muted-foreground truncate text-[11px] font-semibold">
          <span className="hidden sm:inline">Espèces dans le tiroir · ouverte à </span>
          <span className="sm:hidden">Tiroir · </span>
          {openedAtLabel}
        </div>
        <div className="flex items-baseline gap-2">
          <div className="tabular text-lg leading-tight font-extrabold whitespace-nowrap" data-testid="expected-cash">
            {formatNumber(expected)} <span className="text-xs font-bold opacity-55">{currency}</span>
          </div>
          {openingFloat !== undefined && (
            <span className="text-[11px] whitespace-nowrap">
              <CorrectFloatButton openingFloat={openingFloat} currency={currency} />
            </span>
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <CashMovementButton type="IN" currency={currency} compact />
        <CashMovementButton type="OUT" currency={currency} compact expense={expense} />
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
