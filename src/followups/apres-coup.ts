// Les refus « après coup » d'une relance (module pur, sans import serveur : utilisable par un écran) : au moment d'écrire, la
// relance n'est plus « à valider » (disparue, partie ou en train de partir, écartée, changée entre-temps), ou plus en doute. Le serveur les rend
// (refusApresCoup, followUpBlocker, la réservation de l'envoi) ; les écrans les reconnaissent par relancePlusAValider, jamais en
// recopiant les phrases. Une seule source pour les deux.

export const APRES_COUP = {
  /** La relance n'existe plus. */
  introuvable: "Relance introuvable.",
  /** Écartée entre la lecture et l'écriture. */
  ecartee: "Cette relance a été écartée : rechargez la page.",
  /** Ni partie ni écartée, mais plus telle qu'elle a été lue. */
  changee: "La relance a changé entre-temps : rechargez la page.",
  /** « Enregistrer » : partie (ou en train de partir), son texte gardé est celui reçu. */
  texteDejaParti: "Cette relance vient de partir : son texte ne se corrige plus.",
  /** « Ne pas relancer » : partie entre-temps. */
  ecarterDejaParti: "Cette relance vient de partir : elle ne s'écarte plus.",
  /** « Oui, elle est partie » : déjà notée. */
  dejaNoteePartie: "Cette relance est déjà notée comme partie.",
  /** Lue avant l'envoi : déjà envoyée. */
  dejaEnvoyee: "Cette relance a déjà été envoyée.",
  /** Lue avant l'envoi : écartée. */
  dejaEcartee: "Cette relance a été écartée.",
  /** « Oui, elle est partie » ou « Renvoyer » d'une relance en doute : elle n'est plus en doute (confirmée, ou repartie). */
  plusEnDoute: "Cette relance n'attend plus de confirmation : rechargez la page.",
  /** La réservation de l'envoi refusée : la relance a bougé depuis la lecture. */
  reservationRefusee: "La relance a changé entre-temps (un envoi est peut-être parti) : rechargez la page. Rien n'est parti.",
} as const;

const TOUS: ReadonlySet<string> = new Set(Object.values(APRES_COUP));

/** Ce refus veut-il dire que la relance n'est plus à valider (l'écran se relit alors et dit pourquoi) ? */
export function relancePlusAValider(refus: string | null | undefined): boolean {
  return typeof refus === "string" && TOUS.has(refus);
}

/**
 * La phrase du serveur, pour un écran qui se relit de lui-même : sans son « rechargez la page » (« Cette relance a été
 * écartée. », « La relance a changé entre-temps (un envoi est peut-être parti). Rien n'est parti. »).
 */
export function sansRechargez(refus: string): string {
  return refus.replace(/\s*:\s*rechargez la page\.?/, ".");
}
