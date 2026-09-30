import "server-only";
import { headers } from "next/headers";

/** Adresse publique de l'application (ex. https://papito-cut.vercel.app), déduite de la requête. */
export async function appBaseUrl(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/** Lien personnel d'un forfait prépayé, à envoyer au client. */
export function cardUrl(base: string, token: string): string {
  return `${base}/carte/${token}`;
}
