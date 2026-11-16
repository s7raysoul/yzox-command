import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { refusCourrier } from "./canal";
import { draftBlockers, type ReadinessRow } from "./readiness";
import { commonMessageBlocker, recordDraftSent } from "./send";

// Les lettres par entreprise qui partent par la poste (accord du patron du 16.11.2026), dans « Courrier à poster », comme le
// faisaient les messages communs : « Mettre au courrier à poster » (la lettre devient « prête » : c'est son état « dans le
// courrier »), « Retirer du courrier » (de nouveau « brouillon »), puis « Oui, postée » (l'envoi est noté comme un envoi par la
// messagerie, par la poste : le suivi démarre). La lettre imprimée est le même PDF que celui des messages communs (même
// modèle : src/contacts/letters.tsx). Aucun nom ni aucune adresse dans un journal ou un message d'erreur.

type Client = SupabaseClient<Database>;

const COLONNES = "id, kind, status, channel, recipient_name, recipient_address, recipient_email, sent_at, send_error, content, project_id, company_id";

type LettreLue = {
  id: string;
  kind: string;
  status: string;
  channel: string | null;
  recipient_name: string | null;
  recipient_address: string | null;
  recipient_email: string | null;
  sent_at: string | null;
  send_error: string | null;
  content: unknown;
  project_id: string;
  company_id: string;
};

const texteDeLaLettre = (content: unknown) => {
  const c = content && typeof content === "object" ? (content as Record<string, unknown>) : {};
  return typeof c.cover_letter === "string" ? c.cover_letter : "";
};

async function lire(supabase: Client, draftId: string): Promise<LettreLue | null> {
  const { data } = await supabase.from("offer_drafts").select(COLONNES).eq("id", draftId).maybeSingle();
  return (data as LettreLue | null) ?? null;
}

/** Ce qui empêche cette lettre d'être au courrier (lettre par entreprise, par la poste, complète, jamais partie). */
function refus(l: LettreLue | null): string | null {
  if (!l || l.kind !== "prise_de_contact") return "Lettre introuvable.";
  if (l.status === "envoye" || l.sent_at) return "Cette lettre est déjà partie.";
  if (l.status === "ignore") return "Cette lettre a été écartée.";
  return refusCourrier({ ...l, cover_letter: texteDeLaLettre(l.content) });
}

/** « Mettre au courrier à poster » : la lettre complète, par la poste, devient prête et rejoint le courrier à poster. */
export async function mettreAuCourrier(supabase: Client, draftId: string): Promise<{ error?: string; message?: string; projectId?: string }> {
  const l = await lire(supabase, draftId);
  const r = refus(l);
  if (r) return { error: r };
  if (l!.status === "pret") return { message: "Déjà dans le courrier à poster.", projectId: l!.project_id };
  const { data, error } = await supabase
    .from("offer_drafts")
    .update({ status: "pret" })
    .eq("id", draftId)
    .eq("status", "brouillon")
    .is("sent_at", null)
    .select("id");
  if (error) return { error: "Enregistrement impossible." };
  if (!data?.length) return { error: "La lettre a changé entre-temps : rechargez la page." };
  return { message: "Ajoutée au courrier à poster.", projectId: l!.project_id };
}

/** « Retirer du courrier » : la lettre redevient un brouillon. */
export async function retirerDuCourrier(supabase: Client, draftId: string): Promise<{ error?: string; message?: string; projectId?: string }> {
  const { data, error } = await supabase
    .from("offer_drafts")
    .update({ status: "brouillon" })
    .eq("id", draftId)
    .eq("kind", "prise_de_contact")
    .eq("channel", "courrier")
    .eq("status", "pret")
    .is("sent_at", null)
    .select("project_id");
  if (error) return { error: "Enregistrement impossible." };
  if (!data?.length) return { error: "Cette lettre n'est plus dans le courrier à poster." };
  return { message: "Retirée du courrier.", projectId: data[0].project_id };
}

/**
 * « Oui, postée » d'une lettre par entreprise : seulement une lettre du courrier à poster (prête, par la poste, complète), que
 * la fenêtre fermée ou un message commun n'empêchent pas (draft_readiness : seules ces causes comptent ; « il manque le
 * destinataire » ne vaut pas pour une lettre par la poste, qui n'a pas d'e-mail). L'envoi est noté comme « Oui, il est
 * parti » (recordDraftSent : envoyée, suivi en attente, relance datée), puis « par courrier ».
 */
export async function noterPostee(supabase: Client, draftId: string): Promise<{ error?: string; message?: string; projectId?: string }> {
  const l = await lire(supabase, draftId);
  const r = refus(l);
  if (r) return { error: r };
  if (l!.status !== "pret") return { error: "Cette lettre n'est pas dans le courrier à poster." };
  const { data: lignes, error } = await supabase.rpc("draft_readiness", { p_today: todayZurich(), p_draft: draftId });
  if (error) return { error: "Vérification de la lettre impossible : réessayez." };
  const ligne = lignes?.[0] as ReadinessRow | undefined;
  const bloque = ligne ? draftBlockers(ligne).find((c) => c.cause === "fenetre" || c.cause === "message_commun") : undefined;
  if (bloque) return { error: bloque.cause === "fenetre" ? "L'enquête est close : cette lettre ne part plus." : "Un message commun part déjà pour ce chantier." };
  const commun = await commonMessageBlocker(supabase, l!.project_id, l!.company_id);
  if (commun) return { error: commun };
  const note = await recordDraftSent(supabase, draftId);
  if (note.error) return { error: note.error };
  await supabase.from("offer_drafts").update({ sent_via: "courrier" }).eq("id", draftId).eq("status", "envoye").is("sent_via", null);
  return { message: note.message, projectId: l!.project_id };
}
