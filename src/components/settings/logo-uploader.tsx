"use client";
import { ImagePlus, Trash2 } from "lucide-react";
import { useRef } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useServerAction } from "@/hooks/use-server-action";
import { removeLogoAction, uploadLogoAction } from "@/server/actions/settings";

/** Logo affiché en haut des tickets imprimés via le navigateur. */
export function LogoUploader({ logoUrl }: { logoUrl: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  const { pending, run } = useServerAction();

  function upload(file: File) {
    if (file.size > 3 * 1024 * 1024) {
      toast.error("Image trop lourde (3 Mo maximum).");
      return;
    }
    const form = new FormData();
    form.set("logo", file);
    run(() => uploadLogoAction(form), { success: "Logo mis à jour" });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Logo</CardTitle>
        <CardDescription>
          Affiché en haut des tickets. Un logo simple, sur fond blanc, s&apos;imprime le mieux.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-4">
        <div className="border-border grid size-24 place-items-center overflow-hidden rounded-2xl border bg-white">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- fichier servi par l'API, taille inconnue
            <img src={logoUrl} alt="Logo du salon" className="max-h-full max-w-full object-contain" />
          ) : (
            <ImagePlus className="text-faint size-7" />
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(ev) => {
              const f = ev.target.files?.[0];
              if (f) upload(f);
              ev.target.value = "";
            }}
          />
          <Button type="button" variant="outline" disabled={pending} onClick={() => input.current?.click()}>
            <ImagePlus /> {logoUrl ? "Changer" : "Ajouter un logo"}
          </Button>
          {logoUrl && (
            <Button
              type="button"
              variant="ghost"
              disabled={pending}
              onClick={() => run(() => removeLogoAction(), { success: "Logo retiré" })}
            >
              <Trash2 /> Retirer
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
