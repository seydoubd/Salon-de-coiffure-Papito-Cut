"use client";
import { PencilLine, Trash2, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useServerAction } from "@/hooks/use-server-action";
import { deleteCustomerAction } from "@/server/actions/customers";
import { CustomerForm } from "./customer-form";
import type { CustomerInput } from "@/lib/validators/customers";

export function NewCustomerButton() {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <>
      <Button variant="brand" onClick={() => setOpen(true)}>
        <UserPlus /> Nouvelle cliente
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nouvelle cliente</DialogTitle>
            <DialogDescription>Seul le prénom est obligatoire.</DialogDescription>
          </DialogHeader>
          <DialogBody className="pb-6">
            <CustomerForm
              onSaved={(c) => {
                setOpen(false);
                router.push(`/clients/${c.id}`);
              }}
            />
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function EditCustomerButton({ id, values }: { id: string; values: CustomerInput }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <PencilLine /> Modifier
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Modifier la fiche</DialogTitle>
          </DialogHeader>
          <DialogBody className="pb-6">
            <CustomerForm
              customerId={id}
              defaultValues={values}
              onSaved={() => {
                setOpen(false);
                router.refresh();
              }}
            />
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function DeleteCustomerButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const { pending, run } = useServerAction();
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" className="text-destructive">
          <Trash2 /> Supprimer
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogTitle>Supprimer {name} ?</AlertDialogTitle>
        <AlertDialogDescription>
          La fiche disparaît de la liste des clientes. Ses ventes passées sont conservées dans l&apos;historique et la
          comptabilité.
        </AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel>Annuler</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive hover:bg-destructive/90"
            disabled={pending}
            onClick={() =>
              run(() => deleteCustomerAction(id), {
                success: "Cliente supprimée",
                onSuccess: () => router.push("/clients"),
              })
            }
          >
            Supprimer
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
