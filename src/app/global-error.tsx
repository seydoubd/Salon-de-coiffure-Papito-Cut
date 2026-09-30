"use client";

/** Dernier filet de sécurité : rend son propre document, sans les styles globaux. */
export default function GlobalError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <html lang="fr">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#fff", color: "#1e1a17" }}>
        <title>Erreur</title>
        <div style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: 24, textAlign: "center" }}>
          <div>
            <h1 style={{ fontSize: 24 }}>L&apos;application a rencontré un problème</h1>
            <p style={{ color: "#6b6259" }}>Aucune donnée n&apos;a été perdue. Rechargez la page.</p>
            <button
              onClick={() => retry()}
              style={{
                marginTop: 12,
                padding: "12px 20px",
                borderRadius: 12,
                border: 0,
                background: "#c84e08",
                color: "#fff",
                fontWeight: 700,
              }}
            >
              Réessayer
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
