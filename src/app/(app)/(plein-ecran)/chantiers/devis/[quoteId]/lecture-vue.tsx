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
 * Pendant la préparation (« Partir des plans ») : le devis est neuf et vide. On ne promet pas que rien n'est payé : la lecture
 * peut partir à l'instant où l'on touche ; on dit seulement ce qui est sûr (plans effacés, devis vide, aucun poste lu).
 */
export const ARRETER_PREPARATION = "Arrêter la préparation\u202f? Les plans sont effacés\u202f; le devis reste, vide, et aucun poste ne sera lu.";
/** Le message après l'arrêt pendant la préparation. */
export const PREPARATION_ARRETEE = "Préparation arrêtée : les plans sont effacés. Le devis est vide : tapez vos postes, ou joignez des plans.";

/** Les deux issues d'une préparation ratée ou interrompue, telles que les boutons de la carte les nomment. */
const DEUX_ISSUES = "joignez les plans à nouveau, ou tapez vos postes.";
/** Une préparation interrompue, rattrapée le matin (le serveur la passe en échec) : ce qui s'est passé, sans redite. */
const PREPARATION_COUPEE = "Elle a été interrompue avant la lecture : aucun plan n'a été lu. Joignez les plans à nouveau, ou tapez vos postes.";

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
    .replace(/^La lecture des plans a été interrompue\s*\(([^)]+)\)\s*:\s*/, "$1 : ")
    // « Partir des plans » : le titre dit déjà « Les plans se préparent », « La préparation des plans a échoué »…
    .replace(/^Les plans se préparent pour la lecture par l'IA, puis elle commence d'elle-même\s*:\s*/, "La lecture par l'IA commence ensuite d'elle-même : ")
    // Le rattrapage du matin : sa raison redit la préparation et « aucun plan n'a été lu » (vu au navigateur) ; une fois.
    .replace(/^La préparation des plans a échoué\s*:\s*Préparation des plans interrompue avant la lecture\b[^.]*\.\s*Aucune lecture n'a eu lieu\b.*$/, PREPARATION_COUPEE)
    .replace(/^La préparation des plans a échoué\s*:\s*/, "")
    // Les deux issues sont les deux boutons de la carte : on les nomme, sans « reprenez le devis » (on est sur le devis).
    .replace(/Aucune lecture n'a eu lieu\s*:\s*reprenez le devis pour joindre les plans à nouveau ou taper vos postes\.$/, `Aucune lecture n'a eu lieu : ${DEUX_ISSUES}`)
    .replace(/^La préparation des plans a été interrompue avant la lecture\s*:\s*reprenez le devis, puis joignez les plans à nouveau\.$/, `Aucun plan n'a été lu : ${DEUX_ISSUES}`)
    .replace(/^La préparation des plans a été interrompue avant la lecture\s*:\s*/, "");
  return reste ? reste.charAt(0).toUpperCase() + reste.slice(1) : phrase;
}

/**
 * La raison d'une préparation ratée pour l'en-tête du devis (« La préparation des plans a échoué : … ») : celle du rattrapage
 * du matin redit « Préparation des plans » ; on dit seulement qu'elle a été interrompue.
 */
export function raisonDeLaPreparation(echec: string | null): string {
  const raison = (echec ?? "erreur inconnue").replace(/[.\s]+$/, "");
  return /^Préparation des plans interrompue avant la lecture\b/.test(raison) ? "elle a été interrompue avant la lecture" : raison;
}

export function CarteLecture({
  etat,
  phrase,
  titre = null,
  preparation = false,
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
  /** Le titre du serveur (titreDeLaLecture) : « Les plans se préparent », « La préparation des plans a échoué »… */
  titre?: string | null;
  /** « Partir des plans » : aucune lecture n'a encore eu lieu (les plans se préparent, ou leur préparation a échoué). */
  preparation?: boolean;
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
      <Carte titre={preparation ? (titre ?? "Les plans se préparent") : fichiers.length === 1 ? "L'IA lit le plan" : "L'IA lit les plans"}>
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
              <p className="text-courant font-semibold">{preparation ? ARRETER_PREPARATION : ARRETER_CONFIRMATION}</p>
              <div className="grid grid-cols-2 gap-2">
                <Bouton taille="compacte" enCours={enCours} onClick={onConfirmerArret}>
                  Oui, arrêter
                </Bouton>
                <Bouton taille="compacte" variante="secondaire" disabled={enCours} onClick={() => onArreter(false)}>
                  {preparation ? "Continuer" : "Laisser lire"}
                </Bouton>
              </div>
            </div>
          ) : (
            <Bouton taille="compacte" variante="secondaire" className="self-start" onClick={() => onArreter(true)}>
              {preparation ? "Arrêter la préparation" : "Arrêter la lecture"}
            </Bouton>
          )}
        </div>
      </Carte>
    );
  }
  const titreEchec =
    (preparation && titre) || (etat === "interrompue" ? "La lecture a été interrompue" : etat === "echec_plans_joints" ? "Les plans joints n'ont pas pu être lus" : "La lecture des plans a échoué");
  return (
    <Carte titre={titreEchec} ton="presse">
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

/**
 * « Ce devis n'existe plus. » : annoncé aux lecteurs d'écran, avec le retour à la liste des devis. Il couvre la page (vu au
 * navigateur : en bandeau, la carte « L'IA lit les plans » et « Arrêter la lecture » restaient dessous, comme si de rien
 * n'était) : le seul geste qui a un sens est le retour.
 */
export function DevisDisparu({ visible }: { visible: boolean }) {
  return (
    <div
      role="alert"
      className={visible ? "fixed inset-0 z-50 flex items-end justify-center bg-(--voile) p-4 pb-[max(1rem,env(safe-area-inset-bottom))] lg:items-center" : "sr-only"}
    >
      {visible && (
        <div className="w-full max-w-md rounded-tuile bg-panneau px-5 py-5 text-encre shadow-flottante">
          <p className="text-titre-panneau font-bold">{DEVIS_DISPARU}</p>
          <p className="mt-1 text-courant text-encre-2">Il a été supprimé, ici ou ailleurs : la lecture des plans ne se suit plus.</p>
          <BoutonLien href="/chantiers?etape=devis" large className="mt-4">
            Retour aux devis
          </BoutonLien>
        </div>
      )}
    </div>
  );
}
