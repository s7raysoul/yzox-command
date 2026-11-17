import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

// Le PDF parti avec un lien (un jeton), pas « le dernier » : depuis 20261117230000, le journal des envois (quote_envois)
// garde le PDF de chaque envoi, une ligne par envoi. On lit d'abord celui de l'envoi qui porte ce jeton ; quote_sent_pdfs
// (le PDF du dernier envoi, une ligne par devis) ne sert plus que de repli, et seulement s'il porte le même jeton.
// Clé de service seulement.

/** bytea renvoyé en hexadécimal : « \x2550… ». */
function octets(hex: string) {
  return Buffer.from(hex.replace(/^\\x/, ""), "hex");
}

export async function lirePdfEnvoye(admin: SupabaseClient<Database>, quoteId: string, tokenHash: string): Promise<{ pdf: Buffer; fileName: string } | null> {
  const { data: envoi } = await admin
    .from("quote_envois")
    .select("file_name, pdf")
    .eq("quote_id", quoteId)
    .eq("accept_token_hash", tokenHash)
    .limit(1)
    .maybeSingle();
  if (envoi?.pdf && envoi.file_name) return { pdf: octets(envoi.pdf), fileName: envoi.file_name };
  const { data: dernier } = await admin.from("quote_sent_pdfs").select("file_name, pdf").eq("quote_id", quoteId).eq("accept_token_hash", tokenHash).maybeSingle();
  return dernier ? { pdf: octets(dernier.pdf), fileName: dernier.file_name } : null;
}
