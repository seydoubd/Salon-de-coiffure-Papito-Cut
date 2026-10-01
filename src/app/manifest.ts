import type { MetadataRoute } from "next";
import { asc } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/server/db";
import { salons } from "@/server/db/schema";

/** Application installable (écran d'accueil de la tablette ou du téléphone de caisse). */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  await connection();
  const [salon] = await db
    .select({ name: salons.name })
    .from(salons)
    .orderBy(asc(salons.createdAt))
    .limit(1)
    .catch(() => []);
  const name = salon?.name ?? "Salon";
  return {
    name: `${name} · Caisse`,
    short_name: name,
    description: "Caisse et gestion du salon.",
    start_url: "/caisse",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#1a1714",
    lang: "fr",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
