import { ImageResponse } from "next/og";
import { ICONE_TAILLE, logoDansLeCarre } from "./icone";
import type { Logo } from "./logo";

// Réponses de l'icône au logo de l'entreprise. L'image envoyée est toujours redessinée : un carré blanc (la plaque blanche
// du logo sur la page et le PDF) de 180 px, le logo centré, en PNG. Le fichier déposé par l'entreprise n'est jamais servi
// tel quel (seuls PNG et JPEG sont lus ; un SVG ne l'est pas). Cache privé : jamais gardé par un serveur intermédiaire.

const ENTETES_PRIVES = { "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" };

/** Pas d'icône : réponse vide, la même pour un lien inconnu et pour une entreprise sans logo. */
export function sansIcone() {
  return new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" } });
}

export function iconeDuLogo(logo: Logo) {
  const { width, height } = logoDansLeCarre(logo);
  const src = `data:image/${logo.format === "png" ? "png" : "jpeg"};base64,${logo.data.toString("base64")}`;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#ffffff" }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- image dessinée par ImageResponse, pas par le navigateur */}
        <img src={src} width={width} height={height} alt="" />
      </div>
    ),
    { width: ICONE_TAILLE, height: ICONE_TAILLE, headers: ENTETES_PRIVES },
  );
}
