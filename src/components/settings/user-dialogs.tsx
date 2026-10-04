"use client";
import { KeyRound, LockKeyhole, PencilLine, UserPlus } from "lucide-react";
import { useState } from "react";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useServerAction } from "@/hooks/use-server-action";
import { ROLE_LABELS, ROLES, type Role } from "@/lib/domain/constants";
import { createUserAction, resetPasswordAction, setUserPinAction, updateUserAction } from "@/server/actions/settings";

export type EmployeeOption = { id: string; name: string };
export type UserRow = {
  id: string;
  fullName: string;
  email: string;
  role: Role;
  employeeId: string | null;
  isActive: boolean;
};

const ROLE_HINTS: Record<Role, string> = {
  OWNER: "Accès complet, y compris salaires et paramètres.",
  MANAGER: "Gestion quotidienne, rapports et équipe, sans les salaires.",
  CASHIER: "Caisse, clients, rendez-vous et dépenses de caisse.",
  STYLIST: "Ses rendez-vous et ses performances. Doit être lié à une fiche coiffeur.",
};

const NONE = "none";

function UserFields({
  values,
  onChange,
  employees,
  errors,
  withEmail,
}: {
  values: { fullName: string; email: string; role: Role; employeeId: string | null; password: string };
  onChange: (patch: Partial<typeof values>) => void;
  employees: EmployeeOption[];
  errors: Record<string, string>;
  withEmail: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      <Field label="Nom complet" htmlFor="u-name" error={errors.fullName}>
        <Input id="u-name" autoFocus value={values.fullName} onChange={(e) => onChange({ fullName: e.target.value })} />
      </Field>
      {withEmail && (
        <>
          <Field
            label="Identifiant de connexion"
            htmlFor="u-email"
            error={errors.email}
            hint="Son numéro de téléphone ou un nom simple (ex. fatou). Un e-mail marche aussi."
          >
            <Input
              id="u-email"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={values.email}
              onChange={(e) => onChange({ email: e.target.value })}
            />
          </Field>
          <Field
            label="Mot de passe provisoire"
            htmlFor="u-pass"
            error={errors.password}
            hint="8 caractères minimum. Communiquez-le en main propre."
          >
            <Input
              id="u-pass"
              type="text"
              autoComplete="new-password"
              value={values.password}
              onChange={(e) => onChange({ password: e.target.value })}
            />
          </Field>
        </>
      )}
      <Field label="Rôle" hint={ROLE_HINTS[values.role]} error={errors.role}>
        <Select value={values.role} onValueChange={(v) => onChange({ role: v as Role })}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ROLES.map((r) => (
              <SelectItem key={r} value={r}>
                {ROLE_LABELS[r]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field
        label="Fiche coiffeur liée"
        error={errors.employeeId}
        hint="Permet à la personne de voir ses rendez-vous et ses commissions."
      >
        <Select
          value={values.employeeId ?? NONE}
          onValueChange={(v) => onChange({ employeeId: v === NONE ? null : v })}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>Aucune</SelectItem>
            {employees.map((e) => (
              <SelectItem key={e.id} value={e.id}>
                {e.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </div>
  );
}

export function NewUserButton({ employees }: { employees: EmployeeOption[] }) {
  const [open, setOpen] = useState(false);
  const empty = { fullName: "", email: "", role: "CASHIER" as Role, employeeId: null as string | null, password: "" };
  const [values, setValues] = useState(empty);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { pending, run } = useServerAction();

  return (
    <>
      <Button variant="brand" onClick={() => setOpen(true)}>
        <UserPlus /> Nouvel accès
      </Button>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) {
            setValues(empty);
            setErrors({});
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nouvel accès</DialogTitle>
            <DialogDescription>La personne se connectera avec son e-mail et ce mot de passe.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(ev) => {
              ev.preventDefault();
              run(() => createUserAction(values), {
                success: "Accès créé",
                onSuccess: () => setOpen(false),
                onError: (r) => setErrors(r.fieldErrors ?? {}),
              });
            }}
          >
            <DialogBody>
              <UserFields
                values={values}
                onChange={(p) => setValues((v) => ({ ...v, ...p }))}
                employees={employees}
                errors={errors}
                withEmail
              />
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" variant="brand" disabled={pending}>
                Créer l&apos;accès
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function EditUserButton({
  user,
  employees,
  isSelf,
}: {
  user: UserRow;
  employees: EmployeeOption[];
  isSelf: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState({ ...user, password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { pending, run } = useServerAction();

  return (
    <>
      <Button variant="ghost" size="icon-sm" aria-label={`Modifier ${user.fullName}`} onClick={() => setOpen(true)}>
        <PencilLine />
      </Button>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (o) setValues({ ...user, password: "" });
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{user.fullName}</DialogTitle>
            <DialogDescription>{user.email}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(ev) => {
              ev.preventDefault();
              const { id, fullName, role, employeeId, isActive } = values;
              run(() => updateUserAction({ id, fullName, role, employeeId, isActive }), {
                success: "Accès mis à jour",
                onSuccess: () => setOpen(false),
                onError: (r) => setErrors(r.fieldErrors ?? {}),
              });
            }}
          >
            <DialogBody className="flex flex-col gap-4">
              <UserFields
                values={values}
                onChange={(p) => setValues((v) => ({ ...v, ...p }))}
                employees={employees}
                errors={errors}
                withEmail={false}
              />
              <label className="border-border flex items-center justify-between gap-3 rounded-xl border px-4 py-3">
                <span>
                  <span className="block font-semibold">Accès actif</span>
                  <span className="text-muted-foreground text-sm">
                    Désactiver déconnecte immédiatement la personne.
                  </span>
                </span>
                <Switch
                  checked={values.isActive}
                  disabled={isSelf}
                  onCheckedChange={(on) => setValues((v) => ({ ...v, isActive: on }))}
                />
              </label>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" variant="brand" disabled={pending}>
                Enregistrer
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ResetPasswordButton({ user }: { user: UserRow }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const { pending, run } = useServerAction();

  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Nouveau mot de passe pour ${user.fullName}`}
        onClick={() => setOpen(true)}
      >
        <KeyRound />
      </Button>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          setPassword("");
          setError(undefined);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nouveau mot de passe</DialogTitle>
            <DialogDescription>Pour {user.fullName}. Ses sessions ouvertes seront fermées.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(ev) => {
              ev.preventDefault();
              run(() => resetPasswordAction({ id: user.id, password }), {
                success: "Mot de passe modifié",
                onSuccess: () => setOpen(false),
                onError: (r) => setError(r.fieldErrors?.password ?? r.error),
              });
            }}
          >
            <DialogBody>
              <Field label="Mot de passe" htmlFor="r-pass" error={error} hint="8 caractères minimum.">
                <Input
                  id="r-pass"
                  type="text"
                  autoFocus
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </Field>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" variant="brand" disabled={pending}>
                Enregistrer
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Code PIN d'un responsable : il valide les annulations, remboursements, réductions et prix modifiés en caisse. */
export function PinButton({ user, hasPin }: { user: UserRow; hasPin: boolean }) {
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string>();
  const { pending, run } = useServerAction();
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Code PIN de ${user.fullName}`}
        title={hasPin ? "Code PIN défini" : "Définir le code PIN"}
        onClick={() => setOpen(true)}
        className={hasPin ? "text-success" : undefined}
      >
        <LockKeyhole />
      </Button>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          setPin("");
          setError(undefined);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Code PIN de {user.fullName}</DialogTitle>
            <DialogDescription>
              Demandé en caisse pour une annulation, un remboursement, une réduction, un prix modifié ou une prestation
              offerte. Chaque utilisation est notée dans le journal.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(ev) => {
              ev.preventDefault();
              run(() => setUserPinAction({ id: user.id, pin }), {
                success: "Code PIN enregistré",
                onSuccess: () => setOpen(false),
                onError: (r) => setError(r.error),
              });
            }}
          >
            <DialogBody>
              <Field
                label={hasPin ? "Nouveau code PIN" : "Code PIN"}
                htmlFor="pin-new"
                error={error}
                hint="4 à 6 chiffres, à ne pas partager avec la caisse."
              >
                <Input
                  id="pin-new"
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  autoFocus
                  maxLength={6}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                />
              </Field>
            </DialogBody>
            <DialogFooter>
              {hasPin && (
                <Button
                  type="button"
                  variant="ghost"
                  className="text-destructive mr-auto"
                  disabled={pending}
                  onClick={() =>
                    run(() => setUserPinAction({ id: user.id, pin: null }), {
                      success: "Code PIN retiré",
                      onSuccess: () => setOpen(false),
                    })
                  }
                >
                  Retirer
                </Button>
              )}
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" variant="brand" disabled={pending || pin.length < 4}>
                Enregistrer
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
