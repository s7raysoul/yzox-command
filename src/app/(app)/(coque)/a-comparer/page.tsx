import { Scale, SearchX } from "lucide-react";
import type { Metadata } from "next";
import { getLectureEntreprises } from "@/companies/choix-serveur";
import { nomCourt } from "@/companies/nom-court";
import { BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { EtatVide } from "@/kit/etat-vide";
import { Bascule } from "@/kit/filtres";
import { shortDate, todayZurich } from "@/lib/format";
import { estAdministrateur } from "../../_devis-a-comparer-ecrans/administrateur";
import { listeDesDevis } from "../../_devis-a-comparer-ecrans/appels";
import { LISTE, NOUVEAU, PRIX_DES_AUTRES } from "../../_devis-a-comparer-ecrans/ecran";
import { LecturesEnCours } from "../../_devis-a-comparer-ecrans/lectures-en-cours";
import { ListeDesDevis } from "../../_devis-a-comparer-ecrans/liste-des-devis";
import { ReserveAuxAdministrateurs } from "../../_devis-a-comparer-ecrans/reserve";

export const metadata: Metadata = { title: "Devis à comparer" };

// « Devis à comparer » (lot « devis reçus », décisions du patron du 11.12.2026) : les devis d'autres entreprises déposés par
// un administrateur, rangés par chantier (ceux sans chantier à la fin), chacun ouvre sa comparaison. « Comparer un devis » en
// tête ; « Les prix des autres » à part (une lecture lourde, sur son propre écran). Administrateurs seulement : un autre membre
// voit « Réservé aux administrateurs ».
//
// Lectures : 0 lourde ; listeDesDevis fait trois lectures de table simples (devis reçus, comparaisons, chantiers), plus la
// liste des entreprises (déjà lue par la mise en page, gardée pour la requête). Les verdicts arrivent après l'affichage
// (verdictsDesComparaisons, 0 lourde).

export default async function DevisAComparerPage() {
  if (!(await estAdministrateur())) return <ReserveAuxAdministrateurs className="lg:max-w-[640px]" />;
  const [liste, entreprises] = await Promise.all([listeDesDevis(), getLectureEntreprises()]);
  const noms = new Map(entreprises.toutes.map((e) => [e.id, nomCourt(e)]));
  const aujourdhui = todayZurich();
  const nombre = "error" in liste ? null : liste.reduce((n, g) => n + g.devis.length, 0);

  return (
    <div className="space-y-3.5 lg:grid lg:max-w-[1120px] lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-x-6 lg:space-y-0 lg:gap-y-5">
      <div className="px-1 pt-1 lg:col-start-1 lg:pt-0">
        <h1 className="text-titre">Devis à comparer</h1>
        <p className="mt-1.5 max-w-[62ch] text-courant text-encre-2">
          {nombre === null || nombre === 0
            ? "Le devis d'une autre entreprise, lu et posé face à vos prix, ligne par ligne."
            : `${nombre === 1 ? "1 devis reçu" : `${nombre} devis reçus`}, gardés jusqu'à ce que vous les effaciez.`}{" "}
          Vus des administrateurs seulement.
        </p>
      </div>

      <aside className="space-y-3.5 lg:col-start-2 lg:row-span-6 lg:row-start-1 lg:space-y-5">
        <BoutonLien href={NOUVEAU} icone={Scale} large>
          Comparer un devis
        </BoutonLien>
        <LecturesEnCours />
      </aside>

      <div className="lg:col-start-1">
        <Bascule
          label="Devis reçus ou prix des autres"
          choix={[
            { href: LISTE, texte: "Par chantier", pris: true },
            { href: PRIX_DES_AUTRES, texte: "Les prix des autres", pris: false },
          ]}
        />
      </div>

      <div className="space-y-3.5 lg:col-start-1 lg:space-y-5">
        {"error" in liste ? (
          <Carte>
            <EtatVide
              icone={SearchX}
              titre="La liste n'a pas pu être lue"
              action={
                <BoutonLien href={LISTE} variante="secondaire" taille="compacte">
                  Réessayer
                </BoutonLien>
              }
            >
              {liste.error}
            </EtatVide>
          </Carte>
        ) : liste.length === 0 ? (
          <Carte>
            <EtatVide icone={Scale} titre="Aucun devis à comparer pour l'instant">
              Un architecte vous remet le devis d&apos;une autre entreprise ? Prenez-le en photo ou déposez le PDF : chaque ligne est posée face à vos
              prix, et ce qui n&apos;a pas de prix chez vous le dit.
            </EtatVide>
          </Carte>
        ) : (
          <ListeDesDevis
            groupes={liste}
            noms={[...noms.entries()]}
            quand={Object.fromEntries(liste.flatMap((g) => g.devis.map((d) => [d.id, shortDate(d.deposeLe, aujourdhui) ?? "récemment"])))}
          />
        )}
        <p className="px-1 text-second text-encre-2">Lus par l&apos;IA, contrôlés par leurs totaux : un total qui ne tombe pas juste est dit sur le devis.</p>
      </div>
    </div>
  );
}
