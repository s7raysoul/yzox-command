import { createAdminClient } from "@/lib/supabase/admin";
import { hashAcceptToken, TOKEN_RE } from "./jeton";

/**
 * Le jeton d'un lien de devis existe-t-il (dernier envoi d'un devis, ou envoi remplacé depuis) ? Lu par le proxy, pour
 * servir la page neutre en 404 à un lien inconnu, avant toute page. Une seule question à la base par cas, sur l'empreinte
 * seulement ; la page relit tout elle-même. En cas d'erreur de lecture : true, la page décide (jamais un faux « inconnu »).
 */
export async function lienConnu(token: string): Promise<boolean> {
  if (!TOKEN_RE.test(token)) return false;
  const admin = createAdminClient();
  const hash = hashAcceptToken(token);
  const { data: quote, error } = await admin.from("quotes").select("id").eq("accept_token_hash", hash).maybeSingle();
  if (error || quote) return true;
  const { data: sent, error: sentError } = await admin.from("quote_sent_tokens").select("quote_id").eq("accept_token_hash", hash).maybeSingle();
  return Boolean(sentError || sent);
}
