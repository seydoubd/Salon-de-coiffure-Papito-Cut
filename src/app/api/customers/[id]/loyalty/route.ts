import { NextResponse, type NextRequest } from "next/server";
import { AuthError, requireAuth } from "@/server/auth/guard";
import { getPosLoyalty } from "@/server/queries/loyalty";

/** Solde de fidélité du client sélectionné en caisse. */
export async function GET(_request: NextRequest, { params }: RouteContext<"/api/customers/[id]/loyalty">) {
  try {
    const auth = await requireAuth("pos.use");
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: "Identifiant invalide" }, { status: 400 });
    const loyalty = await getPosLoyalty(auth.salon.id, id, auth.user.role);
    return NextResponse.json({ loyalty }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.code === "UNAUTHENTICATED" ? 401 : 403 });
    }
    console.error(err);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
