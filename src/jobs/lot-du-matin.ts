import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { DECLENCHEMENT_IMPOSSIBLE, TacheDejaCreee, declencherLaTache, startJob } from "./run";

// Une seule tâche du matin par jour (lot « collecte-qui-deborde », après le 23.11.2026 : la fonction planifiée a été déclenchée
// deux fois par l'hébergeur, à 9 secondes d'écart, d'où deux lots, deux contrôles des notes et deux alertes).
//
// Le lot du matin reçoit un identifiant tiré du jour à Zurich (le même pour toute la journée) : la base refuse un second lot
// avec le même identifiant (clé primaire de jobs), même si les deux déclenchements arrivent ensemble. Rien à migrer, et rien
// d'autre ne change : « Lancer la collecte » (collecte à la demande, sans payload.matin) garde un identifiant au hasard et part à
// toute heure, autant de fois que voulu.
//
// Un lot créé mais jamais lancé (la fonction d'arrière-plan a refusé l'appel : « Déclenchement impossible (HTTP …) » ; ou
// l'appel s'est perdu sur le réseau : resté en file) ne bloque pas la journée : un second déclenchement le relance.

type Admin = SupabaseClient<Database>;

/** L'identifiant du lot du matin d'un jour (AAAA-MM-JJ, à Zurich) : un UUID de version 8 tiré de la date. */
export function idDuLotDuMatin(jour: string): string {
  const h = createHash("sha256").update(`collecte-du-matin/${jour}`).digest("hex").slice(0, 32).split("");
  h[12] = "8"; // version 8 (UUID « à la demande »)
  h[16] = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16); // variante RFC 4122
  const s = h.join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

/**
 * Au-delà, un lot encore en file sans début n'a pas été pris par la fonction d'arrière-plan (elle le prend en quelques
 * secondes) : l'appel s'est perdu. Compté depuis sa création, ou depuis sa dernière relance.
 */
export const LOT_EN_FILE_PERDU_MS = 60_000;

const champs = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export type LotLu = { status: string; started_at: string | null; created_at: string; error: string | null; payload: unknown };

/**
 * Le lot existant est-il à relancer (module pur) ? Oui s'il est en erreur de déclenchement (la fonction d'arrière-plan n'a
 * jamais commencé), ou encore en file sans début depuis LOT_EN_FILE_PERDU_MS ; non s'il tourne, a fini (même en erreur
 * pendant son exécution), ou vient d'être créé ou relancé (son déclenchement est peut-être en route).
 */
export function lotARelancer(lot: LotLu, maintenant: number): boolean {
  if (lot.status === "error") return !lot.started_at && (lot.error ?? "").startsWith(DECLENCHEMENT_IMPOSSIBLE);
  if (lot.status !== "queued" || lot.started_at) return false;
  const relance = Date.parse(String(champs(lot.payload).relance_le ?? ""));
  const depuis = Math.max(Date.parse(lot.created_at), Number.isFinite(relance) ? relance : 0);
  return maintenant - depuis >= LOT_EN_FILE_PERDU_MS;
}

type Dependances = { admin?: Admin; declencher?: (id: string, admin: Admin) => Promise<void> };

/**
 * Lance le lot du matin (fonction planifiée de 5 h UTC), une fois par jour : un second déclenchement le même jour ne crée rien
 * et le dit dans le journal, sauf si le lot existant n'a jamais été lancé (lotARelancer) : il est alors relancé, une seule fois
 * par déclenchement (relanceDuLot). Rend l'identifiant du lot créé ou relancé, ou null s'il existait déjà et n'est pas à relancer.
 */
export async function lancerLeLotDuMatin(maintenant = new Date(), lancer: typeof startJob = startJob, deps: Dependances = {}): Promise<string | null> {
  const id = idDuLotDuMatin(todayZurich(maintenant));
  try {
    return await lancer("daily", { matin: true }, null, { id });
  } catch (e) {
    if (!(e instanceof TacheDejaCreee)) throw e;
    const admin = deps.admin ?? createAdminClient();
    const { data: lot, error } = await admin.from("jobs").select("status, started_at, created_at, error, payload").eq("id", id).maybeSingle();
    if (error || !lot) {
      console.error("Collecte du matin : lot existant illisible, second déclenchement ignoré", { lot: id, code: error?.code ?? null });
      return null;
    }
    if (!lotARelancer(lot, maintenant.getTime())) {
      console.warn("Collecte du matin déjà lancée aujourd'hui : second déclenchement ignoré", { lot: id, etat: lot.status });
      return null;
    }
    if (!(await relanceDuLot(admin, id, lot, maintenant))) {
      console.warn("Collecte du matin : relance déjà faite par un autre déclenchement", { lot: id });
      return null;
    }
    console.warn("Collecte du matin : lot jamais lancé, relancé", { lot: id, etat: lot.status });
    await (deps.declencher ?? declencherLaTache)(id, admin);
    return id;
  }
}

/**
 * Remet le lot en file pour le relancer, par une écriture conditionnelle : seulement s'il est encore dans l'état lu (même
 * statut, toujours sans début) et si personne ne l'a relancé entre-temps (payload.relances inchangé). Deux déclenchements qui
 * relancent ensemble : un seul gagne. Rend true si c'est celui-ci.
 */
async function relanceDuLot(admin: Admin, id: string, lot: LotLu, maintenant: Date): Promise<boolean> {
  const p = champs(lot.payload);
  const relances = typeof p.relances === "number" ? p.relances : 0;
  const payload = { ...p, relances: relances + 1, relance_le: maintenant.toISOString() } as NonNullable<Json>;
  const ecriture = admin
    .from("jobs")
    .update({ status: "queued", error: null, started_at: null, finished_at: null, payload })
    .eq("id", id)
    .eq("status", lot.status)
    .is("started_at", null);
  const { data, error } = await (relances === 0 ? ecriture.is("payload->relances", null) : ecriture.eq("payload->>relances", String(relances))).select("id");
  if (error) {
    console.error("Collecte du matin : relance du lot impossible", { lot: id, code: error.code ?? null });
    return false;
  }
  return Boolean(data?.length);
}
