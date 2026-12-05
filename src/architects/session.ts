// Les rapports de coordonnées rendus par la session de travail (décision du patron, 4.12.2026) : les recherches en masse ne
// passent plus par la clé payante ; elles sont faites depuis la session de travail (son abonnement), par des agents qui
// rendent pour chaque fiche EXACTEMENT le rapport de l'outil report_contact de la recherche payante (src/architects/coordonnees.ts).
//
// Ce module applique à ces rapports les MÊMES vérifications que la recherche payante (preparerLaFiche, verifierLeRapport,
// ecrireSurLaFiche : le même code, pas une copie), écrit ce qui passe sur la fiche et laisse la même trace au registre :
//   - rien du rapport n'est cru : il est d'abord validé strictement (forme exacte, types, longueurs, valeurs permises ; mal
//     formé : refusé pour cette fiche, rien n'est écrit), puis chaque coordonnée est relue sur sa page ;
//   - aucun appel au service d'IA, aucune clé exigée : ce module n'importe ni n'appelle demanderAuService ;
//   - la réservation passe par coordonnees_reserver_session (20261212100000) : coût 0, hors plafond, mais « ne plus
//     contacter » et « déjà en cours » refusés ; le solde se fait à 0 $, sans jeton (la base refuse tout autre montant pour
//     une ligne « session ») ;
//   - à blanc : toutes les vérifications, lecture des pages comprise, sans réserver ni rien écrire.
// Seul le script scripts/coordonnees-session.ts l'utilise (src/architects/session.test.ts le vérifie) : l'application en
// ligne ne peut pas faire passer une recherche payante pour une recherche « session ».

import { code } from "./motifs";
import {
  attendreParDefaut,
  consommationVide,
  ecrireSurLaFiche,
  preparerLaFiche,
  completerLesLettres,
  enregistrerPropositions,
  resultatDe,
  solder,
  verifierLeRapport,
  type Admin,
  type Dependances,
  type Ecrit,
  type Rapport,
  type Refusee,
  type Solde,
  type Verification,
} from "./coordonnees";

/** Le modèle inscrit au registre pour une recherche « session » (posé par la base). */
export const MODELE_SESSION = "session de travail";

const CLES_RAPPORT = [
  "email",
  "email_source_url",
  "email_source_type",
  "email_confidence",
  "telephone",
  "telephone_source_url",
  "telephone_source_type",
  "telephone_confidence",
  "website",
  "coordonnees_privees",
  "note",
] as const;
const TYPES = ["site_du_bureau", "annuaire_professionnel", "autre"];
const CONFIANCES = ["haute", "moyenne", "faible"];
// Les caractères de contrôle (la note peut garder les retours à la ligne et les tabulations).
const CONTROLE = /[\u0000-\u001f\u007f]/;
const CONTROLE_NOTE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

/** Une chaîne ou null, d'au plus max caractères, sans caractère de contrôle ; sinon le défaut. */
function texteOuNull(v: unknown, nom: string, max: number): string | null {
  if (v === null) return null;
  if (typeof v !== "string") throw new Error(`${nom} : une chaîne ou null`);
  if (v.length > max) throw new Error(`${nom} : ${max} caractères au plus`);
  if (CONTROLE.test(v)) throw new Error(`${nom} : caractère de contrôle`);
  return v;
}

function parmi<T extends string>(v: unknown, nom: string, permis: readonly string[], nullPermis: boolean): T | null {
  if (v === null && nullPermis) return null;
  if (typeof v !== "string" || !permis.includes(v)) throw new Error(`${nom} : ${permis.join(", ")}${nullPermis ? " ou null" : ""}`);
  return v as T;
}

/**
 * Le rapport d'une fiche, validé strictement : exactement les onze champs de report_contact, avec leurs types, des longueurs
 * bornées (celles de la base : e-mail 254, page 500, téléphone 40, site 300 ; note 2000) et les valeurs permises. Rend le
 * rapport, ou le défaut (en mots simples, sans recopier la valeur).
 */
export function validerRapport(x: unknown): { rapport: Rapport } | { erreur: string } {
  try {
    if (typeof x !== "object" || x === null || Array.isArray(x)) throw new Error("le rapport n'est pas un objet");
    const o = x as Record<string, unknown>;
    const cles = Object.keys(o);
    const manquantes = CLES_RAPPORT.filter((c) => !Object.hasOwn(o, c));
    const enTrop = cles.filter((c) => !(CLES_RAPPORT as readonly string[]).includes(c));
    if (manquantes.length) throw new Error(`champs manquants : ${manquantes.join(", ")}`);
    if (enTrop.length) throw new Error(`champs inconnus : ${enTrop.slice(0, 5).map((c) => c.slice(0, 40)).join(", ")}`);
    if (typeof o.coordonnees_privees !== "boolean") throw new Error("coordonnees_privees : vrai ou faux");
    if (typeof o.note !== "string") throw new Error("note : une chaîne");
    if (o.note.length > 2000) throw new Error("note : 2000 caractères au plus");
    if (CONTROLE_NOTE.test(o.note)) throw new Error("note : caractère de contrôle");
    const rapport: Rapport = {
      email: texteOuNull(o.email, "email", 254),
      email_source_url: texteOuNull(o.email_source_url, "email_source_url", 500),
      email_source_type: parmi(o.email_source_type, "email_source_type", TYPES, true),
      email_confidence: parmi(o.email_confidence, "email_confidence", CONFIANCES, false)!,
      telephone: texteOuNull(o.telephone, "telephone", 40),
      telephone_source_url: texteOuNull(o.telephone_source_url, "telephone_source_url", 500),
      telephone_source_type: parmi(o.telephone_source_type, "telephone_source_type", TYPES, true),
      telephone_confidence: parmi(o.telephone_confidence, "telephone_confidence", CONFIANCES, false)!,
      website: texteOuNull(o.website, "website", 300),
      coordonnees_privees: o.coordonnees_privees,
      note: o.note,
    };
    return { rapport };
  } catch (e) {
    return { erreur: (e as Error).message };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Une ligne d'un fichier .jsonl de la session, validée strictement. */
export type LigneSession = { ficheId: string; rapport: Rapport; recherchesWeb: number; pagesOuvertes: number };

const entierEntre = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/**
 * Une ligne : { fiche_id, rapport } et, facultatifs, recherches_web et pages_ouvertes ; rien d'autre. Illisible ou mal formée : le défaut
 * (et l'identifiant de la fiche s'il est lisible, pour le dire dans le tableau).
 */
export function lireLigne(texte: string): { ligne: LigneSession } | { erreur: string; ficheId?: string } {
  let x: unknown;
  try {
    x = JSON.parse(texte);
  } catch {
    return { erreur: "ligne illisible (pas du JSON)" };
  }
  if (typeof x !== "object" || x === null || Array.isArray(x)) return { erreur: "la ligne n'est pas un objet" };
  const o = x as Record<string, unknown>;
  const ficheId = typeof o.fiche_id === "string" && UUID.test(o.fiche_id) ? o.fiche_id.toLowerCase() : undefined;
  const avec = (erreur: string) => (ficheId ? { erreur, ficheId } : { erreur });
  const enTrop = Object.keys(o).filter((c) => !["fiche_id", "rapport", "recherches_web", "pages_ouvertes"].includes(c));
  if (enTrop.length) return avec(`champs inconnus dans la ligne : ${enTrop.slice(0, 5).map((c) => c.slice(0, 40)).join(", ")}`);
  if (!ficheId) return { erreur: "fiche_id : un identifiant (uuid)" };
  // recherches_web et pages_ouvertes : facultatifs (le fichier rassemblé TOUT.jsonl ne les a pas ; 0 alors), validés s'ils sont là.
  if (Object.hasOwn(o, "recherches_web") && !entierEntre(o.recherches_web, 0, 100)) return avec("recherches_web : un entier de 0 à 100");
  if (Object.hasOwn(o, "pages_ouvertes") && !entierEntre(o.pages_ouvertes, 0, 1000)) return avec("pages_ouvertes : un entier de 0 à 1000");
  if (!Object.hasOwn(o, "rapport")) return avec("rapport manquant");
  const r = validerRapport(o.rapport);
  if ("erreur" in r) return avec(`rapport : ${r.erreur}`);
  return { ligne: { ficheId, rapport: r.rapport, recherchesWeb: (o.recherches_web as number | undefined) ?? 0, pagesOuvertes: (o.pages_ouvertes as number | undefined) ?? 0 } };
}

/** Le verdict sur une coordonnée : gardée (écrite, ou qui le serait à blanc), refusée avec son motif, ou pas demandée. */
export type Verdict =
  | { etat: "gardee"; valeur: string; confiance: string; type: string }
  | { etat: "refusee"; motif: string; propose: boolean }
  | { etat: "deja_connue" };

export type ResultatSession = {
  ficheId: string;
  /** Rien n'a été vérifié : la raison (fiche marquée, collectivité, déjà cherchée, rien ne manque, introuvable, refus de la base). */
  skipped?: string;
  refus?: "ne_plus_contacter" | "deja_en_cours";
  email?: Verdict;
  telephone?: Verdict;
  /** Le site proposé : vérifié (écrit, ou qui le serait), refusé, pas proposé, ou la fiche en a déjà un. */
  site?: "verifie" | "refuse" | "pas_propose" | "deja_connu";
  resultat?: "trouve" | "partiel" | "rien" | "echec";
  /** Ce qui a vraiment été écrit (rien à blanc). */
  ecrit?: Ecrit;
  /** Lettres complétées par l'e-mail écrit. */
  filled?: number;
  /** Les coordonnées refusées pour un doute : gardées comme propositions (à blanc : celles qui le seraient). */
  propositions?: Pick<Refusee, "sorte" | "motif">[];
  /** Propositions vraiment créées (nouvelles ; rien à blanc). */
  propositionsCreees?: number;
  erreur?: string;
  rechercheId?: string;
};

function verdict(sorte: "email" | "telephone", manque: readonly string[], v: Verification, rapport: Rapport): Verdict {
  if (!manque.includes(sorte)) return { etat: "deja_connue" };
  const gardee = sorte === "email" ? v.email : v.phone;
  if (gardee) return { etat: "gardee", valeur: gardee.valeur, confiance: gardee.confiance, type: gardee.type };
  const c = v.motifs.find((m) => m.startsWith(`${sorte}:`));
  const propose = Boolean((sorte === "email" ? rapport.email : rapport.telephone)?.trim());
  return { etat: "refusee", motif: c ? c.slice(sorte.length + 1) : "inconnu", propose };
}

function verdictSite(f: { website: string | null }, v: Verification, rapport: Rapport): ResultatSession["site"] {
  if (f.website) return "deja_connu";
  if (!rapport.website?.trim()) return "pas_propose";
  return v.website ? "verifie" : "refuse";
}

/**
 * Applique le rapport rendu par la session pour une fiche : les mêmes vérifications que la recherche payante, puis (sauf à
 * blanc) la réservation à coût 0, l'écriture de ce qui passe et le solde à 0 $ dans tous les cas.
 *   force : ne regarde pas la date de la dernière recherche (option explicite du script).
 *   aBlanc : vérifie tout (pages comprises) sans réserver ni écrire.
 * Lève SoldeError si le solde est impossible (la ligne reste « en cours », soldée d'office à 0 $ après 20 minutes).
 */
export async function appliquerRapportSession(
  admin: Admin,
  ligne: LigneSession,
  { force = false, aBlanc = false, deps = {} }: { force?: boolean; aBlanc?: boolean; deps?: Pick<Dependances, "lirePage" | "attendre" | "localites"> },
): Promise<ResultatSession> {
  const { ficheId, rapport } = ligne;
  let p: Awaited<ReturnType<typeof preparerLaFiche>>;
  try {
    p = await preparerLaFiche(admin, ficheId, { force, avecConsigne: false, deps });
  } catch (e) {
    return { ficheId, skipped: (e as Error).message || "Fiche illisible." };
  }
  if ("skipped" in p) return { ficheId, skipped: p.skipped };
  const { f, manque, demande } = p;

  if (aBlanc) {
    const v = await verifierLeRapport(p, rapport, deps.lirePage);
    return {
      ficheId,
      email: verdict("email", manque, v, rapport),
      telephone: verdict("telephone", manque, v, rapport),
      site: verdictSite(f, v, rapport),
      resultat: resultatDe(manque, Boolean(v.email), Boolean(v.phone)),
      ecrit: { site: false, email: false, telephone: false },
      propositions: v.refusees.map(({ sorte, motif }) => ({ sorte, motif })),
    };
  }

  const { data: reservee, error: erreurReserve } = await admin.rpc("coordonnees_reserver_session", { p_fiche: ficheId, p_demande: demande });
  if (erreurReserve) throw new Error("La réservation de la recherche « session » a échoué : rien n'est écrit.");
  const r = (reservee ?? {}) as { accorde?: boolean; raison?: "ne_plus_contacter" | "deja_en_cours"; message?: string; recherche_id?: string };
  if (!r.accorde || !r.recherche_id) return { ficheId, skipped: r.message || "La recherche n'a pas été accordée.", ...(r.raison ? { refus: r.raison } : {}) };
  const rechercheId = r.recherche_id;

  const ecrit: Ecrit = { site: false, email: false, telephone: false };
  const consomme = { ...consommationVide(MODELE_SESSION), recherchesWeb: Math.min(100, ligne.recherchesWeb) };
  let motifs: string[] = [];
  let solde: Solde | null = null;
  let resultat: ResultatSession;
  try {
    const v = await verifierLeRapport(p, rapport, deps.lirePage);
    motifs = v.motifs;
    await ecrireSurLaFiche(admin, ficheId, v, ecrit);
    const res = resultatDe(manque, ecrit.email, ecrit.telephone);
    solde = { resultat: res, sansCout: true, consomme, email: ecrit.email, telephone: ecrit.telephone, site: ecrit.site, motifs };
    const propositionsCreees = await enregistrerPropositions(admin, ficheId, rechercheId, v.refusees);
    const filled = ecrit.email ? await completerLesLettres(admin, ficheId) : 0;
    resultat = {
      propositions: v.refusees.map(({ sorte, motif }) => ({ sorte, motif })),
      propositionsCreees,
      ficheId,
      rechercheId,
      email: verdict("email", manque, v, rapport),
      telephone: verdict("telephone", manque, v, rapport),
      site: verdictSite(f, v, rapport),
      resultat: res,
      ecrit,
      filled,
    };
  } catch (e) {
    const erreur = (e as Error)?.message || "Erreur inconnue.";
    solde = { resultat: "echec", sansCout: true, consomme, erreur, email: ecrit.email, telephone: ecrit.telephone, site: ecrit.site, motifs: [...motifs, code("service", "echec")] };
    resultat = { ficheId, rechercheId, resultat: "echec", ecrit, erreur };
  } finally {
    // Dans tous les cas, une seule fois, à 0 $.
    const s = solde ?? { resultat: "echec" as const, sansCout: true as const, consomme, erreur: "Recherche interrompue." };
    await solder(admin, rechercheId, 0, s, deps.attendre ?? attendreParDefaut);
  }
  return resultat;
}

export type ResultatPropositions = {
  ficheId: string;
  skipped?: string;
  /** Les coordonnées refusées pour un doute, qui deviennent (ou deviendraient, à blanc) des propositions. */
  propositions: Pick<Refusee, "sorte" | "motif">[];
  /** Propositions vraiment créées (nouvelles : une proposition déjà là ou écartée ne se recrée pas) ; 0 à blanc. */
  creees: number;
  /** Coordonnées qui passeraient la vérification aujourd'hui (les règles ont changé depuis) : rien n'est écrit ici. */
  passeraient: ("email" | "telephone" | "site")[];
};

/**
 * Le passage « propositions » d'un rapport déjà appliqué (option --propositions du script, 20261213100000) : les mêmes
 * vérifications (pages relues), puis SEULEMENT les propositions des coordonnées refusées pour un doute. Rien n'est écrit sur
 * la fiche, aucune ligne n'est ajoutée au registre (la fiche n'est pas notée « cherchée » une seconde fois), la date de 90
 * jours n'est pas regardée ; repassé, il ne crée rien de plus (une même coordonnée ne revient jamais). La base ignore une fiche
 * « ne plus contacter » et une sorte que la fiche a déjà.
 */
export async function proposerDepuisLeRapport(
  admin: Admin,
  ligne: LigneSession,
  { aBlanc = false, deps = {} }: { aBlanc?: boolean; deps?: Pick<Dependances, "lirePage" | "localites"> },
): Promise<ResultatPropositions> {
  const { ficheId, rapport } = ligne;
  let p: Awaited<ReturnType<typeof preparerLaFiche>>;
  try {
    p = await preparerLaFiche(admin, ficheId, { force: true, avecConsigne: false, deps });
  } catch (e) {
    return { ficheId, skipped: (e as Error).message || "Fiche illisible.", propositions: [], creees: 0, passeraient: [] };
  }
  if ("skipped" in p) return { ficheId, skipped: p.skipped, propositions: [], creees: 0, passeraient: [] };
  const v = await verifierLeRapport(p, rapport, deps.lirePage);
  const passeraient = [...(v.email ? ["email" as const] : []), ...(v.phone ? ["telephone" as const] : []), ...(v.website ? ["site" as const] : [])];
  const creees = aBlanc ? 0 : await enregistrerPropositions(admin, ficheId, null, v.refusees);
  return { ficheId, propositions: v.refusees.map(({ sorte, motif }) => ({ sorte, motif })), creees, passeraient };
}

// Le garde-fou de cible vit dans cible.ts (partagé avec l'import du registre) ; réexporté ici pour le script de la session.
export { cibleAcceptee } from "./cible";

/**
 * Les fiches déjà faites par la session (pour la reprise), parmi celles données : une ligne « session » SOLDÉE qui n'est pas
 * un échec. Une ligne restée en cours, soldée d'office ou en échec : la fiche est reprise.
 */
export async function fichesDejaTraitees(admin: Admin, ids: readonly string[]): Promise<Set<string>> {
  const faites = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await admin
      .from("architectes_recherches")
      .select("architect_id")
      .eq("declenchee_par", "session")
      .eq("etat", "solde")
      .neq("resultat", "echec")
      .in("architect_id", ids.slice(i, i + 200));
    if (error) throw new Error(error.message);
    for (const l of data ?? []) if (l.architect_id) faites.add(l.architect_id);
  }
  return faites;
}

