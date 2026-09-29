import { ShieldAlert } from "lucide-react";

export function AccessDeniedNotice() {
  return (
    <div className="mb-6 flex items-center gap-3 rounded-[10px] bg-warning-soft px-4 py-3 text-[15px] font-semibold text-warning" role="alert">
      <ShieldAlert className="size-5 shrink-0" />
      Vous n&apos;avez pas accès à cette page. Demandez au propriétaire du salon si nécessaire.
    </div>
  );
}
