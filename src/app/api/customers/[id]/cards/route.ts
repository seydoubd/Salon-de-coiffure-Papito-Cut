import { NextResponse, type NextRequest } from "next/server";
import { AuthError, requireAuth } from "@/server/auth/guard";
import { getUsableCards } from "@/server/queries/cards";

/** Cartes d'abonnement utilisables en caisse pour une cliente. */
export async function GET(_request: NextRequest, { params }: RouteContext<"/api/customers/[id]/cards">) {
  try {
    const auth = await requireAuth("pos.use");
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: "Identifiant invalide" }, { status: 400 });
    const cards = await getUsableCards(auth.salon.id, id);
    return NextResponse.json({ cards }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.code === "UNAUTHENTICATED" ? 401 : 403 });
    }
    console.error(err);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
