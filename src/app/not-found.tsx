import type { Metadata } from "next";
import { headers } from "next/headers";
import { NOM_APPLICATION } from "@/brand/marque";
import { METADONNEES_OUTIL } from "@/brand/metadonnees";
import { BoutonLien } from "@/kit/bouton";
import { ENTETE_ESPACE_CLIENT } from "@/lib/chemins-client";
import { LienInvalide } from "./devis/lien-invalide";
import { teteClient } from "./devis/tete-client";
import { AuthCard } from "./auth-card";

/** Chez le client (en-tête posé par le proxy sous /devis) ; jamais reçu du dehors (effacé par le proxy). */
async function chezLeClient() {
  return Boolean((await headers()).get(ENTETE_ESPACE_CLIENT));
}

// Seul not-found dont Next garantit le titre (doc not-found.md, section Metadata). Chez le client : l'en-tête neutre des pages
// du client (titre « Votre devis », aucune icône ni manifeste) ; ailleurs : celui de l'outil.
export async function generateMetadata(): Promise<Metadata> {
  if (await chezLeClient()) return teteClient({ titre: "Votre devis", entreprise: null, icone: null });
  return { ...METADONNEES_OUTIL, title: { absolute: `Page introuvable — ${NOM_APPLICATION}` } };
}

/**
 * Adresse inconnue, hors des pages du client : la page introuvable de l'application, dans son allure (signe Erigo en grand,
 * carte v4), comme la connexion. Chez le client (toute adresse sous /devis, en-tête posé par src/proxy.ts), c'est la page
 * neutre « Ce lien n'est plus valable », avec l'en-tête des pages du client : le proxy y envoie les adresses mal recopiées
 * (adresse /_lien-introuvable, servie dans un document complet, en 404). Un lien bien formé dont le jeton est inconnu, lui,
 * reçoit la même page neutre de la page du devis elle-même (src/app/devis/accepter/[token]/page.tsx). Next glisse aussi
 * cette page, invisible, dans les données de chaque page : sous /devis, c'est donc la page neutre qui y est glissée.
 */
export default async function NotFound() {
  if (await chezLeClient()) return <LienInvalide />;
  return (
    <AuthCard title="Cette page n'existe pas" description="Le lien est peut-être ancien, ou l'élément a été supprimé.">
      <BoutonLien href="/" large>
        Revenir à l&apos;accueil
      </BoutonLien>
    </AuthCard>
  );
}
