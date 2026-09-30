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

/** Correction manuelle des séances restantes (patron ou gérant), avec motif obligatoire. */
export function AdjustSessionsButton({ card }: { card: CardInfo }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(String(card.remainingSessions));
  const [reason, setReason] = useState("");
  const { pending, run } = useServerAction();
  const next = Number(value || 0);
  const valid = value !== "" && next <= card.totalSessions && next !== card.remainingSessions;
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)} data-testid="adjust-card">
        <Pencil /> Corriger les séances
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Corriger « {card.name} »</DialogTitle>
            <DialogDescription>
              Actuellement {card.remainingSessions} séance(s) restante(s) sur {card.totalSessions}.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-4">
            <Field label="Séances restantes" htmlFor="c-remaining" hint={`Entre 0 et ${card.totalSessions}`}>
              <Input
                id="c-remaining"
                inputMode="numeric"
                value={value}
                onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))}
                className="text-lg font-bold"
              />
            </Field>
            <Field label="Motif" htmlFor="c-reason">
              <Input
                id="c-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ex. première coupe non décomptée"
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Annuler
            </Button>
            <Button
              disabled={pending || !valid || reason.trim().length < 3}
              data-testid="save-card-adjust"
              onClick={() =>
                run(
                  () => adjustCardSessionsAction({ cardId: card.id, remainingSessions: next, reason: reason.trim() }),
                  {
                    success: "Séances corrigées",
                    onSuccess: () => setOpen(false),
                  },
                )
              }
            >
              Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
