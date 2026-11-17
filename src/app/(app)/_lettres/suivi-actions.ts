"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { noterLeSuivi } from "@/offers/suivi-serveur";
import { requireUser } from "@/lib/auth";
import { UUID_RE, isIsoDay } from "@/lib/validation";
import { lienDeLaLettre } from "@/lettres/lien-de-la-lettre";
import { OUTCOME_CODES, parseChf, type OutcomeState } from "@/offers/outcomes";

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
 * sur la ligne de l'entreprise signataire, la seule affichée dans le suivi. Le passage à « Gagné » ouvre la page de la lettre
 * ou de l'offre (le début des travaux s'y fixe).
 */
export async function updateOutcome(draftId: string, _prev: OutcomeState, formData: FormData): Promise<OutcomeState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(draftId)) return { error: "Envoi introuvable." };

  const form = readOutcomeForm(formData);
  if ("error" in form) return { error: form.error };

  const r = await noterLeSuivi(supabase, draftId, form.fields);
  if ("error" in r) return { error: r.error };
  // La lettre et son chantier, Chantiers, « Vos lettres et offres » (À relancer), les Statistiques et l'accueil.
  for (const path of [lienDeLaLettre(r.lettre), `/chantiers/${r.lettre.project_id}`, "/chantiers", "/lettres-et-offres", "/statistiques", "/"]) revalidatePath(path);
  if (r.membresEnErreur) return { error: "Enregistré pour l'entreprise signataire, mais pas pour les autres entreprises du message commun." };
  // Hors de tout try : redirect lève une exception que Next transforme en navigation.
  if (form.fields.outcome === "gagne" && r.avant !== "gagne") redirect(lienDeLaLettre(r.lettre));
  return { message: "Enregistré." };
}

