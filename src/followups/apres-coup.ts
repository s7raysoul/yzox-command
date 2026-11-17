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
 * Les refus après coup où la relance peut rester là (toujours « à valider », ou encore en doute) : changée entre-temps (l'écriture
 * conditionnelle n'a rien trouvé, la relance relue peut être de nouveau à valider), la réservation de l'envoi refusée (rien n'est
 * parti, la relance a bougé), « n'attend plus de confirmation » (confirmée ailleurs, ou encore en train de partir). Les autres la
 * font disparaître de l'écran (introuvable, écartée, partie, déjà notée).
 */
const PEUT_RESTER: ReadonlySet<string> = new Set([APRES_COUP.changee, APRES_COUP.reservationRefusee, APRES_COUP.plusEnDoute]);

/**
 * Ce que fait un écran d'un refus : « retiree » (la relance a disparu : la page se relit, l'écran le dit et peut le garder le temps
 * de la relecture) ; « relire » (elle peut rester : la page se relit et l'écran dit la phrase, sans la tenir pour retirée) ;
 * « dire » (un autre refus : tel quel, rien ne se relit).
 */
export function suiteDuRefus(refus: string | null | undefined): "retiree" | "relire" | "dire" {
  if (!relancePlusAValider(refus)) return "dire";
  return PEUT_RESTER.has(refus as string) ? "relire" : "retiree";
}

/**
 * La réservation refusée, dite par un écran qui se relit de lui-même : la phrase du serveur sans « rechargez la page » se
 * contredirait (« un envoi est peut-être parti. Rien n'est parti. ») ; celle-ci dit ce qui est sûr (rien n'est parti d'ici) et ce
 * qui ne l'est pas (un autre envoi).
 */
export const RESERVATION_REFUSEE_A_L_ECRAN =
  "Rien n'est parti d'ici : la relance a changé entre-temps (un autre envoi est peut-être en cours). Relisez-la avant de l'envoyer de nouveau.";

/**
 * La phrase du serveur, pour un écran qui se relit de lui-même : sans son « rechargez la page » (« Cette relance a été
 * écartée. ») ; la réservation refusée, en une phrase qui se tient (RESERVATION_REFUSEE_A_L_ECRAN). La phrase du serveur ne
 * change pas : d'autres écrans la lisent telle quelle.
 */
export function sansRechargez(refus: string): string {
  if (refus === APRES_COUP.reservationRefusee) return RESERVATION_REFUSEE_A_L_ECRAN;
  return refus.replace(/\s*:\s*rechargez la page\.?/, ".");
}
