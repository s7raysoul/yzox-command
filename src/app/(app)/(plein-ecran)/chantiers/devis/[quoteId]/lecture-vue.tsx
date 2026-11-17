import { FileUp, LoaderCircle, PenLine, TriangleAlert } from "lucide-react";
import { Bouton, BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { DEVIS_DISPARU, type EtatDeLecture } from "./suivi-lecture";

// La carte de la lecture des plans sur la page d'un devis (maquette, écran 13) : ce qui se passe en mots simples, « Arrêter
// la lecture » (en deux temps : les plans sont effacés), l'échec et la lecture interrompue avec leurs deux issues. Vue sans
// action du serveur, rendue aussi sans navigateur (tests).

// Espace fine insécable avant « ? » et « ; » : jamais un signe seul en début de ligne (vu au téléphone).
export const ARRETER_CONFIRMATION = "Arrêter la lecture\u202f? Les plans sont effacés\u202f; vos postes, s'il y en a, restent.";

/**
 * La phrase du serveur sans ce que le titre de la carte dit déjà (vu au navigateur : « L'IA lit le plan » puis « L'IA lit les
 * plans. Comptez… » ; « La lecture des plans a échoué » trois fois avec l'en-tête). Une phrase qui ne commence pas ainsi
 * reste entière.
 */
export function sansRedite(phrase: string | null): string | null {
  if (!phrase) return phrase;
  const reste = phrase
    .replace(/^L'IA lit les plans\.\s+/, "")
    .replace(/^La lecture des plans (?:joints )?a échoué\s*:\s*/, "")
    .replace(/^La lecture des plans a été interrompue\s*\(([^)]+)\)\s*:\s*/, "$1 : ");
  return reste ? reste.charAt(0).toUpperCase() + reste.slice(1) : phrase;
}

export function CarteLecture({
  etat,
  phrase,
  fichiers,
  enCours,
  confirmerArret,
  onArreter,
  onConfirmerArret,
  onJoindre,
  onTaper,
}: {
  etat: EtatDeLecture;
  /** La phrase du serveur (phraseDeLaLecture) ; null sans lecture. */
  phrase: string | null;
  fichiers: string[];
  enCours: boolean;
  /** « Arrêter la lecture » touché : on demande d'abord. */
  confirmerArret: boolean;
  onArreter: (oui: boolean) => void;
  onConfirmerArret: () => void;
  /** « Joindre les plans à nouveau » : le devis repris, la feuille des plans ouverte. */
  onJoindre: () => void;
  /** « Taper mes postes » : le devis repris, le premier poste ouvert. */
  onTaper: () => void;
}) {
  if (etat === "aucune") return null;
  if (etat === "en_cours") {
    return (
      <Carte titre={fichiers.length === 1 ? "L'IA lit le plan" : "L'IA lit les plans"}>
        <div className="flex flex-col gap-3 px-[18px] pb-3">
          <div className="flex items-start gap-3">
            <LoaderCircle aria-hidden className="mt-0.5 size-5 shrink-0 animate-spin stroke-2 text-action-texte motion-reduce:animate-none" />
            <div className="min-w-0 text-courant" role="status">
              {fichiers.length > 0 && <p className="font-semibold [overflow-wrap:anywhere]">{fichiers.join(", ")}</p>}
              <p className="text-encre-2">{sansRedite(phrase)}</p>
            </div>
          </div>
          {confirmerArret ? (
            <div className="flex flex-col gap-2 rounded-tuile bg-carte-2 px-3.5 py-3">
              <p className="text-courant font-semibold">{ARRETER_CONFIRMATION}</p>
              <div className="grid grid-cols-2 gap-2">
                <Bouton taille="compacte" enCours={enCours} onClick={onConfirmerArret}>
                  Oui, arrêter
                </Bouton>
                <Bouton taille="compacte" variante="secondaire" disabled={enCours} onClick={() => onArreter(false)}>
                  Laisser lire
                </Bouton>
              </div>
            </div>
          ) : (
            <Bouton taille="compacte" variante="secondaire" className="self-start" onClick={() => onArreter(true)}>
              Arrêter la lecture
            </Bouton>
          )}
        </div>
      </Carte>
    );
  }
  const titre = etat === "interrompue" ? "La lecture a été interrompue" : etat === "echec_plans_joints" ? "Les plans joints n'ont pas pu être lus" : "La lecture des plans a échoué";
  return (
    <Carte titre={titre} ton="presse">
      <div className="flex flex-col gap-3 px-[18px] pb-3">
        <p className="flex items-start gap-3 text-courant" role="alert">
          <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-presse" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{sansRedite(phrase)}</span>
        </p>
        <div className="flex flex-wrap gap-2">
          <Bouton taille="compacte" icone={FileUp} enCours={enCours} onClick={onJoindre}>
            Joindre les plans à nouveau
          </Bouton>
          <Bouton taille="compacte" variante="secondaire" icone={PenLine} disabled={enCours} onClick={onTaper}>
            {etat === "echec_plans_joints" ? "Garder mes postes" : "Taper mes postes"}
          </Bouton>
        </div>
      </div>
    </Carte>
  );
}

/** « Ce devis n'existe plus. » : annoncé aux lecteurs d'écran, avec le retour à la liste des devis. */
export function DevisDisparu({ visible }: { visible: boolean }) {
  return (
    <div role="alert" className={visible ? "mx-4 mt-3 rounded-tuile bg-presse-fond px-4 py-3 text-presse" : "sr-only"}>
      {visible && (
        <>
          <p className="text-courant font-bold">{DEVIS_DISPARU}</p>
          <p className="text-second">Il a été supprimé : la lecture des plans ne se suit plus.</p>
          <BoutonLien href="/chantiers?etape=devis" variante="secondaire" taille="compacte" className="mt-2">
            Retour aux devis
          </BoutonLien>
        </>
      )}
    </div>
  );
}
