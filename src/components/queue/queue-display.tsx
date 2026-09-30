"use client";
import { Volume2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { formatWait } from "@/lib/domain/queue";
import { cn } from "@/lib/utils";

type Called = { id: string; number: number; barber: string | null };
type Next = { id: string; number: number; wait: number | null };

/**
 * Affichage de la salle d'attente : dernier numéro appelé en très grand, coiffeurs occupés
 * et prochains numéros. Se met à jour toutes les 5 secondes ; carillon à chaque nouvel appel.
 */
export function QueueDisplay({ salonName, called, next }: { salonName: string; called: Called[]; next: Next[] }) {
  const router = useRouter();
  const [sound, setSound] = useState(false);
  const [flash, setFlash] = useState(false);
  const last = called[0] ?? null;
  const lastId = useRef(last?.id ?? null);

  useEffect(() => {
    const t = setInterval(() => router.refresh(), 5_000);
    return () => clearInterval(t);
  }, [router]);

  useEffect(() => {
    if (!last || last.id === lastId.current) return;
    lastId.current = last.id;
    setFlash(true);
    const t = setTimeout(() => setFlash(false), 4_000);
    if (sound) chime(`Numéro ${last.number}${last.barber ? `, ${last.barber}` : ""}`);
    return () => clearTimeout(t);
  }, [last, sound]);

  return (
    <div className="bg-foreground text-background flex min-h-dvh flex-col p-6 sm:p-10">
      <header className="flex items-center justify-between">
        <div className="text-xl font-bold tracking-wide uppercase opacity-70 sm:text-2xl">{salonName}</div>
        {!sound && (
          <button
            type="button"
            onClick={() => setSound(true)}
            className="inline-flex items-center gap-2 rounded-full border border-white/30 px-4 py-2 text-sm font-semibold"
          >
            <Volume2 className="size-4" /> Activer le son
          </button>
        )}
      </header>

      <main className="grid flex-1 gap-8 py-8 lg:grid-cols-[1.4fr_1fr]">
        <section
          className={cn(
            "flex flex-col items-center justify-center rounded-[28px] border-4 p-8 transition-colors duration-700",
            flash ? "border-brand bg-brand text-brand-foreground" : "border-white/15",
          )}
        >
          <div className="text-2xl font-bold tracking-[0.2em] uppercase opacity-70">Numéro appelé</div>
          <div className="tabular text-[clamp(8rem,22vw,18rem)] leading-none font-black" data-testid="display-number">
            {last ? last.number : "—"}
          </div>
          {last?.barber && <div className="text-4xl font-bold">avec {last.barber}</div>}
        </section>

        <section className="flex flex-col gap-8">
          <div>
            <div className="mb-3 text-lg font-bold tracking-[0.2em] uppercase opacity-60">En cours</div>
            {called.length === 0 ? (
              <p className="text-xl opacity-60">Aucun client en cours.</p>
            ) : (
              <ul className="grid grid-cols-2 gap-3">
                {called.map((c) => (
                  <li key={c.id} className="rounded-2xl bg-white/10 p-4">
                    <div className="tabular text-5xl font-black">{c.number}</div>
                    <div className="text-xl opacity-80">{c.barber ?? ""}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <div className="mb-3 text-lg font-bold tracking-[0.2em] uppercase opacity-60">Prochains</div>
            {next.length === 0 ? (
              <p className="text-xl opacity-60">Personne n&apos;attend.</p>
            ) : (
              <ul className="flex flex-wrap gap-3">
                {next.map((n) => (
                  <li key={n.id} className="min-w-24 rounded-2xl border-2 border-white/20 px-4 py-3 text-center">
                    <div className="tabular text-4xl font-black">{n.number}</div>
                    {n.wait !== null && <div className="text-sm opacity-70">{formatWait(n.wait)}</div>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

/** Deux notes puis l'annonce vocale du numéro. */
function chime(text: string) {
  try {
    const ctx = new AudioContext();
    [880, 660].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.25, ctx.currentTime + i * 0.35);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.35 + 0.6);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.35);
      o.stop(ctx.currentTime + i * 0.35 + 0.6);
    });
    if ("speechSynthesis" in window) {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "fr-FR";
      setTimeout(() => window.speechSynthesis.speak(u), 800);
    }
  } catch {
    // Le son est facultatif.
  }
}
