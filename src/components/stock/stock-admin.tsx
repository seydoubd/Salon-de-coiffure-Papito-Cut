"use client";
import {
  AlertTriangle,
  Archive,
  FolderCog,
  MoreHorizontal,
  Package,
  PackagePlus,
  PencilLine,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useServerAction } from "@/hooks/use-server-action";
import { STOCK_MOVEMENT_LABELS, type StockMovementType } from "@/lib/domain/constants";
import { bpsToPercent } from "@/lib/domain/money";
import { formatDate, formatNumber, formatSaleNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { archiveProductAction, saveProductCategoryAction } from "@/server/actions/stock";
import { ConsignmentPanel, type ConsignmentSupplier } from "./consignment-panel";
import { ProductForm } from "./product-form";
import { AdjustDialog, ReceiveDialog, type StockProduct } from "./stock-dialogs";

export type StockAdminProduct = StockProduct & {
  sku: string | null;
  categoryId: string | null;
  categoryName: string | null;
  categoryColor: string | null;
  salePrice: number | null;
  alertThreshold: number;
  commissionRate: number | null;
  isActive: boolean;
  supplierShareAmount: number | null;
  supplierShareRate: number | null;
};
export type StockAdminCategory = { id: string; name: string; color: string; count: number };
export type StockAdminMovement = {
  id: string;
  createdAt: string;
  type: StockMovementType;
  quantity: number;
  unitCost: number | null;
  supplier: string | null;
  note: string | null;
  saleId: string | null;
  saleNumber: number | null;
  expenseId: string | null;
  productName: string;
  userName: string | null;
};

type Dialogs =
  | { kind: "product"; product?: StockAdminProduct }
  | { kind: "receive"; product?: StockAdminProduct }
  | { kind: "adjust"; product: StockAdminProduct }
  | { kind: "categories" }
  | null;

export function isLow(p: { stockQuantity: number; alertThreshold: number }) {
  return p.stockQuantity <= 0 || p.stockQuantity <= p.alertThreshold;
}

export function StockAdmin({
  products,
  categories,
  movements,
  summary,
  canManage,
  currency,
  tz,
  today,
  registerOpen,
  initialTab = "products",
  suppliers,
}: {
  products: StockAdminProduct[];
  categories: StockAdminCategory[];
  movements: StockAdminMovement[];
  summary: { products: number; costValue: number; saleValue: number; low: number };
  canManage: boolean;
  currency: string;
  tz: string;
  today: string;
  registerOpen: boolean;
  initialTab?: "products" | "movements" | "consignment";
  suppliers: ConsignmentSupplier[];
}) {
  const { pending, run } = useServerAction();
  const [dialog, setDialog] = useState<Dialogs>(null);
  const [category, setCategory] = useState<string>("all");
  const [onlyLow, setOnlyLow] = useState(false);
  const close = () => setDialog(null);

  const visible = products.filter(
    (p) => (category === "all" || p.categoryId === category) && (!onlyLow || (p.isActive && isLow(p))),
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        className="mb-0 sm:mb-0"
        kicker="Boutique"
        title="Stock"
        description="Produits de coiffure, boissons et autres articles vendus au salon."
        actions={
          canManage && (
            <>
              <Button
                variant="outline"
                size="lg"
                onClick={() => setDialog({ kind: "receive" })}
                disabled={products.length === 0}
                data-testid="receive"
              >
                <PackagePlus /> Réception
              </Button>
              <Button
                variant="brand"
                size="lg"
                onClick={() => setDialog({ kind: "product" })}
                data-testid="new-product"
              >
                <Plus /> Nouveau produit
              </Button>
            </>
          )
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Produits" value={<span className="font-extrabold">{summary.products}</span>} />
        <StatCard
          label="Valeur du stock"
          value={
            <span className="tabular font-extrabold" data-testid="stock-value">
              {formatNumber(summary.costValue)} <span className="text-muted-foreground text-sm">{currency}</span>
            </span>
          }
          hint={<span className="text-muted-foreground text-xs">au prix d&apos;achat</span>}
        />
        <StatCard
          label="Valeur en vente"
          value={
            <span className="tabular font-extrabold">
              {formatNumber(summary.saleValue)} <span className="text-muted-foreground text-sm">{currency}</span>
            </span>
          }
          hint={<span className="text-muted-foreground text-xs">au prix de vente</span>}
        />
        <button
          type="button"
          onClick={() => setOnlyLow((v) => !v)}
          className="text-left"
          aria-pressed={onlyLow}
          disabled={summary.low === 0}
        >
          <StatCard
            label="À racheter"
            className={cn(summary.low > 0 && "border-warning/60", onlyLow && "ring-warning ring-2")}
            value={
              <span className={cn("font-extrabold", summary.low > 0 && "text-warning")} data-testid="low-count">
                {summary.low}
              </span>
            }
            hint={
              summary.low > 0 && (
                <span className="text-muted-foreground text-xs">{onlyLow ? "Tout afficher" : "Voir la liste"}</span>
              )
            }
          />
        </button>
      </div>

      <Tabs defaultValue={initialTab}>
        <TabsList>
          <TabsTrigger value="products">Produits</TabsTrigger>
          <TabsTrigger value="movements">Mouvements</TabsTrigger>
          <TabsTrigger value="consignment">Dépôt-vente</TabsTrigger>
        </TabsList>

        <TabsContent value="consignment" className="mt-4">
          <ConsignmentPanel
            suppliers={suppliers}
            currency={currency}
            tz={tz}
            today={today}
            registerOpen={registerOpen}
            canManage={canManage}
          />
        </TabsContent>

        <TabsContent value="products" className="mt-4 flex flex-col gap-4">
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
            {[{ id: "all", name: "Tous", color: null as string | null }, ...categories].map((c) => (
              <button
                key={c.id}
                onClick={() => setCategory(c.id)}
                aria-pressed={category === c.id}
                className={cn(
                  "flex h-10 shrink-0 items-center gap-2 rounded-[10px] border px-4 text-sm font-bold transition",
                  category === c.id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                {c.color && <span className="size-2.5 rounded-full" style={{ background: c.color }} aria-hidden />}
                {c.name}
              </button>
            ))}
            {canManage && (
              <Button variant="ghost" className="h-10 shrink-0" onClick={() => setDialog({ kind: "categories" })}>
                <FolderCog /> Rayons
              </Button>
            )}
          </div>

          {visible.length === 0 ? (
            <Card>
              <EmptyState
                icon={Package}
                title={products.length === 0 ? "Aucun produit pour l'instant" : "Aucun produit ici"}
                description={
                  products.length === 0
                    ? "Ajoutez vos produits de coiffure, jus et autres articles pour les vendre en caisse."
                    : "Changez de rayon ou de filtre."
                }
                action={
                  canManage &&
                  products.length === 0 && (
                    <Button variant="brand" onClick={() => setDialog({ kind: "product" })}>
                      <Plus /> Ajouter un produit
                    </Button>
                  )
                }
              />
            </Card>
          ) : (
            <Card>
              <CardContent className="p-0">
                <ul className="divide-border divide-y" data-testid="product-list">
                  {visible.map((p) => {
                    const low = p.isActive && isLow(p);
                    const margin = p.salePrice !== null ? p.salePrice - p.purchasePrice : null;
                    return (
                      <li
                        key={p.id}
                        className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-5"
                        data-testid="product-row"
                      >
                        <div className="min-w-[12rem] flex-1">
                          <div className="flex items-center gap-2 font-bold">
                            {p.categoryColor && (
                              <span
                                className="size-2.5 shrink-0 rounded-full"
                                style={{ background: p.categoryColor }}
                                aria-hidden
                              />
                            )}
                            <span className="truncate">{p.name}</span>
                            {!p.isActive && <Badge variant="outline">Masqué</Badge>}
                            {p.consignment && <Badge variant="outline">Dépôt-vente</Badge>}
                          </div>
                          <div className="text-muted-foreground flex flex-wrap gap-x-2 text-xs">
                            {[
                              p.salePrice !== null && `Vente ${formatNumber(p.salePrice)}`,
                              `Achat ${formatNumber(p.purchasePrice)}`,
                              margin !== null && p.purchasePrice > 0 && `Marge ${formatNumber(margin)}`,
                              p.commissionRate !== null && `Commission ${bpsToPercent(p.commissionRate)} %`,
                            ]
                              .filter(Boolean)
                              .map((t) => (
                                <span key={String(t)} className="whitespace-nowrap">
                                  {t}
                                </span>
                              ))}
                          </div>
                        </div>
                        <div
                          className={cn(
                            "flex min-w-24 items-center justify-end gap-1.5 text-right",
                            low ? "text-warning" : "",
                          )}
                        >
                          {low && <AlertTriangle className="size-4" aria-label="Stock bas" />}
                          <span className="tabular text-2xl font-black" data-testid="stock-qty">
                            {p.stockQuantity}
                          </span>
                          <span className="text-muted-foreground text-xs">en stock</span>
                        </div>
                        {canManage && (
                          <div className="ml-auto flex items-center gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setDialog({ kind: "receive", product: p })}
                              aria-label={`Réception de ${p.name}`}
                            >
                              <PackagePlus /> <span className="hidden sm:inline">Réception</span>
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setDialog({ kind: "adjust", product: p })}
                              aria-label={`Ajuster ${p.name}`}
                            >
                              <SlidersHorizontal /> <span className="hidden sm:inline">Ajuster</span>
                            </Button>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button size="icon-sm" variant="ghost" aria-label={`Plus d'actions pour ${p.name}`}>
                                  <MoreHorizontal />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onSelect={() => setDialog({ kind: "product", product: p })}>
                                  <PencilLine /> Modifier
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  disabled={pending}
                                  onSelect={() => run(() => archiveProductAction(p.id), { success: "Produit retiré" })}
                                >
                                  <Archive /> Retirer du catalogue
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="movements" className="mt-4">
          <Card>
            <CardContent className="p-0">
              {movements.length === 0 ? (
                <EmptyState icon={Package} title="Aucun mouvement" description="Ventes, réceptions et ajustements." />
              ) : (
                <ul className="divide-border divide-y" data-testid="movement-list">
                  {movements.map((m) => (
                    <li key={m.id} className="flex items-center gap-4 px-4 py-3 text-sm sm:px-5">
                      <span
                        className={cn(
                          "tabular w-12 shrink-0 text-right text-lg font-black",
                          m.quantity > 0 ? "text-success" : "text-foreground",
                        )}
                      >
                        {m.quantity > 0 ? `+${m.quantity}` : m.quantity}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold">
                          {m.productName}{" "}
                          <span className="text-muted-foreground font-normal">· {STOCK_MOVEMENT_LABELS[m.type]}</span>
                        </div>
                        <div className="text-muted-foreground truncate text-xs">
                          {formatDate(m.createdAt, "d MMM à HH:mm", tz)}
                          {m.userName && <> · {m.userName}</>}
                          {m.supplier && <> · {m.supplier}</>}
                          {m.unitCost !== null && m.type === "PURCHASE" && (
                            <> · {formatNumber(m.unitCost)} l&apos;unité</>
                          )}
                          {m.note && <> · {m.note}</>}
                        </div>
                      </div>
                      {m.expenseId && (
                        <Link href="/depenses" className="text-brand shrink-0 text-xs font-bold">
                          Dépense
                        </Link>
                      )}
                      {m.saleId && m.saleNumber !== null && (
                        <Link href={`/ventes/${m.saleId}`} className="text-brand shrink-0 text-xs font-bold">
                          {formatSaleNumber(m.saleNumber)}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={dialog?.kind === "product"} onOpenChange={(v) => !v && close()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {dialog?.kind === "product" && dialog.product ? "Modifier le produit" : "Nouveau produit"}
            </DialogTitle>
            <DialogDescription>Il apparaît dans la caisse, onglet Produits.</DialogDescription>
          </DialogHeader>
          <DialogBody>
            {dialog?.kind === "product" && (
              <ProductForm
                productId={dialog.product?.id}
                currency={currency}
                categories={categories}
                defaultValues={
                  dialog.product
                    ? {
                        name: dialog.product.name,
                        categoryId: dialog.product.categoryId,
                        salePrice: dialog.product.salePrice ?? 0,
                        purchasePrice: dialog.product.purchasePrice,
                        alertThreshold: dialog.product.alertThreshold,
                        sku: dialog.product.sku ?? "",
                        commissionPercent:
                          dialog.product.commissionRate === null ? null : bpsToPercent(dialog.product.commissionRate),
                        isActive: dialog.product.isActive,
                        consignment: dialog.product.consignment,
                        supplierName: dialog.product.supplierName ?? "",
                        supplierShareType: dialog.product.supplierShareRate !== null ? "PERCENT" : "AMOUNT",
                        supplierShareValue:
                          dialog.product.supplierShareRate !== null
                            ? bpsToPercent(dialog.product.supplierShareRate)
                            : (dialog.product.supplierShareAmount ?? 0),
                      }
                    : undefined
                }
                onSaved={close}
              />
            )}
          </DialogBody>
        </DialogContent>
      </Dialog>

      {dialog?.kind === "receive" && (
        <ReceiveDialog
          key={dialog.product?.id ?? "any"}
          open
          onOpenChange={(v) => !v && close()}
          products={products.filter((p) => p.isActive || p.id === dialog.product?.id)}
          product={dialog.product}
          today={today}
          registerOpen={registerOpen}
          currency={currency}
        />
      )}
      {dialog?.kind === "adjust" && (
        <AdjustDialog key={dialog.product.id} open onOpenChange={(v) => !v && close()} product={dialog.product} />
      )}
      <CategoriesDialog
        open={dialog?.kind === "categories"}
        onOpenChange={(v) => !v && close()}
        categories={categories}
      />
    </div>
  );
}

function CategoriesDialog({
  open,
  onOpenChange,
  categories,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  categories: StockAdminCategory[];
}) {
  const { pending, run } = useServerAction();
  const [name, setName] = useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Rayons</DialogTitle>
          <DialogDescription>Touchez un nom pour le modifier.</DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-3">
          {categories.map((c) => (
            <CategoryRow key={c.id} category={c} />
          ))}
          <form
            className="mt-2 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              run(() => saveProductCategoryAction({ name }), { success: "Rayon ajouté", onSuccess: () => setName("") });
            }}
          >
            <Input placeholder="Nouveau rayon" value={name} onChange={(e) => setName(e.target.value)} />
            <Button type="submit" disabled={pending || !name.trim()}>
              <Plus /> Ajouter
            </Button>
          </form>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

function CategoryRow({ category }: { category: StockAdminCategory }) {
  const { pending, run } = useServerAction();
  const [value, setValue] = useState(category.name);
  const dirty = value.trim() !== category.name && value.trim() !== "";
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty) run(() => saveProductCategoryAction({ name: value }, category.id), { success: "Rayon renommé" });
      }}
    >
      <span className="size-3 shrink-0 rounded-full" style={{ background: category.color }} aria-hidden />
      <Input value={value} onChange={(e) => setValue(e.target.value)} aria-label={`Nom du rayon ${category.name}`} />
      <span className="text-muted-foreground w-8 shrink-0 text-right text-xs">{category.count}</span>
      {dirty && (
        <Button type="submit" size="sm" disabled={pending}>
          OK
        </Button>
      )}
    </form>
  );
}
