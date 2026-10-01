"use client";
import { PencilLine, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { EmployeeInput } from "@/lib/validators/employees";
import { EmployeeForm } from "./employee-form";

export function NewEmployeeButton({ canEditCompensation }: { canEditCompensation: boolean }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <>
      <Button variant="brand" onClick={() => setOpen(true)}>
        <UserPlus /> Nouveau coiffeur
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nouveau coiffeur</DialogTitle>
            <DialogDescription>Il apparaîtra immédiatement dans la caisse et le planning.</DialogDescription>
          </DialogHeader>
          <DialogBody className="pb-6">
            <EmployeeForm
              canEditCompensation={canEditCompensation}
              onSaved={(e) => {
                setOpen(false);
                router.push(`/coiffeurs/${e.id}`);
              }}
            />
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function EditEmployeeButton({
  id,
  values,
  canEditCompensation,
}: {
  id: string;
  values: EmployeeInput;
  canEditCompensation: boolean;
}) {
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
            <EmployeeForm
              employeeId={id}
              defaultValues={values}
              canEditCompensation={canEditCompensation}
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

/** Règlement des commissions en attente sur une période : crée une dépense « Salaires ». */
