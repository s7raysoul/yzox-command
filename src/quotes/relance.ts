import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { longDate } from "@/lib/format";
import { isEmail, UUID_RE } from "@/lib/validation";
import { ENVOI_EN_COURS } from "@/offers/texte-envoi";
import { chantierEcrit } from "./chantier-ecrit";
import { withAcceptLinkLine } from "./email";
import { DEVIS_SIGNE, refusDeRelance, signePourLaRelance } from "./garde-envoi";
import { relancePlusAValider } from "@/followups/apres-coup";

// « Relancer » un devis à la demande du patron (troisième vague) : la relance est préparée, jamais envoyée ici. Elle attend
// dans À valider comme celle du matin, et part par le seul chemin protégé (src/followups/send.ts : réservation, refus des
// crochets) après le geste du patron. Texte fixe, sans appel à l'IA. Une relance déjà « à valider » pour ce devis est
// rendue telle quelle ; sinon une ligne « a_la_demande » (une par devis : réutilisée après un envoi).

type Client = SupabaseClient<Database>;

/** Refus de « Relancer » pendant l'envoi de la relance de ce devis (sa réservation porte la marque « Envoi en cours »). */
export const RELANCE_EN_COURS_D_ENVOI = "Une relance de ce devis est en cours d'envoi : attendez quelques minutes.";

/** Filtre PostgREST (.or) : la relance ne porte pas la marque d'un envoi en cours (une erreur nulle compte : « neq » seul l'exclurait). */
export const PAS_EN_COURS_D_ENVOI = `send_error.is.null,send_error.neq."${ENVOI_EN_COURS}"`;

/** Le texte proposé (le patron le relit et le change avant l'envoi) ; la signature de l'entreprise s'ajoute à l'envoi. */
export function texteDeRelance(q: { number: string; title: string; client_name?: string | null; sent_at: string; sent_channel: string | null; sent_subject: string | null }) {
  // Sans chantier indiqué (le titre ne redit que le client), ni l'objet ni le message ne redisent le client (point A).
  const chantier = chantierEcrit(q.title, q.client_name);
  const quand = `${q.sent_channel === "main_propre" ? "remis" : "envoyé"} le ${longDate(q.sent_at)}`;
  return {
    subject: (q.sent_subject ? `Re : ${q.sent_subject}` : `Relance — devis n° ${q.number}${chantier ? ` – ${chantier}` : ""}`).slice(0, 200),
    // La ligne du lien (« [lien d'acceptation] ») devient le lien à l'envoi, ou disparaît s'il ne permet plus de signer.
    body: withAcceptLinkLine(
      `Bonjour,\n\nNous revenons vers vous au sujet de notre devis n° ${q.number}${chantier ? ` pour ${chantier}` : ""}, ${quand}.\n\n` +
        "Avez-vous pu en prendre connaissance ? Nous restons volontiers à votre disposition pour répondre à vos questions ou pour l'adapter.\n\n" +
        "Meilleures salutations",
    ),
  };
}

export async function preparerRelance(
  supabase: Client,
  quoteId: string,
): Promise<{ error: string; telephone?: string; relire?: boolean } | { followUpId: string; companyId: string }> {
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const { data: q } = await supabase
    .from("quotes")
    .select("company_id, number, title, status, version, sent_at, sent_version, sent_channel, sent_subject, sent_to, client_name, client_email, client_phone, outcome, replied_at, accepted_at, accepted_version, signed_on_paper_on")
    .eq("id", quoteId)
    .maybeSingle();
  if (!q) return { error: "Devis introuvable." };
  // La règle de la base : signé dans la version envoyée, ou sur papier (une v2 qui attend sa signature se relance).
  if (signePourLaRelance(q) || q.outcome === "gagne") return { error: DEVIS_SIGNE };
  if (q.outcome === "perdu") return { error: "Ce devis est classé perdu : il n'y a plus rien à relancer." };
  if (!q.sent_at || q.status !== "done") return { error: "Ce devis n'est pas encore parti : envoyez-le d'abord." };
  if (q.outcome !== "devis" || q.replied_at) return { error: "Le devis n'attend plus de réponse du client (réponse ou visite notée dans le suivi)." };
  if (q.sent_version !== q.version) return { error: "Le devis a été corrigé depuis l'envoi : renvoyez-le au client avant de le relancer." };
  const destinataire = [q.sent_to, q.client_email].find((e) => isEmail(e)) ?? null;
  if (!destinataire) {
    // Le téléphone du client, quand il est connu : l'écran propose « L'appeler ».
    const telephone = q.client_phone?.replace(/\s+/g, " ").trim();
    return { error: "Aucune adresse e-mail pour ce client : relancez-le par téléphone.", ...(telephone ? { telephone } : {}) };
  }

  const { data: existantes } = await supabase.from("follow_ups").select("id, reason, status, send_error").eq("quote_id", quoteId);
  const enAttente = (existantes ?? []).find((f) => f.status === "a_valider");
  if (enAttente) return { followUpId: enAttente.id, companyId: q.company_id };
  const texte = texteDeRelance({ ...q, sent_at: q.sent_at });
  const aLaDemande = (existantes ?? []).find((f) => f.reason === "a_la_demande");
  if (aLaDemande) {
    if (aLaDemande.send_error === ENVOI_EN_COURS) return { error: RELANCE_EN_COURS_D_ENVOI };
    // La relance à la demande déjà partie (ou écartée) est réutilisée : de nouveau à valider, avec le nouveau texte. Jamais une
    // relance en train de partir (réservée par sendFollowUp entre la lecture et cette écriture) : la condition est dans
    // l'écriture même, sinon son texte et sa date d'envoi seraient effacés pendant l'envoi. Écartée par « Ne pas relancer » :
    // la demande du patron la reprend (la session de l'utilisateur, jamais la clé de service : follow_ups_reprise_garde
    // n'arrête que la reprise d'office de la tâche du matin).
    const { data, error } = await supabase
      .from("follow_ups")
      .update({ status: "a_valider", sent_at: null, send_error: null, recipient_email: destinataire, ...texte })
      .eq("id", aLaDemande.id)
      .neq("status", "a_valider")
      .or(PAS_EN_COURS_D_ENVOI)
      .select("id");
    if (!error && !data?.length) {
      // Rien n'est écrit : relue, la relance dit pourquoi (en train de partir, ou déjà remise à valider par un autre geste).
      const { data: relue } = await supabase.from("follow_ups").select("status, send_error").eq("id", aLaDemande.id).maybeSingle();
      if (relue?.send_error === ENVOI_EN_COURS) return { error: RELANCE_EN_COURS_D_ENVOI };
      if (relue?.status === "a_valider") return { followUpId: aLaDemande.id, companyId: q.company_id };
    }
    // Refusée quand même par la base (une course) : sa phrase « après coup », et l'écran se relit.
    if (error && relancePlusAValider(error.message)) return { error: error.message as string, relire: true };
    if (error || !data?.length) return { error: refusDeRelance(error, "Préparation de la relance impossible : rechargez la page.") };
    return { followUpId: aLaDemande.id, companyId: q.company_id };
  }
  const { data, error } = await supabase
    .from("follow_ups")
    .insert({ quote_id: quoteId, reason: "a_la_demande", status: "a_valider", recipient_email: destinataire, ...texte })
    .select("id")
    .single();
  // Signé entre-temps : la base refuse la relance (YZ010, « Le client a signé ce devis : relance caduque. »).
  if (error || !data) return { error: refusDeRelance(error, "Préparation de la relance impossible. Réessayez.") };
  return { followUpId: data.id, companyId: q.company_id };
}
