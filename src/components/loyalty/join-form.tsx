"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { joinLoyaltyAction } from "@/server/actions/loyalty-public";

export function JoinLoyaltyForm({ salonId, referralCode }: { salonId: string; referralCode?: string }) {
  const router = useRouter();
  const [firstName, setFirstName] = useState("");
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState("");
  const [error, setError] = useState<string>();
  const [existing, setExisting] = useState(false);
  const [pending, start] = useTransition();

  if (existing) {
    return (
      <p className="text-center font-semibold" data-testid="join-existing">
        Tu as déjà une carte chez nous. Demande-la au comptoir : on te l&apos;envoie sur WhatsApp.
      </p>
    );
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError(undefined);
        start(async () => {
          const r = await joinLoyaltyAction({ salonId, firstName, phone, consent, website, referralCode });
          if (!r.ok) return setError(r.error);
          if (r.data.status === "existing") return setExisting(true);
          router.push(`/fidelite/${r.data.token}`);
        });
      }}
    >
      <Field label="Prénom" htmlFor="j-first">
        <Input
          id="j-first"
          value={firstName}
          onChange={(e) => setFirstName(e.target.value)}
          autoComplete="given-name"
          required
        />
      </Field>
      <Field label="Numéro de téléphone" htmlFor="j-phone" error={error}>
        <Input
          id="j-phone"
          inputMode="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          autoComplete="tel"
          required
        />
      </Field>
      {/* Champ piège : invisible pour les humains. */}
      <input
        type="text"
        name="website"
        tabIndex={-1}
        autoComplete="off"
        value={website}
        onChange={(e) => setWebsite(e.target.value)}
        className="hidden"
        aria-hidden="true"
      />
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1" />
        <span>J&apos;accepte de recevoir des messages du salon.</span>
      </label>
      <Button type="submit" size="lg" variant="brand" disabled={pending} data-testid="join-submit">
        {pending ? "Un instant…" : "Obtenir ma carte"}
      </Button>
    </form>
  );
}
