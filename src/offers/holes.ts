import type { OfferContent } from "./draft";

// Trous « [à compléter] » des textes qui sortent de l'entreprise (module pur). La liste des trous se lit en SQL
// (draft_holes, content_holes) ; ce module relit ses lignes, remplit ou retire un trou dans le contenu d'un brouillon, et
// nomme le trou à l'écran. Même motif et mêmes champs que la base : un test les compare à la migration.

export type TrouChamp = "email_subject" | "email_body" | "cover_letter" | "approach" | "references_intro" | "documents_checklist" | "questions";
/** Le champ de la carte de l'entreprise que la base relie au trou (content_holes.champ_fiche). */
export type ChampFiche = "signataire" | "telephone" | "email" | "localite" | "signature" | "raison_sociale" | "adresse" | "npa_localite" | "fonction";
/** Où est le trou (content_holes.zone) : l'objet, le corps, ou la signature (après la formule de politesse). */
export type ZoneTrou = "objet" | "corps" | "signature";
export type Trou = {
  champ: TrouChamp;
  indice: number | null;
  rang: number;
  ordre: number;
  jeton: string;
  libelle: string | null;
  contexte: string;
  champ_fiche: ChampFiche | null;
  /** null (ou absente) : la base ne l'a pas dite. */
  zone?: ZoneTrou | null;
};

/**
 * Un crochet, découpé comme content_holes (migration 20261116190000, une seule passe) : « [ » suivi de 200 caractères au plus,
 * sans crochet ni saut de ligne, fermé ou non par « ] » ; le « ( » qui le suit (un lien « [texte](adresse) ») est lu avec lui.
 */
export const CROCHET_RE = /\[[^\[\]\n]{0,200}\]?(\(?)/g;

/** Un crochet d'un texte : le jeton (sans le « ( » d'un lien), sa position, ce qu'il contient, s'il est fermé, s'il est un lien. */
export type Crochet = { jeton: string; at: number; dedans: string; ferme: boolean; lien: boolean };

/** Tous les crochets d'un texte, dans l'ordre. */
export function crochetsDuTexte(texte: string | null | undefined): Crochet[] {
  return [...(texte ?? "").matchAll(new RegExp(CROCHET_RE.source, "g"))].map((m) => {
    const lien = m[1] === "(";
    const jeton = lien ? m[0].slice(0, -1) : m[0];
    const ferme = jeton.endsWith("]");
    return { jeton, at: m.index, dedans: ferme ? jeton.slice(1, -1) : jeton.slice(1), ferme, lien };
  });
}

/** « [Essai] » : la marque des essais (pas un passage pour la base ; rien ne part avec elle, src/offers/crochets.ts). */
export const estMarqueEssai = (c: Crochet) => c.ferme && /^[^\S\uFEFF]*essai[^\S\uFEFF]*$/i.test(c.dedans);

/**
 * Un de ces textes porte-t-il la marque « [Essai] » ? La seule recherche de la marque, pour tout ce qui part rattaché à un
 * essai : un devis et ce qui en part (envoi, relance, réponse à une question), une lettre et sa relance.
 */
export function porteLaMarqueEssai(...textes: unknown[]): boolean {
  return textes.some((t) => typeof t === "string" && crochetsDuTexte(t).some(estMarqueEssai));
}

/**
 * Ce qui ne compte pas comme passage à compléter, comme la base (20261116190000) : « [ » seul ou « [ ] » vide, et, fermés,
 * « […] » ou « [...] » (une coupure), « [sic] », un renvoi chiffré (« [1] », « [2, 3] », « [4–6] »), « [Essai] », un lien
 * « [texte](adresse) ». Tout le reste compte : « [à compléter : effectif engagé] », « [Téléphone] », « [e-mail à compléter] »,
 * « [à compléter » sans fin.
 */
const COUPURE = /^[^\S\uFEFF]*(…|\.\.\.)[^\S\uFEFF]*$/;
const SIC = /^[^\S\uFEFF]*sic[^\S\uFEFF]*!?[^\S\uFEFF]*$/i;
const RENVOI = /^[^\S\uFEFF]*[0-9]+([^\S\uFEFF]*[,;–-][^\S\uFEFF]*[0-9]+)*[^\S\uFEFF]*$/;
export function horsPassage(c: Crochet): boolean {
  // « \s » comme dans la base : sans U+FEFF (PostgreSQL ne le compte pas comme un blanc, JavaScript si).
  if (/^[^\S\uFEFF]*$/.test(c.dedans)) return true;
  if (!c.ferme) return false;
  return c.lien || COUPURE.test(c.dedans) || SIC.test(c.dedans) || RENVOI.test(c.dedans) || estMarqueEssai(c);
}

/** Les passages à compléter d'un texte (les jetons et leur rang sont ceux que la base rend : remplir et reporter suivent). */
export function passagesACompleter(texte: string | null | undefined): { jeton: string; at: number }[] {
  return crochetsDuTexte(texte)
    .filter((c) => !horsPassage(c))
    .map(({ jeton, at }) => ({ jeton, at }));
}

/** Le texte, chaque passage à compléter remplacé par « par » (« […] »). */
export function remplacerLesPassages(texte: string, par: string): string {
  let sortie = "";
  let depuis = 0;
  for (const p of passagesACompleter(texte)) {
    sortie += texte.slice(depuis, p.at) + par;
    depuis = p.at + p.jeton.length;
  }
  return sortie + texte.slice(depuis);
}

/** Textes qui sortent pour cette sorte (même liste que content_texts) : offre → cover_letter, approach, references_intro,
 *  documents_checklist, questions ; prise de contact → email_subject, email_body, cover_letter. */
export const CHAMPS_SORTANTS: Record<"offre" | "prise_de_contact", readonly TrouChamp[]> = {
  offre: ["cover_letter", "approach", "references_intro", "documents_checklist", "questions"],
  prise_de_contact: ["email_subject", "email_body", "cover_letter"],
};

/**
 * Tour 13, 7 : les passages à compléter d'une offre, comptés comme la base (content_texts puis content_holes, qui donnent
 * draft_holes et draft_readiness.holes_depart pour une offre) : la lettre d'accompagnement, la méthodologie, les références,
 * l'intitulé de chaque pièce à joindre (item, jamais sa note) et chaque question ; 200 au plus par texte. C'est le nombre de
 * l'ancien « Remplir les trous » : l'écran qui ne compte que la lettre (cover_letter) en dit moins.
 */
export function passagesDeLOffre(content: unknown): { total: number; parChamp: Partial<Record<TrouChamp, number>> } {
  const c = (content && typeof content === "object" ? content : {}) as Record<string, unknown>;
  const textes: [TrouChamp, unknown][] = [
    ["cover_letter", c.cover_letter],
    ["approach", c.approach],
    ["references_intro", c.references_intro],
    ...(Array.isArray(c.documents_checklist) ? c.documents_checklist.map((d): [TrouChamp, unknown] => ["documents_checklist", (d as { item?: unknown } | null)?.item]) : []),
    ...(Array.isArray(c.questions) ? c.questions.map((q): [TrouChamp, unknown] => ["questions", q]) : []),
  ];
  const parChamp: Partial<Record<TrouChamp, number>> = {};
  let total = 0;
  for (const [champ, texte] of textes) {
    if (typeof texte !== "string") continue;
    const n = Math.min(passagesACompleter(texte).length, 200);
    if (n === 0) continue;
    parChamp[champ] = (parChamp[champ] ?? 0) + n;
    total += n;
  }
  return { total, parChamp };
}

export const CHAMP_LABELS: Record<TrouChamp, string> = {
  email_subject: "objet",
  email_body: "texte de l'e-mail",
  cover_letter: "lettre",
  approach: "organisation et méthodologie",
  references_intro: "références",
  documents_checklist: "pièce à joindre",
  questions: "question",
};

const CHAMPS = Object.keys(CHAMP_LABELS) as TrouChamp[];
const CHAMPS_FICHE: readonly ChampFiche[] = ["signataire", "telephone", "email", "localite", "signature", "raison_sociale", "adresse", "npa_localite", "fonction"];
const ZONES: readonly ZoneTrou[] = ["objet", "corps", "signature"];

/** Les jetons d'un texte, dans l'ordre, avec leur position. */
const jetons = passagesACompleter;

function entierPositif(value: unknown, min: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min;
}

/** Ligne de draft_holes relue (types du générateur trop larges) ; null si un champ est inconnu. */
export function lireTrou(row: unknown): Trou | null {
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  const champ = CHAMPS.find((c) => c === r.champ);
  if (!champ) return null;
  const indice = r.indice ?? null;
  if (indice !== null && !entierPositif(indice, 0)) return null;
  if (!entierPositif(r.rang, 1) || !entierPositif(r.ordre, 1)) return null;
  if (typeof r.jeton !== "string" || r.jeton === "") return null;
  const champFiche = r.champ_fiche ?? null;
  if (champFiche !== null && !CHAMPS_FICHE.includes(champFiche as ChampFiche)) return null;
  const libelle = typeof r.libelle === "string" && r.libelle.trim() !== "" ? r.libelle : null;
  return {
    champ,
    indice,
    rang: r.rang,
    ordre: r.ordre,
    jeton: r.jeton,
    libelle,
    contexte: typeof r.contexte === "string" ? r.contexte : "",
    champ_fiche: champFiche as ChampFiche | null,
    zone: ZONES.find((z) => z === r.zone) ?? null,
  };
}

/** Texte désigné par (champ, indice) et la façon de le réécrire ; null si ce texte n'existe pas (ou plus). */
function texteDe(content: OfferContent, champ: TrouChamp, indice: number | null): { texte: string; ecrire: (t: string) => OfferContent } | null {
  if (champ === "documents_checklist") {
    const items = content.documents_checklist;
    if (indice === null || !Array.isArray(items) || indice >= items.length) return null;
    const item = items[indice];
    if (!item || typeof item.item !== "string") return null;
    return {
      texte: item.item,
      ecrire: (t) => ({ ...content, documents_checklist: items.map((d, i) => (i === indice ? { ...d, item: t } : d)) }),
    };
  }
  if (champ === "questions") {
    const questions = content.questions;
    if (indice === null || !Array.isArray(questions) || indice >= questions.length || typeof questions[indice] !== "string") return null;
    return { texte: questions[indice], ecrire: (t) => ({ ...content, questions: questions.map((q, i) => (i === indice ? t : q)) }) };
  }
  if (indice !== null || typeof content[champ] !== "string") return null;
  return { texte: content[champ], ecrire: (t) => ({ ...content, [champ]: t }) };
}

/** Le texte qui précède le trou (son rang-ième jeton) dans son texte ; null si le jeton n'y est plus. */
export function texteAvantLeTrou(content: OfferContent, trou: Pick<Trou, "champ" | "indice" | "rang" | "jeton">): string | null {
  const t = texteDe(content, trou.champ, trou.indice);
  if (!t) return null;
  const j = jetons(t.texte)[trou.rang - 1];
  if (!j || j.jeton !== trou.jeton) return null;
  return t.texte.slice(0, j.at);
}

/** Le texte qui suit le trou désigné (après son crochet), ou null s'il n'y est plus. */
export function texteApresLeTrou(content: OfferContent, trou: Pick<Trou, "champ" | "indice" | "rang" | "jeton">): string | null {
  const t = texteDe(content, trou.champ, trou.indice);
  if (!t) return null;
  const j = jetons(t.texte)[trou.rang - 1];
  if (!j || j.jeton !== trou.jeton) return null;
  return t.texte.slice(j.at + j.jeton.length);
}

/**
 * Remplace le rang-ième jeton du texte désigné (champ, indice ; pour documents_checklist, la clé item) par valeur.trim() ;
 * avec retirer (trou de signature seulement), retire le jeton et les blancs qui le précèdent. null si ce jeton n'y est plus
 * (texte changé entre-temps), si valeur est vide sans retirer, ou si valeur contient elle-même un jeton. Le reste du contenu
 * est rendu tel quel.
 */
export function remplirTrou(
  content: OfferContent,
  trou: Pick<Trou, "champ" | "indice" | "rang" | "jeton">,
  valeur: string,
  options?: { retirer?: boolean },
): OfferContent | null {
  const retirer = options?.retirer === true;
  const reponse = valeur.trim();
  if (jetons(reponse).length > 0) return null;
  if (!retirer && reponse === "") return null;
  const cible = texteDe(content, trou.champ, trou.indice);
  if (!cible) return null;
  const trouve = jetons(cible.texte)[trou.rang - 1];
  if (!trouve || trouve.jeton !== trou.jeton) return null;
  const apres = cible.texte.slice(trouve.at + trouve.jeton.length);
  const avant = cible.texte.slice(0, trouve.at);
  return cible.ecrire(retirer ? `${avant.replace(/\s+$/, "")}${apres}` : `${avant}${reponse}${apres}`);
}

const NOM_MAX = 60;

/** « effectif engagé » (libellé du trou, coupé à 60 caractères avec « … »), sinon le nom du champ. */
export function nomDuTrou(trou: Pick<Trou, "champ" | "libelle">): string {
  const libelle = trou.libelle?.trim();
  if (!libelle) return CHAMP_LABELS[trou.champ];
  return libelle.length > NOM_MAX ? `${libelle.slice(0, NOM_MAX - 1).trimEnd()}…` : libelle;
}

/** Valeur de la fiche qui préremplit un trou de fiche ; null pour un trou qui n'est pas de fiche, pour la signature (retirée,
 *  jamais remplie : l'e-mail et la lettre ajoutent déjà la signature de la fiche), ou si la fiche est vide. */
export function valeurDeFiche(
  trou: Pick<Trou, "champ_fiche">,
  company: { signatory_name: string | null; phone: string | null; email: string | null; base_locality: string | null },
): string | null {
  // Les champs de la carte reliés depuis le lot 4 (raison sociale, adresse, numéro postal, fonction) ne se préremplissent pas
  // ici : la carte les reporte dans la lettre (src/offers/carte-lettres.ts).
  const valeurs: Partial<Record<ChampFiche, string | null>> = {
    signataire: company.signatory_name,
    telephone: company.phone,
    email: company.email,
    localite: company.base_locality,
  };
  const valeur = valeurs[trou.champ_fiche ?? "signature"];
  return valeur?.trim() || null;
}
