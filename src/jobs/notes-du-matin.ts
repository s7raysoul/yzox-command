import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { pourLeJournal } from "@/lib/journal";
import { COLLECT_LOST_MS } from "@/push/send";

// Le contrôle des notes à la fin de la collecte du matin (20261117557000, notes gardées en table) : la base compare la table
// notes_des_paires au calcul, et recalcule ce qui est en écart. Une fois par lot, par la dernière collecte du lot (la collecte
// et ses analyses terminées), jamais dans une requête d'écran. Il ne fait jamais échouer la tâche : une panne ou une attente
// trop longue se note (« contrôle impossible », jamais « rien à signaler »), et la tâche finit.
//
// Par tranches depuis le 19.11.2026 : la comparaison entière (notes_verifier) demande 14,6 s en production pour 13 615
// paires, et la base coupe à 8 s, clé de service comprise ; elle ne pouvait donc jamais passer. La table est comparée en
// tranches (notes_verifier_tranche), l'une après l'autre, avec une courte pause entre deux, et les réponses s'additionnent.
// Une tranche réparée est rappelée seule pour confirmer qu'il n'y reste aucun écart. Tant que la base n'a pas la fonction par
// tranches (migration pas encore appliquée : PGRST202), le contrôle retombe sur l'ancienne comparaison entière.

type Admin = SupabaseClient<Database>;

/**
 * Taille visée d'une tranche : environ 600 paires, à peu près 0,5 s en production en moyenne et 0,8 s pour la plus grosse
 * (les tranches varient d'environ ±25 %), 1,4 s si toutes ses paires sont à réparer : loin de la coupure à 8 s, même un jour
 * chargé. Mesures du 19.11.2026 : 14,6 s pour les 13 615 paires en une fois en production, soit 1,07 ms par paire, 4,3 fois le
 * temps du Mac (docs/deploiement.md, v4.0.3).
 */
export const PAIRES_PAR_TRANCHE = 600;

/** Jamais moins de tranches que cela, même avec peu de paires : une tranche reste courte si la table grossit d'un coup. */
export const TRANCHES_MIN = 12;

/**
 * Pause entre deux appels : la base souffle, et les lectures des écrans (qui passent par d'autres processus) trouvent une
 * place entre deux tranches.
 */
export const PAUSE_ENTRE_TRANCHES_MS = 500;

/**
 * Au-delà, on n'attend plus une réponse ; la base, elle, termine son travail. Le délai vaut pour chaque appel (le nombre de
 * paires, chaque tranche, chaque confirmation), attente dans la file des lectures comprise (src/lib/supabase/file-lectures.ts).
 */
export const DELAI_CONTROLE_NOTES_MS = 30_000;

/** Le nombre de tranches pour un nombre de paires : environ PAIRES_PAR_TRANCHE chacune, au moins TRANCHES_MIN. */
export function nombreDeTranches(paires: number): number {
  return Math.max(TRANCHES_MIN, Math.ceil(Math.max(0, paires) / PAIRES_PAR_TRANCHE));
}

/** Une réponse lue de notes_verifier (ou d'une tranche) : ecarts trouvés, repare (une réparation a été tentée), paires. */
export type ReponseDesNotes = { ecarts: number; repare: boolean; paires: number };

/** Le contrôle n'a pas pu se faire : l'appel a échoué (la base a levé, ou une réponse illisible) ou n'a pas répondu à temps. */
export type ControleImpossible = { etat: "impossible"; raison: "erreur" | "delai"; detail: string };

/** La base n'a pas encore la fonction par tranches (PostgREST PGRST202) : le contrôle retombe sur notes_verifier. */
export type FonctionAbsente = { etat: "absente" };

/**
 * Où un contrôle par tranches s'est arrêté. etape : le premier passage sur toutes les tranches (« controle ») ou le rappel
 * des tranches réparées (« confirmation ») ; tranche : celle qui n'a pas répondu (de 0 à tranches - 1) ; passees : les
 * tranches du premier passage qui ont répondu ; à la confirmation, confirmees sur a_confirmer ; au premier passage,
 * ecarts_avant_arret : les écarts trouvés (et dont la réparation a été tentée, sans confirmation) dans les tranches passées.
 */
export type ArretDuControle = {
  etape: "controle" | "confirmation";
  tranche?: number;
  tranches?: number;
  passees: number;
  confirmees?: number;
  a_confirmer?: number;
  ecarts_avant_arret?: number;
};

/**
 * Ce que le contrôle a dit, gardé dans le résultat de la dernière collecte du lot (jobs.result.notes). Quatre issues, jamais
 * confondues : « sans_ecart » ; « repare » (des écarts, réparés, et la confirmation a trouvé 0 écart) ; « ecarts_restants »
 * (la confirmation en trouve encore) ; « impossible » (une erreur ou un délai, au premier passage ou à la confirmation : ecarts
 * dit alors ce que le premier passage entier avait trouvé ; une tranche qui n'a pas répondu rend tout le contrôle impossible,
 * jamais un succès partiel). tranches : le nombre de tranches (absent : la comparaison entière) ; reparees : les tranches en
 * écart ; repli : la base n'avait pas encore la fonction par tranches, l'ancienne comparaison entière a été appelée.
 */
export type ControleDesNotes = (
  | { etat: "sans_ecart"; paires: number; tranches?: number }
  | { etat: "repare"; ecarts: number; paires: number; tranches?: number; reparees?: number }
  | { etat: "ecarts_restants"; ecarts: number; restants: number; paires: number; tranches?: number; reparees?: number }
  | (ControleImpossible & { ecarts?: number } & Partial<ArretDuControle>)
) & { repli?: true };

const entier = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);

/** La réponse de notes_verifier (ou d'une tranche), lue telle quelle ; illisible : contrôle impossible (jamais un « 0 écart »). */
export function lireReponse(data: unknown): ReponseDesNotes | ControleImpossible {
  const r = (data ?? {}) as Record<string, unknown>;
  const ecarts = entier(r.ecarts);
  const paires = entier(r.paires);
  if (ecarts === null || paires === null || typeof r.repare !== "boolean") return { etat: "impossible", raison: "erreur", detail: "réponse illisible" };
  return { ecarts, repare: r.repare, paires };
}

/**
 * Les issues de l'ancienne comparaison entière, à partir des appels (module pur) : un appel ; s'il trouve des écarts, un second
 * pour confirmer qu'il n'en reste aucun (« repare » dit seulement qu'une réparation a été tentée).
 */
export async function controler(appeler: () => Promise<ReponseDesNotes | ControleImpossible>): Promise<ControleDesNotes> {
  const premier = await appeler();
  if ("etat" in premier) return premier;
  if (premier.ecarts === 0) return { etat: "sans_ecart", paires: premier.paires };
  const second = await appeler();
  if ("etat" in second) return { ...second, ecarts: premier.ecarts };
  if (second.ecarts === 0) return { etat: "repare", ecarts: premier.ecarts, paires: second.paires };
  return { etat: "ecarts_restants", ecarts: premier.ecarts, restants: second.ecarts, paires: second.paires };
}

type AppelDeTranche = (tranche: number, tranches: number) => Promise<ReponseDesNotes | ControleImpossible | FonctionAbsente>;

/**
 * Les issues du contrôle par tranches (module pur) : chaque tranche l'une après l'autre, jamais deux en même temps, une pause
 * avant chaque appel sauf le premier ; puis les tranches en écart, rappelées seules pour confirmer. Rend « absente » seulement
 * si la toute première tranche dit que la fonction n'existe pas (rien n'a encore été comparé) ; plus tard, c'est une erreur.
 */
export async function controlerParTranches(appeler: AppelDeTranche, tranches: number, pause: () => Promise<void>): Promise<ControleDesNotes | FonctionAbsente> {
  let premier = true;
  const appel = async (i: number) => {
    if (!premier) await pause();
    premier = false;
    return appeler(i, tranches);
  };
  // La fonction disparue après une première tranche qui a répondu : une erreur, pas un repli (des tranches ont déjà été lues).
  const enPanne = (r: ControleImpossible | FonctionAbsente): ControleImpossible =>
    r.etat === "absente" ? { etat: "impossible", raison: "erreur", detail: "notes_verifier_tranche introuvable en cours de contrôle" } : r;

  const vues: ReponseDesNotes[] = [];
  for (let i = 0; i < tranches; i++) {
    const r = await appel(i);
    if ("etat" in r) {
      if (r.etat === "absente" && i === 0) return r;
      const avant = vues.reduce((n, v) => n + v.ecarts, 0);
      return { ...enPanne(r), etape: "controle", tranche: i, tranches, passees: i, ...(avant > 0 ? { ecarts_avant_arret: avant } : {}) };
    }
    vues.push(r);
  }
  const ecarts = vues.reduce((n, v) => n + v.ecarts, 0);
  let paires = vues.reduce((n, v) => n + v.paires, 0);
  if (ecarts === 0) return { etat: "sans_ecart", paires, tranches };

  // La confirmation : seulement les tranches en écart, chacune rappelée une fois.
  const aConfirmer = vues.flatMap((v, i) => (v.ecarts > 0 ? [i] : []));
  let restants = 0;
  for (const [k, i] of aConfirmer.entries()) {
    const r = await appel(i);
    if ("etat" in r) return { ...enPanne(r), ecarts, etape: "confirmation", tranche: i, tranches, passees: tranches, confirmees: k, a_confirmer: aConfirmer.length };
    restants += r.ecarts;
    // Les paires de la tranche après sa réparation.
    paires += r.paires - vues[i].paires;
  }
  if (restants === 0) return { etat: "repare", ecarts, paires, tranches, reparees: aConfirmer.length };
  return { etat: "ecarts_restants", ecarts, restants, paires, tranches, reparees: aConfirmer.length };
}

/**
 * fin : l'heure après laquelle plus aucun appel ne part (src/jobs/budget-collecte.ts, avant la coupure de l'hébergeur) ; chaque
 * appel attend au plus jusqu'à elle. Passée en route, le contrôle s'arrête et se dit impossible (délai), jamais « rien à
 * signaler ». Moins de tempsMinMs avant elle au départ : le contrôle ne commence pas, et la marque n'est pas posée (le filet de
 * 6 h 15 le fera). reprendre : la marque notes_par d'un contrôle arrêté faute de temps, que le filet reprend (une seule fois).
 */
type Reglages = {
  delaiMs?: number;
  maintenant?: () => number;
  pauseMs?: number;
  attendre?: (ms: number) => Promise<void>;
  fin?: number;
  tempsMinMs?: number;
  reprendre?: string;
};

/** Ce que dit un contrôle arrêté parce que le temps de la tâche est passé. */
export const TEMPS_DE_LA_TACHE_PASSE = "le temps de la tâche est passé";

/**
 * Le temps qu'il faut laisser à un contrôle pour le commencer : celui d'un contrôle sans écart en production (23 tranches
 * d'environ 0,5 s, une pause de 0,5 s entre deux, soit une vingtaine de secondes), plus une marge. En deçà, il serait coupé en
 * route et la base ferait pour rien un travail que personne n'attend plus.
 */
export const TEMPS_MIN_DU_CONTROLE_MS = 30_000;

/**
 * Un contrôle que le filet du matin reprend : arrêté parce qu'une réponse n'est pas venue à temps ou que le temps de la tâche
 * est passé (« impossible », raison « delai »). Une erreur de la base (« impossible », raison « erreur ») ne se reprend pas :
 * elle se lit dans le journal, et la reprendre aussitôt redemanderait la même chose à une base en panne.
 */
export function controleAReprendre(notes: unknown): boolean {
  const n = notes && typeof notes === "object" && !Array.isArray(notes) ? (notes as Record<string, unknown>) : {};
  return n.etat === "impossible" && n.raison === "delai";
}

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * À la fin d'une collecte d'un lot (tâche du matin, ou « Lancer la collecte » des Réglages) : si c'est la dernière du lot (plus
 * aucune collecte du lot en file ou en cours), et qu'aucune autre collecte du lot ne l'a déjà pris (la marque notes_par posée
 * dans le payload du lot, par une écriture qui ne réussit qu'une fois), contrôle les notes par tranches et garde le résultat
 * dans cette collecte. Rend ce qui a été gardé, ou null (pas la dernière, déjà pris, pas assez de temps). Ne lève jamais.
 *
 * Pas assez de temps avant `fin` (moins de TEMPS_MIN_DU_CONTROLE_MS) : rien n'est lancé ni marqué ; le filet de 6 h 15
 * (src/jobs/rattrapage-du-matin.ts) trouve le lot sans marque et le contrôle. Avec `reprendre` (le filet seulement, pour un
 * contrôle arrêté faute de temps) : la marque est reprise par une écriture qui ne réussit qu'une fois (notes_par vaut encore
 * `reprendre`, notes_reprise pas encore posée) ; le premier contrôle avait fini (son résultat est gardé), il n'y en a jamais
 * deux en même temps.
 */
export async function controlerLesNotesDuLot(
  admin: Admin,
  { collecte, lot }: { collecte: string; lot: string },
  {
    delaiMs = DELAI_CONTROLE_NOTES_MS,
    maintenant = Date.now,
    pauseMs = PAUSE_ENTRE_TRANCHES_MS,
    attendre = dormir,
    fin,
    tempsMinMs = TEMPS_MIN_DU_CONTROLE_MS,
    reprendre,
  }: Reglages = {},
): Promise<ControleDesNotes | null> {
  try {
    const { count, error } = await admin
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .eq("type", "collect")
      .eq("payload->>daily", lot)
      .in("status", ["queued", "running"])
      .gt("created_at", new Date(maintenant() - COLLECT_LOST_MS).toISOString());
    if (error) throw error;
    if (count) return null;

    // Une seule fois par lot : deux collectes qui finissent ensemble se voient toutes deux dernières ; la première écriture de
    // la marque gagne (la condition est relue dans l'écriture même).
    const { data: l, error: lu } = await admin.from("jobs").select("payload").eq("id", lot).maybeSingle();
    if (lu) throw lu;
    const payload = (l?.payload ?? null) as Record<string, unknown> | null;
    if (!payload || typeof payload !== "object") return null;
    if (reprendre === undefined ? payload.notes_par : payload.notes_par !== reprendre || payload.notes_reprise) return null;
    // Trop tard pour un contrôle entier : ni marque ni appel. Pour un lot du matin, le filet de 6 h 15 le fera (s'il lui reste
    // du temps à lui aussi) ; pour une collecte à la demande, le contrôle attend la collecte suivante. La table des notes reste
    // tenue à jour par ses déclencheurs : seul ce contrôle de sûreté est remis.
    if (fin !== undefined && fin - maintenant() < tempsMinMs) {
      console.warn("Notes du matin : plus assez de temps dans la tâche, contrôle non lancé (repris par le filet du matin ou à la collecte suivante)", { lot });
      return null;
    }
    // notes_le : l'heure de la marque. Un contrôle marqué sans résultat plus de LIMITE_HEBERGEUR_MS après elle a été coupé net
    // (sa tâche ne vit pas plus longtemps) : le filet peut le reprendre sans risque d'en lancer un second en même temps.
    const le = new Date(maintenant()).toISOString();
    const marque = reprendre === undefined ? { notes_par: collecte, notes_le: le } : { notes_par: collecte, notes_le: le, notes_reprise: reprendre };
    const ecriture = admin.from("jobs").update({ payload: { ...payload, ...marque } as NonNullable<Json> }).eq("id", lot);
    const { data: pris, error: prise } = await (reprendre === undefined
      ? ecriture.is("payload->notes_par", null)
      : ecriture.eq("payload->>notes_par", reprendre).is("payload->notes_reprise", null)
    ).select("id");
    if (prise) throw prise;
    if (!pris?.length) return null;

    // Le délai de chaque appel : DELAI_CONTROLE_NOTES_MS, ou moins si l'heure de fin est proche ; 0 : elle est passée.
    const delai = () => (fin === undefined ? delaiMs : Math.max(0, Math.min(delaiMs, fin - maintenant())));
    const controle = await controlerLesNotes(admin, { delai, pause: () => attendre(pauseMs) });
    // Les nombres seulement : la base a écrit le détail dans son propre journal.
    const ou = (c: ControleDesNotes) => ({ ...(c.tranches !== undefined ? { tranches: c.tranches } : {}), ...(c.repli ? { repli: true } : {}) });
    if (controle.etat === "repare") console.warn("Notes du matin : écarts trouvés et réparés (confirmé)", { ecarts: controle.ecarts, ...ou(controle) });
    else if (controle.etat === "ecarts_restants") console.error("Notes du matin : écarts restants après réparation", { ecarts: controle.ecarts, restants: controle.restants, ...ou(controle) });
    else if (controle.etat === "impossible") console.error("Notes du matin : contrôle impossible", controle);
    await garder(admin, collecte, controle);
    return controle;
  } catch (e) {
    console.error("Notes du matin : contrôle non lancé", pourLeJournal(e));
    return null;
  }
}

/**
 * Le contrôle lui-même : le nombre de paires (une lecture légère de la table), d'où le nombre de tranches ; les tranches une
 * par une ; si la base n'a pas encore la fonction par tranches, l'ancienne comparaison entière (repli).
 */
async function controlerLesNotes(admin: Admin, { delai, pause }: { delai: () => number; pause: () => Promise<void> }): Promise<ControleDesNotes> {
  if (delai() <= 0) return { ...tempsPasse(), etape: "controle", passees: 0 };
  const compte = await borne(
    (async (): Promise<number | ControleImpossible> => {
      try {
        const { count, error } = await admin.from("notes_des_paires").select("project_id", { count: "exact", head: true });
        if (error) return { etat: "impossible", raison: "erreur", detail: `nombre de paires illisible : ${pourLeJournal(error).message}` };
        return entier(count) ?? { etat: "impossible", raison: "erreur", detail: "nombre de paires illisible" };
      } catch (e) {
        return { etat: "impossible", raison: "erreur", detail: `nombre de paires illisible : ${pourLeJournal(e).message}` };
      }
    })(),
    delai(),
  );
  if (typeof compte !== "number") return { ...compte, etape: "controle", passees: 0 };

  const tranches = nombreDeTranches(compte);
  const parTranches = await controlerParTranches((i, n) => appelerUneTranche(admin, delai(), i, n), tranches, pause);
  if (parTranches.etat !== "absente") return parTranches;
  return { ...(await controler(() => appelerLEntier(admin, delai()))), repli: true };
}

/** Une tranche, bornée par le délai : la fonction absente (PGRST202) se dit telle quelle ; toute autre erreur : impossible. */
function appelerUneTranche(admin: Admin, delaiMs: number, p_tranche: number, p_tranches: number) {
  if (delaiMs <= 0) return Promise.resolve(tempsPasse());
  return borne(
    (async (): Promise<ReponseDesNotes | ControleImpossible | FonctionAbsente> => {
      try {
        const { data, error } = await admin.rpc("notes_verifier_tranche", { p_tranche, p_tranches });
        if (error?.code === "PGRST202") return { etat: "absente" };
        return error ? { etat: "impossible", raison: "erreur", detail: pourLeJournal(error).message } : lireReponse(data);
      } catch (e) {
        return { etat: "impossible", raison: "erreur", detail: pourLeJournal(e).message };
      }
    })(),
    delaiMs,
  );
}

/** L'heure de fin est passée : aucun appel ne part. */
function tempsPasse(): ControleImpossible {
  return { etat: "impossible", raison: "delai", detail: TEMPS_DE_LA_TACHE_PASSE };
}

/** L'ancienne comparaison entière (notes_verifier), bornée par le délai ; une erreur de l'appel : contrôle impossible. */
function appelerLEntier(admin: Admin, delaiMs: number) {
  if (delaiMs <= 0) return Promise.resolve(tempsPasse());
  return borne(
    (async (): Promise<ReponseDesNotes | ControleImpossible> => {
      try {
        const { data, error } = await admin.rpc("notes_verifier");
        return error ? { etat: "impossible", raison: "erreur", detail: pourLeJournal(error).message } : lireReponse(data);
      } catch (e) {
        return { etat: "impossible", raison: "erreur", detail: pourLeJournal(e).message };
      }
    })(),
    delaiMs,
  );
}

/** La réponse d'un appel, ou « contrôle impossible (délai) » s'il ne répond pas à temps. */
async function borne<T>(appel: Promise<T>, delaiMs: number): Promise<T | ControleImpossible> {
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  const trop = new Promise<ControleImpossible>((resolve) => {
    minuterie = setTimeout(() => resolve({ etat: "impossible", raison: "delai", detail: `pas de réponse en ${Math.round(delaiMs / 1000)} s` }), delaiMs);
  });
  try {
    return await Promise.race([appel, trop]);
  } finally {
    clearTimeout(minuterie);
  }
}

/** Le contrôle ajouté au résultat de la collecte (ce qu'elle a collecté et analysé reste). Une écriture manquée se note. */
async function garder(admin: Admin, collecte: string, controle: ControleDesNotes) {
  const { data, error: lu } = await admin.from("jobs").select("result").eq("id", collecte).maybeSingle();
  const avant = !lu && data?.result && typeof data.result === "object" && !Array.isArray(data.result) ? (data.result as Record<string, Json>) : {};
  const { error } = await admin.from("jobs").update({ result: { ...avant, notes: controle } as Json }).eq("id", collecte);
  if (lu || error) console.error("Notes du matin : résultat non gardé", pourLeJournal(lu ?? error));
}
