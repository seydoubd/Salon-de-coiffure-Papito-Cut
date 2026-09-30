import { Sparkles } from "lucide-react";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <section className="bg-primary text-primary-foreground relative hidden overflow-hidden p-12 lg:flex lg:flex-col lg:justify-between">
        <div className="flex items-center gap-3">
          <span className="bg-brand grid size-11 place-items-center rounded-[16px_4px_4px_4px]">
            <Sparkles className="size-5" />
          </span>
          <span className="text-lg font-extrabold tracking-tight">Salon</span>
        </div>
        <div>
          <div className="kicker mb-4">Caisse · Gestion · Statistiques</div>
          <p className="max-w-md text-[44px] leading-[1.02] font-extrabold tracking-[-0.03em]">
            Tout votre salon, <span className="text-brand">en une seule app.</span>
          </p>
          <p className="mt-5 max-w-md text-base text-white/60 italic">
            Encaissez en quelques secondes. Le chiffre d&apos;affaires, la caisse, les commissions et l&apos;historique
            des clientes se mettent à jour tout seuls.
          </p>
        </div>
        <div className="text-brand pointer-events-none absolute top-1/2 -right-6 origin-center -translate-y-1/2 rotate-90 text-[10px] font-bold tracking-[0.3em] uppercase">
          Salon de coiffure · Dakar
        </div>
        <p className="text-xs text-white/40">Comptabilité de gestion interne — non certifiée fiscalement.</p>
      </section>
      <section className="flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-md">{children}</div>
      </section>
    </div>
  );
}
