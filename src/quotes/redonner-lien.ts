import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptSecret } from "@/lib/crypto";
import type { Database } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE } from "@/lib/validation";
import { adresseDuDevis, quoteByToken, usableQuote } from "./accept";

// « Redonner le lien au client » (quatrième tour) : le lien d'un devis déjà parti (par e-mail ou par un lien), sans e-mail
// et sans le corriger. Le lien n'est pas perdu : son jeton est gardé chiffré (quote_accept_tokens, pour les relances) ; on
// redonne donc LE MÊME lien que celui déjà reçu, jamais un nouveau. C'est le plus sûr : un nouveau jeton remplacerait le
// premier (la base n'accepte qu'un jeton en vigueur par devis, quotes.accept_token_hash, que la signature revérifie), et le
// lien déjà envoyé au client cesserait de valoir. Par l'adresse des devis de l'entreprise (adresseDuDevis).

type Client = SupabaseClient<Database>;

export async function redonnerLien(supabase: Client, quoteId: string, admin: Client = createAdminClient()): Promise<{ error: string } | { url: string; signe: boolean }> {
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  // Lu d'abord avec la session : seule l'équipe obtient le lien.
  const { data: q } = await supabase.from("quotes").select("id, company_id, sent_at, sent_channel, version, sent_version, outcome").eq("id", quoteId).maybeSingle();
  if (!q) return { error: "Devis introuvable." };
  if (!q.sent_at) return { error: "Ce devis n'est pas encore parti : envoyez-le d'abord." };
  if (q.sent_channel === "main_propre") return { error: "Ce devis a été remis en main propre : il n'a pas de lien. Envoyez-le « par un lien » pour en créer un." };
  const [{ data: garde }, { data: enVigueur }] = await Promise.all([
    admin.from("quote_accept_tokens").select("accept_token_hash, token_encrypted").eq("quote_id", quoteId).maybeSingle(),
    admin.from("quotes").select("accept_token_hash").eq("id", quoteId).maybeSingle(),
  ]);
  if (!garde || !enVigueur || garde.accept_token_hash !== enVigueur.accept_token_hash) {
    return { error: "Le lien de ce devis n'a pas été gardé : envoyez-le « par un lien » pour en créer un nouveau." };
  }
  let token: string;
  try {
    token = decryptSecret(garde.token_encrypted);
  } catch {
    return { error: "Le lien de ce devis n'a pas pu être relu : envoyez-le « par un lien » pour en créer un nouveau." };
  }
  const lu = await quoteByToken(token);
  const found = lu ? usableQuote(lu) : null;
  if (!found) {
    if (q.sent_version !== q.version) return { error: "Le devis a été corrigé depuis l'envoi : renvoyez-le, un nouveau lien partira avec lui." };
    if (q.outcome === "perdu") return { error: "Ce devis est classé « Perdu » : son lien ne s'ouvre plus." };
    return { error: "Le lien de ce devis ne vaut plus : renvoyez-le pour en créer un nouveau." };
  }
  if (found.expired) return { error: "Le délai de validité de ce devis est passé : renvoyez-le, il partira avec une nouvelle date." };
  // Signé : le même lien montre au client son acceptation.
  return { url: await adresseDuDevis(q.company_id, token), signe: found.accepted };
}
