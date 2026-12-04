import { refusEnvoiNePlusContacter } from "@/architects/ne-plus-contacter";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { shortDate, todayZurich } from "@/lib/format";
import { refusCourrier } from "./canal";
import { refusDesCrochets } from "./crochets";
import { departAEcrire } from "./depart";
import { refusCarteAuDepart } from "@/companies/carte-depart";
import type { FicheCarte } from "@/companies/carte";
import { dateEncorePrevue, relanceChoisie, relanceProposee } from "./relance";
import { draftBlockers, type ReadinessRow } from "./readiness";
import { commonMessageBlocker } from "./send";

// Les lettres par entreprise qui partent par la poste (accord du patron du 16.11.2026), dans « Courrier à poster », comme le
// faisaient les messages communs : « Mettre au courrier à poster » (la lettre devient « prête » : c'est son état « dans le
// courrier »), « Retirer du courrier » (de nouveau « brouillon »), puis « Oui, postée » (l'envoi est noté comme un envoi par la
// messagerie, par la poste : le suivi démarre, « par courrier » dans la même écriture). La lettre imprimée est le même PDF que celui des messages communs (même
// modèle : src/contacts/letters.tsx). Aucun nom ni aucune adresse dans un journal ou un message d'erreur.

type Client = SupabaseClient<Database>;

const COLONNES = "id, kind, status, channel, recipient_kind, recipient_name, recipient_address, recipient_email, sent_at, send_error, content, project_id, company_id";

type LettreLue = {
  id: string;
  kind: string;
  status: string;
  channel: string | null;
  /** « architecte », « requerant », « proprietaire » ; absent d'une lecture ancienne : la lettre compte comme adressée à l'architecte. */
  recipient_kind?: string | null;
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
  const texte = texteDeLaLettre(l.content);
  const r = refusCourrier({ ...l, cover_letter: texte });
  if (r) return r;
  // Refus de dernier recours : un crochet resté dans la lettre (« [Nom du signataire] »), quoi qu'en dise la base.
  return refusDesCrochets([texte]);
}

const ENQUETE_CLOSE = "L'enquête est close : cette lettre ne part plus.";
const COMMUN = "Un message commun part déjà pour ce chantier.";

/** Ce que draft_readiness dit de la fenêtre et du message commun d'une lettre encore ouverte ; null : rien ne s'y oppose. */
async function refusFenetre(supabase: Client, draftId: string): Promise<string | null> {
  const { data: lignes, error } = await supabase.rpc("draft_readiness", { p_today: todayZurich(), p_draft: draftId });
  if (error) return "Vérification de la lettre impossible : réessayez.";
  const ligne = lignes?.[0] as ReadinessRow | undefined;
  const bloque = ligne ? draftBlockers(ligne).find((c) => c.cause === "fenetre" || c.cause === "message_commun") : undefined;
  if (!bloque) return null;
  return bloque.cause === "fenetre" ? ENQUETE_CLOSE : COMMUN;
}

/**
 * Tout ce qui empêche une lettre d'être au courrier à poster, imprimée ou notée postée : lettre incomplète (refusCourrier),
 * déjà partie ou écartée, enquête close, message commun de la même entreprise pour le même chantier encore ouvert ou « à
 * imprimer » (jamais deux lettres au même destinataire pour le même chantier) ; null : elle peut.
 */
export async function refusDuCourrier(supabase: Client, l: LettreLue | null): Promise<string | null> {
  const r = refus(l);
  if (r || !l) return r ?? "Lettre introuvable.";
  // L'en-tête et la signature viennent de la carte de l'entreprise : sans adresse, moyen de la joindre, signataire et fonction,
  // la lettre ne va ni au courrier ni à l'impression (S3).
  const { data: fiche, error: erreurFiche } = await supabase
    .from("companies")
    .select("name, short_name, legal_name, address, base_locality, phone, email, signatory_name, signatory_role, signature, activity_description, cfc_codes, website")
    .eq("id", l.company_id)
    .maybeSingle();
  if (erreurFiche) return "Lecture de la carte de l'entreprise impossible : réessayez.";
  if (!fiche) return "Entreprise introuvable.";
  const carte = refusCarteAuDepart(fiche as unknown as FicheCarte, "courrier");
  if (carte) return carte;
  const fenetre = await refusFenetre(supabase, l.id);
  if (fenetre) return fenetre;
  // « Ne plus contacter » : pas de lettre par la poste à un architecte marqué (une lettre au requérant, elle, part).
  const marque = await refusEnvoiNePlusContacter(supabase, { projectId: l.project_id, kind: l.kind, recipientKind: l.recipient_kind, email: l.recipient_email });
  if (marque) return marque;
  return commonMessageBlocker(supabase, l.project_id, l.company_id);
}

/**
 * Les lettres par la poste « prêtes » (au courrier) vérifiées une à une : celles qui s'impriment, et pour les autres, la raison
 * (liste de « Courrier à poster », route du PDF). Une lettre déjà postée (réimpression) n'est pas revérifiée.
 */
export async function verifierLettresAuCourrier(supabase: Client, lettres: readonly LettreLue[]): Promise<Map<string, string | null>> {
  const verdicts = await Promise.all(
    lettres.map(async (l) => [l.id, l.status === "envoye" && l.sent_at ? null : await refusDuCourrier(supabase, l)] as const),
  );
  return new Map(verdicts);
}

/** Les colonnes d'une lettre que refusDuCourrier lit. */
export const COLONNES_LETTRE = COLONNES;
export type { LettreLue };

/** « Mettre au courrier à poster » : la lettre complète, par la poste, devient prête et rejoint le courrier à poster. */
export async function mettreAuCourrier(supabase: Client, draftId: string): Promise<{ error?: string; message?: string; projectId?: string }> {
  const l = await lire(supabase, draftId);
  const r = await refusDuCourrier(supabase, l);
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
 * parti » (envoyée, suivi en attente, relance datée), et « par courrier », en une seule écriture.
 */
export async function noterPostee(
  supabase: Client,
  draftId: string,
  relance?: string | null,
): Promise<{ error?: string; message?: string; projectId?: string }> {
  const choisie = relanceChoisie(relance);
  if ("error" in choisie) return { error: choisie.error };
  const l = await lire(supabase, draftId);
  const r = refus(l);
  if (r) return { error: r };
  if (l!.status !== "pret") return { error: "Cette lettre n'est pas dans le courrier à poster." };
  const bloque = await refusDuCourrier(supabase, l);
  if (bloque) return { error: bloque };
  // L'envoi noté et la marque « par courrier » dans la même écriture (comme recordDraftSent : envoyée, suivi en attente,
  // relance datée), seulement si la lettre est encore au courrier, jamais partie.
  const { data: suivi } = await supabase
    .from("offer_drafts")
    .select("kind, content, recipient_name, recipient_civilite, outcome, next_action_on, projects(kind, offer_deadline, inquiry_end, commune)")
    .eq("id", draftId)
    .maybeSingle();
  const now = new Date().toISOString();
  // La relance : la date choisie, sinon celle déjà posée, sinon la règle de la poste (dix jours et trois de plus, ou la veille de
  // la fin de l'enquête : src/offers/relance.ts).
  const prevue = dateEncorePrevue(suivi?.next_action_on);
  const nextActionOn = choisie.date ?? prevue ?? relanceProposee("courrier", suivi?.projects ?? null);
  // La formule d'appel et la politesse imprimées, gardées dans la même écriture que le départ (la lettre partie se réimprime
  // telle quelle : depart.ts).
  const depart = suivi ? departAEcrire(suivi, "lettre") : {};
  const { data: ecrit, error } = await supabase
    .from("offer_drafts")
    .update({
      status: "envoye",
      sent_at: now,
      send_error: null,
      sent_via: "courrier",
      ...(suivi?.outcome ? {} : { outcome: "en_attente", outcome_updated_at: now }),
      ...(prevue && !choisie.date ? {} : { next_action_on: nextActionOn }),
      ...depart,
    })
    .eq("id", draftId)
    .eq("status", "pret")
    .is("sent_at", null)
    .select("id");
  if (error) return { error: "Enregistrement impossible : la lettre n'est pas notée postée. Réessayez." };
  if (!ecrit?.length) return { error: "La lettre a changé entre-temps : rechargez la page." };
  const day = shortDate(nextActionOn) ?? nextActionOn;
  return { message: `Postée. Prochaine action le ${day}${day.endsWith(".") ? "" : "."}`, projectId: l!.project_id };
}
