"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ecarterRelancesAValider } from "@/followups/ecarter";
import { requireUser } from "@/lib/auth";
import { UUID_RE, isIsoDay } from "@/lib/validation";
import { OUTCOME_CODES, nextMilestones, nextQuoteMilestones, parseChf, type OutcomeState } from "@/offers/outcomes";
import { isSignedOnline } from "@/quotes/amounts";
import { PLUS_DE_RELANCE, refusDeRelance, refusDuSuivi } from "@/quotes/garde-envoi";
import { avecTrace, traceSiChange } from "@/quotes/montant-final";

type OutcomeFields = { outcome: string; outcome_amount: number | null; outcome_note: string | null; next_action_on: string | null };

/** Champs du formulaire de suivi, contrôlés ; le même formulaire sert aux envois d'offres et aux devis sur plans. */
function readOutcomeForm(formData: FormData): { error: string } | { fields: OutcomeFields } {
  const outcome = String(formData.get("outcome") ?? "");
  if (!OUTCOME_CODES.includes(outcome)) return { error: "Choisissez un résultat." };
  const amount = parseChf(String(formData.get("outcome_amount") ?? ""));
  if (amount !== null && (Number.isNaN(amount) || amount < 0)) {
    return { error: "Montant invalide : indiquez un nombre en CHF, par exemple 12'500." };
  }
  const note = String(formData.get("outcome_note") ?? "").trim();
  if (note.length > 2000) return { error: "La note est trop longue (2000 caractères au maximum)." };
  const nextAction = String(formData.get("next_action_on") ?? "").trim();
  if (nextAction && !isIsoDay(nextAction)) return { error: "Date de la prochaine action invalide." };
  return { fields: { outcome, outcome_amount: amount, outcome_note: note || null, next_action_on: nextAction || null } };
}

/**
 * Enregistre la suite donnée à un envoi : résultat, montant, note et prochaine action. Pour un message commun, les lignes
 * des autres entreprises suivent le même résultat (comptes par entreprise justes) ; montant et prochaine action restent
 * sur la ligne de l'entreprise signataire, la seule affichée dans le suivi. Le passage à « Gagné » ouvre « Affaire gagnée ».
 */
export async function updateOutcome(draftId: string, _prev: OutcomeState, formData: FormData): Promise<OutcomeState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(draftId)) return { error: "Envoi introuvable." };

  const form = readOutcomeForm(formData);
  if ("error" in form) return { error: form.error };

  const { data: draft } = await supabase
    .from("offer_drafts")
    .select("status, outcome, replied_at, quoted_at, contact_id, group_member")
    .eq("id", draftId)
    .maybeSingle();
  if (!draft) return { error: "Envoi introuvable." };
  if (draft.status !== "envoye") return { error: "Seuls les envois peuvent être suivis." };
  if (draft.group_member) return { error: "Suivez ce message commun sur la carte de l'entreprise qui l'a signé." };

  const now = new Date().toISOString();
  const milestones = nextMilestones(draft, form.fields.outcome, now);
  // outcome_updated_at sert de date du gain (mois gagné, « Noté gagné le ») : une note réenregistrée sur un gain ne la déplace pas.
  const stamp = draft.outcome === "gagne" && form.fields.outcome === "gagne" ? {} : { outcome_updated_at: now };
  const { error } = await supabase
    .from("offer_drafts")
    .update({ ...form.fields, ...stamp, ...milestones })
    .eq("id", draftId);
  if (error) return { error: "Enregistrement impossible." };
  // Gagné ou perdu : plus aucune relance proposée ne reste à envoyer (relecture du lot « ce qui manque », bloquant 1).
  if (form.fields.outcome === "gagne" || form.fields.outcome === "perdu") await ecarterRelancesAValider(supabase, draftId);
  const members = draft.contact_id
    ? await supabase
        .from("offer_drafts")
        .update({ outcome: form.fields.outcome, outcome_note: form.fields.outcome_note, ...stamp, ...milestones })
        .eq("contact_id", draft.contact_id)
        .eq("group_member", true)
        .eq("status", "envoye")
    : null;
  revalidatePath("/suivi");
  revalidatePath("/statistiques");
  revalidatePath("/");
  if (members?.error) return { error: "Enregistré pour l'entreprise signataire, mais pas pour les autres entreprises du message commun." };
  // Hors de tout try : redirect lève une exception que Next transforme en navigation.
  if (form.fields.outcome === "gagne" && draft.outcome !== "gagne") redirect(`/gagne/envoi/${draftId}`);
  return { message: "Enregistré." };
}

/**
 * Même suivi pour un devis sur plans envoyé au client (colonnes de suivi modifiables par l'équipe) ; « Gagné » ouvre « Affaire
 * gagnée ». Devis signé en ligne (signature de la dernière version envoyée) : le montant reçu est ignoré, outcome_amount reste
 * le HT signé (Suivi, mur, accueil et outcome_stats donnent ainsi le même montant). Rouvert puis renvoyé dans une nouvelle
 * version, il attend une nouvelle signature : son montant se change de nouveau.
 */
export async function updateQuoteOutcome(quoteId: string, _prev: OutcomeState, formData: FormData): Promise<OutcomeState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };

  const form = readOutcomeForm(formData);
  if ("error" in form) return { error: form.error };

  const { data: quote } = await supabase
    .from("quotes")
    .select("company_id, outcome, outcome_amount, sent_at, sent_version, replied_at, quoted_at, accepted_at, accepted_version, signed_on_paper_on")
    .eq("id", quoteId)
    .maybeSingle();
  if (!quote) return { error: "Devis introuvable." };
  if (!quote.sent_at) return { error: "Seuls les devis envoyés au client peuvent être suivis." };
  // Signé (en ligne ou sur papier) : il reste « Gagné », jamais remis à « Devis envoyé » (la base le refuse aussi, 240000).
  const signe = refusDuSuivi(quote, form.fields.outcome);
  if (signe) return { error: signe };
  // Signé (en ligne dans la version envoyée, ou sur papier) : plus de date de relance (la base la refuse aussi, YZ010).
  const signeDansLaVersion = (quote.accepted_at !== null && quote.accepted_version === quote.sent_version) || quote.signed_on_paper_on !== null;
  if (signeDansLaVersion && form.fields.next_action_on) return { error: PLUS_DE_RELANCE };

  const fields: Partial<OutcomeFields> = { ...form.fields };
  if (isSignedOnline(quote)) delete fields.outcome_amount;
  const now = new Date().toISOString();
  // Même règle que pour les envois : la date du gain noté à la main reste celle du passage à « Gagné ».
  const stamp = quote.outcome === "gagne" && form.fields.outcome === "gagne" ? {} : { outcome_updated_at: now };
  // Un montant changé ici est une saisie à la main (gardée aux envois suivants, datée) ; le même montant réenregistré tel
  // quel par la feuille ne change pas son origine (formes-base.md, u).
  const trace = "outcome_amount" in fields ? traceSiChange(quote.outcome_amount, fields.outcome_amount ?? null) : {};
  const { error } = await avecTrace((garder) =>
    supabase
      .from("quotes")
      .update({ ...fields, ...stamp, ...nextQuoteMilestones(quote, form.fields.outcome, now), ...(garder ? trace : {}) })
      .eq("id", quoteId),
  );
  if (error) return { error: refusDeRelance(error, "Enregistrement impossible.") };
  revalidatePath("/suivi");
  revalidatePath("/statistiques");
  revalidatePath("/");
  revalidatePath(`/entreprises/${quote.company_id}/devis/${quoteId}`);
  if (form.fields.outcome === "gagne" && quote.outcome !== "gagne") redirect(`/gagne/devis/${quoteId}`);
  return { message: "Enregistré." };
}
