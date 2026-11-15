import { createHash } from "node:crypto";
import { ImageResponse } from "next/og";
import { ICONE_TAILLE, iconePossible, logoDansLeCarre } from "./icone";
import type { Logo } from "./logo";

// Réponses de l'icône au logo de l'entreprise. L'image envoyée est toujours redessinée : un carré blanc (la plaque blanche
// du logo sur la page et le PDF) de 180 px, le logo centré, en PNG. Le fichier déposé par l'entreprise n'est jamais servi
// tel quel (seuls PNG et JPEG sont lus ; un SVG ne l'est pas), ni décodé s'il est trop grand (iconePossible). Cache privé :
// jamais gardé par un serveur intermédiaire.

const ENTETES_PRIVES = { "Content-Type": "image/png", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" };

/** Icônes déjà dessinées, par contenu du logo (empreinte) : un logo n'est redessiné qu'une fois par serveur. */
const DEJA_DESSINEES = new Map<string, ArrayBuffer>();
const DESSINS_MAX = 64;

/** Pas d'icône : réponse vide, la même pour un lien inconnu, une entreprise sans logo et un logo trop grand. */
export function sansIcone() {
  return new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" } });
}

async function dessiner(logo: Logo) {
  const { width, height } = logoDansLeCarre(logo);
  const src = `data:image/${logo.format === "png" ? "png" : "jpeg"};base64,${logo.data.toString("base64")}`;
  const image = new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#ffffff" }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- image dessinée par ImageResponse, pas par le navigateur */}
        <img src={src} width={width} height={height} alt="" />
      </div>
    ),
    { width: ICONE_TAILLE, height: ICONE_TAILLE },
  );
  return image.arrayBuffer();
}

export async function iconeDuLogo(logo: Logo) {
  if (!iconePossible(logo)) return sansIcone();
  const cle = createHash("sha256").update(logo.data).digest("hex");
  let png = DEJA_DESSINEES.get(cle);
  if (!png) {
    png = await dessiner(logo);
    if (DEJA_DESSINEES.size >= DESSINS_MAX) DEJA_DESSINEES.delete(DEJA_DESSINEES.keys().next().value!);
    DEJA_DESSINEES.set(cle, png);
  }
  return new Response(png, { headers: ENTETES_PRIVES });
}
