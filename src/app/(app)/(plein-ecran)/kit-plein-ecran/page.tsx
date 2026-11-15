import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DemoPleinEcran } from "./demo";

// Démonstration des pièces plein écran (sans coque) : sous-page avec barre d'actions, lettre avec question, tour guidé. En
// développement seulement (introuvable en production, 404 posé par proxy.ts). Libellés génériques, rien n'est enregistré.
export function generateMetadata(): Metadata {
  if (process.env.NODE_ENV === "production") notFound();
  return { title: "Pièces v4, plein écran" };
}

export default async function KitPleinEcranPage({ searchParams }: { searchParams: Promise<{ vue?: string; arrivee?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { vue, arrivee } = await searchParams;
  return <DemoPleinEcran vue={vue === "lettre" || vue === "tour" ? vue : "chantier"} arrivee={arrivee === "1"} />;
}
