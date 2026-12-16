"use client";
import { Printer } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { QrCode } from "@/components/printing/qr-code";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useServerAction } from "@/hooks/use-server-action";
import type { LoyaltyConfig } from "@/lib/domain/loyalty";
import { saveLoyaltySettingsAction } from "@/server/actions/loyalty";

export function LoyaltySettingsForm({
  config,
  joinUrl,
  salonName,
}: {
  config: LoyaltyConfig;
  joinUrl: string;
  salonName: string;
}) {
  const [enabled, setEnabled] = useState(config.enabled);
  const [referralEnabled, setReferralEnabled] = useState(config.referralEnabled);
  const [stamps, setStamps] = useState(String(config.stampsForReward));
  const [cap, setCap] = useState(String(config.rewardCap));
  const { pending, run } = useServerAction();

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
      <Card>
        <CardHeader>
          <CardTitle>Carte fidélité à tampons</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () =>
                  saveLoyaltySettingsAction({
                    enabled,
                    referralEnabled,
                    stampsForReward: Number(stamps),
                    rewardCap: Number(cap),
                  }),
                { success: "Réglages enregistrés" },
              );
            }}
          >
            <label className="border-border flex items-center justify-between gap-4 rounded-[10px] border p-4">
              <span>
                <span className="block text-sm font-semibold">Programme activé</span>
                <span className="text-muted-foreground block text-sm">
                  {config.launchedAt
                    ? "Seules les ventes faites depuis le lancement comptent."
                    : "À l'activation, tous les clients démarrent à zéro."}
                </span>
              </span>
              <Switch checked={enabled} onCheckedChange={setEnabled} data-testid="loyalty-enabled" />
            </label>
            <label className="border-border flex items-center justify-between gap-4 rounded-[10px] border p-4">
              <span>
                <span className="block text-sm font-semibold">Parrainage activé</span>
                <span className="text-muted-foreground block text-sm">
                  Quand un ami venu avec le lien d&apos;un client paie sa 1re coupe, chacun gagne un tampon.
                </span>
              </span>
              <Switch
                checked={referralEnabled}
                onCheckedChange={setReferralEnabled}
                disabled={!enabled}
                data-testid="referral-enabled"
              />
            </label>
            <Field label="Tampons pour une coupe offerte" htmlFor="l-stamps">
              <Input
                id="l-stamps"
                inputMode="numeric"
                value={stamps}
                onChange={(e) => setStamps(e.target.value.replace(/\D/g, ""))}
              />
            </Field>
            <Field
              label="Plafond de la coupe offerte (FCFA)"
              htmlFor="l-cap"
              hint="Au-delà, le client paie la différence."
            >
              <Input
                id="l-cap"
                inputMode="numeric"
                value={cap}
                onChange={(e) => setCap(e.target.value.replace(/\D/g, ""))}
              />
            </Field>
            <p className="text-muted-foreground text-sm">
              Les prestations qui donnent un tampon se choisissent dans Prestations (case « Donne un tampon de fidélité
              »).
            </p>
            <Button type="submit" disabled={pending} data-testid="loyalty-save">
              {pending ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </form>
        </CardContent>
      </Card>
      <Card data-testid="loyalty-counter-qr">
        <CardHeader>
          <CardTitle>QR du comptoir</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col items-center gap-3 text-center">
          <div className="text-lg font-black uppercase">{salonName}</div>
          <QrCode value={joinUrl} className="w-56" label="QR d'inscription à la carte fidélité" />
          <div className="font-bold">Scanne et récupère ta carte fidélité</div>
          <Button variant="outline" asChild>
            <Link href="/affiche-fidelite" target="_blank" data-testid="loyalty-poster-link">
              <Printer /> Afficher et imprimer l&apos;affiche
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
