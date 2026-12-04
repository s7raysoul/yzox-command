import { ENVOI_NE_PLUS_CONTACTER, refusEnvoiNePlusContacter } from "@/architects/ne-plus-contacter";
import { dateDeRelanceAEcrire } from "@/followups/send";
import type { SupabaseClient } from "@supabase/supabase-js";
import { callFollowUp, type CallResponse } from "@/contacts/send";
import type { Database } from "@/lib/database.types";
import { shortDate, todayZurich } from "@/lib/format";
import { aideMemoireDe } from "./draft";
import { draftBlockers, type ReadinessRow } from "./readiness";
import { RELANCE_MAX_JOURS, auJourOuvrable, relanceChoisie } from "./relance";
import { commonMessageBlocker } from "./send";
import { ENVOI_EN_COURS } from "./texte-envoi";

// « J'ai appelé » (lot 4) : une lettre par téléphone sort de « à faire » quand l'appel est noté, avec son résultat ; le suivi
// et la relance suivent, comme pour l'ancien message commun (contacts/send.ts, callFollowUp). Aucun texte écrit par l'IA, aucun
// envoi à un tiers.

type Client = SupabaseClient<Database>;

/** Les résultats d'un appel, tels que l'écran les propose. */
export const RESULTATS_APPEL = ["repondu", "messagerie", "pas_joint", "rappeler", "pas_interesse"] as const;
export type ResultatAppel = (typeof RESULTATS_APPEL)[number];

export const LIBELLES_RESULTAT: Record<ResultatAppel, string> = {
  repondu: "Il a répondu",
  messagerie: "Messagerie",
  pas_joint: "Personne n'a répondu",
  rappeler: "Rappeler le …",
  pas_interesse: "Pas intéressé",
};

// Les mêmes règles de suivi que l'ancien message commun (callFollowUp) : répondu → réponse, prochaine action dans 3 jours ;
// messagerie → toujours en attente, rappel dans 2 jours ; rappeler → la date choisie ; pas intéressé → perdu, plus d'action.
const REPONSE: Record<ResultatAppel, CallResponse> = { repondu: "interesse", messagerie: "injoignable", pas_joint: "injoignable", rappeler: "rappeler", pas_interesse: "pas_interesse" };

/**
 * Le résultat « pas_joint » (migration 20261116140000) : « Messagerie » et « Personne n'a répondu » ne notent plus la lettre
 * partie ; elle reste à faire, le chantier reste « Gardé », le rappel sort dans « À relancer ». Une base qui n'a pas encore la
 * migration refuse la valeur (contrainte offer_drafts_outcome_check, code 23514) : l'ancienne règle vaut alors (noté parti, en
 * attente, rappel dans deux jours), sans rien perdre.
 */
const REFUS_DE_LA_CONTRAINTE = "23514";
/** Le refus qui dit « la base n'a pas encore pas_joint » : la contrainte des résultats, nommée (jamais un autre refus). */
const refusPasJoint = (e: { code?: string; message?: string; details?: string } | null) =>
  !!e && e.code === REFUS_DE_LA_CONTRAINTE && /offer_drafts_outcome_check/.test(`${e.message ?? ""} ${e.details ?? ""}`);

/**
 * Note l'appel d'une lettre par téléphone : seulement une lettre par téléphone encore à faire (brouillon ou prête, jamais
 * partie ni en cours d'envoi), que la fenêtre fermée ou un message commun n'empêchent pas. Une seule écriture : envoyée, « par
 * téléphone », le résultat, la prochaine action et la note.
 */
export async function noterAppel(
  supabase: Client,
  draftId: string,
  { resultat, date }: { resultat: unknown; date?: unknown },
  aujourdhui = todayZurich(),
  { pasJoint = true }: { /** false : l'ancienne règle, sans essayer pas_joint. */ pasJoint?: boolean } = {},
): Promise<{ error?: string; message?: string; projectId?: string }> {
  if (typeof resultat !== "string" || !(RESULTATS_APPEL as readonly string[]).includes(resultat)) return { error: "Choisissez comment s'est passé l'appel." };
  // « Rappeler le … » : les mêmes bornes qu'une date de relance (de demain à six mois).
  if (resultat === "rappeler") {
    const choisie = relanceChoisie(date, aujourdhui);
    if ("error" in choisie || !choisie.date) return { error: `Choisissez la date du rappel, entre demain et dans ${RELANCE_MAX_JOURS} jours.` };
  }
  const suivi = callFollowUp(REPONSE[resultat as ResultatAppel], typeof date === "string" ? date : null, aujourdhui);
  if ("error" in suivi) return { error: suivi.error };

  const { data: d } = await supabase.from("offer_drafts").select("id, kind, channel, status, sent_at, send_error, project_id, company_id, recipient_kind").eq("id", draftId).maybeSingle();
  if (!d || d.kind !== "prise_de_contact") return { error: "Lettre introuvable." };
  if (d.channel !== "telephone") return { error: "Cette lettre ne part pas par téléphone." };
  if (d.sent_at || d.status === "envoye" || d.send_error === ENVOI_EN_COURS) return { error: "L'appel de cette lettre est déjà noté." };
  if (d.status !== "brouillon" && d.status !== "pret") return { error: "Cette lettre a été écartée." };
  const { data: lignes, error } = await supabase.rpc("draft_readiness", { p_today: aujourdhui, p_draft: draftId });
  if (error) return { error: "Vérification de la lettre impossible : réessayez." };
  const bloque = (lignes?.[0] as ReadinessRow | undefined) ? draftBlockers(lignes![0] as ReadinessRow).find((c) => c.cause === "fenetre" || c.cause === "message_commun") : undefined;
  if (bloque) return { error: bloque.cause === "fenetre" ? "L'enquête est close : l'appel n'est plus à faire." : "Un message commun part déjà pour ce chantier." };
  const commun = await commonMessageBlocker(supabase, d.project_id, d.company_id);
  if (commun) return { error: commun };
  // « Ne plus contacter » : pas d'appel à un architecte marqué.
  const marque = await refusEnvoiNePlusContacter(supabase, { projectId: d.project_id, kind: d.kind, recipientKind: d.recipient_kind, email: null });
  if (marque) return { error: marque };

  const now = new Date().toISOString();
  // Une date proposée (pas choisie) ne tombe pas un samedi ni un dimanche : au lundi (src/offers/relance.ts).
  const proposee = suivi.nextAction && resultat !== "rappeler" ? auJourOuvrable(suivi.nextAction) : suivi.nextAction;
  // « Personne n'a répondu » et sa date de rappel, « Rappeler le … » : pas sur un chantier écarté pour l'entreprise.
  const dateLue = await dateDeRelanceAEcrire(supabase, { ...d, outcome: null, next_action_on: null }, suivi.outcome, proposee);
  if ("error" in dateLue) return { error: dateLue.error };
  const prochaine = dateLue.date;
  if (pasJoint && (resultat === "messagerie" || resultat === "pas_joint")) {
    // Pas joint : la lettre reste à faire (ni partie, ni « par téléphone ») ; le rappel et la note seulement.
    const { data: note, error: noteError } = await supabase
      .from("offer_drafts")
      .update({ outcome: "pas_joint", outcome_updated_at: now, next_action_on: prochaine, ...(suivi.note ? { outcome_note: suivi.note } : {}) })
      .eq("id", draftId)
      .eq("channel", "telephone")
      .in("status", ["brouillon", "pret"])
      .is("sent_at", null)
      .select("id");
    if (!refusPasJoint(noteError)) {
      if (noteError) return { error: "Enregistrement impossible : l'appel n'est pas noté. Réessayez." };
      if (!note?.length) return { error: "La lettre a changé entre-temps : rechargez la page." };
      const jour = prochaine ? shortDate(prochaine, aujourdhui) : null;
      return { message: jour ? `Appel noté : pas joint. Rappel le ${jour}${jour.endsWith(".") ? "" : "."}` : "Appel noté : pas joint.", projectId: d.project_id };
    }
    // Base sans la migration : rien n'a été écrit ; l'ancienne règle ci-dessous.
  }
  const { data: ecrit, error: ecritError } = await supabase
    .from("offer_drafts")
    .update({
      status: "envoye",
      sent_at: now,
      sent_via: "telephone",
      send_error: null,
      outcome: suivi.outcome,
      outcome_updated_at: now,
      next_action_on: prochaine,
      ...(suivi.note ? { outcome_note: suivi.note } : {}),
    })
    .eq("id", draftId)
    // Toujours une lettre par téléphone au moment d'écrire (une correction du destinataire a pu changer sa façon de partir).
    .eq("channel", "telephone")
    .in("status", ["brouillon", "pret"])
    .is("sent_at", null)
    .select("id");
  if (ecritError) return { error: "Enregistrement impossible : l'appel n'est pas noté. Réessayez." };
  if (!ecrit?.length) return { error: "La lettre a changé entre-temps : rechargez la page." };
  const jour = prochaine ? shortDate(prochaine, aujourdhui) : null;
  return {
    message: jour ? `Appel noté. Prochaine action le ${jour}${jour.endsWith(".") ? "" : "."}` : "Appel noté : pas intéressé, plus d'action prévue.",
    projectId: d.project_id,
  };
}

/**
 * Tour 13, 6 : l'appel de relance d'une lettre déjà partie (postée, envoyée par e-mail, ou un premier appel noté) : ce qu'il faut
 * pour appeler — l'aide-mémoire de la lettre (jamais envoyé), le numéro (celui du destinataire, sinon celui de l'architecte
 * du chantier) et le nom. Lecture seule.
 */
export async function lireAppelDeRelance(
  supabase: Client,
  draftId: string,
): Promise<{ error: string } | { aideMemoire: { points: string[]; question: string } | null; telephone: string | null; nom: string | null }> {
  const { data: d } = await supabase
    .from("offer_drafts")
    .select("id, kind, status, sent_at, content, recipient_kind, recipient_name, recipient_phone, projects(architects(phone, ne_plus_contacter))")
    .eq("id", draftId)
    .maybeSingle();
  if (!d || d.kind !== "prise_de_contact") return { error: "Lettre introuvable." };
  if (!d.sent_at && d.status !== "envoye") return { error: "Cette lettre n'est pas encore partie : rien à relancer." };
  const fiche = (d.projects as { architects?: { phone?: string | null; ne_plus_contacter?: boolean } | null } | null)?.architects;
  // « Ne plus contacter » : ni numéro ni appel de relance vers un architecte marqué (la lettre au requérant, elle, se relance).
  if (fiche?.ne_plus_contacter === true && (d.recipient_kind === "architecte" || !d.recipient_kind)) return { error: ENVOI_NE_PLUS_CONTACTER };
  const architecte = fiche?.ne_plus_contacter === true ? null : (fiche?.phone ?? null);
  return {
    aideMemoire: aideMemoireDe(d.content as unknown as Record<string, unknown>),
    telephone: d.recipient_phone?.trim() || architecte?.trim() || null,
    nom: d.recipient_name?.trim() || null,
  };
}

/**
 * Tour 13, 6 : note l'appel de relance d'une lettre déjà partie (par la poste, par e-mail, ou un premier appel), avec son
 * résultat : les mêmes règles de suivi qu'un appel (callFollowUp) — répondu → réponse ; messagerie, personne → toujours en
 * attente, rappel ; « rappeler le … » → la date choisie ; pas intéressé → perdu. La lettre ne change pas (ni statut, ni texte,
 * ni date d'envoi) : seulement le suivi, et seulement si elle est encore telle qu'elle a été lue.
 */
export async function noterAppelDeRelance(
  supabase: Client,
  draftId: string,
  { resultat, date }: { resultat: unknown; date?: unknown },
  aujourdhui = todayZurich(),
): Promise<{ error?: string; message?: string; projectId?: string }> {
  if (typeof resultat !== "string" || !(RESULTATS_APPEL as readonly string[]).includes(resultat)) return { error: "Choisissez comment s'est passé l'appel." };
  if (resultat === "rappeler") {
    const choisie = relanceChoisie(date, aujourdhui);
    if ("error" in choisie || !choisie.date) return { error: `Choisissez la date du rappel, entre demain et dans ${RELANCE_MAX_JOURS} jours.` };
  }
  const suivi = callFollowUp(REPONSE[resultat as ResultatAppel], typeof date === "string" ? date : null, aujourdhui);
  if ("error" in suivi) return { error: suivi.error };
  const { data: d } = await supabase
    .from("offer_drafts")
    .select("id, kind, status, sent_at, send_error, group_member, outcome_note, project_id, company_id, updated_at")
    .eq("id", draftId)
    .maybeSingle();
  if (!d || d.kind !== "prise_de_contact") return { error: "Lettre introuvable." };
  if (d.status !== "envoye" || !d.sent_at) return { error: "Cette lettre n'est pas encore partie : notez d'abord son envoi (ou le premier appel)." };
  if (d.send_error === ENVOI_EN_COURS) return { error: "L'envoi de cette lettre n'est pas confirmé : répondez d'abord « Oui, elle est partie »." };
  if (d.group_member) return { error: "Cette lettre fait partie d'un message commun : notez l'appel sur la lettre de l'entreprise signataire." };
  const now = new Date().toISOString();
  const proposee = suivi.nextAction && resultat !== "rappeler" ? auJourOuvrable(suivi.nextAction) : suivi.nextAction;
  // Un rappel sur un chantier écarté pour l'entreprise : refusé (la phrase de la base).
  const dateLue = await dateDeRelanceAEcrire(supabase, { ...d, outcome: null, next_action_on: null }, suivi.outcome, proposee);
  if ("error" in dateLue) return { error: dateLue.error };
  const prochaine = dateLue.date;
  // La note s'ajoute à celle d'avant (« Pas joignable le 18 nov. »), jamais à sa place.
  const note = suivi.note ? [d.outcome_note?.trim(), suivi.note].filter(Boolean).join(" ") : undefined;
  const { data: ecrit, error } = await supabase
    .from("offer_drafts")
    .update({ outcome: suivi.outcome, outcome_updated_at: now, next_action_on: prochaine, ...(note ? { outcome_note: note } : {}) })
    .eq("id", draftId)
    .eq("updated_at", d.updated_at)
    .eq("status", "envoye")
    .select("id");
  if (error) return { error: "Enregistrement impossible : l'appel n'est pas noté. Réessayez." };
  if (!ecrit?.length) return { error: "La lettre a changé entre-temps : rechargez la page." };
  const jour = prochaine ? shortDate(prochaine, aujourdhui) : null;
  return {
    message: jour ? `Appel de relance noté. Prochaine action le ${jour}${jour.endsWith(".") ? "" : "."}` : "Appel de relance noté : pas intéressé, plus d'action prévue.",
    projectId: d.project_id,
  };
}
