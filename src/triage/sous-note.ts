import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { LISTE_CHANGEE, phraseErreurTri } from "./erreurs";

// « Écarter tout ce qui est sous telle note » pour une entreprise (lot 13, étape 2), par les fonctions de la base (migration
// 20261115190000) : tri_compter_sous_note dit combien d'avis seraient écartés, par note, combien de lettres en préparation
// seraient mises de côté, et rend une empreinte de cet ensemble ; tri_ecarter_sous_note écarte exactement cet ensemble (refus
// 40001 si la liste a changé depuis le compte) ; le geste se défait par tri_annuler_geste (gestes.ts). Module serveur
// ordinaire, sur le modèle de gestes.ts : client de l'utilisateur connecté (les fonctions refusent la clé de service), chaque
// refus en une phrase simple (erreurs.ts, plus le refus 40001 de ce geste).

type Client = SupabaseClient<Database>;

/** Le refus de ce geste (YZ001) : l'ensemble a changé entre le compte et le clic. Le panneau relit le nombre. */
export { LISTE_CHANGEE };


export type Compte = {
  ok: true;
  entreprise: string;
  note: number;
  total: number;
  brouillons: number;
  /** Avis par note, de 0 à note - 1 (« 0 »: 387, « 1 »: 248…). */
  parNote: Record<string, number>;
  empreinte: string;
};

export type Ecart = {
  ok: true;
  geste: string | null;
  n: number;
  note: number;
  brouillonsEcartes: number;
  decidedAt: string | null;
  parNote: Record<string, number>;
  /** L'écart n'a pas été confirmé par la réponse (abandonnée ou perdue), mais retrouvé dans la relecture des écarts en bloc. */
  relu?: boolean;
};

/**
 * listeChangee : rien n'a été écrit, l'ensemble a bougé (le panneau relit le nombre). incertain : la réponse n'est pas
 * arrivée et la relecture ne montre pas l'écart ; il a pu avoir lieu (la requête peut encore aboutir après l'abandon).
 */
export type Refus = { ok: false; error: string; code: string | null; listeChangee?: boolean; incertain?: boolean };

/** Ce qu'on dit quand l'issue d'un écart n'est pas connue. */
export const ECART_INCERTAIN = "L'écart a peut-être eu lieu : vérifiez Écartés avant de recommencer.";

const entier = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);

function lireParNote(v: unknown): Record<string, number> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const sortie: Record<string, number> = {};
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
    const e = entier(n);
    if (!/^[0-4]$/.test(k) || e === null) return null;
    sortie[k] = e;
  }
  return sortie;
}

/** Les seuils permis : écarter sous 1, 2, 3, 4 ou 5. */
export function seuilValide(note: unknown): note is 1 | 2 | 3 | 4 | 5 {
  return typeof note === "number" && Number.isInteger(note) && note >= 1 && note <= 5;
}

function refus(error: { code?: string | null; message?: string | null } | null): Refus {
  // Reconnu à son code YZ001 (migration 20261115260000, phrase de erreurs.ts) ; 40001 (ancienne base) et le texte en secours.
  if (error?.code === "YZ001" || error?.code === "40001" || (error?.message ?? "").startsWith("La liste a changé")) {
    return { ok: false, error: error?.code === "YZ001" ? phraseErreurTri(error, "decider") : LISTE_CHANGEE, code: error?.code ?? null, listeChangee: true };
  }
  return { ok: false, error: phraseErreurTri(error, "decider"), code: error?.code ?? null };
}

/** Lit la réponse de tri_compter_sous_note ; null si elle n'a pas la forme attendue. */
export function lireCompte(data: unknown): Omit<Compte, "ok"> | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const r = data as Record<string, unknown>;
  const total = entier(r.total);
  const brouillons = entier(r.brouillons);
  const note = entier(r.note);
  const parNote = lireParNote(r.par_note);
  if (typeof r.entreprise !== "string" || total === null || brouillons === null || note === null || !parNote || typeof r.empreinte !== "string") return null;
  return { entreprise: r.entreprise, note, total, brouillons, parNote, empreinte: r.empreinte };
}

/** Lit la réponse de tri_ecarter_sous_note ; null si elle n'a pas la forme attendue. */
export function lireEcart(data: unknown): Omit<Ecart, "ok"> | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const r = data as Record<string, unknown>;
  const n = entier(r.n);
  const note = entier(r.note);
  const parNote = lireParNote(r.par_note);
  if (n === null || note === null || !parNote) return null;
  return {
    geste: typeof r.geste === "string" ? r.geste : null,
    n,
    note,
    brouillonsEcartes: entier(r.brouillons_ecartes) ?? 0,
    decidedAt: typeof r.decided_at === "string" ? r.decided_at : null,
    parNote,
  };
}

/** Combien d'avis l'entreprise écarterait sous cette note (et l'empreinte de cet ensemble). Lecture seule. */
export async function compterSousNote(supabase: Client, entreprise: string, note: number): Promise<Compte | Refus> {
  const { data, error } = await supabase.rpc("tri_compter_sous_note", { p_entreprise: entreprise, p_note: note });
  if (error) return refus(error);
  const lu = lireCompte(data);
  return lu ? { ok: true, ...lu } : refus(null);
}

/** Délai au-delà duquel l'application cesse d'attendre la réponse (la requête, elle, peut encore aboutir). */
export const ECART_DELAI_MS = 30_000;

/**
 * Écarte, pour l'entreprise, exactement l'ensemble compté (empreinte) ; « La liste a changé » si l'ensemble a bougé depuis.
 *
 * Le refus de la base porte le code YZ001 depuis la migration 20261115260000 (avant : 40001, que PostgREST relançait sans fin,
 * constaté en local le 16.11.2026). On recompte quand même juste avant : une empreinte différente répond tout de suite, sans
 * écriture ni verrou ; une base encore en 40001 ne peut ainsi presque plus boucler (fenêtre d'environ 200 ms : 1 242 décisions
 * s'écrivent en 212 ms).
 *
 * Abandon après ECART_DELAI_MS : seule l'attente s'arrête, la requête peut encore aboutir. On relit alors les écarts en bloc
 * de l'entreprise (tri_ecarts_en_bloc) : un geste qui n'existait pas avant l'appel, au même seuil, est celui-ci (relu) ;
 * sinon l'issue est dite incertaine, jamais « rien n'a été écarté ».
 */
export async function ecarterSousNote(
  supabase: Client,
  entreprise: string,
  note: number,
  empreinte: string,
  gestesAvant: readonly string[] | null = null,
): Promise<Ecart | Refus> {
  const avant = await compterSousNote(supabase, entreprise, note);
  if (!avant.ok) return avant;
  if (avant.empreinte !== empreinte) return { ok: false, error: LISTE_CHANGEE, code: null, listeChangee: true };
  // Les gestes en bloc déjà là juste avant l'écriture : après un abandon, le nouveau geste se reconnaît à coup sûr.
  const connus = gestesAvant ?? (await gestesEnBloc(supabase, entreprise));
  const { data, error } = await supabase
    .rpc("tri_ecarter_sous_note", { p_entreprise: entreprise, p_note: note, p_empreinte: empreinte })
    .abortSignal(AbortSignal.timeout(ECART_DELAI_MS));
  if (error) {
    if (abandon(error)) return retrouverEcart(supabase, entreprise, note, connus);
    return refus(error);
  }
  const lu = lireEcart(data);
  // Réponse illisible : l'écriture a pu avoir lieu ; on relit plutôt que d'affirmer un échec.
  return lu ? { ok: true, ...lu } : retrouverEcart(supabase, entreprise, note, connus);
}

/** Une attente abandonnée (délai) ou une réponse perdue en route (réseau), pas un refus de la base. */
function abandon(error: { code?: string | null; message?: string | null }): boolean {
  return error.code === "20" || error.code === "23" || /abort|timeout|fetch failed|network/i.test(error.message ?? "");
}

export type EcartEnBloc = {
  geste: string;
  entreprise: string;
  /** Le seuil (« notes sous 3 » : 3). */
  note: number;
  /** Avis écartés par ce geste à l'origine, et ceux qui le sont encore : ce que « Annuler » déferait. */
  n: number;
  restants: number;
  le: string;
  /** Qui l'a fait (nom du membre), s'il est connu. */
  par: string | null;
};

/** Les écarts en bloc des 30 derniers jours (pour une entreprise, ou toutes), le plus récent d'abord : tri_ecarts_en_bloc. */
export async function lireEcartsEnBloc(supabase: Client, entreprise: string | null, jours = 30): Promise<EcartEnBloc[]> {
  const { data, error } = await supabase.rpc("tri_ecarts_en_bloc", { ...(entreprise ? { p_entreprise: entreprise } : {}), p_jours: jours });
  if (error) throw new Error(`Lecture des écarts en bloc impossible : ${error.message}`);
  return lireEcarts(data);
}

/** Lit les lignes de tri_ecarts_en_bloc ; une ligne abîmée est ignorée (jamais un nombre inventé). */
export function lireEcarts(data: unknown): EcartEnBloc[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((e: Record<string, unknown>) => {
    const n = entier(e?.n);
    const restants = entier(e?.restants);
    const note = entier(e?.note);
    if (!e || typeof e.geste !== "string" || typeof e.entreprise !== "string" || typeof e.decide_le !== "string" || n === null || restants === null || note === null) return [];
    return [{ geste: e.geste, entreprise: e.entreprise, note, n, restants, le: e.decide_le, par: typeof e.decide_par_nom === "string" && e.decide_par_nom.trim() ? e.decide_par_nom.trim() : null }];
  });
}

/** Les gestes en bloc de l'entreprise déjà en place (le jour même suffit) ; null si la lecture échoue. */
export async function gestesEnBloc(supabase: Client, entreprise: string): Promise<string[] | null> {
  return lireEcartsEnBloc(supabase, entreprise, 1)
    .then((ecarts) => ecarts.map((e) => e.geste))
    .catch(() => null);
}

/** Le nouvel écart de l'entreprise à ce seuil : un geste qui n'était pas là avant l'appel ; null sinon. */
export function nouvelEcart(ecarts: readonly EcartEnBloc[], entreprise: string, note: number, avant: readonly string[]): EcartEnBloc | null {
  return ecarts.find((e) => e.entreprise === entreprise && e.note === note && !avant.includes(e.geste)) ?? null;
}

/**
 * Après une réponse abandonnée ou perdue : relit les écarts en bloc de l'entreprise. Un geste nouveau (absent de avant) au
 * même seuil : l'écart, relu, avec son geste pour « Annuler » ; sinon, avant inconnu ou relecture manquée : incertain.
 */
export async function retrouverEcart(supabase: Client, entreprise: string, note: number, avant: readonly string[] | null): Promise<Ecart | Refus> {
  const incertain: Refus = { ok: false, error: ECART_INCERTAIN, code: null, incertain: true };
  if (!avant) return incertain;
  const ecarts = await lireEcartsEnBloc(supabase, entreprise, 1).catch(() => null);
  const e = ecarts ? nouvelEcart(ecarts, entreprise, note, avant) : null;
  if (!e) return incertain;
  return { ok: true, geste: e.geste, n: e.n, note, brouillonsEcartes: 0, decidedAt: e.le, parNote: {}, relu: true };
}
