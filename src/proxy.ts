import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE = "salon_session";
const PUBLIC_PATHS = ["/login", "/setup", "/carte", "/fidelite"];

/**
 * Contrôle optimiste : redirige vers /login en l'absence de cookie de session.
 * La vérification réelle (session en base, rôle, permissions) est faite côté serveur
 * dans chaque page, Server Action et Route Handler.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hasSession = request.cookies.has(SESSION_COOKIE);
  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"));

  if (!hasSession && !isPublic) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
    }
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname)}`;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon|apple-icon|apple-touch-icon|manifest|sw\\.js|.*\\.(?:png|jpg|jpeg|svg|webp|ico|woff2?)$).*)",
  ],
};
