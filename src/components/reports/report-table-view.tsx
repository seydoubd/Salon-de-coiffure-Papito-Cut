import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatNumber } from "@/lib/format";
import { cellText, type Column, type ReportTable, type Row } from "@/lib/reports/table";
import { cn } from "@/lib/utils";

const numeric = (c: Column) => c.type === "money" || c.type === "number" || c.type === "percent";

function Value({ column, row }: { column: Column; row: Row }) {
  const v = row[column.key] ?? null;
  if (typeof v === "number" && (column.type === "money" || column.type === "number")) {
    return (
      <span className={cn(v < 0 && "text-destructive")}>
        {v < 0 ? "−" : ""}
        {formatNumber(Math.abs(v))}
      </span>
    );
  }
  return <>{cellText(v, column.type)}</>;
}

/** Aperçu à l'écran d'un tableau de rapport (mêmes données que les exports). */
export function ReportTableView({ table, limit = 100 }: { table: ReportTable; limit?: number }) {
  if (!table.rows.length)
    return <p className="text-muted-foreground py-10 text-center text-sm">Aucune donnée sur la période.</p>;
  const rows = table.rows.slice(0, limit);
  return (
    <div className="flex flex-col gap-2">
      <Table className="text-sm">
        <TableHeader>
          <TableRow>
            {table.columns.map((c) => (
              <TableHead key={c.key} className={cn("whitespace-nowrap", numeric(c) && "text-right")}>
                {c.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, i) => (
            <TableRow key={i}>
              {table.columns.map((c, j) => (
                <TableCell
                  key={c.key}
                  className={cn(
                    numeric(c)
                      ? "tabular text-right whitespace-nowrap"
                      : "max-w-[320px] min-w-[7rem] truncate whitespace-nowrap",
                    j === 0 && "font-semibold",
                  )}
                >
                  <Value column={c} row={row} />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
        {table.totals && (
          <TableFooter>
            <TableRow>
              {table.columns.map((c) => (
                <TableCell key={c.key} className={cn(numeric(c) && "tabular text-right whitespace-nowrap")}>
                  <Value column={c} row={table.totals!} />
                </TableCell>
              ))}
            </TableRow>
          </TableFooter>
        )}
      </Table>
      {table.rows.length > limit && (
        <p className="text-muted-foreground text-sm">
          Aperçu des {formatNumber(limit)} premières lignes sur {formatNumber(table.rows.length)}. L&apos;export
          contient tout.
        </p>
      )}
    </div>
  );
}
