import { Scissors } from "lucide-react";
import { cn } from "@/lib/utils";

/** Cases de la carte : `filled` tampons sur `total`. */
export function StampGrid({ filled, total, className }: { filled: number; total: number; className?: string }) {
  return (
    <div className={cn("grid grid-cols-5 gap-2", className)} data-testid="stamp-grid">
      {Array.from({ length: total }, (_, i) => (
        <div
          key={i}
          className={cn(
            "flex aspect-square items-center justify-center rounded-full border-2",
            i < filled ? "border-brand bg-brand text-white" : "border-border border-dashed",
          )}
          data-filled={i < filled}
        >
          {i < filled && <Scissors className="size-4" />}
        </div>
      ))}
    </div>
  );
}
