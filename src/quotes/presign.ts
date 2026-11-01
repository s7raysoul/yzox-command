import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

// Signature d'avance du patron sur les devis envoyés : lue dans company_signatures à l'envoi, puis figée avec le PDF envoyé
// (quote_sent_pdfs), que seule la clé de service lit. Serveur seulement.

type Client = SupabaseClient<Database>;

/** Signature d'avance : image PNG, nom et fonction du signataire, instant de la signature. */
export type Presign = { png: Buffer; name: string; role: string | null; at: string };

function normalizeName(value: string) {
  return value.replace(/\s+/g, " ").trim().toLocaleLowerCase("fr-CH");
}

/**
 * La signature enregistrée est-elle celle du signataire actuel de la fiche ? Sans tenir compte de la casse ni des espaces
 * en trop ; les accents comptent (« Rene » n'est pas « René »).
 */
export function signerMatches(signer: string, signatory: string | null): boolean {
  if (!signatory?.trim() || !signer.trim()) return false;
  return normalizeName(signer) === normalizeName(signatory);
}

/** bytea renvoyé par l'API en hexadécimal (« \x8950… »). */
function bytesOf(hex: string) {
  return Buffer.from(hex.replace(/^\\x/, ""), "hex");
}

/**
 * Signature d'avance de l'entreprise pour un envoi fait maintenant : null sans signature, si l'entreprise ne signe pas
 * d'avance, ou si le signataire de la fiche a changé depuis le tracé.
 */
export async function loadCompanyPresign(client: Client, companyId: string): Promise<Presign | null> {
  const [signature, company] = await Promise.all([
    client.from("company_signatures").select("png, signer_name, presign_quotes").eq("company_id", companyId).maybeSingle(),
    client.from("companies").select("signatory_name, signatory_role").eq("id", companyId).maybeSingle(),
  ]);
  const sig = signature.data;
  const signatory = company.data?.signatory_name ?? null;
  if (!sig || !sig.presign_quotes || !signerMatches(sig.signer_name, signatory)) return null;
  return {
    png: bytesOf(sig.png),
    name: signatory!.replace(/\s+/g, " ").trim(),
    role: company.data?.signatory_role?.trim() || null,
    at: new Date().toISOString(),
  };
}

/** Fige la signature d'avance (ou son absence) avec le PDF envoyé ; un échec est seulement journalisé, l'envoi est déjà parti. */
export async function storeSentPresign(admin: Client, quoteId: string, tokenHash: string, presign: Presign | null): Promise<void> {
  const { error } = await admin
    .from("quote_sent_pdfs")
    .update({
      presign_png: presign ? `\\x${presign.png.toString("hex")}` : null,
      presign_name: presign?.name.slice(0, 120) ?? null,
      presign_role: presign?.role?.slice(0, 120) ?? null,
      presign_at: presign?.at ?? null,
    })
    .eq("quote_id", quoteId)
    .eq("accept_token_hash", tokenHash);
  if (error) console.error(`Devis ${quoteId} : signature d'avance non enregistrée`, error.message);
}

/** Signature d'avance figée à l'envoi (celui du jeton donné, sinon le dernier) ; client admin seulement. */
export async function readSentPresign(admin: Client, quoteId: string, tokenHash?: string): Promise<Presign | null> {
  let query = admin.from("quote_sent_pdfs").select("presign_png, presign_name, presign_role, presign_at").eq("quote_id", quoteId);
  if (tokenHash) query = query.eq("accept_token_hash", tokenHash);
  const { data, error } = await query.maybeSingle();
  if (error) console.error(`Devis ${quoteId} : signature d'avance illisible`, error.message);
  if (!data?.presign_png || !data.presign_name || !data.presign_at) return null;
  return { png: bytesOf(data.presign_png), name: data.presign_name, role: data.presign_role, at: data.presign_at };
}

/** Image de la signature pour une balise <img> (data URL PNG). */
export function pngDataUrl(png: Buffer): string {
  return `data:image/png;base64,${png.toString("base64")}`;
}
