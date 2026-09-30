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
      // Pingouin Wave sur fond bleu, redessiné d'après le logo fourni par le salon.
      return (
        <svg viewBox="0 0 100 100" className={size} role="img" aria-label="Wave">
          <rect width="100" height="100" rx="24" fill="#1DC8F2" />
          <path d="M33 86V44c0-15 7.6-26 17-26s17 11 17 26v42c0 3-2 5-5 5H38c-3 0-5-2-5-5Z" fill="#111" />
          <path d="M35 55 20 36c-2.2-2.8 1.4-6.4 4.2-4.2L38 45Z" fill="#111" />
          <ellipse cx="51" cy="66" rx="10.5" ry="18" fill="#fff" />
          <circle cx="44.5" cy="33" r="3" fill="#fff" />
          <circle cx="56.5" cy="33" r="3" fill="#fff" />
          <ellipse cx="50.5" cy="41" rx="7" ry="3" fill="#F7931E" />
          <ellipse cx="40.5" cy="90" rx="8" ry="4.5" fill="#F7931E" />
          <ellipse cx="60.5" cy="90" rx="8" ry="4.5" fill="#F7931E" />
        </svg>
      );
    case "ORANGE_MONEY":
      // Flèches Orange Money, redessinées d'après le logo fourni par le salon.
      return (
        <svg viewBox="40 40 432 432" className={size} role="img" aria-label="Orange Money">
          <rect x="44" y="44" width="424" height="424" rx="100" fill="#fff" stroke="#E5E5E5" strokeWidth="8" />
          <g fill="none" strokeWidth="50" strokeLinecap="round" strokeLinejoin="round">
            <path d="M104 206H224V326M224 206 98 332" stroke="#111" />
            <path d="M300 186V306H420M300 306 426 180" stroke="#FF6600" />
          </g>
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
