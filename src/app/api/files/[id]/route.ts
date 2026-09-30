import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { AuthError, requireAuth } from "@/server/auth/guard";
import { db } from "@/server/db";
import { files } from "@/server/db/schema";

/** Justificatifs et logo : accessibles uniquement aux utilisateurs connectés du même salon. */
export async function GET(_req: Request, ctx: RouteContext<"/api/files/[id]">) {
  try {
    const auth = await requireAuth();
    const { id } = await ctx.params;
    if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
    const [file] = await db
      .select()
      .from(files)
      .where(and(eq(files.id, id), eq(files.salonId, auth.salon.id)));
    if (!file) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
    return new NextResponse(new Uint8Array(file.data), {
      headers: {
        "Content-Type": file.mimeType,
        "Content-Length": String(file.size),
        "Content-Disposition": `inline; filename="${encodeURIComponent(file.filename)}"`,
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    console.error(err);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
