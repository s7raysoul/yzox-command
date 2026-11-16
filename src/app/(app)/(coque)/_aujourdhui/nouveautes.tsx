import { ChevronRight, CloudOff, Sparkles } from "lucide-react";
import Link from "next/link";
import { jourMois, jourZurich } from "@/chantiers/aujourdhui";
import { phraseCollecteDuMatin, phraseNouveautes, type NombresDuMatin } from "@/today/nombres-du-matin";

// Sous la date d'Aujourd'hui : la collecte de ce matin et ce qu'elle a apporté, avec les phrases du développeur
// (src/today/nombres-du-matin.ts) : une seule source pour l'écran, l'alerte et le récapitulatif. Jamais « aucun nouvel avis »
// quand il n'y a pas eu de collecte. Arrêtée : la ligne « La collecte automatique est arrêtée » (en haut de la page) suffit.

/** La liste des avis arrivés ce matin (Autres listes). */
export const LIEN_ARRIVES = "/chantiers?liste=nouveaux_du_matin";

export function Nouveautes({ nombres }: { nombres: NombresDuMatin }) {
  const etat = nombres.collecte;
  if (etat === "arretee") return null;
  if (etat === "faite") {
    const phrase = phraseNouveautes(nombres);
    if (!phrase) return <p className="mt-0.5 text-courant font-semibold text-encre-2">Aucun nouvel avis ce matin.</p>;
    return (
      <Link href={LIEN_ARRIVES} className="-mx-1 mt-0.5 flex min-h-12 items-center gap-2 rounded-tuile px-1 text-courant font-bold text-action-texte hover:bg-carte">
        <Sparkles aria-hidden className="size-5 shrink-0 stroke-2" />
        <span className="min-w-0 flex-1">{phrase}</span>
        <ChevronRight aria-hidden className="size-5 shrink-0 stroke-2" />
        <span className="sr-only"> : voir les avis arrivés ce matin</span>
      </Link>
    );
  }
  const phrase = phraseCollecteDuMatin(etat);
  const derniere = jourMois(jourZurich(nombres.derniereCollecte));
  const suite = derniere ? ` Dernière collecte : ${derniere}.` : "";
  if (etat === "en_erreur") {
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
  // En cours, pas encore, ou état inconnu : dit sobrement.
  return <p className="mt-0.5 text-courant font-semibold text-encre-2">{`${phrase}${suite}`}</p>;
}
