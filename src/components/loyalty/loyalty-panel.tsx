"use client";
import { Gift, Link2, MessageCircle, Pencil } from "lucide-react";
import { useState } from "react";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { formatDate } from "@/lib/format";
import { adjustLoyaltyAction, regenerateLoyaltyLinkAction } from "@/server/actions/loyalty";
import type { CustomerLoyalty } from "@/server/queries/loyalty";
import { ReferralSection } from "./referral-section";
import { StampGrid } from "./stamp-grid";
import { whatsappHref } from "./whatsapp";
import { loyaltyEntryLabel } from "@/lib/domain/referral";

export function LoyaltyPanel({
  customerId,
  firstName,
  phone,
  salonName,
  baseUrl,
  data,
  canAdjust,
  canManage,
  tz,
}: {
  customerId: string;
  firstName: string;
  phone: string | null;
  salonName: string;
  baseUrl: string;
  data: CustomerLoyalty;
  canAdjust: boolean;
  /** `customers.manage` : choisir le parrain avant la 1re visite. */
  canManage: boolean;
  tz: string;
}) {
  const { progress, config } = data;
  const url = `${baseUrl}/fidelite/${data.token}`;
  const message =
    progress.rewards > 0
      ? `Bonjour ${firstName}, ta coupe offerte t'attend chez ${salonName} ! Ta carte : ${url}`
      : `Bonjour ${firstName}, voici ta carte fidélité ${salonName} : ${progress.stamps}/${config.stampsForReward} tampons. ${url}`;
  const { pending, run } = useServerAction();

  return (
    <Card data-testid="loyalty-panel">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2">
          <Gift className="text-brand size-5" /> Carte fidélité
        </CardTitle>
        {!config.enabled && <span className="text-muted-foreground text-xs">Programme désactivé</span>}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <StampGrid filled={progress.stamps} total={config.stampsForReward} className="max-w-xs" />
        <p className="text-sm font-semibold" data-testid="loyalty-status">
          {progress.rewards > 0
            ? `Coupe offerte disponible${progress.rewards > 1 ? ` (${progress.rewards})` : ""}`
            : `${progress.stamps}/${config.stampsForReward} tampons, plus que ${progress.toNext}`}
        </p>
        <div className="flex flex-wrap gap-2">
          {phone && (
            <Button asChild variant="brand" size="sm">
              <a href={whatsappHref(phone, message)} target="_blank" rel="noreferrer" data-testid="loyalty-whatsapp">
                <MessageCircle /> Envoyer sa carte sur WhatsApp
              </a>
            </Button>
          )}
          {canAdjust && <AdjustLoyaltyButton customerId={customerId} />}
          {canAdjust && (
            <Button
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() =>
                run(() => regenerateLoyaltyLinkAction(customerId), {
                  success: "Nouveau lien créé : l'ancien ne fonctionne plus",
                })
              }
            >
              <Link2 /> Nouveau lien
            </Button>
          )}
        </div>
        {((config.enabled && config.referralEnabled) ||
          data.referral.referrer ||
          data.referral.filleuls.length > 0) && (
          <ReferralSection
            customerId={customerId}
            firstName={firstName}
            phone={phone}
            salonName={salonName}
            baseUrl={baseUrl}
            referral={data.referral}
            enabled={config.enabled && config.referralEnabled}
            canManage={canManage}
            canAdjust={canAdjust}
            tz={tz}
          />
        )}
        {data.entries.length > 0 && (
          <ul className="divide-border divide-y text-sm" data-testid="loyalty-entries">
            {data.entries.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="font-semibold">{loyaltyEntryLabel(e)}</span>
                  {e.saleNumber !== null && <span className="text-muted-foreground"> · vente n°{e.saleNumber}</span>}
                  {e.note && <span className="text-muted-foreground block truncate">{e.note}</span>}
                </span>
                <span className="text-muted-foreground shrink-0 text-xs">
                  {formatDate(e.occurredAt, "d MMM yyyy", tz)}
                </span>
                <span className="tabular w-10 shrink-0 text-right font-bold">
                  {e.delta > 0 ? `+${e.delta}` : e.delta}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function AdjustLoyaltyButton({ customerId }: { customerId: string }) {
  const [open, setOpen] = useState(false);
  const [delta, setDelta] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();
  const { pending, run } = useServerAction();

  function save() {
    const n = Number(delta);
    if (!Number.isInteger(n) || n === 0) return setError("Indiquez un nombre, par exemple 1 ou -1.");
    if (note.trim().length < 3) return setError("Indiquez le motif.");
    run(() => adjustLoyaltyAction({ customerId, delta: n, note: note.trim() }), {
      success: "Tampons ajustés",
      onSuccess: () => setOpen(false),
      onError: (r) => setError(r.error),
    });
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setDelta("");
          setNote("");
          setError(undefined);
          setOpen(true);
        }}
        data-testid="loyalty-adjust"
      >
        <Pencil /> Ajuster
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <DialogHeader>
              <DialogTitle>Ajuster les tampons</DialogTitle>
              <DialogDescription>
                Ajoutez (ex. 1) ou retirez (ex. -1) des tampons. Le motif est gardé.
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-4">
              <Field label="Tampons" htmlFor="l-delta" error={error}>
                <Input
                  id="l-delta"
                  inputMode="numeric"
                  value={delta}
                  onChange={(e) => setDelta(e.target.value.replace(/[^\d-]/g, "").slice(0, 4))}
                  data-testid="loyalty-delta"
                />
              </Field>
              <Field label="Motif" htmlFor="l-note">
                <Input
                  id="l-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Ex. oubli de tampon le 12/12"
                  data-testid="loyalty-note"
                />
              </Field>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" disabled={pending} data-testid="loyalty-adjust-save">
                {pending ? "Enregistrement…" : "Enregistrer"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
