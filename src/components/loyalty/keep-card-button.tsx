"use client";

import { Smartphone } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";

/** Évènement d'installation proposé par Chrome sur Android (absent des types du DOM). */
type InstallPrompt = Event & { prompt: () => Promise<unknown> };

const noSubscription = () => () => {};
const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);

/**
 * « Garder ma carte » : ouvre l'installation du téléphone quand il la propose,
 * sinon explique les gestes à faire. Invisible une fois la carte ouverte depuis son icône.
 */
export function KeepCardButton() {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [help, setHelp] = useState(false);
  const standalone = useSyncExternalStore(noSubscription, isStandalone, () => false);
  const ios = useSyncExternalStore(noSubscription, isIos, () => false);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPrompt);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  if (standalone) return null;

  async function keep() {
    if (!prompt) return setHelp(true);
    // Une proposition ne sert qu'une fois : au toucher suivant, on affiche le mode d'emploi.
    setPrompt(null);
    await prompt.prompt();
  }

  return (
    <section className="rounded-asym bg-card border p-6">
      <Button className="w-full" onClick={keep} data-testid="keep-card">
        <Smartphone /> Garder ma carte
      </Button>
      <p className="text-muted-foreground mt-3 text-center text-sm">
        Une icône sur ton téléphone, et ta carte s&apos;ouvre d&apos;un toucher.
      </p>
      {help && (
        <ol className="mt-4 list-decimal space-y-1 pl-5 text-sm" data-testid="keep-card-help">
          {ios ? (
            <>
              <li>Ouvre cette page dans Safari.</li>
              <li>Touche le bouton Partager (le carré avec une flèche vers le haut).</li>
              <li>Choisis « Sur l’écran d’accueil », puis « Ajouter ».</li>
            </>
          ) : (
            <>
              <li>Ouvre cette page dans Chrome.</li>
              <li>Touche le menu (les trois points en haut à droite).</li>
              <li>Choisis « Ajouter à l’écran d’accueil », puis « Ajouter ».</li>
            </>
          )}
        </ol>
      )}
    </section>
  );
}
