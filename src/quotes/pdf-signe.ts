import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { UUID_RE } from "@/lib/validation";
import { lirePdfEnvoye } from "./pdf-envoye";
import { sha256Hex } from "./signature";

// Le PDF que le client a signé, pour l'équipe (troisième vague) : celui gardé à l'envoi avec le lien qu'il a signé
// (journal des envois, sinon quote_sent_pdfs), jamais régénéré. Le devis est lu avec la session (droit de l'équipe), la preuve aussi ; le PDF, avec la
// clé de service. Son empreinte doit être celle de la preuve : sinon il n'est pas servi.

type Client = SupabaseClient<Database>;

export async function lirePdfSigne(
  supabase: Client,
  admin: Client,
  quoteId: string,
): Promise<{ error: string; status: number } | { pdf: Buffer; fileName: string }> {
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable.", status: 404 };
  const { data: quote } = await supabase.from("quotes").select("id, accepted_at, accepted_version").eq("id", quoteId).maybeSingle();
  if (!quote) return { error: "Devis introuvable.", status: 404 };
  if (!quote.accepted_at || quote.accepted_version === null) return { error: "Ce devis n'est pas signé.", status: 404 };
  const { data: preuve } = await supabase
    .from("quote_acceptances")
    .select("accept_token_hash, pdf_sha256")
    .eq("quote_id", quoteId)
    .eq("quote_version", quote.accepted_version)
    .maybeSingle();
  if (!preuve) return { error: "La preuve de la signature est introuvable.", status: 404 };
  // Le PDF de l'envoi signé (journal des envois, par son jeton), jamais celui d'un envoi plus récent.
  const garde = await lirePdfEnvoye(admin, quoteId, preuve.accept_token_hash);
  if (!garde) return { error: "Le PDF signé n'a pas été gardé : la preuve de la signature reste sur la page du devis.", status: 404 };
  const pdf = garde.pdf;
  if (preuve.pdf_sha256 && sha256Hex(pdf) !== preuve.pdf_sha256) return { error: "Le PDF gardé n'est pas celui que le client a signé.", status: 409 };
  return { pdf, fileName: garde.fileName.replace(/\.pdf$/i, "") + " (signé).pdf" };
}
