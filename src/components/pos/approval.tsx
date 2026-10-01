"use client";
import { LockKeyhole } from "lucide-react";
import { createContext, useCallback, useContext, useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { isNetworkFailure } from "@/lib/offline/queue";
import { checkApprovalPinAction } from "@/server/actions/sales";

/**
 * Validation par le code PIN d'un responsable. `approve` renvoie le code saisi,
 * "" si le compte connecté valide lui-même (propriétaire, gérant), ou null si c'est abandonné.
 */
type Ctx = { needsApproval: boolean; approve: (what: string) => Promise<string | null> };
const ApprovalContext = createContext<Ctx>({ needsApproval: false, approve: async () => "" });
export const useApproval = () => useContext(ApprovalContext);

export function ApprovalProvider({ needsApproval, children }: { needsApproval: boolean; children: React.ReactNode }) {
  const [request, setRequest] = useState<{ what: string; resolve: (pin: string | null) => void } | null>(null);
  const approve = useCallback(
    (what: string) =>
      needsApproval ? new Promise<string | null>((resolve) => setRequest({ what, resolve })) : Promise.resolve(""),
    [needsApproval],
  );
  return (
    <ApprovalContext.Provider value={{ needsApproval, approve }}>
      {children}
      <PinDialog
        what={request?.what ?? null}
        onDone={(pin) => {
          request?.resolve(pin);
          setRequest(null);
        }}
      />
    </ApprovalContext.Provider>
  );
}

function PinDialog({ what, onDone }: { what: string | null; onDone: (pin: string | null) => void }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function submit() {
    if (pin.length < 4 || pending) return;
    // Sans internet, le code est vérifié à l'envoi de la vente.
    if (!navigator.onLine) return finish(pin);
    setPending(true);
    try {
      const res = await checkApprovalPinAction(pin);
      if (!res.ok) {
        setError(res.error);
        setPin("");
        return;
      }
      toast.success(`Validé par ${res.data.name}`);
      finish(pin);
    } catch (err) {
      if (isNetworkFailure(err)) finish(pin);
      else setError("Vérification impossible. Réessayez.");
    } finally {
      setPending(false);
    }
  }

  function finish(value: string | null) {
    setPin("");
    setError(undefined);
    onDone(value);
  }

  return (
    <Dialog open={what !== null} onOpenChange={(o) => !o && finish(null)}>
      <DialogContent className="sm:max-w-sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <LockKeyhole className="text-brand size-5" /> Code du gérant
            </DialogTitle>
            <DialogDescription>
              Le propriétaire ou le gérant tape son code pour {what}. Ce sera noté dans le journal.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <Field label="Code PIN" htmlFor="approval-pin" error={error}>
              <Input
                id="approval-pin"
                type="password"
                inputMode="numeric"
                autoComplete="off"
                autoFocus
                maxLength={6}
                className="tabular h-14 text-center text-2xl tracking-[0.5em]"
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value.replace(/\D/g, ""));
                  setError(undefined);
                }}
                data-testid="approval-pin"
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => finish(null)}>
              Annuler
            </Button>
            <Button type="submit" variant="brand" disabled={pending || pin.length < 4} data-testid="approval-submit">
              {pending ? "Vérification…" : "Valider"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
