import { ajouterDesPlans, type FichierDePlan } from "@/app/(app)/(plein-ecran)/chantiers/devis/nouveau/plans";

// Les plans lâchés sur « Déposez ici… » de la page du chantier (ordinateur) : gardés en mémoire de l'onglet le temps d'ouvrir la
// feuille du nouveau devis (navigation sans rechargement), qui les reprend une seule fois et les ajoute par son chemin habituel
// (ajouterDesPlans : formats, poids et nombre vérifiés comme pour un choix de fichiers). Rien n'est envoyé ici. Ils sont jetés
// au-delà d'une minute, ou si le chantier ou le membre connecté ont changé ; une page rechargée entre-temps les oublie.

/** Au-delà, les plans lâchés ne sont plus repris (la feuille s'ouvre en une seconde ; une minute laisse de la marge). */
export const PLANS_EN_ATTENTE_MAX_MS = 60_000;

type EnAttente<F> = { projet: string; membre: string; le: number; fichiers: F[] };

let enAttente: EnAttente<FichierDePlan> | null = null;

/** Garde les plans lâchés pour le nouveau devis de ce chantier, par ce membre (remplace ceux d'avant). */
export function garderLesPlans(projet: string, membre: string, fichiers: FichierDePlan[], maintenant = Date.now()) {
  enAttente = fichiers.length > 0 && projet && membre ? { projet, membre, le: maintenant, fichiers } : null;
}

/**
 * Les plans gardés pour ce chantier et ce membre, sans les oublier (lu au premier rendu de la feuille, qui peut se faire deux
 * fois). Trop vieux, ou pour un autre chantier ou un autre membre : jetés.
 */
export function voirLesPlans<F extends FichierDePlan = File>(projet: string | null | undefined, membre: string | null | undefined, maintenant = Date.now()): F[] {
  const l = enAttente;
  if (!l) return [];
  const age = maintenant - l.le;
  if (!projet || !membre || l.projet !== projet || l.membre !== membre || age < 0 || age > PLANS_EN_ATTENTE_MAX_MS) {
    enAttente = null;
    return [];
  }
  return l.fichiers as F[];
}

/** Oublie les plans gardés (une fois la feuille ouverte) : ils ne sont repris qu'une fois. */
export function oublierLesPlans() {
  enAttente = null;
}

/**
 * Ce que la feuille du nouveau devis reprend à l'ouverture sur les plans (?plans=1) : les plans lâchés sur la page du chantier,
 * passés par ajouterDesPlans dans la place laissée par le plan publié et les plans cochés du dossier.
 */
export function plansRepris<F extends FichierDePlan = File>(
  ouvert: boolean,
  projet: string | null | undefined,
  membre: string | null | undefined,
  place: number,
  maintenant = Date.now(),
): { fichiers: F[]; refus: string | null } {
  if (!ouvert) return { fichiers: [], refus: null };
  return ajouterDesPlans<F>([], voirLesPlans<F>(projet, membre, maintenant), place);
}
