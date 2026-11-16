import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { phraseErreurTri } from "./erreurs";

// « Écarter tout ce qui est sous telle note » pour une entreprise (lot 13, étape 2), par les fonctions de la base (migration
// 20261115190000) : tri_compter_sous_note dit combien d'avis seraient écartés, par note, combien de lettres en préparation
// seraient mises de côté, et rend une empreinte de cet ensemble ; tri_ecarter_sous_note écarte exactement cet ensemble (refus
// 40001 si la liste a changé depuis le compte) ; le geste se défait par tri_annuler_geste (gestes.ts). Module serveur
// ordinaire, sur le modèle de gestes.ts : client de l'utilisateur connecté (les fonctions refusent la clé de service), chaque
// refus en une phrase simple (erreurs.ts, plus le refus 40001 de ce geste).

type Client = SupabaseClient<Database>;

/** Le refus 40001 de ce geste : l'ensemble a changé entre le compte et le clic. Le panneau relit le nombre. */
export const LISTE_CHANGEE = "La liste a changé : relisez le nombre avant d'écarter.";

/** Le texte que la base écrit sur chaque décision d'un écart en bloc : « Écarté en bloc le 16.11.2026 : notes sous 3 ». */
export const TRACE_EN_BLOC = "Écarté en bloc le ";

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
  // Reconnu à son code (40001) ou à son texte (si la base lui donne un jour un autre code, voir ecarterSousNote).
  if (error?.code === "40001" || (error?.message ?? "").startsWith("La liste a changé")) return { ok: false, error: LISTE_CHANGEE, code: error?.code ?? null, listeChangee: true };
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
 * Garde-fou : le refus de la base porte le code 40001 (échec de sérialisation), que PostgREST relance de lui-même, sans fin,
 * tant que l'ensemble diffère (constaté en local le 16.11.2026 : une relance toutes les 1,5 s, l'écran bloqué sur « Écart en
 * cours… » ; et si l'ensemble revenait entre-temps à celui du compte, une relance réussirait). On recompte donc juste avant :
 * une empreinte différente répond tout de suite, sans appeler tri_ecarter_sous_note. La fenêtre entre ce compte et
 * l'écriture n'est pas négligeable (1 242 décisions s'écrivent en 212 ms, verrous compris) : la base doit donner à ce refus un
 * code que PostgREST ne relance pas (l'agent de la base le change).
 *
 * Abandon après ECART_DELAI_MS : seule l'attente s'arrête, la requête peut encore aboutir. On relit alors les écarts en bloc
 * de l'entreprise : l'écart retrouvé est rendu (relu), sinon l'issue est dite incertaine, jamais « rien n'a été écarté ».
 */
export async function ecarterSousNote(supabase: Client, entreprise: string, note: number, empreinte: string): Promise<Ecart | Refus> {
  const avant = await compterSousNote(supabase, entreprise, note);
  if (!avant.ok) return avant;
  if (avant.empreinte !== empreinte) return { ok: false, error: LISTE_CHANGEE, code: null, listeChangee: true };
  const depuis = Date.now();
  const { data, error } = await supabase
    .rpc("tri_ecarter_sous_note", { p_entreprise: entreprise, p_note: note, p_empreinte: empreinte })
    .abortSignal(AbortSignal.timeout(ECART_DELAI_MS));
  if (error) {
    if (abandon(error)) return retrouverEcart(supabase, entreprise, note, depuis);
    return refus(error);
  }
  const lu = lireEcart(data);
  // Réponse illisible : l'écriture a pu avoir lieu ; on relit plutôt que d'affirmer un échec.
  return lu ? { ok: true, ...lu } : retrouverEcart(supabase, entreprise, note, depuis);
}

/** Une attente abandonnée (délai) ou une réponse perdue en route (réseau), pas un refus de la base. */
function abandon(error: { code?: string | null; message?: string | null }): boolean {
  return error.code === "20" || error.code === "23" || /abort|timeout|fetch failed|network/i.test(error.message ?? "");
}

/** Marge pour l'écart d'horloge entre l'application et la base. */
const MARGE_HORLOGE_MS = 60_000;

/** L'écart le plus récent de l'entreprise à ce seuil, fait depuis cet instant (marge d'horloge comprise) ; null sinon. */
export function ecartRecent(ecarts: readonly EcartEnBloc[], entreprise: string, note: number, depuis: number): EcartEnBloc | null {
  return ecarts.find((e) => e.entreprise === entreprise && e.note === note && Date.parse(e.le) >= depuis - MARGE_HORLOGE_MS) ?? null;
}

/**
 * Après une réponse abandonnée ou perdue : relit les écarts en bloc de l'entreprise. Retrouvé : l'écart (relu, avec son
 * geste pour « Annuler ») ; sinon, ou si la relecture échoue : incertain.
 */
export async function retrouverEcart(supabase: Client, entreprise: string, note: number, depuis: number): Promise<Ecart | Refus> {
  const ecarts = await lireEcartsEnBloc(supabase, entreprise).catch(() => null);
  const e = ecarts ? ecartRecent(ecarts, entreprise, note, depuis) : null;
  if (!e) return { ok: false, error: ECART_INCERTAIN, code: null, incertain: true };
  return { ok: true, geste: e.geste, n: e.n, note, brouillonsEcartes: 0, decidedAt: e.le, parNote: {}, relu: true };
}

export type EcartEnBloc = { geste: string; entreprise: string; note: number | null; n: number; le: string };

/**
 * Les écarts en bloc encore en place (pour une entreprise, ou toutes), le plus récent d'abord : une ligne par geste dans
 * « Autres listes › Écartés », avec « Annuler ». Reconnus à la trace que la base écrit sur chacune de leurs décisions.
 */
export async function lireEcartsEnBloc(supabase: Client, entreprise: string | null): Promise<EcartEnBloc[]> {
  const lues: { geste: string | null; company_id: string | null; note: string | null; decided_at: string }[] = [];
  // Par tranches de 1000 (la limite d'une lecture) : le nombre d'avis de chaque geste est juste, même pour plusieurs gestes.
  for (let debut = 0; debut < TRANCHES_MAX * TRANCHE; debut += TRANCHE) {
    let requete = supabase
      .from("project_company_triage")
      .select("geste, company_id, note, decided_at")
      .eq("decision", "ecarter")
      .eq("origine", "entreprise")
      .like("note", `${TRACE_EN_BLOC}%`)
      .order("id")
      .range(debut, debut + TRANCHE - 1);
    if (entreprise) requete = requete.eq("company_id", entreprise);
    const { data, error } = await requete;
    if (error) throw new Error(`Lecture des écarts en bloc impossible : ${error.message}`);
    lues.push(...(data ?? []));
    if ((data ?? []).length < TRANCHE) break;
  }
  return regrouperEcarts(lues);
}

const TRANCHE = 1000;
const TRANCHES_MAX = 30;

/** Une ligne par geste (nombre d'avis encore écartés par lui), le plus récent d'abord. */
export function regrouperEcarts(lignes: readonly { geste: string | null; company_id: string | null; note: string | null; decided_at: string }[]): EcartEnBloc[] {
  const parGeste = new Map<string, EcartEnBloc>();
  for (const l of lignes) {
    if (!l.geste || !l.company_id) continue;
    const deja = parGeste.get(l.geste);
    if (deja) {
      deja.n++;
      continue;
    }
    const seuil = /notes sous (\d)/.exec(l.note ?? "");
    parGeste.set(l.geste, { geste: l.geste, entreprise: l.company_id, note: seuil ? Number(seuil[1]) : null, n: 1, le: l.decided_at });
  }
  return [...parGeste.values()].sort((a, b) => Date.parse(b.le) - Date.parse(a.le));
}
