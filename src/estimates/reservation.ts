import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

// Un seul chiffrage à la fois par chantier et par entreprise (relecture du 16.11.2026, S-b et S-e). Le chiffrage est réservé
// AVANT que sa tâche parte, par une écriture conditionnelle : il passe « en cours » seulement s'il ne l'était pas déjà (ou plus
// depuis trop longtemps), et sa date d'enregistrement devient la marque de la réservation. La tâche ne travaille que sur sa
// réservation. L'ancien chiffrage (postes, total, lecture, prix saisis) reste entier tant que le nouveau n'a pas abouti. Sans
// Next : le serveur (clé de service) l'appelle, les tests lui passent un faux client.

type Client = SupabaseClient<Database>;

/** Au-delà, un chiffrage resté « en cours » est bloqué (fonction coupée) : un nouveau peut le remplacer. */
export const CHIFFRAGE_BLOQUE_MS = 20 * 60_000;
export const CHIFFRAGE_EN_COURS = "Un chiffrage est déjà en cours pour cette entreprise : attendez sa fin.";
const OFFRE_DEPOSEE = "L'offre est déposée : son chiffrage ne se modifie plus.";

/** La réservation : le chiffrage, la date posée par la réservation, et son état d'avant (null : il n'existait pas). */
export type Reservation = { estimateId: string; reserveLe: string; avant: { status: string; error: string | null } | null };

/** En cours, et pas bloqué (moins de CHIFFRAGE_BLOQUE_MS depuis sa réservation) ? */
export function chiffrageEnCours(e: { status: string; updated_at: string } | null | undefined, maintenant = Date.now()): boolean {
  if (!e || e.status !== "processing") return false;
  const depuis = Date.parse(e.updated_at);
  return Number.isFinite(depuis) && maintenant - depuis < CHIFFRAGE_BLOQUE_MS;
}

/**
 * Réserve le chiffrage de cette entreprise sur ce chantier : un chiffrage existant passe « en cours » (rien d'autre ne change :
 * ses postes et ses prix restent) seulement s'il est encore tel qu'il a été lu ; sans chiffrage, une ligne « en cours » est créée
 * (une autre créée entre-temps : refus). Rend la réservation, ou un refus en clair.
 */
export async function reserverChiffrage(client: Client, projectId: string, companyId: string, userId: string | null, maintenant = Date.now()): Promise<Reservation | { error: string }> {
  const { data: e, error: lecture } = await client.from("estimates").select("id, status, error, updated_at").eq("project_id", projectId).eq("company_id", companyId).maybeSingle();
  if (lecture) return { error: "Lecture du chiffrage impossible : réessayez." };
  if (chiffrageEnCours(e, maintenant)) return { error: CHIFFRAGE_EN_COURS };
  if (e) {
    const { data, error } = await client
      .from("estimates")
      .update({ status: "processing", error: null })
      .eq("id", e.id)
      .eq("updated_at", e.updated_at)
      .select("id, updated_at");
    if (error) return { error: error.code === "55000" ? OFFRE_DEPOSEE : "Enregistrement impossible : réessayez." };
    if (!data?.length) return { error: CHIFFRAGE_EN_COURS };
    return { estimateId: data[0].id, reserveLe: data[0].updated_at, avant: { status: e.status, error: e.error } };
  }
  const { data, error } = await client
    .from("estimates")
    .insert({ project_id: projectId, company_id: companyId, status: "processing", positions: [], created_by: userId })
    .select("id, updated_at")
    .single();
  if (error?.code === "23505") return { error: CHIFFRAGE_EN_COURS };
  if (error?.code === "55000") return { error: OFFRE_DEPOSEE };
  if (error || !data) return { error: "Projet ou entreprise introuvable." };
  return { estimateId: data.id, reserveLe: data.updated_at, avant: null };
}

/**
 * La tâche n'a pas pu partir : la réservation est rendue. Un chiffrage d'avant reprend son état ; une ligne créée par la
 * réservation dit l'échec. Seulement la nôtre (même date de réservation, encore « en cours »).
 */
export async function rendreLaReservation(client: Client, r: Reservation, message: string) {
  // Un chiffrage d'avant resté bloqué « en cours » ne le redevient pas : il dit l'échec.
  const etat = r.avant && r.avant.status !== "processing" ? r.avant : { status: "error", error: message };
  await client.from("estimates").update(etat).eq("id", r.estimateId).eq("updated_at", r.reserveLe).eq("status", "processing");
}
