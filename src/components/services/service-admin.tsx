"use client";
import { Check, FolderCog, PencilLine, Plus, Scissors, Trash2, X } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { Field } from "@/components/shared/field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { useServerAction } from "@/hooks/use-server-action";
import { CATEGORY_COLORS } from "@/lib/domain/category-colors";
import { formatDuration, formatNumber, formatPercentBps } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ServiceInput } from "@/lib/validators/services";
import {
  deleteServiceAction,
  deleteCategoryAction,
  saveCategoryAction,
  saveServiceAction,
} from "@/server/actions/services";
import { ServiceForm } from "./service-form";

export type AdminService = {
  id: string;
  name: string;
  categoryId: string | null;
  price: number;
  durationMinutes: number;
  commissionRate: number | null;
  description: string | null;
  isActive: boolean;
  grantsStamp: boolean;
  soldCount: number;
};
export type AdminCategory = { id: string; name: string; color: string; sortOrder: number; isActive: boolean };

function toInput(s: AdminService): ServiceInput {
  return {
    name: s.name,
    categoryId: s.categoryId,
    price: s.price,
    durationMinutes: s.durationMinutes,
    commissionPercent: s.commissionRate === null ? null : s.commissionRate / 100,
    description: s.description ?? "",
    isActive: s.isActive,
    grantsStamp: s.grantsStamp,
  };
}

/** Écran d'administration des prestations et de leurs catégories. */
export function ServiceAdmin({
  services,
  categories,
  canManage,
  currency,
}: {
  services: AdminService[];
  categories: AdminCategory[];
  canManage: boolean;
  currency: string;
}) {
  const [editing, setEditing] = useState<AdminService | "new" | null>(null);
  const [catOpen, setCatOpen] = useState(false);
  const { pending, run } = useServerAction();

  const groups = [
    ...categories.map((c) => ({
      key: c.id,
      category: c as AdminCategory | null,
      name: c.name,
      color: c.color as string | null,
      inactive: !c.isActive,
      items: services.filter((s) => s.categoryId === c.id),
    })),
    {
      key: "none",
      category: null,
      name: "Sans catégorie",
      color: null,
      inactive: false,
      items: services.filter((s) => !s.categoryId || !categories.some((c) => c.id === s.categoryId)),
    },
  ].filter((g) => g.items.length > 0 || g.key !== "none");

  return (
    <div className="flex flex-col gap-6">
      {canManage && (
        <div className="flex flex-wrap gap-2">
          <Button variant="brand" onClick={() => setEditing("new")}>
            <Plus /> Nouvelle prestation
          </Button>
          <Button variant="outline" onClick={() => setCatOpen(true)}>
            <FolderCog /> Catégories
          </Button>
        </div>
      )}

      {services.length === 0 ? (
        <Card>
          <EmptyState
            icon={Scissors}
            title="Aucune prestation"
            description="Créez vos prestations pour les vendre en caisse."
          />
        </Card>
      ) : (
        groups.map((g) => (
          <section key={g.key} className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              {g.color && <span className="size-3 rounded-full" style={{ background: g.color }} aria-hidden />}
              <h2 className="kicker">
                {g.category ? <CategoryName category={g.category} editable={canManage} /> : g.name}
              </h2>
              <span className="text-muted-foreground text-xs">{g.items.length}</span>
              {g.inactive && <Badge variant="outline">Catégorie masquée</Badge>}
            </div>
            {g.items.length === 0 ? (
              <p className="text-muted-foreground text-sm">Aucune prestation dans cette catégorie.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {g.items.map((s) => (
                  <Card
                    key={s.id}
                    className={cn("relative flex flex-col gap-3 overflow-hidden p-4", !s.isActive && "opacity-60")}
                  >
                    {g.color && (
                      <span
                        className="absolute inset-y-4 left-0 w-1 rounded-r-full"
                        style={{ background: g.color }}
                        aria-hidden
                      />
                    )}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="leading-tight font-extrabold tracking-[0.02em] uppercase">{s.name}</div>
                        <div className="text-muted-foreground mt-0.5 text-sm">
                          {formatDuration(s.durationMinutes)} · {formatNumber(s.soldCount)} vendue(s)
                        </div>
                      </div>
                      {canManage ? (
                        <PriceButton service={s} currency={currency} />
                      ) : (
                        <div className="text-right">
                          <div className="tabular text-lg font-extrabold">{formatNumber(s.price)}</div>
                          <div className="text-muted-foreground text-[11px] font-bold">{currency}</div>
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={s.commissionRate === null ? "outline" : "brand"}>
                        {s.commissionRate === null
                          ? "Commission du coiffeur"
                          : `Commission ${formatPercentBps(s.commissionRate)}`}
                      </Badge>
                      {!s.isActive && <Badge>Inactive</Badge>}
                    </div>
                    {canManage && (
                      <div className="border-border mt-auto flex items-center justify-between gap-2 border-t pt-3">
                        <label className="flex items-center gap-2 text-sm font-semibold">
                          <Switch
                            checked={s.isActive}
                            disabled={pending}
                            onCheckedChange={(v) =>
                              run(() => saveServiceAction({ ...toInput(s), isActive: v }, s.id), {
                                success: v ? "Prestation visible en caisse" : "Prestation masquée en caisse",
                              })
                            }
                            aria-label="Visible en caisse"
                          />
                          En caisse
                        </label>
                        <div className="flex gap-1">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => setEditing(s)}
                            aria-label={`Modifier ${s.name}`}
                          >
                            <PencilLine />
                          </Button>
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                className="text-destructive"
                                aria-label={`Supprimer ${s.name}`}
                                data-testid="delete-service"
                              >
                                <Trash2 />
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogTitle>Supprimer « {s.name} » ?</AlertDialogTitle>
                              <AlertDialogDescription>
                                Elle disparaît de la caisse et de cette liste. Si elle a déjà été vendue, les anciennes
                                ventes, reçus et rapports gardent son nom et son prix.
                              </AlertDialogDescription>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Annuler</AlertDialogCancel>
                                <AlertDialogAction
                                  className="bg-destructive hover:bg-destructive/90"
                                  onClick={() =>
                                    run(() => deleteServiceAction(s.id), { success: "Prestation supprimée" })
                                  }
                                  data-testid="confirm-delete-service"
                                >
                                  Supprimer
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </div>
                      </div>
                    )}
                  </Card>
                ))}
              </div>
            )}
          </section>
        ))
      )}

      <Dialog open={editing !== null} onOpenChange={(v) => !v && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing === "new" ? "Nouvelle prestation" : "Modifier la prestation"}</DialogTitle>
          </DialogHeader>
          <DialogBody className="pb-6">
            {editing !== null && (
              <ServiceForm
                key={editing === "new" ? "new" : editing.id}
                serviceId={editing === "new" ? undefined : editing.id}
                defaultValues={editing === "new" ? undefined : toInput(editing)}
                categories={categories}
                onSaved={() => setEditing(null)}
              />
            )}
          </DialogBody>
        </DialogContent>
      </Dialog>

      <CategoriesDialog open={catOpen} onOpenChange={setCatOpen} categories={categories} services={services} />
    </div>
  );
}

function CategoriesDialog({
  open,
  onOpenChange,
  categories,
  services,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  categories: AdminCategory[];
  services: AdminService[];
}) {
  const [name, setName] = useState("");
  const { pending, run } = useServerAction();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Catégories</DialogTitle>
          <DialogDescription>
            Elles servent d&apos;onglets dans la caisse. Touchez le nom pour le modifier, la pastille pour changer la
            couleur. Une catégorie masquée n&apos;y apparaît plus.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4 pb-6">
          <ul className="divide-border border-border flex flex-col divide-y rounded-[10px] border">
            {categories.length === 0 && <li className="text-muted-foreground p-4 text-sm">Aucune catégorie.</li>}
            {categories.map((c) => {
              const used = services.filter((s) => s.categoryId === c.id).length;
              return (
                <li key={c.id} className="flex items-center gap-3 p-3">
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className="ring-border hover:ring-foreground/40 size-7 shrink-0 rounded-full ring-2 ring-offset-2 transition"
                        style={{ background: c.color }}
                        aria-label={`Couleur de ${c.name}`}
                        data-testid="category-color"
                      />
                    </PopoverTrigger>
                    <PopoverContent className="w-auto">
                      <div className="kicker-muted mb-2">Couleur</div>
                      <div className="grid grid-cols-4 gap-2">
                        {CATEGORY_COLORS.map((col) => (
                          <button
                            key={col.hex}
                            type="button"
                            disabled={pending}
                            title={col.name}
                            aria-label={col.name}
                            onClick={() =>
                              run(
                                () =>
                                  saveCategoryAction(
                                    { name: c.name, color: col.hex, sortOrder: c.sortOrder, isActive: c.isActive },
                                    c.id,
                                  ),
                                { success: "Couleur mise à jour" },
                              )
                            }
                            className={cn(
                              "size-9 rounded-full transition active:scale-95",
                              c.color.toUpperCase() === col.hex.toUpperCase() && "ring-foreground ring-2 ring-offset-2",
                            )}
                            style={{ background: col.hex }}
                          />
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                  <div className="min-w-0 flex-1">
                    <CategoryName category={c} editable className="font-semibold" />
                    <div className="text-muted-foreground text-xs">{used} prestation(s)</div>
                  </div>
                  <Switch
                    checked={c.isActive}
                    disabled={pending}
                    aria-label={`Afficher ${c.name} en caisse`}
                    onCheckedChange={(v) =>
                      run(() =>
                        saveCategoryAction({ name: c.name, color: c.color, sortOrder: c.sortOrder, isActive: v }, c.id),
                      )
                    }
                  />
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="text-destructive"
                    disabled={pending || used > 0}
                    title={used > 0 ? "Déplacez d'abord ses prestations" : "Supprimer"}
                    aria-label={`Supprimer ${c.name}`}
                    onClick={() => run(() => deleteCategoryAction(c.id), { success: "Catégorie supprimée" })}
                  >
                    <Trash2 />
                  </Button>
                </li>
              );
            })}
          </ul>
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              run(
                () =>
                  saveCategoryAction({
                    name: name.trim(),
                    sortOrder: (categories.at(-1)?.sortOrder ?? 0) + 1,
                    isActive: true,
                  }),
                {
                  success: "Catégorie ajoutée",
                  onSuccess: () => setName(""),
                },
              );
            }}
          >
            <Field label="Nouvelle catégorie" htmlFor="cat-name" className="flex-1">
              <Input
                id="cat-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex. Onglerie"
                maxLength={40}
              />
            </Field>
            <Button type="submit" disabled={pending || !name.trim()}>
              <Plus /> Ajouter
            </Button>
          </form>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/** Nom de catégorie modifiable sur place (crayon, Entrée pour valider, Échap pour annuler). */
function CategoryName({
  category,
  className,
  editable,
}: {
  category: AdminCategory;
  className?: string;
  editable: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(category.name);
  const { pending, run } = useServerAction();
  if (!editable) return <span className={className}>{category.name}</span>;
  if (!editing)
    return (
      <button
        type="button"
        onClick={() => {
          setValue(category.name);
          setEditing(true);
        }}
        className={cn("group inline-flex items-center gap-1.5 text-left", className)}
        aria-label={`Renommer ${category.name}`}
      >
        {category.name}
        <PencilLine className="text-muted-foreground group-hover:text-foreground size-3.5 shrink-0" />
      </button>
    );
  const save = () => {
    const name = value.trim();
    if (!name || name === category.name) return setEditing(false);
    run(
      () =>
        saveCategoryAction(
          { name, color: category.color, sortOrder: category.sortOrder, isActive: category.isActive },
          category.id,
        ),
      { success: "Catégorie renommée", onSuccess: () => setEditing(false) },
    );
  };
  return (
    <form
      className="flex min-w-0 flex-1 items-center gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Input
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
        maxLength={40}
        aria-label={`Nouveau nom de ${category.name}`}
        className="h-9 min-w-0 flex-1"
      />
      <Button type="submit" size="icon-sm" disabled={pending || !value.trim()} aria-label="Enregistrer le nom">
        <Check />
      </Button>
      <Button type="button" variant="ghost" size="icon-sm" onClick={() => setEditing(false)} aria-label="Annuler">
        <X />
      </Button>
    </form>
  );
}

/** Prix d'une prestation : touchez-le pour le modifier. Les ventes passées gardent leur prix. */
function PriceButton({ service, currency }: { service: AdminService; currency: string }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(String(service.price));
  const { pending, run } = useServerAction();
  const price = Number(value.replace(/\D/g, ""));
  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (v) setValue(String(service.price));
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className="hover:bg-muted -m-1 shrink-0 rounded-lg p-1 text-right whitespace-nowrap transition"
          aria-label={`Modifier le prix de ${service.name}`}
          data-testid="service-price"
        >
          <div className="tabular flex items-center justify-end gap-1 text-lg font-extrabold">
            <PencilLine className="text-muted-foreground size-3.5" />
            {formatNumber(service.price)}
          </div>
          <div className="text-muted-foreground text-[11px] font-bold">{currency}</div>
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64" align="end">
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!price || price === service.price) return setOpen(false);
            run(() => saveServiceAction({ ...toInput(service), price }, service.id), {
              success: "Prix mis à jour",
              onSuccess: () => setOpen(false),
            });
          }}
        >
          <Field label={`Prix de ${service.name} (${currency})`} htmlFor={`price-${service.id}`}>
            <Input
              id={`price-${service.id}`}
              autoFocus
              inputMode="numeric"
              value={value}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setValue(e.target.value)}
              className="text-lg font-bold"
            />
          </Field>
          <p className="text-muted-foreground text-xs">Les ventes déjà enregistrées gardent leur ancien prix.</p>
          <Button type="submit" disabled={pending || !price}>
            Enregistrer
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
