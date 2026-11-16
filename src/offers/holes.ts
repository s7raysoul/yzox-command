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
 * Même motif que content_holes (migration 20261116160000, « tout crochet compte ») : un passage à compléter est tout crochet
 * qui reste dans un texte qui part, quelle que soit sa forme (« [à compléter : effectif engagé] », « [Téléphone] »,
 * « [e-mail à compléter] », « [Nom, fonction, téléphone – à compléter] », « [] ») ; sauf « [Essai] », « [sic] » et une
 * référence chiffrée (« [1] », « [2, 3] », « [4–6] »). Un crochet se ferme sur la même ligne (200 caractères au plus) ;
 * « [à compléter » sans fin compte encore. Le jeton et son rang sont ceux que la base rend : remplir et reporter suivent.
 */
export const PLACEHOLDER_RE = /\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?|\[(?!\s*(?:essai|sic|\d+(?:\s*[,;–-]\s*\d+)*)\s*\])[^\[\]\n]{0,200}\]/gi;

/** Textes qui sortent pour cette sorte (même liste que content_texts) : offre → cover_letter, approach, references_intro,
 *  documents_checklist, questions ; prise de contact → email_subject, email_body, cover_letter. */
export const CHAMPS_SORTANTS: Record<"offre" | "prise_de_contact", readonly TrouChamp[]> = {
  offre: ["cover_letter", "approach", "references_intro", "documents_checklist", "questions"],
  prise_de_contact: ["email_subject", "email_body", "cover_letter"],
};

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

/** Les jetons d'un texte, dans l'ordre, avec leur position (copie du motif : un motif global garde son lastIndex). */
function jetons(texte: string) {
  return [...texte.matchAll(new RegExp(PLACEHOLDER_RE.source, PLACEHOLDER_RE.flags))].map((m) => ({ jeton: m[0], at: m.index }));
}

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
