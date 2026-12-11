import { PRIX_UNITAIRE_MAX, PRIX_UNITAIRE_MAX_TEXTE } from "@/estimates/numbers";
import { uniteDeLeurLigne, type Composition, type PosteDuPatron, type Saisie } from "./comparaison";
import type { LigneRecue } from "./lecture-devis";
import { aUneMarque, sansPersonne } from "./personnes";

// Les gestes du patron sur une comparaison (lot « devis reçus », « Devis à comparer ») : ce que le serveur croit, et ce qu'il
// refait. Module pur.
//
// Ne jamais croire ce qu'envoie l'écran : chaque poste nommé est relu par son identifiant dans ce que le serveur a lu lui-même.
//   - Un poste de sa BIBLIOTHÈQUE : la désignation, l'unité et le prix du serveur font foi (ce qu'envoie l'écran est ignoré).
//   - Un poste d'un de ses DEVIS (« devis:<id>:<rang> ») est repéré par sa place : s'il a modifié son devis, la même place
//     peut porter un autre poste. L'écran renvoie donc la désignation et le prix qu'il a montrés ; s'ils ne sont plus ceux du
//     devis, le geste est refusé (« votre devis a changé »). Le geste garde ces deux valeurs (à ajouter dans la base, voir
//     docs/devis-recus.md) pour que le brouillon refasse la même vérification.
// Un poste inconnu (effacé, d'une autre entreprise, inventé) refuse le geste.
//
// « Aussi dans mes prix posés » (décision du patron du 11.12.2026 : coché d'office, il peut décocher) : le prix qu'il tape entre
// dans sa bibliothèque par SON geste, l'action d'ajout qui existe (addPriceItem, qui refait checkPriceItem). Nous n'écrivons
// jamais nous-mêmes dans price_items. Il y faut SES mots (motsDuPatron), un prix plus grand que 0, et une unité : celle
// imprimée sur leur ligne, sinon celle qu'IL choisit (une unité supposée par le code n'est jamais reprise).

export type PostesConnus = ReadonlyMap<string, PosteDuPatron>;

/** Les gestes reçus de l'écran : les saisies, plus confirmer, déconfirmer, effacer (la saisie). */
export type Geste = Saisie | { sorte: "confirme" } | { sorte: "deconfirmer" } | { sorte: "effacer" };

const QUANTITE_MAX = 1_000_000;
/** Jusqu'à quatre mots, un texte égal à leur désignation est accepté (« Échafaudage », « Installation de chantier »). */
export const MOTS_COURTS_MAX = 4;

/** Les mots simplifiés d'un texte : sans accents, majuscules, ponctuation ; les mots de deux lettres ou moins ne comptent pas. */
function motsDe(t: string): string[] {
  return t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((m) => m.length > 2);
}

/** La ressemblance de deux textes : les mots communs sur tous les mots (0 à 1). */
export function ressemblanceDesMots(a: string, b: string): number {
  const x = new Set(motsDe(a));
  const y = new Set(motsDe(b));
  if (x.size === 0 || y.size === 0) return 0;
  let communs = 0;
  for (const m of x) if (y.has(m)) communs++;
  return communs / (x.size + y.size - communs);
}

/** Au-delà, ses mots sont ceux de l'autre entreprise. */
export const RESSEMBLANCE_MAX = 0.8;

/**
 * Ses mots pour un travail : non vides, 500 caractères au plus, sans personne ni coordonnées. Jusqu'à quatre mots, un texte
 * égal à leur désignation est accepté (un mot du métier n'appartient à personne) ; au-delà, un texte égal ou presque égal
 * (80 % de mots communs, ou l'un contenu dans l'autre) est refusé.
 */
export function motsDuPatron(texte: string, leurDesignation: string): { mots: string } | { refus: string } {
  const mots = texte.replace(/\s+/g, " ").trim();
  if (!mots) return { refus: "Écrivez vos mots pour ce travail : ils seront ceux de votre prix posé et de votre devis." };
  if (mots.length > 500) return { refus: "500 caractères au plus." };
  if (aUneMarque(sansPersonne(mots))) return { refus: "Pas de nom, de téléphone, d'e-mail ni d'adresse dans vos mots." };
  const nombre = mots.split(" ").filter(Boolean).length;
  if (nombre <= MOTS_COURTS_MAX) return { mots };
  const a = motsDe(mots).join(" ");
  const b = motsDe(leurDesignation).join(" ");
  const contenu = a.length > 0 && b.length > 0 && (a.includes(b) || b.includes(a)) && Math.min(a.length, b.length) / Math.max(a.length, b.length) >= 0.8;
  if (a === b || contenu || ressemblanceDesMots(mots, leurDesignation) >= RESSEMBLANCE_MAX) {
    return { refus: "Écrivez ce travail avec vos mots : le texte de l'autre entreprise ne peut pas être repris." };
  }
  return { mots };
}

/** Un prix tapé : un nombre fini, positif ou nul, sous la limite commune des prix. */
function prixValable(p: unknown): number | null {
  return typeof p === "number" && Number.isFinite(p) && p >= 0 && p <= PRIX_UNITAIRE_MAX ? p : null;
}

const DEVIS_CHANGE = "Votre devis a changé depuis : revoyez ce poste et choisissez-le à nouveau.";

/** Un poste nommé par l'écran, relu : de la bibliothèque, tel que le serveur le lit ; d'un devis, s'il est resté le même. */
function relirePoste(envoye: unknown, connus: PostesConnus): PosteDuPatron | { refus: string } {
  const e = (envoye && typeof envoye === "object" ? envoye : {}) as { id?: unknown; designation?: unknown; prix?: unknown };
  const p = typeof e.id === "string" ? connus.get(e.id) : undefined;
  if (!p) return { refus: "Ce poste n'est plus dans vos prix : choisissez-le à nouveau." };
  if (p.id.startsWith("devis:") && (e.designation !== p.designation || e.prix !== p.prix)) return { refus: DEVIS_CHANGE };
  return p;
}

/** Un poste gardé avec un geste, comparé à ce qu'est devenu son devis : le même, ou changé (le brouillon le signale). */
export function posteToujoursLeMeme(garde: PosteDuPatron, connus: PostesConnus): PosteDuPatron | null {
  const p = connus.get(garde.id);
  if (!p) return null;
  if (p.id.startsWith("devis:") && (p.designation !== garde.designation || p.prix !== garde.prix)) return null;
  return p;
}

function relireComposition(postes: unknown, connus: PostesConnus): Composition | { refus: string } {
  if (!Array.isArray(postes) || postes.length === 0 || postes.length > 200) return { refus: "Composition illisible : choisissez vos postes à nouveau." };
  const out: Composition = [];
  for (const x of postes as { poste?: unknown; quantite?: unknown }[]) {
    const p = relirePoste(x?.poste, connus);
    if ("refus" in p) return p;
    const q = x.quantite;
    if (typeof q !== "number" || !Number.isFinite(q) || q <= 0 || q > QUANTITE_MAX) return { refus: `Quantité invalide pour « ${p.designation.slice(0, 60)} ».` };
    out.push({ poste: p, quantite: q });
  }
  return out;
}

/**
 * Un geste reçu de l'écran → le geste que le serveur garde : chaque poste relu, le prix, les mots et l'unité contrôlés.
 * `ligne` : l'élément du devis reçu visé (relu en base, lui aussi).
 */
export function relireGeste(brut: unknown, ligne: Pick<LigneRecue, "designation" | "unite" | "cotes" | "quantite">, connus: PostesConnus): { geste: Geste } | { refus: string } {
  const s = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  switch (s.sorte) {
    case "aucun":
    case "confirme":
    case "deconfirmer":
    case "effacer":
      return { geste: { sorte: s.sorte } };
    case "prix": {
      const prix = prixValable(s.prix);
      if (prix === null) return { refus: `Prix invalide : un montant en CHF, ${PRIX_UNITAIRE_MAX_TEXTE} au plus.` };
      if (s.prixPoses !== undefined && typeof s.prixPoses !== "boolean") return { refus: "Réponse illisible pour « aussi dans mes prix posés »." };
      const prixPoses = s.prixPoses !== false;
      if (prixPoses && prix === 0) return { refus: "Un prix posé de 0 n'a pas de sens : donnez votre prix, ou décochez « aussi dans mes prix posés »." };
      const mots = motsDuPatron(typeof s.designation === "string" ? s.designation : "", ligne.designation);
      if ("refus" in mots) return mots;
      const unite = typeof s.unite === "string" && s.unite.trim() ? s.unite.trim().slice(0, 20) : null;
      if (unite && aUneMarque(sansPersonne(unite))) return { refus: "Unité illisible." };
      const geste: Saisie = { sorte: "prix", prix, designation: mots.mots, prixPoses, ...(unite ? { unite } : {}) };
      if (prixPoses) {
        const pose = prixPosePropose(geste, ligne);
        if ("refus" in pose) return pose;
      }
      return { geste };
    }
    case "poste": {
      const p = relirePoste(s.poste, connus);
      if ("refus" in p) return p;
      return { geste: { sorte: "poste", origine: p.id.startsWith("devis:") ? "devis" : "bibliotheque", poste: p } };
    }
    case "postes": {
      const c = relireComposition(s.postes, connus);
      if ("refus" in c) return c;
      return { geste: { sorte: "postes", origine: c.every((x) => x.poste.id.startsWith("devis:")) ? "devis" : "bibliotheque", postes: c } };
    }
    default:
      return { refus: "Geste inconnu." };
  }
}

/** L'ancien nom, pour les saisies seulement (confirmer et effacer passent par relireGeste). */
export function relireSaisie(brut: unknown, ligne: Pick<LigneRecue, "designation" | "unite" | "cotes" | "quantite">, connus: PostesConnus): { saisie: Saisie } | { refus: string } {
  const r = relireGeste(brut, ligne, connus);
  if ("refus" in r) return r;
  if (r.geste.sorte === "confirme" || r.geste.sorte === "deconfirmer" || r.geste.sorte === "effacer") return { refus: "Ce geste n'est pas une saisie." };
  return { saisie: r.geste };
}

/**
 * Le prix posé que créera son geste « aussi dans mes prix posés » : ses mots, l'unité IMPRIMÉE de leur ligne ou celle qu'il a
 * choisie (jamais une unité supposée), son prix (plus grand que 0) ; le CFC et les notes vides. L'action d'ajout
 * (addPriceItem) le refait passer par checkPriceItem avant d'écrire, avec sa session.
 */
export function prixPosePropose(
  saisie: Extract<Saisie, { sorte: "prix" }>,
  ligne: Pick<LigneRecue, "designation" | "unite" | "cotes" | "quantite">,
): { prixPose: { cfc: null; designation: string; unit: string; unit_price: number; notes: null } } | { refus: string } {
  if (!saisie.prixPoses) return { refus: "Pas demandé : le prix reste à cette comparaison." };
  if (!(saisie.prix > 0)) return { refus: "Un prix posé de 0 n'a pas de sens." };
  const mots = motsDuPatron(saisie.designation, ligne.designation);
  if ("refus" in mots) return mots;
  const lue = uniteDeLeurLigne(ligne);
  const unite = saisie.unite ?? (lue.supposee ? null : lue.unite);
  if (!unite) return { refus: "Choisissez l'unité de ce prix : elle n'est pas imprimée sur le devis reçu." };
  return { prixPose: { cfc: null, designation: mots.mots, unit: unite.slice(0, 20), unit_price: saisie.prix, notes: null } };
}
