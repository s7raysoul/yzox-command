import type { SupabaseClient } from "@supabase/supabase-js";
import { parseSwissNumber } from "@/estimates/numbers";
import type { Database } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { isIsoDay, UUID_RE } from "@/lib/validation";
import { AUCUN_POSTE, DEVIS_SIGNE, estSigne, refusPrixManquant, sansPoste } from "./garde-envoi";
import { avecTrace, colonneAbsente, origineLue, traceDeSaisie, traceSiChange, type OrigineMontant } from "./montant-final";
import { phraseDuRefus } from "./refus-de-la-base";

// « Il l'a déjà signé sur le papier » (maquette validée, écran 23) et le suivi d'un devis : sa note interne et son montant
// final. Un devis signé sur papier passe en « Signés » (outcome « gagne ») et se verrouille comme un devis signé en ligne
// (quotes.signed_on_paper_on, formes-base.md, k) ; aucune preuve en ligne n'est fabriquée.

type Client = SupabaseClient<Database>;

function lireMontant(montant: unknown): { valeur: number | null } | { error: string } {
  if (montant === undefined || montant === null || String(montant).trim() === "") return { valeur: null };
  const n = parseSwissNumber(typeof montant === "number" ? montant : String(montant));
  if (n === null || !Number.isFinite(n) || n < 0 || n > 1_000_000_000) return { error: "Montant invalide : indiquez un montant en CHF, par exemple 2'098.35." };
  return { valeur: Math.round(n * 100) / 100 };
}

/** Signé sur papier pendant un envoi réservé : refusé (la base aussi, 20261117240000), la même phrase. */
export const ENVOI_EN_COURS_PAPIER = "Un envoi de ce devis est en cours : répondez d'abord s'il est parti.";

/**
 * Note qu'un devis a été signé sur papier, le jour donné (pas dans le futur, pas avant la création du devis), avec le
 * montant final HT s'il diffère (une saisie : gardée et datée) ; sinon le total du devis (il suit l'envoi). Refusé : devis
 * signé (en ligne, sur papier) ou déjà gagné, pas prêt, sans poste, prix manquant, envoi en suspens.
 */
export async function noterSigneSurPapier(
  supabase: Client,
  userId: string,
  quoteId: string,
  input: { date: string; montant?: string | number | null },
  aujourdhui = todayZurich(),
): Promise<{ error: string } | { companyId: string }> {
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const date = typeof input?.date === "string" ? input.date.trim() : "";
  if (!isIsoDay(date)) return { error: "Indiquez le jour de la signature." };
  if (date > aujourdhui) return { error: "La signature ne peut pas être dans le futur." };
  const montant = lireMontant(input?.montant);
  if ("error" in montant) return montant;
  const { data: q } = await supabase.from("quotes").select("company_id, status, version, positions, total, created_at, accepted_at, signed_on_paper_on, outcome").eq("id", quoteId).maybeSingle();
  if (!q) return { error: "Devis introuvable." };
  if (estSigne(q)) return { error: DEVIS_SIGNE };
  if (q.outcome === "gagne") return { error: "Ce devis est déjà noté signé." };
  if (q.status !== "done") return { error: "Le devis n'est pas prêt." };
  if (date < todayZurich(new Date(q.created_at))) return { error: "La signature ne peut pas être avant la création du devis." };
  if (sansPoste(q.positions)) return { error: AUCUN_POSTE.replace(" avant de l'envoyer. Rien n'est parti.", ".") };
  const sansPrix = refusPrixManquant(q.positions);
  if (sansPrix) return { error: sansPrix.error.replace(" avant d'envoyer le devis. Rien n'est parti.", ".") };
  const { data: reservation } = await supabase.from("quote_send_reservations").select("quote_id").eq("quote_id", quoteId).maybeSingle();
  if (reservation) return { error: ENVOI_EN_COURS_PAPIER };
  const outcome_amount = montant.valeur ?? (q.total === null ? null : Number(q.total));
  // Le montant tapé est une saisie (gardée, datée) ; sans montant, le total du devis (il suit l'envoi).
  const trace = montant.valeur !== null ? traceDeSaisie(montant.valeur) : { outcome_amount_origine: outcome_amount === null ? null : ("envoi" as const), outcome_amount_saisi_le: null };
  const { data, error } = await avecTrace((garder) =>
    supabase
      .from("quotes")
      .update({
        signed_on_paper_on: date,
        signed_on_paper_by: userId,
        outcome: "gagne",
        outcome_amount,
        ...(garder ? trace : {}),
        // La prochaine relance et les relances à valider : effacées par la base avec la signature (20261117260000).
        outcome_updated_at: new Date().toISOString(),
      })
      .eq("id", quoteId)
      .eq("version", q.version)
      .is("accepted_at", null)
      .select("id"),
  );
  // 22023 : les phrases de la base pour ce geste (« Le devis n'est pas prêt. », date dans le futur ou avant le devis).
  if (error) return { error: phraseDuRefus(error) ?? (error.code === "22023" && error.message ? error.message : "Enregistrement impossible. Réessayez.") };
  if (!data?.length) return { error: "Ce devis a changé entre-temps : rechargez la page." };
  return { companyId: q.company_id };
}

/** Ce que rend lireSuivi : la note, le montant final et son origine (« saisi le … », « repris du total envoyé », « d'avant »). */
export type SuiviLu = {
  note: string | null;
  montantFinal: number | null;
  /** null : pas de montant, ou base sans la trace (migration pas appliquée). */
  origineMontant: OrigineMontant | null;
  montantSaisiLe: string | null;
  signeSurPapierLe: string | null;
};

/** Le suivi d'un devis : note interne, montant final HT et son origine, jour de la signature sur papier. */
export async function lireSuivi(supabase: Client, quoteId: string): Promise<SuiviLu | null> {
  if (!UUID_RE.test(quoteId)) return null;
  const avec = await supabase
    .from("quotes")
    .select("outcome_note, outcome_amount, signed_on_paper_on, outcome_amount_origine, outcome_amount_saisi_le")
    .eq("id", quoteId)
    .maybeSingle();
  const lu = colonneAbsente(avec.error)
    ? (await supabase.from("quotes").select("outcome_note, outcome_amount, signed_on_paper_on").eq("id", quoteId).maybeSingle()).data
    : avec.data;
  if (!lu) return null;
  const trace = lu as { outcome_amount_origine?: unknown; outcome_amount_saisi_le?: string | null };
  return {
    note: lu.outcome_note,
    montantFinal: lu.outcome_amount === null ? null : Number(lu.outcome_amount),
    origineMontant: origineLue(trace.outcome_amount_origine),
    montantSaisiLe: trace.outcome_amount_saisi_le ?? null,
    signeSurPapierLe: lu.signed_on_paper_on,
  };
}

/**
 * Écrit la note interne (jamais chez le client) et/ou le montant final HT ; une clé absente ne change rien, `null` ou ""
 * l'efface. Permis aussi sur un devis signé (le suivi n'est pas verrouillé).
 */
export async function noterSuivi(supabase: Client, quoteId: string, input: { note?: string | null; montantFinal?: string | number | null }): Promise<{ error: string } | { companyId: string }> {
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const colonnes: { outcome_note?: string | null; outcome_amount?: number | null } = {};
  if (input?.note !== undefined) {
    const note = typeof input.note === "string" ? input.note.replace(/\r\n?/g, "\n").trim() : "";
    if (note.length > 2000) return { error: "La note est trop longue (2000 caractères au maximum)." };
    colonnes.outcome_note = note || null;
  }
  let trace = {};
  if (input?.montantFinal !== undefined) {
    const m = lireMontant(input.montantFinal);
    if ("error" in m) return m;
    // Même règle que le Suivi (traceSiChange) : « saisi » seulement si le montant change au centime ; le même montant
    // retapé autrement (« 2'098.35 », « 2098.35 ») n'est pas écrit, et continue de suivre les envois.
    const { data: actuel } = await supabase.from("quotes").select("company_id, outcome_amount").eq("id", quoteId).maybeSingle();
    if (!actuel) return { error: "Devis introuvable." };
    trace = traceSiChange(actuel.outcome_amount, m.valeur);
    if (Object.keys(trace).length > 0) colonnes.outcome_amount = m.valeur;
    else if (Object.keys(colonnes).length === 0) return { companyId: actuel.company_id };
  }
  if (Object.keys(colonnes).length === 0) return { error: "Rien à enregistrer." };
  const { data, error } = await avecTrace((garder) => supabase.from("quotes").update({ ...colonnes, ...(garder ? trace : {}) }).eq("id", quoteId).select("company_id"));
  if (error) return { error: phraseDuRefus(error) ?? "Enregistrement impossible. Réessayez." };
  if (!data?.length) return { error: "Devis introuvable." };
  return { companyId: data[0].company_id };
}
