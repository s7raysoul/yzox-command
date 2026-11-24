import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { pourLeJournal } from "@/lib/journal";
import { COLLECT_LOST_MS } from "@/push/send";
import { LIMITE_HEBERGEUR_MS } from "./budget-collecte";
import { controleAReprendre, controlerLesNotesDuLot, type ControleDesNotes } from "./notes-du-matin";
import { enumerer, nomDeSource, sourcesDe } from "./sources-incompletes";

// Le filet du matin (lot « collecte-qui-deborde », après la panne du 24.11.2026). Le contrôle des notes et l'alerte d'un lot
// sont lancés par la dernière collecte du lot qui finit (src/jobs/run.ts) ; si c'est elle que l'hébergeur coupe, personne ne
// les lance, et la collecte reste « en cours » pour toujours, ce qui retient aussi le rattrapage des alertes (l'état du matin
// reste « en cours » pendant deux heures). La tâche « followups » du matin (6 h 15 UTC, netlify/functions/daily-followups.mts)
// appelle donc d'abord ce rattrapage, puis le rattrapage des alertes (alertMissedBatches) :
//   1. une collecte encore « en file » ou « en cours » plus de COLLECT_LOST_MS après sa création ne finira jamais : elle passe
//      en échec, avec un message en mots simples, et le passage du collecteur resté « en cours » avec elle aussi ;
//   2. un lot des 3 dernières heures dont les notes n'ont pas été contrôlées (pas de marque notes_par, ou un contrôle arrêté
//      faute de temps) les fait contrôler, une seule fois (la marque notes_par se pose, ou se reprend, par une écriture qui ne
//      réussit qu'une fois, controlerLesNotesDuLot) ;
//   3. l'alerte suit (alertMissedBatches) : le lot n'a plus de collecte « en cours », elle part, une seule fois (alerted_at), et
//      dit quelle source n'a pas fini.
// Ce qui n'a pas été lu ou trié est repris par la collecte suivante de la source : elle relit les avis (Vaud et Neuchâtel :
// toutes les enquêtes en cours ; les autres : depuis le dernier passage complet, deux jours de marge), et trie tout avis encore
// sans analyse (projects_to_analyze).

type Admin = SupabaseClient<Database>;

const FENETRE_MS = 3 * 3600_000;
/** Jusqu'où l'on cherche les collectes perdues : une semaine (celle du 24.11.2026 aussi, au premier passage après la mise en ligne). */
const PERDUES_DEPUIS_MS = 7 * 24 * 3600_000;

/**
 * Le temps donné au contrôle des notes du rattrapage, en tout (tous les lots ensemble) : la préparation des relances passe
 * ensuite dans la même tâche, et son temps se compte depuis le début de la tâche (RELANCES_EN_COURS_MS, src/jobs/run.ts).
 */
export const NOTES_DU_RATTRAPAGE_MS = 2 * 60_000;

const champs = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Le message d'une collecte perdue, gardé dans la tâche (error) : lu dans le journal des tâches. */
export function messageCollectePerdue(sources: readonly string[], demarree: boolean): string {
  const qui = sources.length > 0 ? ` de ${enumerer(sources.map(nomDeSource))}` : "";
  const quoi = demarree
    ? `La collecte${qui} ne s'est pas terminée : l'hébergeur l'a arrêtée avant la fin.`
    : `La collecte${qui} n'a pas démarré.`;
  return `${quoi} Ce qui n'a pas été lu ou trié sera repris à la prochaine collecte.`;
}

/** Le message du passage du collecteur resté « en cours » avec sa tâche (collector_runs.error, montré dans Sources). */
export const PASSAGE_PERDU = "La collecte ne s'est pas terminée : l'hébergeur l'a arrêtée avant la fin. La suite sera reprise à la prochaine collecte.";

type CollectePerdue = { id: string; lot: string | null; sources: string[] };

/**
 * Étape 1 : les collectes perdues (en file ou en cours, créées il y a plus de COLLECT_LOST_MS, depuis moins d'une semaine)
 * passent en échec. L'écriture ne vaut que si la tâche est toujours en file ou en cours (une tâche qui finit au même moment
 * garde son résultat). Rend les collectes marquées.
 */
export async function marquerLesCollectesPerdues(admin: Admin, maintenant = Date.now()): Promise<CollectePerdue[]> {
  const { data, error } = await admin
    .from("jobs")
    .select("id, payload, started_at, created_at")
    .eq("type", "collect")
    .in("status", ["queued", "running"])
    .lt("created_at", new Date(maintenant - COLLECT_LOST_MS).toISOString())
    .gt("created_at", new Date(maintenant - PERDUES_DEPUIS_MS).toISOString());
  if (error) throw new Error(`collectes en cours illisibles : ${error.message}`);
  const fin = new Date(maintenant).toISOString();
  const marquees: CollectePerdue[] = [];
  for (const j of data ?? []) {
    const sources = sourcesDe(j.payload);
    const { data: prise, error: ecriture } = await admin
      .from("jobs")
      .update({ status: "error", error: messageCollectePerdue(sources, j.started_at !== null), finished_at: fin })
      .eq("id", j.id)
      .in("status", ["queued", "running"])
      .select("id");
    if (ecriture) {
      console.error("Rattrapage du matin : collecte perdue non marquée", pourLeJournal(ecriture));
      continue;
    }
    if (!prise?.length) continue;
    const lot = champs(j.payload).daily;
    marquees.push({ id: j.id, lot: typeof lot === "string" ? lot : null, sources });
    // Le passage du collecteur commencé avec cette tâche et resté « en cours » (coupé avant d'écrire sa fin).
    if (j.started_at && sources.length > 0) {
      const { error: passage } = await admin
        .from("collector_runs")
        .update({ status: "error", error: PASSAGE_PERDU, finished_at: fin })
        .in("source", sources)
        .eq("status", "running")
        .gte("started_at", j.started_at)
        .lt("started_at", new Date(maintenant - COLLECT_LOST_MS).toISOString());
      if (passage) console.error("Rattrapage du matin : passage du collecteur non marqué", pourLeJournal(passage));
    }
  }
  if (marquees.length > 0) console.warn("Rattrapage du matin : collectes perdues passées en échec", { nombre: marquees.length });
  return marquees;
}

/**
 * Étape 2 : les lots des 3 dernières heures (plus anciens que COLLECT_LOST_MS) qui ont des collectes, toutes finies, et dont
 * les notes n'ont pas été contrôlées : sans marque notes_par (la dernière collecte n'avait plus le temps de le commencer, ou a
 * été coupée avant), ou dont le contrôle s'est arrêté faute de temps (son résultat gardé dit « impossible », raison « delai » :
 * controleAReprendre), ou a été coupé net (marqué depuis plus de LIMITE_HEBERGEUR_MS, notes_le, sans résultat). Sans marque, le résultat est gardé dans la collecte perdue du lot s'il y en a une, sinon dans sa
 * dernière collecte finie ; un contrôle repris, dans la collecte qui portait la marque (son résultat remplace l'ancien).
 * controlerLesNotesDuLot pose la marque une seule fois (et la reprend une seule fois, notes_reprise) et ne lève jamais. Un
 * contrôle repris avait fini (son résultat est là) : jamais deux contrôles en même temps.
 */
export async function controlerLesNotesOubliees(
  admin: Admin,
  perdues: readonly CollectePerdue[],
  { maintenant = Date.now(), controler = controlerLesNotesDuLot }: { maintenant?: number; controler?: typeof controlerLesNotesDuLot } = {},
): Promise<{ lot: string; notes: ControleDesNotes | null }[]> {
  const { data: lots, error } = await admin
    .from("jobs")
    .select("id, payload")
    .eq("type", "daily")
    .lt("created_at", new Date(maintenant - COLLECT_LOST_MS).toISOString())
    .gt("created_at", new Date(maintenant - FENETRE_MS).toISOString());
  if (error) throw new Error(`lots illisibles : ${error.message}`);
  // Une seule heure de fin pour tous les lots (NOTES_DU_RATTRAPAGE_MS en tout, jamais par lot), sur l'horloge du contrôle.
  const fin = Date.now() + NOTES_DU_RATTRAPAGE_MS;
  const faits: { lot: string; notes: ControleDesNotes | null }[] = [];
  for (const lot of lots ?? []) {
    const p = champs(lot.payload);
    // Déjà repris une fois : plus rien (le résultat de la reprise est gardé, quel qu'il soit).
    if (p.notes_reprise) continue;
    const marque = typeof p.notes_par === "string" ? p.notes_par : null;
    if (p.notes_par && !marque) continue;
    const { data: collectes, error: lu } = await admin
      .from("jobs")
      .select("id, status, finished_at, result")
      .eq("type", "collect")
      .eq("payload->>daily", lot.id);
    if (lu) {
      console.error("Rattrapage du matin : collectes du lot illisibles", pourLeJournal(lu));
      continue;
    }
    if (!collectes?.length || collectes.some((c) => c.status === "queued" || c.status === "running")) continue;
    // Marqué : repris seulement si le contrôle gardé s'est arrêté faute de temps, ou s'il a été coupé net (aucun résultat, et
    // sa marque plus vieille que la vie d'une tâche de fond : il ne tourne plus).
    if (marque) {
      const notes = champs(collectes.find((c) => c.id === marque)?.result).notes;
      const le = Date.parse(typeof p.notes_le === "string" ? p.notes_le : "");
      const coupeNet = notes === undefined && Number.isFinite(le) && maintenant - le > LIMITE_HEBERGEUR_MS;
      if (!controleAReprendre(notes) && !coupeNet) continue;
    }
    const perdue = perdues.find((x) => x.lot === lot.id);
    const derniere = [...collectes].sort((a, b) => Date.parse(b.finished_at ?? "") - Date.parse(a.finished_at ?? ""))[0];
    const collecte = marque ?? perdue?.id ?? derniere.id;
    faits.push({
      lot: lot.id,
      notes: await controler(admin, { collecte, lot: lot.id }, { fin, ...(marque ? { reprendre: marque } : {}) }),
    });
  }
  return faits;
}

export type RattrapageDuMatin = { perdues: number; notes: { lot: string; etat: string | null }[] };

/** Le rattrapage du matin (étapes 1 et 2) ; l'alerte suit dans la tâche « followups » (alertMissedBatches). */
export async function rattraperLeMatin(admin: Admin, maintenant = Date.now()): Promise<RattrapageDuMatin> {
  const perdues = await marquerLesCollectesPerdues(admin, maintenant);
  const notes = await controlerLesNotesOubliees(admin, perdues, { maintenant });
  return { perdues: perdues.length, notes: notes.map((n) => ({ lot: n.lot, etat: n.notes?.etat ?? null })) };
}
