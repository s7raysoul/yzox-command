import { SearchX, Tags } from "lucide-react";
import type { Metadata } from "next";
import { getChoix, getLectureEntreprises } from "@/companies/choix-serveur";
import { nomCourt } from "@/companies/nom-court";
import { BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { EtatVide } from "@/kit/etat-vide";
import { FiltreLien, Filtres } from "@/kit/filtres";
import { Ligne } from "@/kit/ligne";
import { shortDate, todayZurich } from "@/lib/format";
import { ChampChercher } from "../../../(coque)/chercher/champ-chercher";
import { estAdministrateur } from "../../../_devis-a-comparer-ecrans/administrateur";
import { entreprisesAvecComparaison, prixDesAutres } from "../../../_devis-a-comparer-ecrans/appels";
import { adressePrixDesAutres, chf, estUnId, LISTE, parUniteEnMots, premier, PRIX_DES_AUTRES } from "../../../_devis-a-comparer-ecrans/ecran";
import { ReserveAuxAdministrateurs } from "../../../_devis-a-comparer-ecrans/reserve";

export const metadata: Metadata = { title: "Les prix des autres" };

// « Les prix des autres » (lot « devis reçus », § 3.5) : pour chaque travail de sa bibliothèque (ou, à défaut, chaque
// désignation), ce que les autres entreprises en ont demandé dans les devis reçus : le prix le plus bas, le médian, le plus
// haut, le nombre de devis. Pour l'entreprise choisie, une recherche par mots, 50 travaux par page.
//
// Lectures : 1 lourde (devis_recus_prix_par_travail, par la file commune), sur cet écran seulement ; jamais sur une
// comparaison.

type Params = { entreprise?: string | string[]; q?: string | string[]; page?: string | string[] };

export default async function PrixDesAutresPage({ searchParams }: { searchParams: Promise<Params> }) {
  const p = await searchParams;
  if (!(await estAdministrateur())) {
    return (
      <>
        <EnTeteSousPage retour={{ href: "/", label: "Aujourd'hui", arriere: true }} titre="Devis à comparer" />
        <ReserveAuxAdministrateurs className="mx-3 mt-4" />
      </>
    );
  }
  const [{ actives: toutes }, choix, comparees] = await Promise.all([getLectureEntreprises(), getChoix(), entreprisesAvecComparaison()]);
  // Seulement les entreprises qui ont au moins une comparaison (relecture du 11.12.2026 : l'onglet choisi d'office montrait des
  // travaux sans rapport) ; si cette liste n'a pas pu être lue, toutes les entreprises actives, comme avant.
  // Dans l'ordre où les choisir (le plus de comparaisons d'abord) ; d'office : celle demandée, sinon celle des pastilles si elle
  // en a, sinon la première.
  const actives = "error" in comparees ? toutes : comparees.map((id) => toutes.find((e) => e.id === id)).filter((e): e is (typeof toutes)[number] => Boolean(e));
  const demandee = premier(p.entreprise);
  const entreprise = estUnId(demandee) && actives.some((e) => e.id === demandee) ? demandee : (choix && actives.some((e) => e.id === choix.id) ? choix.id : (actives[0]?.id ?? null));
  const q = premier(p.q).slice(0, 100).trim();
  const page = Math.max(0, Math.min(100, Math.floor(Number(premier(p.page)) || 0)));
  const lu = entreprise ? await prixDesAutres({ companyId: entreprise, recherche: q, page }) : null;
  const aujourdhui = todayZurich();

  return (
    <>
      <EnTeteSousPage retour={{ href: LISTE, label: "Devis à comparer", arriere: true }} titre="Devis à comparer" />
      <div className="px-5 pt-2.5">
        <h1 className="text-titre">Les prix des autres</h1>
        <p className="mt-1.5 text-courant text-encre-2">Ce que les autres entreprises demandent pour vos travaux, d&apos;après les devis reçus. Leurs prix hors TVA, après leurs rabais.</p>
      </div>
      <div className="flex flex-col gap-3 px-3 pt-4 lg:gap-4">
        {actives.length > 1 && (
          // Le bandeau défile en débordant de 16 px de chaque côté (Filtres « defile ») ; la page n'a que 12 px de marge :
          // 4 px de plus ici, sinon la page entière défile de côté au téléphone.
          <div className="px-1 lg:px-0">
            <Filtres label="Entreprise" defile>
              {actives.map((e) => (
                <FiltreLien key={e.id} href={adressePrixDesAutres({ entreprise: e.id, q })} pris={entreprise === e.id}>
                  {nomCourt({ name: e.name, short_name: e.short_name })}
                </FiltreLien>
              ))}
            </Filtres>
          </div>
        )}
        <ChampChercher depart={q} chemin={PRIX_DES_AUTRES} garder={{ entreprise: entreprise ?? "" }} label="Chercher un travail" placeholder="Un mot du travail" />
        {!lu ? (
          entreprise ? null : (
            <Carte>
              <EtatVide icone={Tags} titre="Pas encore de devis comparé">
                Les prix des autres arrivent ici dès qu&apos;un devis reçu est comparé aux prix d&apos;une de vos entreprises.
              </EtatVide>
            </Carte>
          )
        ) : "error" in lu ? (
          <Carte>
            <EtatVide
              icone={SearchX}
              titre="Les prix n'ont pas pu être lus"
              action={
                <BoutonLien href={adressePrixDesAutres({ entreprise, q, page })} variante="secondaire" taille="compacte">
                  Réessayer
                </BoutonLien>
              }
            >
              {lu.error}
            </EtatVide>
          </Carte>
        ) : lu.lignes.length === 0 ? (
          <Carte>
            <EtatVide icone={Tags} titre={q ? `Rien pour « ${q} »` : "Pas encore de prix d'autres entreprises"}>
              {q ? "Essayez un seul mot du travail." : "Les prix arrivent ici dès que des devis reçus sont lus et comparés à vos prix."}
            </EtatVide>
          </Carte>
        ) : (
          <Carte titre="Par travail" compteur={lu.total}>
            {lu.lignes.map((l, i) => (
              <Ligne
                key={`${l.articleId ?? l.designation}-${i}`}
                titre={l.designation}
                titreSurDeuxLignes
                sousTitreEntier
                sousTitre={[
                  // Un seul prix (un devis, ou des prix égaux) : pas de « de 72.00 à 72.00 ».
                  `${l.devis === 1 ? "1 devis" : `${l.devis} devis`}${l.prixMin === l.prixMax ? "" : `, de ${chf(l.prixMin)} à ${chf(l.prixMax)}`}`,
                  l.dernierLe ? `le dernier ${shortDate(l.dernierLe, aujourdhui)}` : null,
                  l.facteurInconnu > 0 ? `${l.facteurInconnu} pris tel${l.facteurInconnu > 1 ? "s" : ""} qu'imprimé${l.facteurInconnu > 1 ? "s" : ""}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                chiffre={<span className="tabular-nums">{chf(l.prixMedian)}</span>}
                sousChiffre={`${l.prixMin === l.prixMax ? "" : "médian, "}${l.monnaie}${parUniteEnMots(l.unite) ? ` ${parUniteEnMots(l.unite)}` : ", unité non imprimée"}`}
              />
            ))}
            {lu.total > (page + 1) * 50 && (
              <div className="px-[18px] pt-2 pb-1">
                <BoutonLien href={adressePrixDesAutres({ entreprise, q, page: page + 1 })} variante="secondaire" taille="compacte">
                  Les 50 suivants
                </BoutonLien>
              </div>
            )}
          </Carte>
        )}
      </div>
    </>
  );
}
