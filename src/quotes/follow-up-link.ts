import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";

// Lu par la tâche de fond des relances : sans dépendance à Next.js (ni en-têtes de requête, ni cache).

/**
 * Le lien du dernier envoi peut-il être remis dans une relance ? Jeton gardé (chiffré) pour ce même envoi, devis non
 * modifié depuis, ni accepté, ni échu, ni classé « Perdu ». Lu sans déchiffrer le jeton ; l'envoi de la relance revérifie.
 */
export async function canRemindAcceptLink(admin: SupabaseClient<Database>, quoteId: string) {
  const [{ data: stored }, { data: quote }] = await Promise.all([
    admin.from("quote_accept_tokens").select("accept_token_hash").eq("quote_id", quoteId).maybeSingle(),
    admin
      .from("quotes")
      .select("accept_token_hash, status, version, sent_version, sent_message_id, outcome, accept_until, accepted_at, accepted_version")
      .eq("id", quoteId)
      .maybeSingle(),
  ]);
  if (!stored || !quote || stored.accept_token_hash !== quote.accept_token_hash) return false;
  if (quote.status !== "done" || quote.sent_message_id === null || quote.version !== quote.sent_version || quote.outcome === "perdu") return false;
  if (quote.accepted_at !== null && quote.accepted_version === quote.sent_version) return false;
  return quote.accept_until !== null && quote.accept_until >= todayZurich();
}
