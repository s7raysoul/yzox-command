import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { KitDemo } from "./kit-demo";

// En production, même le titre de l'onglet ne doit rien dire de la page.
export function generateMetadata(): Metadata {
  if (process.env.NODE_ENV === "production") notFound();
  return { title: "Pièces v4" };
}

// Page des pièces v4 (src/kit), pour juger chaque pièce dans ses états. En développement seulement : introuvable en
// production. Libellés génériques d'interface, aucune donnée de l'entreprise, rien n'est écrit en base.
export default function KitPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <KitDemo />;
}
