import { NextResponse, type NextRequest } from "next/server";
import { AuthError, requireAuth } from "@/server/auth/guard";
import { searchCustomers } from "@/server/queries/records";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth("customers.view");
    const q = (request.nextUrl.searchParams.get("q") ?? "").slice(0, 60);
    const customers = await searchCustomers(auth.salon.id, q, 8);
    return NextResponse.json({ customers }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.code === "UNAUTHENTICATED" ? 401 : 403 });
    }
    console.error(err);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
