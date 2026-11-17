import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { isIsoDay, UUID_RE } from "@/lib/validation";
import { DEVIS_SIGNE, estSigne } from "./garde-envoi";
import { ENVOI_A_CONFIRMER } from "./postes";
import { prochaineRelanceDuDevis } from "./prochaine-relance";
import { phraseDuRefus } from "./refus-de-la-base";

// « Abandonner ce devis » sur un devis envoyé (troisième vague) : il est classé perdu, avec une raison facultative
// (quotes.lost_reason, interne), sans toucher la note ni le montant du suivi (ce que faisait updateQuoteOutcome). Plus de
// relance (prochaine action retirée). « Annuler » remet exactement ce qui était là. Un devis signé ne s'abandonne pas.

type Client = SupabaseClient<Database>;

/** Ce qu'il faut rendre à annulerLAbandon pour « Annuler ». */
export type AvantAbandon = { outcome: string | null; date: string | null; raison: string | null; prochaine: string | null };

const RESULTATS = ["en_attente", "reponse", "visite", "devis"];

export async function abandonnerDevis(supabase: Client, quoteId: string, raison?: string | null): Promise<{ error: string } | { avant: AvantAbandon; companyId: string }> {
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const texte = typeof raison === "string" ? raison.replace(/\s+/g, " ").trim() : "";
  if (texte.length > 500) return { error: "La raison est trop longue (500 caractères au maximum)." };
  const { data: q } = await supabase
    .from("quotes")
    .select("company_id, status, outcome, outcome_updated_at, lost_reason, next_action_on, accepted_at, signed_on_paper_on")
    .eq("id", quoteId)
    .maybeSingle();
  if (!q) return { error: "Devis introuvable." };
  if (estSigne(q) || q.outcome === "gagne") return { error: DEVIS_SIGNE };
  if (q.outcome === "perdu") return { error: "Ce devis est déjà classé perdu." };
  const { data: reservation } = await supabase.from("quote_send_reservations").select("quote_id").eq("quote_id", quoteId).maybeSingle();
  if (reservation) return { error: ENVOI_A_CONFIRMER };
  const ecrire = supabase
    .from("quotes")
    .update({ outcome: "perdu", outcome_updated_at: new Date().toISOString(), lost_reason: texte || null, next_action_on: null })
    .eq("id", quoteId)
    .is("accepted_at", null);
  const { data, error } = await (q.outcome === null ? ecrire.is("outcome", null) : ecrire.eq("outcome", q.outcome)).select("id");
  if (error) return { error: phraseDuRefus(error) ?? "Enregistrement impossible. Réessayez." };
  if (!data?.length) return { error: "Ce devis a changé entre-temps : rechargez la page." };
  return { avant: { outcome: q.outcome, date: q.outcome_updated_at, raison: q.lost_reason, prochaine: q.next_action_on }, companyId: q.company_id };
}

/** « Annuler » : le devis reprend son résultat, sa date, sa raison et sa prochaine action d'avant, s'il est toujours perdu. */
/** Ce qu'il faut remettre (l'état d'avant l'abandon) est illisible. */
const ILLISIBLE = "l'état d'avant l'abandon est illisible. Rechargez la page.";

export async function annulerAbandon(supabase: Client, quoteId: string, avant: AvantAbandon): Promise<{ error: string } | { companyId: string }> {
  // Refus lus derrière « Annulation impossible : » (message de retour du kit) : minuscule, pas de deux-points dedans.
  if (!UUID_RE.test(quoteId)) return { error: "devis introuvable." };
  if (!avant || (avant.outcome !== null && !RESULTATS.includes(avant.outcome))) return { error: ILLISIBLE };
  if (avant.date !== null && Number.isNaN(Date.parse(avant.date))) return { error: ILLISIBLE };
  if (avant.prochaine !== null && !isIsoDay(avant.prochaine)) return { error: ILLISIBLE };
  if (avant.raison !== null && (typeof avant.raison !== "string" || avant.raison.length > 500)) return { error: ILLISIBLE };
  const { data, error } = await supabase
    .from("quotes")
    .update({ outcome: avant.outcome, outcome_updated_at: avant.date, lost_reason: avant.raison, next_action_on: avant.prochaine })
    .eq("id", quoteId)
    .eq("outcome", "perdu")
    .select("company_id");
  if (error) return { error: "l'enregistrement n'a pas pu se faire. Réessayez." };
  if (!data?.length) return { error: "le devis a changé depuis. Rien n'a été annulé." };
  return { companyId: data[0].company_id };
}

/**
 * « Le remettre en cours » pour tout devis perdu, envoyé ou non (pas seulement juste après l'abandon, sans `avant`) : un
 * devis parti revient « Devis envoyé » (sans date de relance : à dater), un devis jamais parti revient « À finir ». La
 * raison de l'abandon est effacée. Jamais un devis signé (en ligne ou sur papier).
 */
export async function remettreDevisEnCours(
  supabase: Client,
  quoteId: string,
  aujourdhui = todayZurich(),
): Promise<{ error: string } | { companyId: string; envoye: boolean }> {
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const { data: q } = await supabase
    .from("quotes")
    .select("company_id, outcome, sent_at, sent_channel, accept_until, validity_days, accepted_at, signed_on_paper_on, companies(quote_validity_days)")
    .eq("id", quoteId)
    .maybeSingle();
  if (!q) return { error: "Devis introuvable." };
  if (estSigne(q)) return { error: DEVIS_SIGNE };
  if (q.outcome !== "perdu") return { error: "Ce devis n'est pas classé perdu." };
  const envoye = q.sent_at !== null;
  const { data, error } = await supabase
    .from("quotes")
    // Déjà parti : sa prochaine relance est reprévue comme à l'envoi (prochaineRelanceDuDevis) ; pas parti : aucune.
    .update({
      outcome: envoye ? "devis" : null,
      outcome_updated_at: new Date().toISOString(),
      lost_reason: null,
      next_action_on: envoye ? prochaineRelanceDuDevis(aujourdhui, q, q.companies?.quote_validity_days) : null,
    })
    .eq("id", quoteId)
    .eq("outcome", "perdu")
    .is("accepted_at", null)
    .select("id");
  if (error) return { error: phraseDuRefus(error) ?? "Enregistrement impossible. Réessayez." };
  if (!data?.length) return { error: "Ce devis a changé entre-temps : rechargez la page." };
  return { companyId: q.company_id, envoye };
}
