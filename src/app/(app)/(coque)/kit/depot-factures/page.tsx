import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MaquetteDepot } from "./maquette";

// MAQUETTE (lot « prix-achat ») : le dépôt de nouvelles factures (maquette.tsx). En développement seulement (sous /kit :
// introuvable en production, proxy.ts) ; rien n'est branché.

export function generateMetadata(): Metadata {
  if (process.env.NODE_ENV === "production") notFound();
  return { title: "Maquette : déposer des factures" };
}

export default function MaquetteDepotPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <MaquetteDepot />;
}
