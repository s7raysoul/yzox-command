"use client";

import { Check, Info, Layers, X } from "lucide-react";
import { Fragment } from "react";
import { ecartJours, jourMois, jourRelatif } from "@/chantiers/aujourdhui";
import type { LigneChantier } from "@/chantiers/rail";
import { Bouton, BoutonRond } from "@/kit/bouton";
import { Carte, LienCarte } from "@/kit/carte";
import { Ligne } from "@/kit/ligne";
import { Pastille } from "@/kit/pastille";
import { SousTitreGroupe, Tuile } from "@/kit/tuile";
import { useDecisions, type Groupe } from "./decisions";

// « À trier » : au téléphone une carte (trois chantiers au plus, ✕ ✓ sur la ligne), sur ordinateur le contenu de la colonne
// « Nouveaux » (quatre tuiles). Les nombres viennent de chantiers_page (chiffres) ; les lignes, de la même lecture.

export type { Groupe } from "./decisions";

/** « Fin d'enquête demain », « Délai d'offre le 18 novembre » ; null sans échéance. */
function echeanceDe(l: LigneChantier, jour: string): { texte: string; presse: boolean } | null {
  if (!l.echeance) return null;
  const ecart = ecartJours(jour, l.echeance.jour);
  const presse = ecart <= 2;
  const quand = ecart >= 0 && ecart <= 2 ? jourRelatif(l.echeance.jour, jour) : `le ${jourMois(l.echeance.jour)}`;
  switch (l.echeance.type) {
    case "fin_enquete":
      return { texte: `Fin d'enquête ${quand}`, presse };
    case "offre":
      return { texte: `Délai d'offre ${quand}`, presse };
    case "questions":
      return { texte: `Questions ${quand}`, presse };
    default:
      return null;
  }
}

const GROUPE_LIBELLE = { sans_contact: "Sans personne à joindre", autre_metier: "Lot d'un autre métier" } as const;

const GROUPE_COURT = { sans_contact: "sans personne à joindre", autre_metier: "d'un autre métier" } as const;

/**
 * Une seule ligne pour les groupes à mettre de côté : « 82 chantiers », ce qu'ils sont (« 80 sans personne à joindre, 2 d'un
 * autre métier ») et le bouton « Mettre de côté ». Le nombre est la somme des groupes de la lecture (chiffres.groupes, soit chiffres.enBloc).
 */
function texteEnBloc(groupes: readonly Groupe[]) {
  const n = groupes.reduce((t, g) => t + g.n, 0);
  return {
    n,
    titre: `${n} chantier${n > 1 ? "s" : ""}`,
    sousTitre: groupes.length === 1 ? GROUPE_LIBELLE[groupes[0].groupe] : groupes.map((g) => `${g.n} ${GROUPE_COURT[g.groupe]}`).join(", "),
    nom: `${n} chantier${n > 1 ? "s" : ""} à mettre de côté`,
  };
}

function Changer({ cle }: { cle: string }) {
  const { changer } = useDecisions();
  return (
    <button type="button" onClick={() => changer(cle)} className="min-h-12 rounded-full px-3 text-second font-bold text-action-texte hover:bg-carte-2">
      Changer
    </button>
  );
}

/** Carte « À trier » du téléphone (et de l'ordinateur moyen). */
export function CarteATrier({
  jour,
  aTrier,
  lignes,
  groupes,
  horsMetier,
  entrepriseChoisie,
}: {
  jour: string;
  /** chiffres.aTrier */
  aTrier: number;
  /** Les premières lignes de la liste a_trier, dans l'ordre de la lecture. */
  lignes: LigneChantier[];
  groupes: Groupe[];
  /** chiffres.horsRail.hors_metier */
  horsMetier: number;
  entrepriseChoisie: string | null;
}) {
  const { affichees, garder, ecarter, mettreDeCote, noms } = useDecisions();
  const vues = affichees(lignes, 3);
  const montrees = vues.filter((v) => !v.enPlace).length;
  const reste = Math.max(0, aTrier - montrees);
  // Titre de groupe (« Fin d'enquête demain ») au-dessus de la première ligne de chaque échéance.
  const echeances = vues.map(({ ligne }) => echeanceDe(ligne, jour));

  if (aTrier === 0 && vues.length === 0 && groupes.length === 0 && horsMetier === 0) return null;

  return (
    <Carte titre="À trier" compteur={aTrier}>
      {vues.map(({ ligne, enPlace }, index) => {
        const ech = echeances[index];
        const titreGroupeEch = ech && ech.texte !== echeances[index - 1]?.texte ? ech : null;
        const nomsLigne = noms(enPlace?.decision === "garde" ? enPlace.entreprises : ligne.entreprises);
        return (
          // Titre de groupe et ligne côte à côte (pas d'enveloppe) : au clavier, après ✕ ou ✓, le focus trouve la ligne voisine.
          <Fragment key={ligne.cle}>
            {titreGroupeEch && <SousTitreGroupe ton={titreGroupeEch.presse ? "presse" : "normal"}>{titreGroupeEch.texte}</SousTitreGroupe>}
            <Ligne
              pastille={ligne.canton ?? <Info />}
              titre={ligne.commune ?? ligne.titre ?? "Chantier"}
              sousTitre={ligne.titre ?? undefined}
              sousTitreLong
              detail={enPlace?.decision === "garde" ? `Pour ${nomsLigne}` : nomsLigne || undefined}
              href={ligne.projectId ? `/projets/${ligne.projectId}` : undefined}
              actions={{
                ecarter: { label: `Écarter ${ligne.commune ?? "ce chantier"}`, onClick: () => ecarter(ligne, index) },
                garder: { label: `Garder ${ligne.commune ?? "ce chantier"}${nomsLigne ? ` pour ${nomsLigne}` : ""}`, onClick: () => garder(ligne, index) },
              }}
              decision={enPlace?.decision ?? null}
              apresDecision={enPlace?.decision === "garde" && enPlace.undo ? <Changer cle={ligne.cle} /> : undefined}
            />
          </Fragment>
        );
      })}
      {reste > 0 && <LienCarte href="/tri">{reste === 1 ? "Voir l'autre" : `Voir les ${reste} autres`}</LienCarte>}
      {aTrier === 0 && vues.length === 0 && <p className="px-[18px] pt-1 pb-2 text-courant text-encre-2">Tout est trié un par un.</p>}
      {groupes.length > 0 && (
        <Ligne
          pastille={<Layers />}
          titre={texteEnBloc(groupes).titre}
          sousTitre={texteEnBloc(groupes).sousTitre}
          sousTitreLong
          etat={
            <Bouton variante="secondaire" taille="compacte" onClick={() => mettreDeCote(groupes)} aria-label={`Mettre de côté : ${texteEnBloc(groupes).nom}`}>
              Mettre de côté
            </Bouton>
          }
          className="mt-1 border-t border-filet pt-3"
        />
      )}
      {horsMetier > 0 && (
        <Ligne
          pastille={<Info />}
          titre={`${horsMetier} appel${horsMetier > 1 ? "s" : ""} d'offres`}
          sousTitre={`Lot d'une autre entreprise : rien à décider${entrepriseChoisie ? ` pour ${entrepriseChoisie}` : ""}`}
          sousTitreLong
          className={groupes.length === 0 ? "mt-1 border-t border-filet pt-3" : undefined}
        />
      )}
    </Carte>
  );
}

/** Contenu de la colonne « Nouveaux » de l'ordinateur : groupes à mettre de côté, puis quatre tuiles à trier. */
export function ColonneNouveaux({
  jour,
  aTrier,
  detail,
  lignes,
  groupes,
  horsMetier,
}: {
  jour: string;
  aTrier: number;
  /** « 4 offres à rendre et 68 à trier. » (le nombre de l'étape est dans le titre de la colonne) */
  detail: string | null;
  lignes: LigneChantier[];
  groupes: Groupe[];
  horsMetier: number;
}) {
  const { affichees, garder, ecarter, changer, mettreDeCote, noms } = useDecisions();
  const vues = affichees(lignes, 4);
  const montrees = vues.filter((v) => !v.enPlace).length;
  const reste = Math.max(0, aTrier - montrees);
  if (vues.length === 0 && groupes.length === 0 && horsMetier === 0 && !detail) return null;
  return (
    <>
      {detail && <p className="px-1.5 pb-1 text-second text-encre-2">{detail}</p>}
      {groupes.length > 0 && (
        <Tuile
          titre={texteEnBloc(groupes).titre}
          sousTitre={texteEnBloc(groupes).sousTitre}
          actions={
            <Bouton variante="secondaire" taille="compacte" className="bg-carte! hover:bg-fond!" onClick={() => mettreDeCote(groupes)} aria-label={`Mettre de côté : ${texteEnBloc(groupes).nom}`}>
              Mettre de côté
            </Bouton>
          }
        />
      )}
      {horsMetier > 0 && <Tuile titre={`${horsMetier} appel${horsMetier > 1 ? "s" : ""} d'offres`} sousTitre="Lot d'une autre entreprise : rien à décider" />}
      {vues.map(({ ligne, enPlace }, index) => {
        const ech = echeanceDe(ligne, jour);
        const nomsLigne = noms(enPlace?.decision === "garde" ? enPlace.entreprises : ligne.entreprises);
        const commune = ligne.commune ?? "ce chantier";
        return (
          <Tuile
            key={ligne.cle}
            className={enPlace && enPlace.decision !== "garde" ? "opacity-60" : undefined}
            titre={ligne.commune ?? ligne.titre ?? "Chantier"}
            href={ligne.projectId ? `/projets/${ligne.projectId}` : undefined}
            sousTitre={
              <>
                {ligne.titre && <span className="line-clamp-2">{ligne.titre}</span>}
                {nomsLigne && <span className="mt-0.5 block font-semibold text-encre">{enPlace?.decision === "garde" ? `Pour ${nomsLigne}` : nomsLigne}</span>}
              </>
            }
            pastille={ech ? <Pastille ton={ech.presse ? "presse" : "neutre"} className="whitespace-normal!">{ech.texte}</Pastille> : undefined}
            actions={
              enPlace ? (
                <span className="flex w-24 flex-col items-center">
                  <Pastille ton={enPlace.decision === "garde" ? "action" : "neutre"} icone={enPlace.decision === "garde" ? Check : X} className="bg-carte">
                    {enPlace.decision === "garde" ? "Gardé" : enPlace.decision === "plus_tard" ? "Plus tard" : "Écarté"}
                  </Pastille>
                  {enPlace.decision === "garde" && enPlace.undo && (
                    <button type="button" onClick={() => changer(ligne.cle)} className="min-h-12 rounded-full px-3 text-second font-bold text-action-texte hover:bg-carte">
                      Changer
                    </button>
                  )}
                </span>
              ) : (
                <>
                  <BoutonRond icone={X} label={`Écarter ${commune}`} variante="blanc" onClick={() => ecarter(ligne, index)} className="[&_svg]:stroke-[2.6]" />
                  <BoutonRond
                    icone={Check}
                    label={`Garder ${commune}${nomsLigne ? ` pour ${nomsLigne}` : ""}`}
                    variante="principal"
                    onClick={() => garder(ligne, index)}
                    className="[&_svg]:stroke-[2.6]"
                  />
                </>
              )
            }
          />
        );
      })}
      {reste > 0 && <LienCarte href="/tri" className="min-h-12 justify-start px-1.5 text-[15px]">{reste === 1 ? "Voir l'autre" : `Voir les ${reste} autres`}</LienCarte>}
    </>
  );
}
