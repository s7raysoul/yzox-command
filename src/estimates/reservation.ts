import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { longDateTime } from "@/lib/format";

// Un seul chiffrage à la fois par chantier et par entreprise (relecture du 16.11.2026). La réservation est faite par la base
// (chiffrage_reserver, migration 20261116210000) : sous verrou, elle refuse une offre déposée, un délai d'offre passé et un
// chiffrage en cours (son délai : 15 minutes, le seul). La date d'enregistrement posée par la réservation devient la marque que
// la tâche vérifie. L'ancien chiffrage (postes, total, lecture, prix saisis) reste entier tant que le nouveau n'a pas abouti.
// Sans Next : le serveur l'appelle, les tests lui passent un faux client.

type Client = SupabaseClient<Database>;

export const CHIFFRAGE_EN_COURS = "Un chiffrage est déjà en cours pour cette entreprise : attendez sa fin.";
const OFFRE_DEPOSEE = "L'offre est déposée : son chiffrage ne se modifie plus.";
const DELAI_PASSE = "Le délai d'offre est passé : le chiffrage ne se relance plus.";

/**
 * Le délai après lequel la base tient un chiffrage resté « en cours » pour bloqué (chiffrage_reserver : 15 minutes). Copié ici
 * seulement pour le dire à l'écran (etatDuChiffrage) ; c'est la base qui décide de la réservation.
 */
export const DELAI_DE_LA_BASE_MS = 15 * 60_000;

/** La réservation : le chiffrage, la date posée par la réservation, et son état d'avant (null : il n'existait pas). */
export type Reservation = { estimateId: string; reserveLe: string; avant: { status: string; error: string | null } | null };

/**
 * L'état d'un chiffrage pour l'écran : en cours ; bloqué (resté « en cours » au-delà du délai de la base : « Chiffrage bloqué :
 * relancez-le. ») ; terminé ; terminé mais le dernier chiffrage a échoué (l'ancien reste utilisable, error dit l'échec) ; erreur.
 */
export type EtatDuChiffrage = "en_cours" | "bloque" | "termine" | "termine_dernier_echec" | "erreur";
export function etatDuChiffrage(e: { status: string; error?: string | null; updated_at: string }, maintenant = Date.now()): EtatDuChiffrage {
  if (e.status === "processing") return maintenant - Date.parse(e.updated_at) < DELAI_DE_LA_BASE_MS ? "en_cours" : "bloque";
  if (e.status === "done") return e.error ? "termine_dernier_echec" : "termine";
  return "erreur";
}

/** Le texte de l'écran pour un chiffrage en cours ou bloqué. */
export const TEXTE_ETAT: Partial<Record<EtatDuChiffrage, string>> = {
  en_cours: "Chiffrage en cours…",
  bloque: "Chiffrage bloqué : relancez-le.",
};

/** Le début du message gardé dans error quand un chiffrage échoue après un chiffrage réussi (run.ts, setError). */
export const DERNIER_ECHEC = "Le dernier chiffrage a échoué : ";

/**
 * La date du chiffrage réussi que le tableau montre : celle de sa lecture (lecture.lue_le, posée par le chiffrage qui a abouti,
 * jamais par une tentative ratée), et non updated_at, que l'échec a reposée. null : chiffrage d'avant la lecture gardée.
 */
export function dateDuChiffrageReussi(e: { lue_le?: string | null; lecture?: unknown }): string | null {
  const lue = e.lue_le ?? ((e.lecture as { lue_le?: unknown } | null)?.lue_le as string | undefined);
  return typeof lue === "string" && !Number.isNaN(Date.parse(lue)) ? lue : null;
}

/**
 * S-1 : un chiffrage resté « terminé » après un échec le dit en tête : « Le dernier chiffrage a échoué : <raison>. Ce tableau
 * est celui de <fichier>, chiffré le <date>. » (la date du chiffrage réussi : dateDuChiffrageReussi). null : pas d'échec gardé.
 */
export function texteDuDernierEchec(e: { status: string; error?: string | null; file_name?: string | null; lue_le?: string | null; lecture?: unknown }): string | null {
  if (e.status !== "done" || !e.error?.trim()) return null;
  const brut = e.error.trim();
  const raison = (brut.startsWith(DERNIER_ECHEC.trim()) ? brut.slice(DERNIER_ECHEC.trim().length) : brut).trim().replace(/[.\s]+$/, "");
  const fichier = e.file_name?.trim() ? `« ${e.file_name.trim()} »` : "l'ancien fichier";
  const le = longDateTime(dateDuChiffrageReussi(e));
  return `${DERNIER_ECHEC}${raison}. Ce tableau est celui de ${fichier}${le ? `, chiffré le ${le}` : ""}.`;
}

/** Le texte de l'écran pour un chiffrage : en cours, bloqué, ou terminé après un échec (texteDuDernierEchec) ; null sinon. */
export function texteDuChiffrage(
  e: { status: string; error?: string | null; updated_at: string; file_name?: string | null; lue_le?: string | null; lecture?: unknown },
  maintenant = Date.now(),
): string | null {
  const etat = etatDuChiffrage(e, maintenant);
  if (etat === "termine_dernier_echec") return texteDuDernierEchec(e);
  if (etat === "erreur") return e.error?.trim() ? `Échec du chiffrage : ${e.error.trim()}` : "Échec du chiffrage : relancez-le.";
  return TEXTE_ETAT[etat] ?? null;
}

/**
 * Réserve le chiffrage de cette entreprise sur ce chantier par la base (chiffrage_reserver). Rend la réservation (la date
 * qu'elle a posée), ou un refus en clair : offre déposée, délai d'offre passé, chiffrage déjà en cours.
 */
export async function reserverChiffrage(client: Client, projectId: string, companyId: string): Promise<Reservation | { error: string }> {
  const { data: avant, error: lecture } = await client.from("estimates").select("id, status, error").eq("project_id", projectId).eq("company_id", companyId).maybeSingle();
  if (lecture) return { error: "Lecture du chiffrage impossible : réessayez." };
  // Sans empreinte de série : celle du chiffrage d'avant reste, jusqu'à la fin réussie du nouveau.
  const { data: ok, error } = await client.rpc("chiffrage_reserver", { p_project: projectId, p_company: companyId });
  if (error) return { error: error.code === "P0002" ? "Projet ou entreprise introuvable." : "Enregistrement impossible : réessayez." };
  if (!ok) {
    // Ce que la base a refusé, dit en clair (elle a vérifié sous verrou ; relu ici pour le mot juste).
    const [{ data: offre }, { data: projet }] = await Promise.all([
      client.from("offer_drafts").select("depose_le").eq("project_id", projectId).eq("company_id", companyId).eq("kind", "offre").maybeSingle(),
      client.from("projects").select("offer_deadline").eq("id", projectId).maybeSingle(),
    ]);
    if (offre?.depose_le) return { error: OFFRE_DEPOSEE };
    if (projet?.offer_deadline && Date.parse(projet.offer_deadline) <= Date.now()) return { error: DELAI_PASSE };
    return { error: CHIFFRAGE_EN_COURS };
  }
  const { data: e } = await client.from("estimates").select("id, status, updated_at").eq("project_id", projectId).eq("company_id", companyId).maybeSingle();
  if (!e || e.status !== "processing") return { error: CHIFFRAGE_EN_COURS };
  return { estimateId: e.id, reserveLe: e.updated_at, avant: avant ? { status: avant.status, error: avant.error } : null };
}

/**
 * La tâche n'a pas pu partir : la réservation est rendue. Un chiffrage d'avant reprend son état ; une ligne créée par la
 * réservation dit l'échec. Seulement la nôtre (même date de réservation, encore « en cours »). Rien d'autre n'est écrit : ni la
 * confirmation, ni l'empreinte, ni la lecture d'un chiffrage resté valable.
 */
export async function rendreLaReservation(client: Client, r: Reservation, message: string) {
  // Un chiffrage d'avant resté bloqué « en cours » ne le redevient pas : il dit l'échec.
  const etat = r.avant && r.avant.status !== "processing" ? r.avant : { status: "error", error: message };
  await client.from("estimates").update(etat).eq("id", r.estimateId).eq("updated_at", r.reserveLe).eq("status", "processing");
}
