import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { DECLENCHEMENT_IMPOSSIBLE, TacheDejaCreee, declencherLaTache, startJob, type JobType } from "./run";

// Une seule tâche planifiée du matin par jour et par sorte (lot « collecte-qui-deborde », après le 23.11.2026 : la fonction
// planifiée de la collecte a été déclenchée deux fois par l'hébergeur, à 9 secondes d'écart ; lot « controle-externe » : la même
// règle pour le récapitulatif, les relances et les architectes, sinon le récapitulatif part deux fois et les recherches
// d'architectes sont payées deux fois).
//
// La tâche reçoit un identifiant tiré du jour à Zurich et de sa sorte (le même pour toute la journée) : la base refuse une
// seconde tâche avec le même identifiant (clé primaire de jobs), même si les deux déclenchements arrivent ensemble. Rien à
// migrer, et rien d'autre ne change : une tâche lancée depuis l'application (« Lancer la collecte », « Chercher », envoi de
// test du récapitulatif, relances des Réglages) garde un identifiant au hasard et part à toute heure, autant de fois que voulu.
//
// Une tâche créée mais jamais lancée (la fonction d'arrière-plan a refusé l'appel : « Déclenchement impossible (HTTP …) » ; ou
// l'appel s'est perdu sur le réseau : restée en file) ne bloque pas la journée : un second déclenchement la relance.

type Admin = SupabaseClient<Database>;

/**
 * L'identifiant d'une tâche planifiée d'un jour (AAAA-MM-JJ, à Zurich) : un UUID de version 8 tiré du nom de la tâche et de la
 * date. Le lot de la collecte garde son nom d'origine (« collecte-du-matin ») : son identifiant ne change pas.
 */
export function idDeLaTacheDuJour(nom: string, jour: string): string {
  const h = createHash("sha256").update(`${nom}/${jour}`).digest("hex").slice(0, 32).split("");
  h[12] = "8"; // version 8 (UUID « à la demande »)
  h[16] = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16); // variante RFC 4122
  const s = h.join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

/**
 * Au-delà, une tâche encore en file sans début n'a pas été prise par la fonction d'arrière-plan (elle la prend en quelques
 * secondes) : l'appel s'est perdu. Compté depuis sa création, ou depuis sa dernière relance.
 */
export const TACHE_EN_FILE_PERDUE_MS = 60_000;

const champs = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export type TacheLue = { status: string; started_at: string | null; created_at: string; error: string | null; payload: unknown };

/**
 * La tâche existante est-elle à relancer (module pur) ? Oui si elle est en erreur de déclenchement (la fonction d'arrière-plan
 * n'a jamais commencé), ou encore en file sans début depuis TACHE_EN_FILE_PERDUE_MS ; non si elle tourne, a fini (même en
 * erreur pendant son exécution), ou vient d'être créée ou relancée (son déclenchement est peut-être en route).
 */
export function tacheARelancer(tache: TacheLue, maintenant: number): boolean {
  if (tache.status === "error") return !tache.started_at && (tache.error ?? "").startsWith(DECLENCHEMENT_IMPOSSIBLE);
  if (tache.status !== "queued" || tache.started_at) return false;
  const relance = Date.parse(String(champs(tache.payload).relance_le ?? ""));
  const depuis = Math.max(Date.parse(tache.created_at), Number.isFinite(relance) ? relance : 0);
  return maintenant - depuis >= TACHE_EN_FILE_PERDUE_MS;
}

export type DependancesDuJour = { admin?: Admin; declencher?: (id: string, admin: Admin) => Promise<void> };

export type TacheDuJour = {
  /** Le nom qui, avec le jour, donne l'identifiant (jamais changé : un nouveau nom, une seconde tâche le jour du changement). */
  nom: string;
  type: JobType;
  payload: Parameters<typeof startJob>[1];
  /** Le début des lignes du journal (« Collecte du matin », « Récapitulatif du matin »…). */
  libelle: string;
};

/**
 * Lance une tâche planifiée du matin, une fois par jour : un second déclenchement le même jour ne crée rien et le dit dans le
 * journal, sauf si la tâche existante n'a jamais été lancée (tacheARelancer) : elle est alors relancée, une seule fois par
 * déclenchement (relanceDeLaTache). Rend l'identifiant de la tâche créée ou relancée, ou null si elle existait déjà et n'est
 * pas à relancer. Une autre erreur de création remonte (la fonction planifiée échoue, visible dans le journal de l'hébergeur).
 */
export async function lancerLaTacheDuJour(
  tache: TacheDuJour,
  maintenant = new Date(),
  lancer: typeof startJob = startJob,
  deps: DependancesDuJour = {},
): Promise<string | null> {
  const id = idDeLaTacheDuJour(tache.nom, todayZurich(maintenant));
  try {
    return await lancer(tache.type, tache.payload, null, { id });
  } catch (e) {
    if (!(e instanceof TacheDejaCreee)) throw e;
    const admin = deps.admin ?? createAdminClient();
    const { data: lue, error } = await admin.from("jobs").select("status, started_at, created_at, error, payload").eq("id", id).maybeSingle();
    if (error || !lue) {
      console.error(`${tache.libelle} : tâche existante illisible, second déclenchement ignoré`, { tache: id, code: error?.code ?? null });
      return null;
    }
    if (!tacheARelancer(lue, maintenant.getTime())) {
      console.warn(`${tache.libelle} déjà lancé aujourd'hui : second déclenchement ignoré`, { tache: id, etat: lue.status });
      return null;
    }
    if (!(await relanceDeLaTache(admin, id, lue, maintenant, tache.libelle))) {
      console.warn(`${tache.libelle} : relance déjà faite par un autre déclenchement`, { tache: id });
      return null;
    }
    console.warn(`${tache.libelle} : tâche jamais lancée, relancée`, { tache: id, etat: lue.status });
    await (deps.declencher ?? declencherLaTache)(id, admin);
    return id;
  }
}

/**
 * Remet la tâche en file pour la relancer, par une écriture conditionnelle : seulement si elle est encore dans l'état lu (même
 * statut, toujours sans début) et si personne ne l'a relancée entre-temps (payload.relances inchangé). Deux déclenchements qui
 * relancent ensemble : un seul gagne. Rend true si c'est celui-ci.
 */
async function relanceDeLaTache(admin: Admin, id: string, lue: TacheLue, maintenant: Date, libelle: string): Promise<boolean> {
  const p = champs(lue.payload);
  const relances = typeof p.relances === "number" ? p.relances : 0;
  const payload = { ...p, relances: relances + 1, relance_le: maintenant.toISOString() } as NonNullable<Json>;
  const ecriture = admin
    .from("jobs")
    .update({ status: "queued", error: null, started_at: null, finished_at: null, payload })
    .eq("id", id)
    .eq("status", lue.status)
    .is("started_at", null);
  const { data, error } = await (relances === 0 ? ecriture.is("payload->relances", null) : ecriture.eq("payload->>relances", String(relances))).select("id");
  if (error) {
    console.error(`${libelle} : relance de la tâche impossible`, { tache: id, code: error.code ?? null });
    return false;
  }
  return Boolean(data?.length);
}

/** Les tâches planifiées du matin (netlify/functions), chacune une fois par jour. */
export const RELANCES_DU_MATIN: TacheDuJour = { nom: "relances-du-matin", type: "followups", payload: { matin: true }, libelle: "Relances du matin" };
export const ARCHITECTES_DU_MATIN: TacheDuJour = { nom: "architectes-du-matin", type: "architects", payload: { matin: true }, libelle: "Architectes du matin" };
export const RECAPITULATIF_DU_MATIN: TacheDuJour = { nom: "recapitulatif-du-matin", type: "digest", payload: {}, libelle: "Récapitulatif du matin" };
