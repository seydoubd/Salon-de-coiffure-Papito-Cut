"use client";
import { MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useServerAction } from "@/hooks/use-server-action";
import { markRemindedAction } from "@/server/actions/reminders";

/** Vrai lien (un `window.open` après une attente serait bloqué) ; le clic enregistre la relance. */
export function ReminderWhatsAppButton({ customerId, href }: { customerId: string; href: string }) {
  const { run } = useServerAction();
  return (
    <Button asChild variant="success" size="sm">
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        onClick={() => run(() => markRemindedAction(customerId))}
        data-testid="reminder-whatsapp"
      >
        <MessageCircle /> WhatsApp
      </a>
    </Button>
  );
}
