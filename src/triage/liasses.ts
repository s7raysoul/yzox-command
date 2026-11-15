import { joinFr } from "@/app/(app)/tri/labels";
import { addDays } from "@/documents/status";
import { formatCount } from "@/estimates/numbers";
import type { Database } from "@/lib/database.types";
import { shortDate } from "@/lib/format";
import { TRI_BATCH } from "./config";

// Liasses du Tri (module pur) : les chantiers du jour que la vue triage_classee range sous une règle. « Lot d'un autre
// métier » et « Sans personne à joindre » se visent d'un geste (decide_liasse) ; « Installateur déjà nommé » n'a pas de
// réponse proposée : ses chantiers restent dans la pile et se décident carte par carte. Textes, groupement et compteur du
// Tri sont calculés ici et nulle part ailleurs.

type TriageClasseeRow = Database["public"]["Views"]["triage_classee"]["Row"];

export type LiasseRegle = "autre_metier" | "installateur" | "sans_contact";

/** Règles dans l'ordre de la vue (première règle vérifiée). */
export const LIASSE_REGLES: readonly LiasseRegle[] = ["autre_metier", "installateur", "sans_contact"];

/** Règles qui ont une réponse proposée (un visa) : leurs chantiers sortent de la pile. installateur : null, ses chantiers restent dans la pile. */
export const LIASSE_REPONSE: Record<LiasseRegle, "ecarter" | "plus_tard" | null> = {
  autre_metier: "ecarter",
  installateur: null,
  sans_contact: "plus_tard",
};

export function aViser(regle: LiasseRegle): regle is "autre_metier" | "sans_contact" {
  return LIASSE_REPONSE[regle] !== null;
}

export type LiasseLigne = {
  projectId: string;
  regle: LiasseRegle;
  kind: "enquete" | "appel_offres";
  source: string;
  commune: string | null;
  canton: string;
  /** AAAA-MM-JJ. */
  windowEnd: string | null;
  /** Instant ISO. */
  offerDeadline: string | null;
  /** AAAA-MM-JJ. */
  inquiryEnd: string | null;
  architect: string | null;
  lotsCfc: string[];
  companyIds: string[];
  bestScore: number;
};

export type Liasse = { regle: LiasseRegle; n: number; lignes: LiasseLigne[] };

// Reste de l'avis neuchâtelois collé au champ de l'auteur (même motif que src/architects/normalize.ts).
const AVIS_SUFFIX = /\s*Demande de permis de construire.*$/i;

/**
 * Nom publié seul, sans l'adresse ni le reste de l'avis neuchâtelois : « Raphaël Serena Ferblanterie-Couverture, 2300 La
 * Chaux-de-Fonds Demande de… » → « Raphaël Serena Ferblanterie-Couverture ». Le premier segment, et non celui qui porte une
 * forme juridique (splitArchitect) : « Benoît Arnaud BA énergies, c/o Artemio Conseils Sàrl, … » garde l'installateur.
 */
export function nomPublie(architect: string | null | undefined): string | null {
  const nom = (architect ?? "")
    .replace(AVIS_SUFFIX, "")
    .split(/\s*[,;]\s+|\s+;\s*/)[0]
    ?.replace(/\s+/g, " ")
    .trim();
  return nom || null;
}

function isRegle(value: string | null): value is LiasseRegle {
  return value !== null && (LIASSE_REGLES as readonly string[]).includes(value);
}

/** Ligne de triage_classee vers une ligne de liasse ; null si liasse_regle est nul ou inconnu. */
export function ligneDe(row: TriageClasseeRow): LiasseLigne | null {
  if (!isRegle(row.liasse_regle)) return null;
  return {
    projectId: row.project_id,
    regle: row.liasse_regle,
    kind: row.kind === "appel_offres" ? "appel_offres" : "enquete",
    source: row.source,
    commune: row.commune,
    canton: row.canton,
    windowEnd: row.window_end,
    offerDeadline: row.offer_deadline,
    inquiryEnd: row.inquiry_end,
    // Le nom seul : il est lu sur chaque bouton de la ligne (« Voir Neuchâtel, NE, … »).
    architect: nomPublie(row.architect),
    lotsCfc: row.lots_cfc ?? [],
    companyIds: row.company_ids ?? [],
    bestScore: row.best_score ?? 0,
  };
}

/** Fenêtre la plus proche d'abord (sans fenêtre à la fin), puis commune (fr, sans commune à la fin). */
function compareLignes(a: LiasseLigne, b: LiasseLigne) {
  if (a.windowEnd !== b.windowEnd) {
    if (a.windowEnd === null) return 1;
    if (b.windowEnd === null) return -1;
    return a.windowEnd < b.windowEnd ? -1 : 1;
  }
  if (a.commune !== b.commune) {
    if (a.commune === null) return 1;
    if (b.commune === null) return -1;
    const byCommune = a.commune.localeCompare(b.commune, "fr");
    if (byCommune !== 0) return byCommune;
  }
  return a.projectId < b.projectId ? -1 : a.projectId > b.projectId ? 1 : 0;
}

/**
 * Liasses non vides : celles à viser d'abord (la plus grosse d'abord), puis « installateur » ; lignes par fenêtre la plus
 * proche, puis commune (fr). exclure : identifiants mis en tête de la pile par ?carte= (retirés d'un visa), absents des liasses.
 */
export function grouperLiasses(rows: TriageClasseeRow[], exclure?: ReadonlySet<string>): Liasse[] {
  const parRegle = new Map<LiasseRegle, LiasseLigne[]>();
  const vus = new Set<string>();
  for (const row of rows) {
    const ligne = ligneDe(row);
    if (!ligne || exclure?.has(ligne.projectId) || vus.has(ligne.projectId)) continue;
    vus.add(ligne.projectId);
    parRegle.set(ligne.regle, [...(parRegle.get(ligne.regle) ?? []), ligne]);
  }
  const rang = (regle: LiasseRegle) => LIASSE_REGLES.indexOf(regle);
  return [...parRegle]
    .map(([regle, lignes]) => ({ regle, n: lignes.length, lignes: lignes.sort(compareLignes) }))
    .sort((a, b) => Number(aViser(b.regle)) - Number(aViser(a.regle)) || b.n - a.n || rang(a.regle) - rang(b.regle));
}

/**
 * Entreprises d'une ligne de liasse ouverte, dans l'ordre des sceaux : l'entreprise choisie d'abord (Tri filtré), sinon
 * l'ordre de la vue (score décroissant) ; les max premières en sceaux, les suivantes dites « +n », comme les lignes de
 * Projets. Sans elle en tête, une ligne de 4 entreprises ou plus pouvait cacher le sceau de celle pour qui l'on trie.
 */
export function sceauxLigne(companyIds: readonly string[], entreprise: string | null, max = 3): { montrees: string[]; autres: string[] } {
  const ordre = entreprise && companyIds.includes(entreprise) ? [entreprise, ...companyIds.filter((id) => id !== entreprise)] : [...companyIds];
  return { montrees: ordre.slice(0, max), autres: ordre.slice(max) };
}

/** « 1 chantier », « 76 chantiers ». */
function chantiers(n: number) {
  return `${formatCount(n)} chantier${n > 1 ? "s" : ""}`;
}

/** « 1 déjà décidé ou sorti de la liasse », « 2 déjà décidés ou sortis de la liasse ». */
function ignoresTexte(k: number) {
  const s = k > 1 ? "s" : "";
  return `${formatCount(k)} déjà décidé${s} ou sorti${s} de la liasse`;
}

/**
 * Textes d'une liasse (§ 9.3). n : chantiers de la liasse (titre et aide de la feuille, sans verbe : les retirés restent
 * listés, seul le bouton dit ce qui sera visé) ; bouton : n chantiers gardés dans le visa. Au singulier, l'aide n'invite pas
 * à retirer : retirer le seul chantier ne laisse rien à viser, et rien ne le met en tête de la pile.
 * Espace insécable avant « : » (§ 1.4) : un titre de feuille qui passe à la ligne ne commence jamais par deux-points.
 */
export function texteLiasse(
  regle: LiasseRegle,
  n: number,
): { titre: string; regle: string; reponse: string; titreFeuille: string; aide: string; bouton: string | null; annulable: string | null } {
  const retirer = "Retirez ceux que vous voulez voir.";
  switch (regle) {
    case "autre_metier":
      return {
        titre: "Lot d'un autre métier",
        regle: "Appels d'offres dont les lots CFC officiels ne sont pas les vôtres.",
        reponse: "Écarter\u00a0: pas notre métier.",
        titreFeuille: `Lot d'un autre métier\u00a0: ${chantiers(n)}`,
        aide: n === 1 ? "Son lot CFC officiel n'est pas le vôtre." : `Leurs lots CFC officiels ne sont pas les vôtres. ${retirer}`,
        bouton: n === 0 ? "Aucun chantier à viser" : n === 1 ? "Écarter le chantier" : `Écarter les ${formatCount(n)}`,
        annulable: "Annulable dans Projets, « Écartés ».",
      };
    case "sans_contact":
      return {
        titre: "Sans personne à joindre",
        regle: "Enquêtes sans auteur, adresse, e-mail ni téléphone publiés.",
        reponse: "Plus tard\u00a0: au permis délivré, et au plus tard 60 jours après la fin d'enquête.",
        titreFeuille: `Sans personne à joindre\u00a0: ${chantiers(n)}`,
        aide:
          n === 1
            ? "Ce chantier reviendra au permis délivré (Vaud), et au plus tard 60 jours après la fin d'enquête."
            : `Ces chantiers reviendront au permis délivré (Vaud), et au plus tard 60 jours après la fin d'enquête. ${retirer}`,
        bouton: n === 0 ? "Aucun chantier à viser" : n === 1 ? "Plus tard pour ce chantier" : `Plus tard pour les ${formatCount(n)}`,
        annulable: "Annulable dans Projets, « Plus tard ».",
      };
    case "installateur":
      return {
        titre: "Installateur déjà nommé",
        regle: "L'auteur publié est une entreprise du bâtiment ou de l'énergie.",
        reponse: "Pas de réponse proposée\u00a0: ces chantiers sont dans la pile, à vérifier un par un.",
        titreFeuille: `Installateur déjà nommé\u00a0: ${chantiers(n)}`,
        aide: "L'auteur publié est peut-être l'installateur. Ouvrez chaque chantier pour décider.",
        bouton: null,
        annulable: null,
      };
  }
}

/**
 * Ligne des liasses du Tri (« 2 liasses à viser (76 chantiers) et 20 cartes ») : les nombres de la pastille (triageAViser),
 * L + C = total. Un chantier retiré d'un visa et mis en tête de la pile par ?carte= garde sa règle en base et compte dans sa
 * liasse tant qu'il n'est pas décidé : il est dit à part. Sans liasse à viser : les installateurs ; null s'il n'y a rien.
 * enLiasse : triage_en_liasse ; nViser : chantiers des liasses à viser affichées (sans les retirés) ; installateurs :
 * chantiers de la liasse « Installateur déjà nommé ».
 */
export function ligneLiasses(
  compte: { liasses: number; cartes: number },
  enLiasse: number,
  nViser: number,
  installateurs: number,
): string | null {
  if (compte.liasses > 0) {
    const retires = Math.max(0, enLiasse - nViser);
    const dont = retires > 0 ? `, dont ${formatCount(retires)} retiré${retires > 1 ? "s" : ""} en tête de la pile` : "";
    const cartes = compte.cartes > 0 ? ` et ${formatCount(compte.cartes)} carte${compte.cartes > 1 ? "s" : ""}` : "";
    return `${formatCount(compte.liasses)} liasse${compte.liasses > 1 ? "s" : ""} à viser (${chantiers(Math.max(enLiasse, nViser))}${dont})${cartes}`;
  }
  return installateurs > 0 ? `${chantiers(installateurs)} à vérifier\u00a0: installateur déjà nommé` : null;
}

/** Confirmation d'un visa, une ligne ; ignores : chantiers décidés ou sortis de la liasse entre-temps. */
export function messageVisa(regle: "autre_metier" | "sans_contact", n: number, ignores: number): string {
  if (n <= 0) return ignores > 0 ? `Rien n'a été visé\u00a0: ${ignoresTexte(ignores)}.` : "Rien n'a été visé.";
  const s = n > 1 ? "s" : "";
  const fait = regle === "autre_metier" ? `${chantiers(n)} écarté${s}.` : `${chantiers(n)} mis à plus tard.`;
  return ignores > 0 ? `${fait} ${ignoresTexte(ignores)}.` : fait;
}

/** « Liasse annulée : 2 chantiers reviennent dans Nouveau. » ; deja : chantiers du visa déjà retriés ou annulés un par un. */
export function messageAnnulation(n: number, deja: number): string {
  const retour =
    n <= 0 ? "aucun chantier ne revient dans Nouveau." : n === 1 ? "1 chantier revient dans Nouveau." : `${formatCount(n)} chantiers reviennent dans Nouveau.`;
  if (deja <= 0) return `Liasse annulée\u00a0: ${retour}`;
  const s = deja > 1 ? "s" : "";
  return `Liasse annulée\u00a0: ${retour} ${formatCount(deja)} déjà retrié${s} ou annulé${s}, inchangé${s}.`;
}

/**
 * Compteur du Tri (pastille, badge de l'onglet, alerte, accueil) : liasses à viser non vides, plus les cartes restantes du
 * lot de 20. Un visa compte pour une décision, une carte pour une ; les installateurs sont dans la pile.
 */
export function triageAViser(
  c: { triage_due: number; triage_en_liasse: number; triage_liasses: number; triage_decided_cards_today: number },
  batch: number = TRI_BATCH,
): { liasses: number; pile: number; target: number; done: number; cartes: number; total: number } {
  const pile = Math.max(0, c.triage_due - c.triage_en_liasse);
  const target = Math.min(batch, c.triage_decided_cards_today + pile);
  const done = Math.min(c.triage_decided_cards_today, target);
  const cartes = target - done;
  return { liasses: c.triage_liasses, pile, target, done, cartes, total: c.triage_liasses + cartes };
}

// Tri filtré sur une entreprise : une décision vaut pour le chantier, donc pour toutes ses entreprises (project_triage, une
// ligne par projet). Ces textes le disent avant le geste et dans son message de retour. Espace insécable avant « : ».

/** Sujet et fin de phrase des avis : « FS Chauffage ne verra plus … son Tri », « FS Chauffage et Uniform ne verront plus … leur Tri ». */
function quiNeVerrontPlus(autres: readonly string[]) {
  const seule = autres.length === 1;
  return `${joinFr([...autres])} ${seule ? "ne verra" : "ne verront"} plus ce chantier dans ${seule ? "son" : "leur"} Tri`;
}

/**
 * Avis de la feuille de motif d'une carte partagée : « La décision vaut pour toutes : FS Chauffage et FS Plâtrerie ne verront
 * plus ce chantier dans leur Tri, et leurs éventuels brouillons dessus seront mis de côté. » ; autres : noms courts des autres
 * entreprises concernées ; [] : null (la carte n'est qu'à l'entreprise choisie).
 */
export function avisEcarter(autres: readonly string[]): string | null {
  if (autres.length === 0) return null;
  const leurs = autres.length === 1 ? "ses" : "leurs";
  return `La décision vaut pour toutes : ${quiNeVerrontPlus(autres)}, et ${leurs} éventuels brouillons dessus seront mis de côté.`;
}

/**
 * Avis de la feuille « Plus tard » d'une carte partagée : « La décision vaut pour toutes : FS Chauffage et FS Plâtrerie ne
 * verront plus ce chantier dans leur Tri avant la date choisie. » ; « avant » et non « jusqu'à » : une date après la fin de
 * la fenêtre ne le fait revenir dans le Tri de personne (apresFenetre). [] : null.
 */
export function avisPlusTard(autres: readonly string[]): string | null {
  if (autres.length === 0) return null;
  return `La décision vaut pour toutes\u00a0: ${quiNeVerrontPlus(autres)} avant la date choisie.`;
}

/** Fin de la fenêtre d'une carte (AAAA-MM-JJ) : fin d'enquête, ou jour du délai d'offre d'un appel d'offres. */
export type FinFenetre = { date: string; sorte: "enquete" | "offre" };

/**
 * Sous-ligne d'une date de « Plus tard » qui tombe après la fenêtre encore ouverte d'une carte : « Après la fin d'enquête du
 * 9 nov. : il ne reviendra dans aucun Tri, le vôtre compris. » (« Après le délai d'offre du … » pour un appel d'offres).
 * triage_candidates ne rend un « Plus tard » échu que fenêtre ouverte, permis délivré (report au permis) ou visa « sans
 * personne à joindre » : une date choisie après la fenêtre le sort du Tri de toutes ses entreprises. Date au plus tard le
 * dernier jour de la fenêtre : null ; fenêtre déjà close (permis délivré, retour d'une liasse) : null, comme en v3.4, plutôt
 * que la même phrase sous chaque date.
 */
export function apresFenetre(day: string, fin: FinFenetre | null, today: string): string | null {
  if (!fin || fin.date < today || day <= fin.date) return null;
  const quoi = fin.sorte === "offre" ? "le délai d'offre" : "la fin d'enquête";
  return `Après ${quoi} du ${shortDate(fin.date, today)}\u00a0: il ne reviendra dans aucun Tri, le vôtre compris.`;
}

/** Phrase d'une liasse ouverte à viser, Tri filtré : le visa ne porte que les chantiers de l'entreprise, mais pour toutes. */
export function phraseVisaPartage(): string {
  return "La décision vaut pour toutes les entreprises de ces chantiers.";
}

/**
 * Message de retour d'une décision partagée, une ligne coupée à côté d'« Annuler » : le motif ou la date d'abord, le nombre
 * à la fin, pour que la coupure ne tombe jamais sur ce qui a été décidé. « Écarté : pas notre métier. » devient « Écarté :
 * pas notre métier, pour 5 entreprises. », « Plus tard : le 13 novembre. » devient « Plus tard : le 13 novembre, pour 5
 * entreprises. », « Écarté. » devient « Écarté pour 5 entreprises. » ; « Gardé » n'a pas de motif à couper : « Gardé pour 5
 * entreprises : préparation du message. ». L'espace avant « : » est gardé tel quel. n < 2, ou un autre texte (avis de
 * décision concurrente, erreur) : inchangé.
 */
export function pourEntreprises(texte: string, n: number): string {
  if (n < 2) return texte;
  const pour = `pour ${formatCount(n)} entreprises`;
  if (/^(Écarté|Plus tard)\s*:.*\.$/.test(texte)) return `${texte.slice(0, -1)}, ${pour}.`;
  return texte.replace(/^(Écarté|Plus tard|Gardé)(?=\s*[:.])/, `$1 ${pour}`);
}

/** État vide et fin de lot du Tri filtré : « Ailleurs : 401 chantiers du jour pour d'autres entreprises. » ; 0 : null. */
export function ailleursChantiers(n: number): string | null {
  if (n <= 0) return null;
  return `Ailleurs : ${chantiers(n)} du jour pour d'autres entreprises.`;
}

/** Report « sans personne à joindre » : fin d'enquête (sinon aujourd'hui) + 60 jours, AAAA-MM-JJ (comme decide_liasse). */
export function dateRepli(inquiryEnd: string | null, today: string): string {
  return addDays(inquiryEnd ?? today, 60);
}

/**
 * Pastille de la décision d'un chantier (registre de Projets, fiche du lieu), la même partout (lexique) : « Gardé le 2 nov. »,
 * « Écarté : pas notre métier », « Plus tard : le 9 déc. » ; un visa « sans personne à joindre » (au permis, avec sa date
 * de repli) dit les deux : « Plus tard : au permis, au plus tard le 1er janv. ». motif : libellé du motif en minuscule
 * (feuille du Tri), passé par l'appelant pour garder ce module pur ; null : « autre motif ». Espace insécable avant « : ».
 */
export function decisionPastille(
  d: { decision: string; snoozeUntil: string | null; snoozePermit: boolean; decidedAt: string | null },
  today: string,
  motif: string | null,
): string {
  if (d.decision === "ecarter") return `Écarté : ${motif ?? "autre motif"}`;
  if (d.decision === "garder") return d.decidedAt ? `Gardé le ${shortDate(d.decidedAt, today)}` : "Gardé";
  if (d.snoozePermit && d.snoozeUntil) return `Plus tard : au permis, au plus tard le ${shortDate(d.snoozeUntil, today)}`;
  if (d.snoozePermit) return "Plus tard : au permis délivré";
  return d.snoozeUntil ? `Plus tard : le ${shortDate(d.snoozeUntil, today)}` : "Plus tard";
}
