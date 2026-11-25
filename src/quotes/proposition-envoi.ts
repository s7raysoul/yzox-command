import type { SupabaseClient } from "@supabase/supabase-js";
import { formatAmount, parseSwissNumber } from "@/estimates/numbers";
import type { Database } from "@/lib/database.types";
import { isEmail, UUID_RE } from "@/lib/validation";
import { quoteDetail } from "./accept";
import { dateDuDevis } from "./date-du-devis";
import { quoteEmail } from "./email";
import { COLONNES_D_ESSAI_DU_DEVIS, refusEssaiDuDevis } from "./garde-envoi";
import { quoteOptions } from "./positions";
import { derniersEnvois, renvoiCorrige } from "./renvoi-corrige";

// L'envoi proposé au moment où le panneau s'ouvre (B2) : relu dans la base à chaque ouverture, jamais celui du moment où la
// page a été chargée (« d'un montant de CHF 0.00 TTC », destinataire vide, ancien montant après une correction).

type Client = SupabaseClient<Database>;

export type PropositionEnvoi = {
  /** Version du devis lue : à renvoyer telle quelle à sendQuoteAction (un devis changé depuis est refusé). */
  version: number;
  destinataire: string;
  objet: string;
  message: string;
  /** TTC du devis de base (sans option), celui que le message annonce. */
  montantTTC: number;
  /** La date que portera le devis s'il part maintenant (AAAA-MM-JJ, heure suisse) : dateDuDevis. */
  date: string;
  /**
   * Ce renvoi est celui d'un devis corrigé (renvoiCorrige : contenu différent du dernier envoi du journal), lu au moment où
   * l'envoi s'ouvre. L'e-mail proposé le dit déjà ; le texte du lien le prend aussi : texteDuLien(…, { corrige }).
   */
  corrige: boolean;
};

const JOUR = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Zurich" });

export async function proposerEnvoi(supabase: Client, quoteId: string): Promise<{ error: string } | PropositionEnvoi> {
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const { data: q } = await supabase
    .from("quotes")
    .select(
      // Les colonnes de la garde d'essai (COLONNES_D_ESSAI_DU_DEVIS), relues pour refusEssaiDuDevis.
      `id, number, ${COLONNES_D_ESSAI_DU_DEVIS}, validity_days, status, version, total, sent_to, sent_at, sent_version, sent_channel, accepted_at, accepted_version, accepted_net, accepted_gross, outcome_amount, discount_kind, discount_value, cash_discount_percent, cash_discount_days, companies(name, legal_name, signature, signatory_name, signatory_role, phone, website)`,
    )
    .eq("id", quoteId)
    .maybeSingle();
  if (!q?.companies) return { error: "Devis introuvable." };
  if (q.status !== "done") return { error: "Le devis n'est pas prêt." };
  // Un devis d'essai ne part pas, de quelque façon que ce soit : dit dès l'ouverture de l'envoi, avant toute proposition.
  const essai = refusEssaiDuDevis(q);
  if (essai) return { error: essai };
  // Un devis signé ne repart pas (refusé à l'envoi) : le devis de base, sans option choisie.
  const totals = quoteDetail(q).totals;
  // Renvoi d'un devis déjà parti et changé depuis : le message le dit (« notre devis corrigé »), d'après le contenu du
  // dernier envoi du journal (renvoi-corrige.ts) : un poste retiré puis remis n'est pas une correction.
  const envois = q.sent_at !== null && q.version !== q.sent_version ? await derniersEnvois(supabase, quoteId) : null;
  const corrige = renvoiCorrige(q, envois);
  const { subject, body } = quoteEmail(
    q,
    q.companies,
    { gross: totals.gross, options: quoteOptions(Array.isArray(q.positions) ? (q.positions as { option?: boolean }[]) : []).length },
    { corrige },
  );
  // Le destinataire : celui du dernier e-mail parti, sinon l'e-mail du client.
  const destinataire = [q.sent_channel === "email" ? q.sent_to : null, q.client_email].find((e) => isEmail(e)) ?? "";
  return { version: q.version, destinataire, objet: subject, message: body, montantTTC: totals.gross, date: JOUR.format(dateDuDevis(q)), corrige };
}

/**
 * Refus d'un message qui annonce un montant qui n'est plus celui du devis. Moyen sûr seulement pour la phrase que
 * l'application propose (« d'un montant de CHF … TTC ») : si le patron l'a récrite, rien n'est vérifié (on ne devine pas
 * quel montant d'un texte libre est « le » montant du devis). null : rien ne s'y oppose.
 */
export function refusMontantPerime(message: string, montantTTC: number): string | null {
  const annonces = [...message.matchAll(/d'un montant de CHF\s*([\d'’ .,]+?)\s*TTC/g)].map((m) => parseSwissNumber(m[1]));
  const faux = annonces.find((m) => m === null || Number.isNaN(m) || Math.abs(m - montantTTC) >= 0.005);
  if (faux === undefined) return null;
  return `Le message annonce un montant qui n'est plus celui du devis (CHF ${formatAmount(montantTTC)} TTC) : rouvrez « Envoyer » pour reprendre la proposition à jour. Rien n'est parti.`;
}
