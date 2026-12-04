import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { getChoix, getCookiePerime, getEntreprisesActives } from "@/companies/choix-serveur";
import { MessagesProvider } from "@/kit/message";
import { figtree } from "@/kit/police";
import { requireUser } from "@/lib/auth";
import { Suspense } from "react";
import { getPastille } from "@/today/request";
import { COOKIE_AFFICHAGE, COOKIE_SOLEIL, lireAffichage, lireSoleil, themeColorDe } from "./shell/affichage";
import { AppBadge } from "./shell/app-badge";
import { cleDuRendu } from "./shell/cle-du-rendu";
import { PaletteProvider } from "./shell/command-palette";
import { EcranCoupe } from "./shell/ecran-coupe";
import { SansErreur } from "./shell/sans-erreur";
import { UneSeuleNavigation } from "./shell/une-seule-navigation";
import { Coque } from "./shell/coque";
import { EntrepriseProvider } from "./shell/entreprise-choix";
import { NOM_APPLICATION } from "@/brand/marque";
import { METADONNEES_OUTIL } from "@/brand/metadonnees";
import { MemoirePages } from "@/kit/rond-retour";
import { PerteDite } from "./_devis/perte-dite";
import { pourLeJournal } from "@/lib/journal";

// Un titre d'onglet par page (« Tri des chantiers — Erigo ») ; l'accueil, du même segment que cette mise en page, pose le sien
// en entier (le modèle ne s'applique qu'aux segments enfants).
// formatDetection : Safari (iPhone) ne transforme plus un numéro écrit en lien d'appel dans l'application de l'équipe (un
// architecte marqué « ne plus contacter » garde son numéro écrit sur sa fiche) ; les liens « tel: » explicites marchent
// toujours. Les pages que voit un client (/devis, hors de ce groupe) ne changent pas.
export const metadata: Metadata = {
  ...METADONNEES_OUTIL,
  title: { template: `%s — ${NOM_APPLICATION}`, default: NOM_APPLICATION },
  formatDetection: { telephone: false },
};

/** Réglage d'Affichage de cet appareil (cookies) ; jamais lu par les pages du client, qui n'ont pas de coque. */
async function reglage() {
  const jar = await cookies();
  return { affichage: lireAffichage(jar.get(COOKIE_AFFICHAGE)?.value), soleil: lireSoleil(jar.get(COOKIE_SOLEIL)?.value) };
}

/** Barre d'état du fond de la coque : le viewport n'est pas envoyé en flux, la première image a déjà la bonne couleur. */
export async function generateViewport(): Promise<Viewport> {
  const { affichage, soleil } = await reglage();
  return { themeColor: themeColorDe(affichage, soleil) };
}

/**
 * Le nombre posé sur l'icône de l'application (pastilleDuJour : nouveaux avis forts du matin, appels d'offres forts qui
 * finissent dans 7 jours sans décision, lettres à valider et rappels), pour toutes les entreprises, comme l'alerte du matin
 * qui la pose aussi. Lu à part (Suspense) : la page n'attend pas ce nombre. En cas d'échec, la pastille d'avant reste.
 */
async function Pastille() {
  const count = await getPastille().catch((e: unknown) => {
    console.error("Pastille de l'icône impossible :", pourLeJournal(e));
    return null;
  });
  return <AppBadge count={count} />;
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [, affichage] = await Promise.all([requireUser(), reglage()]);
  // La pastille de l'icône suit chaque page (Pastille, à part, sans retenir la page).
  const [entreprises, choix, perime] = await Promise.all([getEntreprisesActives(), getChoix(), getCookiePerime()]);

  // La coque porte le thème (data-theme, data-soleil) rendu dès le serveur, aucun éclair au chargement, et la police v4.
  // Les fournisseurs sont ici, communs à toutes les pages de l'équipe ; l'en-tête, le menu et les onglets sont dans le groupe
  // (coque), le plein écran (tour guidé, lettre) dans le groupe (plein-ecran). Les adresses ne changent pas.
  return (
    <Coque affichage={affichage.affichage} soleil={affichage.soleil} className={`${figtree.variable} font-app`}>
      <EntrepriseProvider entreprises={entreprises} choix={choix?.id ?? null} perime={perime}>
        <PaletteProvider>
          <MessagesProvider>
            <a
              href="#contenu"
              className="sr-only z-50 rounded-full bg-encre px-5 py-3 font-semibold text-fond focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
            >
              Aller au contenu
            </a>
            {children}
            <MemoirePages />
            {/* Lot 5 : un changement du devis qui n'a pas pu s'enregistrer en quittant sa page se dit ici, sur la page suivante. */}
            <PerteDite />
            {/* L'écran ouvert en entier puis coupé en route : il le dit, avec « Réessayer » (jamais pour une navigation au toucher). */}
            <EcranCoupe />
            {/* Un deuxième toucher sur un lien dont la page est déjà en route ne la redemande pas au serveur. */}
            <Suspense fallback={null}>
              <UneSeuleNavigation />
            </Suspense>
            {/* Si la réponse est coupée avant la pastille, la page reste : seule la pastille manque (SansErreur). Une clé neuve à
                chaque rendu du serveur (cleDuRendu) : sans elle, après une action qui redessine la page (choix d'entreprise,
                décision : refresh, revalidatePath), React garde l'écran d'avant tant que la pastille n'est pas lue (un Suspense
                déjà affiché ne revient pas à son attente pendant une transition), et la page attendait ses lectures. */}
            <SansErreur>
              <Suspense key={cleDuRendu()} fallback={<AppBadge count={null} />}>
                <Pastille />
              </Suspense>
            </SansErreur>
          </MessagesProvider>
        </PaletteProvider>
      </EntrepriseProvider>
    </Coque>
  );
}
