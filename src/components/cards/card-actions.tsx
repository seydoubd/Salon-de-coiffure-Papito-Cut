"use client";
import { Copy, MessageCircle, Pencil, QrCode as QrIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { QrCode } from "@/components/printing/qr-code";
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
import { adjustCardSessionsAction } from "@/server/actions/cards";

type CardInfo = { id: string; name: string; remainingSessions: number; totalSessions: number };

/** Lien WhatsApp vers le client (numéro sénégalais à 9 chiffres complété par 221). */
function whatsappHref(phone: string, text: string) {
  const digits = phone.replace(/\D/g, "");
  return `https://wa.me/${digits.length === 9 ? `221${digits}` : digits}?text=${encodeURIComponent(text)}`;
}

/** Envoi du lien de suivi au client : QR à scanner, lien à copier ou message WhatsApp. */
export function ShareCardButton({
  card,
  url,
  customerFirstName,
  customerPhone,
  salonName,
}: {
  card: CardInfo;
  url: string;
  customerFirstName: string;
  customerPhone: string | null;
  salonName: string;
}) {
  const [open, setOpen] = useState(false);
  const message = `Bonjour ${customerFirstName}, voici le suivi de votre forfait « ${card.name} » chez ${salonName} : il vous reste ${card.remainingSessions} séance(s) sur ${card.totalSessions}. ${url}`;
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)} data-testid="share-card">
        <QrIcon /> Envoyer au client
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Suivi du forfait</DialogTitle>
            <DialogDescription>
              Le client voit ses séances restantes sur cette page, sans compte ni mot de passe.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col items-center gap-4">
            <QrCode value={url} className="w-48" label="QR code du forfait" />
            <p className="text-muted-foreground text-center text-sm">
              Le client peut scanner ce code avec son téléphone.
            </p>
            <div className="flex w-full flex-col gap-2">
              {customerPhone && (
                <Button asChild variant="brand">
                  <a href={whatsappHref(customerPhone, message)} target="_blank" rel="noreferrer">
                    <MessageCircle /> Envoyer sur WhatsApp
                  </a>
                </Button>
              )}
              <Button
                variant="outline"
                onClick={() =>
                  navigator.clipboard.writeText(url).then(
                    () => toast.success("Lien copié"),
                    () => toast.error("Copie impossible"),
                  )
                }
              >
                <Copy /> Copier le lien
              </Button>
            </div>
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * Correction manuelle d'un forfait (patron ou gérant) : on saisit les séances déjà faites,
 * l'écran montre ce qui restera. Motif facultatif, noté dans l'historique de la carte.
 */
export function AdjustSessionsButton({ card }: { card: CardInfo }) {
  const [open, setOpen] = useState(false);
  const usedNow = card.totalSessions - card.remainingSessions;
  const [used, setUsed] = useState(String(usedNow));
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const { pending, run } = useServerAction();
  const nextUsed = used === "" ? null : Number(used);
  const remaining = nextUsed === null ? null : card.totalSessions - nextUsed;

  function save() {
    if (nextUsed === null) return setError("Indiquez le nombre de séances déjà faites.");
    if (nextUsed > card.totalSessions) return setError(`Ce forfait compte ${card.totalSessions} séances au total.`);
    if (nextUsed === usedNow) return setError("C'est déjà le nombre enregistré.");
    run(
      () =>
        adjustCardSessionsAction({
          cardId: card.id,
          remainingSessions: card.totalSessions - nextUsed,
          reason: reason.trim(),
        }),
      {
        success: "Séances corrigées",
        onSuccess: () => setOpen(false),
        onError: (r) => setError(r.error),
      },
    );
  }

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          setUsed(String(usedNow));
          setReason("");
          setError(undefined);
          setOpen(true);
        }}
        data-testid="adjust-card"
      >
        <Pencil /> Corriger les séances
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
              <DialogTitle>Corriger « {card.name} »</DialogTitle>
              <DialogDescription>
                Aujourd&apos;hui : {usedNow} séance(s) faite(s), {card.remainingSessions} restante(s) sur{" "}
                {card.totalSessions}.
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-4">
              <Field
                label="Séances déjà faites"
                htmlFor="c-used"
                hint={`Entre 0 et ${card.totalSessions}`}
                error={error}
              >
                <Input
                  id="c-used"
                  inputMode="numeric"
                  value={used}
                  onChange={(e) => {
                    setUsed(e.target.value.replace(/\D/g, "").slice(0, 3));
                    setError(undefined);
                  }}
                  className="text-lg font-bold"
                  data-testid="card-used"
                />
              </Field>
              {remaining !== null && remaining >= 0 && (
                <p className="text-sm font-semibold" data-testid="card-remaining-preview">
                  Il restera {remaining} séance{remaining > 1 ? "s" : ""} au client.
                </p>
              )}
              <Field label="Motif (facultatif)" htmlFor="c-reason">
                <Input
                  id="c-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Ex. première coupe non décomptée"
                />
              </Field>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" disabled={pending} data-testid="save-card-adjust">
                {pending ? "Enregistrement…" : "Enregistrer"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
