"use client";
import { Bluetooth, Printer, RefreshCw } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  forgetPrinter,
  isBluetoothPrintingSupported,
  printViaBluetooth,
  rememberedPrinterName,
} from "@/lib/printing/bluetooth";
import { encodeReceipt } from "@/lib/printing/escpos";
import type { Receipt } from "@/lib/printing/receipt";

const noopSubscribe = () => () => {};

/**
 * Actions d'impression du ticket :
 * - « Imprimer » : boîte d'impression du système (imprimante Wi-Fi, USB, AirPrint…) ;
 * - « Bluetooth » : envoi direct ESC/POS, affiché seulement si le navigateur le permet.
 */
export function PrintActions({ receipt, autoPrint }: { receipt: Receipt; autoPrint: boolean }) {
  // Lu côté client uniquement : le rendu serveur n'affiche jamais le bouton Bluetooth.
  const bluetooth = useSyncExternalStore(noopSubscribe, isBluetoothPrintingSupported, () => false);
  const storedPrinter = useSyncExternalStore(noopSubscribe, rememberedPrinterName, () => null);
  const [chosenPrinter, setPrinter] = useState<string | null | undefined>(undefined);
  const printer = chosenPrinter === undefined ? storedPrinter : chosenPrinter;
  const [busy, setBusy] = useState(false);

  // Format de page = largeur du rouleau × hauteur réelle du ticket, sans marges.
  useEffect(() => {
    const style = document.createElement("style");
    const apply = () => {
      const el = document.querySelector(".receipt");
      const heightMm = el ? Math.ceil((el.getBoundingClientRect().height * 25.4) / 96) + 4 : 200;
      style.textContent = `@page { size: ${receipt.width}mm ${heightMm}mm; margin: 0; }`;
    };
    apply();
    document.head.appendChild(style);
    window.addEventListener("beforeprint", apply);
    return () => {
      window.removeEventListener("beforeprint", apply);
      style.remove();
    };
  }, [receipt]);

  useEffect(() => {
    if (!autoPrint) return;
    const t = setTimeout(() => window.print(), 300);
    return () => clearTimeout(t);
  }, [autoPrint]);

  async function printBt(chooseNew = false) {
    setBusy(true);
    try {
      const name = await printViaBluetooth(encodeReceipt(receipt), { chooseNew });
      setPrinter(name);
      toast.success(`Ticket envoyé à ${name}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Impression Bluetooth impossible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="no-print mx-auto mb-4 flex w-[80mm] max-w-full flex-col gap-2">
      <div className="flex gap-2">
        <Button className="flex-1" onClick={() => window.print()}>
          <Printer /> Imprimer
        </Button>
        {bluetooth && (
          <Button variant="brand" className="flex-1" disabled={busy} onClick={() => printBt()}>
            <Bluetooth /> {busy ? "Envoi…" : "Bluetooth"}
          </Button>
        )}
      </div>
      {bluetooth && printer && (
        <div className="text-muted-foreground flex items-center justify-between gap-2 text-xs">
          <span className="truncate">Imprimante : {printer}</span>
          <button
            className="text-foreground hover:text-brand inline-flex items-center gap-1 font-semibold"
            disabled={busy}
            onClick={() => {
              forgetPrinter();
              setPrinter(null);
              void printBt(true);
            }}
          >
            <RefreshCw className="size-3" /> Changer
          </button>
        </div>
      )}
      <Button variant="outline" onClick={() => window.close()}>
        Fermer
      </Button>
    </div>
  );
}
