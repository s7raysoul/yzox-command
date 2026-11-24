import { ChevronRight, CloudOff, Sparkles } from "lucide-react";
import Link from "next/link";
import { jourMois, jourZurich } from "@/chantiers/aujourdhui";
import { COLLECTE_REPREND_DEMAIN, etatVuDeLaCollecte, phraseCollecteEnPanne, phraseCollectePartielle } from "@/today/collecte-vue";
import { phraseCollecteDuMatin, phraseNouveautes, type NombresDuMatin } from "@/today/nombres-du-matin";

// Sous la date d'Aujourd'hui : la collecte de ce matin et ce qu'elle a apporté, avec les phrases du développeur
// (src/today/nombres-du-matin.ts) : une seule source pour l'écran, l'alerte et le récapitulatif. Jamais « aucun nouvel avis »
// quand il n'y a pas eu de collecte. Arrêtée : la ligne « La collecte automatique est arrêtée » (en haut de la page) suffit.

/** La liste des avis arrivés ce matin (Autres listes). */
export const LIEN_ARRIVES = "/chantiers?liste=nouveaux_du_matin";

/** L'état de la collecte de ce matin n'a pas été rendu (ou est inconnu de ce code). */
export const ETAT_ILLISIBLE = "L'état de la collecte de ce matin n'a pas pu être lu.";

/**
 * reglage : l'interrupteur des Réglages, la dernière collecte réussie (du matin ou lancée à la main) et la raison d'un échec
 * de ce matin quand on l'a ; absent, l'état de la base tel quel. Une collecte en marche qui n'a pas tourné à l'heure prévue se
 * dit « en panne », comme un échec (src/today/collecte-vue.ts).
 */
export function Nouveautes({
  nombres,
  reglage,
  maintenant,
}: {
  nombres: NombresDuMatin;
  /** partielles : les sources dont le passage d'aujourd'hui est partiel (sourcesPartiellesDuJour). */
  reglage?: { active: boolean; derniereReussie: string | null; raisonEchec: string | null; changeeLe?: string | null; partielles?: readonly string[] };
  /** L'instant de la requête (instantDeLaRequete), lu par la page. */
  maintenant: number;
}) {
  const etat = reglage
    ? etatVuDeLaCollecte(nombres.collecte, { active: reglage.active, derniereReussie: reglage.derniereReussie, maintenant, changeeLe: reglage.changeeLe ?? null })
    : nombres.collecte;
  if (etat === "arretee") return null;
  if (etat === "faite") {
    const phrase = phraseNouveautes(nombres);
    // Une source dont le passage de ce matin est partiel : dit en gris sous les nouveautés (ni « tout va bien », ni un échec).
    const partielle = phraseCollectePartielle(reglage?.partielles ?? []);
    const suitePartielle = partielle && (
      <Link href="/parametres#collecte" className="-mx-1 flex min-h-12 items-center gap-2 rounded-tuile px-1 text-second font-semibold text-encre-2 hover:bg-carte">
        <span className="min-w-0 flex-1">{partielle}</span>
        <ChevronRight aria-hidden className="size-5 shrink-0 stroke-2" />
        <span className="sr-only"> : voir chaque source dans les Réglages</span>
      </Link>
    );
    if (!phrase)
      return (
        <>
          <p className="mt-0.5 text-courant font-semibold text-encre-2">Aucun nouvel avis ce matin.</p>
          {suitePartielle}
        </>
      );
    return (
      <>
        <Link href={LIEN_ARRIVES} className="-mx-1 mt-0.5 flex min-h-12 items-center gap-2 rounded-tuile px-1 text-courant font-bold text-action-texte hover:bg-carte">
          <Sparkles aria-hidden className="size-5 shrink-0 stroke-2" />
          <span className="min-w-0 flex-1">{phrase}</span>
          <ChevronRight aria-hidden className="size-5 shrink-0 stroke-2" />
          <span className="sr-only"> : voir les avis arrivés ce matin</span>
        </Link>
        {suitePartielle}
      </>
    );
  }
  // État inconnu ou absent : jamais « en cours » (rien ne dit qu'elle tourne) ; on dit qu'il n'a pas pu être lu, avec les Réglages.
  // Remise en marche cet après-midi : dit sobrement (rien n'est en panne), sans la date de la dernière collecte.
  // La phrase nomme Réglages : elle y mène (la ligne entière), en gris, sans l'orangé d'une panne.
  if (etat === "reprend_demain")
    return (
      <Link href="/parametres#collecte" className="-mx-1 mt-0.5 flex min-h-12 items-center gap-2 rounded-tuile px-1 text-courant font-semibold text-encre-2 hover:bg-carte">
        <span className="min-w-0 flex-1">{COLLECTE_REPREND_DEMAIN}</span>
        <ChevronRight aria-hidden className="size-5 shrink-0 stroke-2" />
      </Link>
    );
  const enPanne = etat === "en_panne";
  const phrase =
    etat === null
      ? ETAT_ILLISIBLE
      : enPanne
        ? phraseCollecteEnPanne(reglage?.derniereReussie ?? nombres.derniereCollecte, maintenant)
        : phraseCollecteDuMatin(etat);
  const derniere = jourMois(jourZurich(nombres.derniereCollecte));
  // En panne, la phrase dit déjà depuis quand ; un échec dit sa raison quand on l'a.
  const raison = etat === "en_erreur" && reglage?.raisonEchec ? ` Cause : ${reglage.raisonEchec.replace(/[.\s]+$/, "")}.` : "";
  const suite = enPanne ? "" : `${raison}${derniere ? ` Dernière collecte : ${derniere}.` : ""}`;
  if (etat === "en_erreur" || etat === null || enPanne) {
    // Échec : le lien mène aux Réglages, où la collecte se relance.
    return (
      <Link href="/parametres#collecte" className="-mx-1 mt-0.5 flex min-h-12 items-center gap-2 rounded-tuile px-1 text-courant font-bold text-presse hover:bg-presse-fond">
        <CloudOff aria-hidden className="size-5 shrink-0 stroke-2" />
        <span className="min-w-0 flex-1">{`${phrase}${suite}`}</span>
        <ChevronRight aria-hidden className="size-5 shrink-0 stroke-2" />
        <span className="sr-only"> : ouvrir les Réglages</span>
      </Link>
    );
  }
  // En cours ou pas encore : dit sobrement.
  return <p className="mt-0.5 text-courant font-semibold text-encre-2">{`${phrase}${suite}`}</p>;
}
