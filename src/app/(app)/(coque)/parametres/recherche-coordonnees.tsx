import { coutAuPire } from "@/architects/coordonnees";
import { RESULTATS, coutMoyenConstate, phraseDesDollars, type EtatRecherche } from "@/architects/reglages";
import { DECLENCHEURS, dollars } from "@/architects/phrases";
import { formatCount } from "@/estimates/numbers";
import { Repli } from "@/kit/repli";
import { relativeDateTime } from "@/lib/format";
import { Avis } from "@/app/(app)/_outils/avis";
import { PlafondForm } from "./plafond-form";

/**
 * « Coordonnées des architectes » (Réglages) : la recherche de l'e-mail et du téléphone des fiches qui n'en ont pas, chaque
 * matin et au bouton des architectes, payée au service d'IA. Le plafond du mois, ce qui a été dépensé et ce qui reste, les
 * fiches en attente, les dernières recherches (sans autre détail que le nom de la fiche, que l'équipe voit déjà).
 */
export function RechercheCoordonnees({ etat, peutChanger, retour = null }: { etat: EtatRecherche; peutChanger: boolean; retour?: string | null }) {
  const { budget, enAttente, dernieres } = etat;
  const aZero = budget !== null && budget.budget_usd <= 0;
  const moyenne = coutMoyenConstate(budget);
  const apercu = budget === null ? "—" : aZero ? "Arrêtée" : `${dollars(budget.reste_usd)} restants`;
  return (
    // Venu d'une fiche (« Régler le plafond ») : le panneau est ouvert d'office.
    <Repli id="coordonnees" titre="Coordonnées des architectes" apercu={apercu} ouvert={retour !== null}>
      <p className="px-[18px] pb-2 text-second text-encre-2">
        Chaque matin, l&apos;application lit d&apos;abord, sans IA et sans coût, le site des bureaux qui n&apos;ont pas d&apos;e-mail ou de
        téléphone (30 fiches au plus) ; l&apos;IA cherche ensuite sur le web ce qui manque encore, dans la limite du plafond. Rien
        n&apos;est deviné : une coordonnée n&apos;est gardée que si elle figure sur une page relue par l&apos;application ; ce qui reste
        douteux est montré sur la fiche, « à vérifier ».
        Une fiche venue du registre du commerce n&apos;est cherchée le matin que si un chantier la cite : sinon, le bouton de sa fiche le fait quand
        vous le voulez.
      </p>
      {budget === null ? (
        <div className="px-[18px] pb-2">
          <Avis ton="erreur">Le plafond n&apos;a pas pu être lu : dans le doute, aucune recherche ne part.</Avis>
        </div>
      ) : (
        <dl className="mx-[18px] mb-2 grid grid-cols-3 gap-2 text-center">
          {[
            ["Plafond du mois", dollars(budget.budget_usd)],
            ["Dépensé", dollars(budget.depense_usd)],
            ["Reste", dollars(budget.reste_usd)],
          ].map(([titre, valeur]) => (
            <div key={titre} className="rounded-tuile bg-carte-2 px-2 py-2.5">
              <dt className="text-second text-encre-2">{titre}</dt>
              <dd className="text-courant font-bold text-encre tabular-nums">{valeur}</dd>
            </div>
          ))}
        </dl>
      )}
      {budget !== null && budget.en_cours > 0 && (
        <p className="px-[18px] pb-2 text-second text-encre-2">
          {budget.en_cours} recherche{budget.en_cours > 1 ? "s" : ""} en cours, comptée{budget.en_cours > 1 ? "s" : ""} au pire ({dollars(budget.en_cours_usd)}) dans le
          dépensé jusqu&apos;à {budget.en_cours > 1 ? "leur" : "son"} solde.
        </p>
      )}
      {aZero && (
        <p className="px-[18px] pb-2 text-second font-semibold text-presse">
          Plafond à 0 $ : l&apos;IA ne part pas tant qu&apos;il n&apos;est pas réglé. Le matin, le bouton d&apos;une fiche et l&apos;ajout d&apos;un
          bureau lisent quand même son site, sans IA ni coût.
        </p>
      )}
      {budget !== null && budget.recherches_sans_ia > 0 && (
        <p className="px-[18px] pb-2 text-second text-encre-2">
          Ce mois, {formatCount(budget.recherches_sans_ia)} fiche{budget.recherches_sans_ia > 1 ? "s" : ""} lue{budget.recherches_sans_ia > 1 ? "s" : ""} sur le site du bureau, sans IA, sans coût et hors plafond.
        </p>
      )}
      {budget !== null && budget.recherches_session > 0 && (
        <p className="px-[18px] pb-2 text-second text-encre-2">
          Ce mois, {formatCount(budget.recherches_session)} recherche{budget.recherches_session > 1 ? "s" : ""} faite{budget.recherches_session > 1 ? "s" : ""} depuis la session de
          travail, vérifiée{budget.recherches_session > 1 ? "s" : ""} de la même façon, sans coût et hors plafond.
        </p>
      )}
      <p className="px-[18px] pb-2 text-second text-encre-2">
        {enAttente === null
          ? "Le nombre de fiches en attente n'a pas pu être lu."
          : enAttente === 0
            ? "Aucune fiche n'attend de recherche."
            : `${formatCount(enAttente)} fiche${enAttente > 1 ? "s" : ""} en attente d'une recherche (30 au plus par passage).`}
      </p>
      {/* Pourquoi des dollars, la réserve d'une recherche, et un repère vrai (le coût moyen constaté, ou celui de l'essai). */}
      <p className="px-[18px] pb-2 text-second text-encre-2">
        {phraseDesDollars(coutAuPire(), moyenne)}
        {moyenne ? ` (${moyenne.n} recherche${moyenne.n > 1 ? "s" : ""} soldée${moyenne.n > 1 ? "s" : ""} ce mois.)` : ""}
      </p>
      <PlafondForm plafond={budget?.budget_usd ?? null} readOnly={!peutChanger} retour={retour} />
      <div className="border-t border-filet px-[18px] pt-3 pb-2">
        <h3 className="text-courant font-bold">Dernières recherches</h3>
        {dernieres.length === 0 ? (
          <p className="mt-1.5 text-second text-encre-2">Aucune recherche pour l&apos;instant.</p>
        ) : (
          <ul className="mt-2 divide-y divide-filet">
            {dernieres.map((r) => (
              <li key={r.id} className="flex items-baseline gap-3 py-2 text-second">
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <span className="font-semibold text-encre">{r.fiche ?? "Fiche retirée"}</span>
                  <span className="block text-encre-2">
                    {relativeDateTime(r.le)}
                    {DECLENCHEURS[r.declencheePar] ? ` · ${DECLENCHEURS[r.declencheePar].court}` : ""}
                  </span>
                  {/* Pourquoi rien (ou pas tout) n'a été gardé : une phrase par motif. */}
                  {r.resultat !== "trouve" && r.motifs.length > 0 && (
                    <span className="mt-1 block space-y-0.5 text-encre-2">
                      {r.motifs.map((m) => (
                        <span key={m} className="block">
                          {m}
                        </span>
                      ))}
                    </span>
                  )}
                </span>
                <span className={r.resultat === "echec" ? "font-semibold text-erreur" : "text-encre-2"}>{RESULTATS[r.resultat] ?? r.resultat}</span>
                <span className="w-16 shrink-0 text-right text-encre-2 tabular-nums">{dollars(r.coutUsd)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Repli>
  );
}
