import type { Receipt } from "@/lib/printing/receipt";
import { cn } from "@/lib/utils";
import { QrCode } from "./qr-code";

/** Rendu HTML du ticket, à la largeur du papier (58 ou 80 mm). */
export function ReceiptView({ receipt }: { receipt: Receipt }) {
  const narrow = receipt.width === 58;
  return (
    <article
      className={cn(
        "receipt mx-auto bg-white font-mono leading-snug text-black shadow print:shadow-none",
        narrow ? "w-[58mm] p-2 text-[10.5px]" : "w-[80mm] p-4 text-[12px]",
      )}
    >
      {receipt.logoUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={receipt.logoUrl} alt="" className="mx-auto mb-2 max-h-16 grayscale" />
      )}
      {receipt.lines.map((l, i) => {
        if (l.kind === "rule") return <hr key={i} className="my-2 border-dashed border-black" />;
        if (l.kind === "qr") {
          return <QrCode key={i} value={l.data} className={cn("mx-auto my-2", narrow ? "w-[30mm]" : "w-[36mm]")} />;
        }
        const size = l.large ? (narrow ? "text-[13px]" : "text-[15px]") : undefined;
        if (l.kind === "text") {
          return (
            <div
              key={i}
              className={cn(
                l.align === "center" && "text-center",
                l.bold && "font-extrabold",
                l.small && (narrow ? "text-[9.5px]" : "text-[11px]"),
                size,
                l.large && i === 0 && "font-sans",
                l.xl && "font-sans text-[64px] leading-none font-black",
                "whitespace-pre-wrap",
              )}
            >
              {l.text}
            </div>
          );
        }
        return (
          <div
            key={i}
            className={cn("flex justify-between gap-2", l.bold && "font-extrabold", size, l.large && "my-1")}
          >
            <span className="whitespace-pre-wrap">{l.left}</span>
            <span className="tabular whitespace-nowrap">{l.right}</span>
          </div>
        );
      })}
    </article>
  );
}
