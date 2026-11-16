// Les refus des fonctions du Tri (tri_decider, tri_annuler_geste, tri_mettre_de_cote ; migration 20261115150000), dits en une
// phrase simple pour le patron (module pur, le seul endroit qui traduit ces codes). Le texte technique de la base n'est jamais
// montré tel quel : seuls quelques refus connus ont une phrase à eux, les autres prennent celle de leur code.

/** Ce que l'écran faisait quand la base a refusé : la phrase d'un code dépend parfois du geste. */
export type GesteTri = "decider" | "annuler" | "mettre_de_cote";

export const DEUX_GESTES = "Un autre geste vient de passer sur ce chantier : rechargez.";
export const RESERVE = "Ce geste est réservé à l'équipe : reconnectez-vous, puis réessayez.";
export const RIEN_A_ANNULER = "Rien à annuler : ce geste est déjà défait ou remplacé.";
export const INTROUVABLE = "Ce chantier ou cette entreprise n'existe plus : rechargez la page.";
export const ETAT = "Ce chantier ne le permet pas dans son état actuel : rechargez la page.";
export const IMPOSSIBLE = "Ce geste n'est pas possible : rechargez la page.";
export const ECHEC = "Enregistrement impossible : réessayez.";
export const DECIDE_ENTRE_TEMPS = "Cette entreprise a décidé entre-temps : rechargez.";
export const LISTE_CHANGEE = "La liste a changé : relisez le nombre avant d'écarter.";
export const COPIES = "D'autres entreprises ont encore leur décision sur ce chantier : remettez-le à trier entreprise par entreprise.";
export const OFFRE_DEPOSEE = "L'offre de cette entreprise est déposée : retirez d'abord le dépôt.";
export const OFFRE_DU_CHANTIER_DEPOSEE = "Une offre de ce chantier est déposée : retirez d'abord le dépôt.";
export const GARDER_DU_DEPOT = "Cette décision « Garder » vient du dépôt de l'offre : retirez d'abord le dépôt, puis remettez le chantier à trier.";
export const DEPOT_PAR_SES_GESTES = "Le dépôt d'une offre ne se change que par « Offre déposée » ou « Retirer le dépôt ».";
export const RESTE = "Une lettre est déjà partie (ou en cours d'envoi), ou un message commun ou un devis existe : la décision reste.";

/** Refus connus (texte de la base → phrase pour le patron). La base les écrit avec ces mots-là (raise exception). */
const CONNUS: { debut: string; phrase: string }[] = [
  { debut: "écarter demande un motif", phrase: "Choisissez une raison pour l'écarter." },
  { debut: "précision trop longue", phrase: "La précision est trop longue (500 caractères au maximum)." },
  { debut: "motif et précision ne vont qu'avec écarter", phrase: IMPOSSIBLE },
  { debut: "plus tard : une date ou le permis", phrase: "Choisissez une date ou le permis délivré, pas les deux." },
  { debut: "le report au permis délivré n'existe que pour Vaud", phrase: "Le report au permis délivré n'existe que pour Vaud." },
  { debut: "plus tard : une date de demain à 180 jours", phrase: "Choisissez une date entre demain et dans 180 jours." },
  { debut: "une date de report ne va qu'avec plus tard", phrase: IMPOSSIBLE },
  { debut: "de 1 à 20 entreprises", phrase: "Choisissez au moins une entreprise." },
  { debut: "entreprise désactivée", phrase: "Une de ces entreprises est désactivée : rien à décider pour elle. Rechargez la page." },
  { debut: "décision de l'ancien Tri", phrase: "Cette décision a été prise dans l'ancien Tri : annulez-la depuis la fiche du chantier." },
  { debut: "rien à annuler", phrase: RIEN_A_ANNULER },
  { debut: "de 1 à 300 chantiers", phrase: "De 1 à 300 chantiers à la fois." },
  { debut: "groupe sans réponse proposée", phrase: "Ce groupe ne se met pas de côté en bloc." },
  { debut: "chantier introuvable", phrase: "Ce chantier n'existe plus : rechargez la page." },
  { debut: "entreprise introuvable", phrase: "Cette entreprise n'existe plus : rechargez la page." },
  { debut: "visa introuvable", phrase: RIEN_A_ANNULER },
  // tri_retirer_decision (« Annuler pour ce chantier », « Remettre à trier »).
  { debut: "Ce chantier a déjà une lettre envoyée, un message commun ou un devis", phrase: RESTE },
  { debut: "rien à retirer", phrase: "Rien à remettre à trier : ce chantier n'a plus de décision." },
  // Le garde-fou de l'ancien chemin (migration 20261115260000) : effacer un résumé quand des décisions par entreprise ou des
  // copies de retrait existent (la base parle encore de « décisions prises pour une seule entreprise »).
  { debut: "Ce chantier a des décisions prises pour une seule entreprise", phrase: COPIES },
  // Une offre déposée (migration 20261116190000) : « Remettre à trier », « Annuler » d'un « Garder » plus ancien que le dépôt,
  // et la suppression d'une offre déposée sont refusés (55000).
  { debut: "L'offre de cette entreprise est déposée", phrase: OFFRE_DEPOSEE },
  { debut: "Une offre de ce chantier est déposée", phrase: OFFRE_DU_CHANTIER_DEPOSEE },
  { debut: "Cette décision « Garder » vient du dépôt de l'offre", phrase: GARDER_DU_DEPOT },
];

/** Codes de deux écritures qui se croisent : interblocage, sérialisation, verrou pris. */
const CROISEMENTS = new Set(["40P01", "40001", "55P03"]);

/**
 * La phrase d'un refus de la base (erreur de supabase-js : code PostgreSQL et texte), ou d'une erreur sans code (réseau) :
 * 42501 réservé à l'équipe, 22023 paramètre refusé, P0002 introuvable, 55000 état qui ne le permet pas, 40P01 deux gestes en
 * même temps. Jamais le texte brut de la base.
 */
export function phraseErreurTri(erreur: { code?: string | null; message?: string | null } | null | undefined, geste: GesteTri = "decider"): string {
  const code = erreur?.code ?? null;
  const texte = (erreur?.message ?? "").trim();
  if (code && CROISEMENTS.has(code)) return DEUX_GESTES;
  // Une écriture directe des colonnes du dépôt (depose_*) : refusée par la base, le dépôt a ses deux gestes.
  if (code === "42501") return texte.startsWith("Le dépôt d'une offre ne s'écrit que par") ? DEPOT_PAR_SES_GESTES : RESERVE;
  // tri_ecarter_sous_note (migration 20261115260000) : la liste a changé entre le compte et le geste (remplace 40001).
  if (code === "YZ001") return LISTE_CHANGEE;
  // tri_decider avec p_attendu (migration 20261115280000) : la décision lue par l'écran a changé, rien n'est écrit.
  if (code === "YZ002") return DECIDE_ENTRE_TEMPS;
  const connu = CONNUS.find((c) => texte.startsWith(c.debut));
  if (connu && (code === "22023" || code === "P0002" || code === "55000")) return connu.phrase;
  if (code === "P0002") return geste === "annuler" ? RIEN_A_ANNULER : INTROUVABLE;
  if (code === "55000") return ETAT;
  if (code === "22023") return IMPOSSIBLE;
  return ECHEC;
}
