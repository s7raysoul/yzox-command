import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { pourLeJournal } from "@/lib/journal";
import { COLLECT_LOST_MS } from "@/push/send";

// Le contrôle des notes à la fin de la collecte du matin (20261117557000, notes gardées en table) : la base compare toute la
// table notes_des_paires au calcul complet, et recalcule tout s'il y a des écarts (public.notes_verifier, clé de service
// seulement). Une fois par lot, par la dernière collecte du lot (la collecte et ses analyses terminées), jamais dans une requête
// d'écran. Il ne fait jamais échouer la tâche : une panne ou une attente trop longue se note (« contrôle impossible », jamais
// « rien à signaler »), et la tâche finit. Après une réparation, un second appel confirme qu'il ne reste aucun écart.

type Admin = SupabaseClient<Database>;

/**
 * Au-delà, on n'attend plus une réponse (environ 3 s sans écart, 6 s avec réparation, plus 3 s pour la confirmation) ; la base,
 * elle, termine son travail. Le délai vaut pour chaque appel.
 */
export const DELAI_CONTROLE_NOTES_MS = 30_000;

/** Une réponse lue de notes_verifier : ecarts trouvés, repare (une réparation a été tentée, pas réussie pour autant), paires. */
export type ReponseDesNotes = { ecarts: number; repare: boolean; paires: number };

/** Le contrôle n'a pas pu se faire : l'appel a échoué (la base a levé, ou une réponse illisible) ou n'a pas répondu à temps. */
export type ControleImpossible = { etat: "impossible"; raison: "erreur" | "delai"; detail: string };

/**
 * Ce que le contrôle a dit, gardé dans le résultat de la dernière collecte du lot (jobs.result.notes). Quatre issues, jamais
 * confondues : « sans_ecart » ; « repare » (des écarts, réparés, et un second appel l'a confirmé : 0 écart) ; « ecarts_restants »
 * (le second appel en trouve encore) ; « impossible » (une erreur ou un délai, au premier appel ou à la confirmation : ecarts dit
 * alors ce que le premier avait trouvé).
 */
export type ControleDesNotes =
  | { etat: "sans_ecart"; paires: number }
  | { etat: "repare"; ecarts: number; paires: number }
  | { etat: "ecarts_restants"; ecarts: number; restants: number; paires: number }
  | (ControleImpossible & { ecarts?: number });

const entier = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);

/** La réponse de notes_verifier, lue telle quelle ; illisible : contrôle impossible (jamais un « 0 écart » inventé). */
export function lireReponse(data: unknown): ReponseDesNotes | ControleImpossible {
  const r = (data ?? {}) as Record<string, unknown>;
  const ecarts = entier(r.ecarts);
  const paires = entier(r.paires);
  if (ecarts === null || paires === null || typeof r.repare !== "boolean") return { etat: "impossible", raison: "erreur", detail: "réponse illisible" };
  return { ecarts, repare: r.repare, paires };
}

/**
 * Les issues du contrôle, à partir des appels (module pur) : un appel ; s'il trouve des écarts, un second pour confirmer qu'il
 * n'en reste aucun (« repare » dit seulement qu'une réparation a été tentée).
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

/**
 * À la fin d'une collecte d'un lot (tâche du matin, ou « Lancer la collecte » des Réglages) : si c'est la dernière du lot (plus
 * aucune collecte du lot en file ou en cours), et qu'aucune autre collecte du lot ne l'a déjà pris (la marque notes_par posée
 * dans le payload du lot, par une écriture qui ne réussit qu'une fois), appelle notes_verifier et garde sa réponse dans le
 * résultat de cette collecte. Rend ce qui a été gardé, ou null (pas la dernière, déjà pris). Ne lève jamais.
 */
export async function controlerLesNotesDuLot(
  admin: Admin,
  { collecte, lot }: { collecte: string; lot: string },
  { delaiMs = DELAI_CONTROLE_NOTES_MS, maintenant = Date.now }: { delaiMs?: number; maintenant?: () => number } = {},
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
    if (!payload || typeof payload !== "object" || payload.notes_par) return null;
    const { data: pris, error: prise } = await admin
      .from("jobs")
      .update({ payload: { ...payload, notes_par: collecte } as NonNullable<Json> })
      .eq("id", lot)
      .is("payload->notes_par", null)
      .select("id");
    if (prise) throw prise;
    if (!pris?.length) return null;

    const controle = await controler(() => appeler(admin, delaiMs));
    // Les nombres seulement : la base a écrit le détail dans son propre journal.
    if (controle.etat === "repare") console.warn("Notes du matin : écarts trouvés et réparés (confirmé)", { ecarts: controle.ecarts });
    else if (controle.etat === "ecarts_restants") console.error("Notes du matin : écarts restants après réparation", { ecarts: controle.ecarts, restants: controle.restants });
    else if (controle.etat === "impossible") console.error("Notes du matin : contrôle impossible", { raison: controle.raison, detail: controle.detail, ...(controle.ecarts !== undefined ? { ecarts: controle.ecarts } : {}) });
    await garder(admin, collecte, controle);
    return controle;
  } catch (e) {
    console.error("Notes du matin : contrôle non lancé", pourLeJournal(e));
    return null;
  }
}

/** Un appel de notes_verifier, borné par le délai ; une erreur de l'appel (la base a levé) : contrôle impossible. */
async function appeler(admin: Admin, delaiMs: number): Promise<ReponseDesNotes | ControleImpossible> {
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  const trop = new Promise<ControleImpossible>((resolve) => {
    minuterie = setTimeout(() => resolve({ etat: "impossible", raison: "delai", detail: `pas de réponse en ${Math.round(delaiMs / 1000)} s` }), delaiMs);
  });
  const appel = (async (): Promise<ReponseDesNotes | ControleImpossible> => {
    try {
      const { data, error } = await admin.rpc("notes_verifier");
      return error ? { etat: "impossible", raison: "erreur", detail: pourLeJournal(error).message } : lireReponse(data);
    } catch (e) {
      return { etat: "impossible", raison: "erreur", detail: pourLeJournal(e).message };
    }
  })();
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
