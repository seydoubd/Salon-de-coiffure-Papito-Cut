import type { Metadata } from "next";
import { StockAdmin } from "@/components/stock/stock-admin";
import { toYmd } from "@/lib/domain/dates";
import { can } from "@/lib/domain/permissions";
import { requirePageAuth } from "@/server/auth/guard";
import { getCurrentCash } from "@/server/queries/analytics";
import {
  getStockSummary,
  listProductCategories,
  listProducts,
  listStockMovements,
  listSupplierBalances,
} from "@/server/queries/stock";

export const metadata: Metadata = { title: "Stock" };

export default async function StockPage({ searchParams }: PageProps<"/stock">) {
  const { user, salon } = await requirePageAuth(["stock.view"]);
  const tz = salon.timezone;
  const { onglet } = await searchParams;
  const [products, categories, movements, summary, cash, suppliers] = await Promise.all([
    listProducts(salon.id),
    listProductCategories(salon.id),
    listStockMovements(salon.id, { limit: 150 }),
    getStockSummary(salon.id),
    getCurrentCash({ salonId: salon.id, tz }),
    listSupplierBalances(salon.id),
  ]);
  return (
    <StockAdmin
      products={products}
      categories={categories}
      movements={movements.map((m) => ({ ...m, createdAt: m.createdAt.toISOString() }))}
      summary={summary}
      canManage={can(user.role, "stock.manage")}
      currency={salon.currency}
      tz={tz}
      today={toYmd(new Date(), tz)}
      registerOpen={!!cash}
      initialTab={onglet === "mouvements" ? "movements" : onglet === "depot-vente" ? "consignment" : "products"}
      suppliers={suppliers.map((x) => ({ ...x, lastPayoutAt: x.lastPayoutAt?.toISOString() ?? null }))}
    />
  );
}
