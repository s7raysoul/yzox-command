import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { PosteSansPrix } from "./poste";

// MAQUETTE (lot « prix-achat ») : l'aide devant un poste de devis sans prix, à soumettre au patron avant de la construire.
// Rien n'est branché : ni lecture des prix, ni enregistrement ; les nombres sont des exemples (le matériel reprend un vrai
// article des factures). En développement seulement (sous /kit-plein-ecran : introuvable en production, proxy.ts).

export function generateMetadata(): Metadata {
  if (process.env.NODE_ENV === "production") notFound();
  return { title: "Maquette : poste sans prix" };
}

export default async function MaquettePosteSansPrix({ searchParams }: { searchParams: Promise<{ vue?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { vue } = await searchParams;
  return (
    <>
      <EnTeteSousPage retour={{ href: "/kit-plein-ecran", label: "Pièces" }} titre="Devis 2026-014" />
      <div className="px-3 pt-3">
        <p className="rounded-tuile bg-presse-fond px-4 py-2.5 text-second font-bold text-presse">Maquette : rien n&apos;est lu ni enregistré, les nombres sont des exemples.</p>
      </div>
      <PosteSansPrix ouvert={vue === "calcul"} />
    </>
  );
}
