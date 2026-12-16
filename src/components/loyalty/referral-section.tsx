"use client";
import { Link2, MessageCircle, UserRoundPlus, X } from "lucide-react";
import { useState } from "react";
import { CustomerSearchDialog } from "@/components/customers/customer-search-dialog";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useServerAction } from "@/hooks/use-server-action";
import { referralJoinPath, shortName } from "@/lib/domain/referral";
import { formatDate, fullName } from "@/lib/format";
import { regenerateReferralCodeAction, setReferrerAction } from "@/server/actions/loyalty";
import type { CustomerLoyalty } from "@/server/queries/loyalty";
import { whatsappHref } from "./whatsapp";

type Change = { referrerId: string | null; label: string };

/** Fiche client : « Parrainé par », filleuls, lien de parrainage. */
export function ReferralSection({
  customerId,
  firstName,
  phone,
  salonName,
  baseUrl,
  referral,
  enabled,
  canManage,
  canAdjust,
  tz,
}: {
  customerId: string;
  firstName: string;
  phone: string | null;
  salonName: string;
  baseUrl: string;
  referral: CustomerLoyalty["referral"];
  /** Programme et parrainage actifs. */
  enabled: boolean;
  /** `customers.manage`. */
  canManage: boolean;
  /** `loyalty.adjust` (propriétaire, gérant). */
  canAdjust: boolean;
  tz: string;
}) {
  const [searching, setSearching] = useState(false);
  const [change, setChange] = useState<Change | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();
  const { pending, run } = useServerAction();
  const link = `${baseUrl}${referralJoinPath(referral.salonId, referral.code)}`;
  // Après la 1re visite, seul le propriétaire ou le gérant change le parrain, avec un motif.
  const needsNote = referral.qualified;
  const canChange = enabled && canManage && (!needsNote || canAdjust);

  function apply(c: Change, why?: string) {
    run(() => setReferrerAction({ customerId, referrerId: c.referrerId, note: why }), {
      success: c.referrerId ? `Parrain enregistré : ${c.label}` : "Parrain retiré",
      onSuccess: () => setChange(null),
      onError: (r) => setError(r.error),
    });
  }

  function choose(c: Change) {
    setError(undefined);
    if (needsNote) {
      setNote("");
      setChange(c);
    } else apply(c);
  }

  return (
    <div className="border-border flex flex-col gap-3 border-t pt-4" data-testid="referral-section">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">Parrainé par :</span>
        <span data-testid="referral-referrer">{referral.referrer ? shortName(referral.referrer) : "personne"}</span>
        {canChange && (
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => setSearching(true)}
            data-testid="referral-choose"
          >
            <UserRoundPlus /> {referral.referrer ? "Changer" : "Choisir"}
          </Button>
        )}
        {canChange && referral.referrer && (
          <Button
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => choose({ referrerId: null, label: "" })}
            data-testid="referral-remove"
          >
            <X /> Retirer
          </Button>
        )}
      </div>

      {referral.filleuls.length > 0 && (
        <div>
          <div className="kicker-muted mb-1">Ses filleuls</div>
          <ul className="divide-border divide-y text-sm" data-testid="referral-filleuls">
            {referral.filleuls.map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-3 py-1.5">
                <span className="font-semibold">{fullName(x)}</span>
                <span className="text-muted-foreground shrink-0">
                  {x.cameAt ? `venu le ${formatDate(x.cameAt, "d MMM yyyy", tz)}` : "pas encore de visite comptée"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {enabled && (
        <div className="flex flex-col gap-2">
          <div className="kicker-muted">Son lien de parrainage</div>
          <a
            href={link}
            target="_blank"
            rel="noreferrer"
            className="text-brand truncate text-sm font-semibold"
            data-testid="referral-link"
          >
            {link}
          </a>
          <div className="flex flex-wrap gap-2">
            {phone && (
              <Button asChild variant="outline" size="sm">
                <a
                  href={whatsappHref(
                    phone,
                    `Bonjour ${firstName}, voici ton lien de parrainage ${salonName} : à la 1re coupe de chaque ami venu avec ce lien, vous gagnez chacun un tampon. ${link}`,
                  )}
                  target="_blank"
                  rel="noreferrer"
                  data-testid="referral-whatsapp"
                >
                  <MessageCircle /> Envoyer son lien de parrainage
                </a>
              </Button>
            )}
            {canAdjust && (
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={() =>
                  run(() => regenerateReferralCodeAction(customerId), {
                    success: "Nouveau code de parrainage : l'ancien lien ne fonctionne plus",
                  })
                }
                data-testid="referral-regenerate"
              >
                <Link2 /> Nouveau code
              </Button>
            )}
          </div>
        </div>
      )}

      <CustomerSearchDialog
        open={searching}
        onOpenChange={setSearching}
        title="Parrainé par"
        description="Cherchez le client qui l'a fait venir."
        excludeId={customerId}
        onPick={(hit) => {
          setSearching(false);
          choose({ referrerId: hit.id, label: hit.firstName });
        }}
      />

      <Dialog open={!!change} onOpenChange={(v) => !v && setChange(null)}>
        <DialogContent className="sm:max-w-sm">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (note.trim().length < 3) return setError("Indiquez le motif.");
              if (change) apply(change, note.trim());
            }}
          >
            <DialogHeader>
              <DialogTitle>
                {change?.referrerId ? `Nouveau parrain : ${change.label}` : "Retirer le parrain"}
              </DialogTitle>
              <DialogDescription>
                Ce client est déjà venu : les tampons de parrainage suivront le changement. Le motif est gardé dans le
                journal.
              </DialogDescription>
            </DialogHeader>
            <DialogBody>
              <Field label="Motif" htmlFor="r-note" error={error}>
                <Input
                  id="r-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Ex. erreur de saisie au comptoir"
                  data-testid="referral-note"
                />
              </Field>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setChange(null)}>
                Annuler
              </Button>
              <Button type="submit" disabled={pending} data-testid="referral-note-save">
                {pending ? "Enregistrement…" : "Enregistrer"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
