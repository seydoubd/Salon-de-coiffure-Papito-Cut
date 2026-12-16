import type { MetadataRoute } from "next";
import { getPublicLoyaltyCard } from "@/server/queries/loyalty";

/** Manifeste propre à une carte : l'icône posée sur l'écran d'accueil ouvre cette carte, pas la caisse. */
export async function GET(_request: Request, { params }: RouteContext<"/fidelite/[token]/manifest.webmanifest">) {
  const { token } = await params;
  const card = await getPublicLoyaltyCard(token);
  if (!card) return new Response(null, { status: 404 });
  const url = `/fidelite/${token}`;
  const manifest: MetadataRoute.Manifest = {
    name: `${card.salon.name} · Ma carte`,
    short_name: card.salon.name,
    start_url: url,
    scope: url,
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#1a1714",
    lang: "fr",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
  return Response.json(manifest, { headers: { "Content-Type": "application/manifest+json" } });
}
