import { NextResponse, type NextRequest } from "next/server";
import { isExportFormat, isReportKind } from "@/lib/reports/table";
import { toServiceContext } from "@/server/actions/run";
import { AuthError, requireAuth } from "@/server/auth/guard";
import { exportReport } from "@/server/reports/export";
import { audit } from "@/server/services/audit";

/** Export d'un rapport : /api/exports?rapport=ventes&format=xlsx&period=month (ou from/to). */
export async function GET(request: NextRequest) {
  try {
    const sp = Object.fromEntries(request.nextUrl.searchParams.entries());
    const kind = sp.rapport;
    // Le dossier comptable relève de la comptabilité (propriétaire, gérant), les autres des rapports.
    const auth = await requireAuth(kind === "comptable" ? "accounting.view" : "reports.view");
    if (kind !== "complet" && kind !== "comptable" && !isReportKind(kind))
      return NextResponse.json({ error: "Rapport inconnu" }, { status: 400 });
    if (!isExportFormat(sp.format)) return NextResponse.json({ error: "Format inconnu" }, { status: 400 });

    const file = await exportReport(auth, { kind, format: sp.format, params: sp });
    await audit(toServiceContext(auth), "report.export", "report", null, {
      report: kind,
      format: sp.format,
      period: sp.period ?? "month",
      from: sp.from,
      to: sp.to,
    });
    return new NextResponse(file.body, {
      headers: {
        "Content-Type": file.contentType,
        "Content-Disposition": `attachment; filename="${file.fileName}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.code === "UNAUTHENTICATED" ? 401 : 403 });
    }
    console.error(err);
    return NextResponse.json({ error: "Erreur lors de l'export" }, { status: 500 });
  }
}
