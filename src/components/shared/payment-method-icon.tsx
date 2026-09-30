import { Banknote, CreditCard, Split } from "lucide-react";
import type { CheckoutMethod } from "@/lib/domain/constants";
import { cn } from "@/lib/utils";

/**
 * Pictogramme d'un moyen de paiement.
 * Wave et Orange Money : marques simplifiées aux couleurs officielles (bleu Wave, orange Orange).
 * Espèces, carte et mixte : icônes génériques.
 */
export function PaymentMethodIcon({ method, className }: { method: CheckoutMethod; className?: string }) {
  const size = cn("size-6 shrink-0", className);
  switch (method) {
    case "WAVE":
      return (
        <svg viewBox="0 0 32 32" className={size} role="img" aria-label="Wave">
          <rect width="32" height="32" rx="8" fill="#1DC8F2" />
          <path
            d="M5 17.5c2.2-3.4 4.4-3.4 6.6 0s4.4 3.4 6.6 0 4.4-3.4 6.6 0"
            fill="none"
            stroke="#fff"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "ORANGE_MONEY":
      return (
        <svg viewBox="0 0 32 32" className={size} role="img" aria-label="Orange Money">
          <rect width="32" height="32" fill="#FF7900" />
          <rect x="5" y="23" width="22" height="3" fill="#fff" />
          <text
            x="4.5"
            y="19"
            fill="#fff"
            fontFamily="Arial, Helvetica, sans-serif"
            fontSize="14"
            fontWeight="700"
            letterSpacing="-0.5"
          >
            OM
          </text>
        </svg>
      );
    case "CARD":
      return <CreditCard className={size} aria-hidden />;
    case "MIXED":
      return <Split className={size} aria-hidden />;
    default:
      return <Banknote className={size} aria-hidden />;
  }
}
