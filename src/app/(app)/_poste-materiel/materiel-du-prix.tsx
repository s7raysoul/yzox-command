"use client";

import { Check, CircleAlert, Link2Off, Search } from "lucide-react";
import { useState } from "react";
import type { LienVu } from "@/achats/poste-materiel";
import { defaireLeLien, refaireLeLien, retenirLeMateriel, annulerRetenir } from "@/achats/poste-materiel-actions";
import { parUnite, prixEnClair } from "@/achats/prix-achat";
import { shortDate } from "@/lib/format";
import { NOM_APPLICATION } from "@/brand/nom";
import { useMessage } from "@/kit/message";
import { useMateriels } from "./articles";
import { FeuilleMateriel } from "./feuille-materiel";
import { coupe, quantiteParUnite, Recu } from "./pieces";

// Le matériel d'un prix posé (lot « poste-materiel ») : dans le panneau d'un prix de la bibliothèque, à part et en gris, sous
// les champs du prix. « Matériel relié » et « Défaire le lien » (avec « Annuler » dans le message, qui le refait) ; un poste
// modifié depuis le lien : « Garder ce matériel » ; sans lien : « Choisir son matériel ». Aucun prix ne change, ni le prix
// posé, ni le prix d'achat. Lectures : aucune à l'ouverture (le lien vient de la page) ; les articles payés seulement si l'on
// ouvre « Choisir son matériel ».

/** Le nom du panneau d'un prix posé, qui accueille le message du geste et son « Annuler » (Panneau accueille). */
export const ACCUEIL_PRIX = "materiel-du-prix";

const BOUTON ="inline-flex min-h-11 items-center gap-1.5 text-second font-bold";

export function MaterielDuPrixPose({
  posteId,
  designation,
  unite,
  lien,
  onChange,
}: {
  posteId: string;
  designation: string;
  unite: string | null;
  lien: LienVu | null;
  /** Après un geste (retenir, défaire, annuler) : la page se relit. */
  onChange: () => void;
}) {
  const montrer = useMessage();
  const [feuille, setFeuille] = useState(false);
  const [enCours, setEnCours] = useState(false);
  // Un échec (hors ligne, refus de la base) se dit ici, dans le panneau ouvert ou la feuille ouverte, jamais derrière.
  const [erreur, setErreur] = useState<string | null>(null);
  const m = useMateriels(feuille);

  async function defaire(l: LienVu) {
    setEnCours(true);
    setErreur(null);
    const r = await defaireLeLien(l.id).catch(() => ({ error: "Pas de réseau : le lien n'est pas défait. Réessayez." }));
    setEnCours(false);
    if ("error" in r) return setErreur(r.error);
    onChange();
    const refaire = r.refaire;
    montrer(
      r.message,
      refaire
        ? {
            // Une annulation refusée se dit ici, dans le panneau ouvert, pas derrière lui.
            annuler: async () => {
              const a = await refaireLeLien(refaire).catch(() => ({ error: "pas de réseau, réessayez." }));
              if (a.error) setErreur(`Annulation impossible : ${a.error}`);
              onChange();
            },
            accueil: ACCUEIL_PRIX,
          }
        : undefined,
    );
  }

  async function retenir(k: LienVu["k"], quantite: number) {
    setEnCours(true);
    setErreur(null);
    const r = await retenirLeMateriel({ posteId, k, quantite }).catch(() => ({ error: "Pas de réseau : rien n'est retenu. Réessayez." }));
    setEnCours(false);
    if ("error" in r) return setErreur(r.error);
    setFeuille(false);
    onChange();
    const annulation = r.annulation;
    // « Annuler » seulement s'il remet exactement l'état d'avant (pas après avoir gardé un lien « à confirmer »).
    montrer(
      r.message,
      annulation
        ? {
            annuler: async () => {
              const a = await annulerRetenir({ posteId, lienId: r.lienId, annulation }).catch(() => ({ error: "pas de réseau, réessayez." }));
              if (a.error) setErreur(`Annulation impossible : ${a.error}`);
              onChange();
            },
            accueil: ACCUEIL_PRIX,
          }
        : undefined,
    );
  }

  return (
    <section aria-label="Matériel relié" className="rounded-tuile bg-carte-2 px-4 pt-3 pb-3">
      <h3 className="text-second font-bold text-encre-2">Matériel relié, dans les prix d&apos;achat</h3>
      {lien ? (
        <>
          <p className="mt-1.5 flex items-start gap-1.5 text-courant">
            <Recu className="mt-0.5 size-[18px]" />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <b className="font-semibold">{lien.article.designation ?? (lien.article.numero ? `Article ${lien.article.numero}` : "Article sans nom")}</b>
              <span className="block text-second text-encre-2">
                {quantiteParUnite(lien.quantite, lien.article.unite, unite)}
                {lien.dernierPrix !== null
                  ? `, ${prixEnClair(lien.dernierPrix)} ${parUnite(lien.article.unite, lien.k.m)}${lien.dernierLe ? ` payé le ${shortDate(lien.dernierLe)}` : ""}`
                  : lien.articleEtat === "propose"
                    ? ", seulement des offres (pas de prix payé)"
                    : ", plus de prix payé"}
              </span>
            </span>
          </p>
          {lien.etat === "a_confirmer" && (
            <p className="mt-2 text-second font-semibold text-presse">{`Ce prix posé a changé depuis le lien (il était « ${coupe(lien.designationConfirmee, 100)} ») : le matériel ne sert plus au calcul tant que vous ne le gardez pas.`}</p>
          )}
          <div className="mt-1 flex flex-wrap gap-x-5 pl-6">
            {lien.etat === "a_confirmer" && (
              <button type="button" disabled={enCours} onClick={() => void retenir(lien.k, lien.quantite)} className={`${BOUTON} text-action-texte hover:underline`}>
                <Check aria-hidden className="size-4 stroke-2" />
                Garder ce matériel
              </button>
            )}
            <button
              type="button"
              disabled={enCours}
              onClick={() => void defaire(lien)}
              className={`${BOUTON} text-encre-2 underline decoration-filet-fort underline-offset-4 hover:text-encre`}
            >
              <Link2Off aria-hidden className="size-4 stroke-2" />
              Défaire le lien
            </button>
          </div>
        </>
      ) : (
        <div className="mt-1">
          <p className="text-second text-encre-2">Pas encore dit. Il se choisit ici, ou la première fois qu&apos;un devis demande un prix voisin.</p>
          <button type="button" onClick={() => setFeuille(true)} className={`${BOUTON} mt-0.5 text-action-texte hover:underline`}>
            <Search aria-hidden className="size-4 stroke-2" />
            Choisir son matériel
          </button>
        </div>
      )}
      {erreur && !feuille && (
        <p role="alert" className="mt-1.5 flex items-start gap-1.5 rounded-[14px] bg-carte px-3.5 py-2.5 text-second font-semibold text-erreur">
          <CircleAlert aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
          {erreur}
        </p>
      )}
      <p className="mt-1 text-second text-encre-2">Il sert seulement à proposer un prix quand un poste de devis n&apos;en a pas. Ce prix posé ne change pas.</p>
      {m.sorte === "erreur" && feuille && <p className="mt-1 text-second font-semibold text-erreur">{m.message}</p>}
      <FeuilleMateriel
        ouvert={feuille && m.sorte === "pret"}
        erreur={erreur}
        onFermer={() => {
          setFeuille(false);
          setErreur(null);
        }}
        titre="Le matériel de ce poste"
        intro={`Ce prix posé utilise quel matériel ? ${NOM_APPLICATION} s'en sert pour proposer un prix voisin. Ce prix posé ne change pas.`}
        poste={{ designation, unite }}
        articles={m.sorte === "pret" ? m.articles : []}
        aujourdhui={m.sorte === "pret" ? m.aujourdhui : ""}
        enCours={enCours}
        onChoisir={(a, q) => void retenir(a.k, q)}
      />
    </section>
  );
}
