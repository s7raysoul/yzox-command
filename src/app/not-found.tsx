import type { Metadata } from "next";
import { headers } from "next/headers";
import { NOM_APPLICATION } from "@/brand/marque";
import { METADONNEES_OUTIL } from "@/brand/metadonnees";
import { BoutonLien } from "@/kit/bouton";
import { ENTETE_ESPACE_CLIENT } from "@/lib/chemins-client";
import { LienInvalide } from "./devis/lien-invalide";
import { AuthCard } from "./auth-card";

// Seul not-found dont Next garantit le titre (doc not-found.md, section Metadata) : jamais le seul nom de l'application dans l'onglet.
export const metadata: Metadata = { ...METADONNEES_OUTIL, title: { absolute: `Page introuvable — ${NOM_APPLICATION}` } };

/**
 * Adresse inconnue, hors des pages du client : la page introuvable de l'application, dans son allure (signe Erigo en grand,
 * carte v4), comme la connexion. Un client n'arrive jamais ici : toute adresse qui commence par /devis, quelle que soit la
 * casse, mène à la page neutre « Ce lien n'est plus valable » (src/proxy.ts, src/app/devis/not-found.tsx).
 * Next glisse aussi cette page, invisible, dans les données de chaque page : sous /devis (en-tête posé par le proxy), c'est
 * la page neutre du client qui y est glissée, pour qu'aucune trace d'Erigo n'arrive chez le client.
 */
export default async function NotFound() {
  if ((await headers()).get(ENTETE_ESPACE_CLIENT)) return <LienInvalide />;
  return (
    <AuthCard title="Cette page n'existe pas" description="Le lien est peut-être ancien, ou l'élément a été supprimé.">
      <BoutonLien href="/" large>
        Revenir à l&apos;accueil
      </BoutonLien>
    </AuthCard>
  );
}
