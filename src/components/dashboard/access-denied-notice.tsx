import { ShieldAlert } from "lucide-react";

export function AccessDeniedNotice() {
  return (
    <div
      className="bg-warning-soft text-warning mb-6 flex items-center gap-3 rounded-[10px] px-4 py-3 text-[15px] font-semibold"
      role="alert"
    >
      <ShieldAlert className="size-5 shrink-0" />
      Vous n&apos;avez pas accès à cette page. Demandez au propriétaire du salon si nécessaire.
    </div>
  );
}
