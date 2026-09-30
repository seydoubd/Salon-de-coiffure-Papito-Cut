import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-14 text-center", className)}>
      <div className="bg-brand-soft text-brand mb-4 grid size-14 place-items-center rounded-[18px_4px_4px_4px]">
        <Icon className="size-7" />
      </div>
      <h3 className="text-base font-bold">{title}</h3>
      {description && <p className="text-muted-foreground mt-1 max-w-sm text-[15px]">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
