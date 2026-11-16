import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE } from "@/lib/validation";
import { quoteByToken, replacedQuoteByToken } from "./accept";
import { devisPermisIci } from "./adresse-des-devis";
import { loadLogo, type Logo } from "./logo";

// Logo de l'entreprise pour l'icône des pages du client (onglet et écran d'accueil). Lu comme la page le montre : même
// jeton, même entreprise (lien valable, périmé ou remplacé), même logo (PNG ou JPEG de 2 Mo au plus, src/quotes/logo.ts).
// Jamais de chemin de stockage ni d'identifiant dans l'adresse : seulement le jeton du lien, ou le devis de l'aperçu lu
// avec la session de l'équipe (RLS).

export const ICONE_TAILLE = 180;

/**
 * Au-delà, pas d'icône : la limite de 2 Mo porte sur le fichier, pas sur l'image, et un PNG uni de 20 000 × 20 000 px tient
 * en 2 Mo mais demanderait plus d'un gigaoctet pour être décodé. Les dimensions sont lues dans l'en-tête du fichier
 * (src/quotes/logo.ts), avant tout décodage.
 */
export const ICONE_PIXELS_MAX = 16_000_000;

export function iconePossible(logo: { width: number; height: number }) {
  return logo.width > 0 && logo.height > 0 && logo.width * logo.height <= ICONE_PIXELS_MAX;
}

/**
 * Logo de l'entreprise du devis de ce lien ; null pour un jeton inconnu, une entreprise sans logo, ou le devis d'une autre
 * entreprise sur l'adresse des devis d'une entreprise.
 */
export async function logoDuLien(token: string): Promise<Logo | null> {
  const quote = (await quoteByToken(token)) ?? (await replacedQuoteByToken(token));
  if (!quote || !(await devisPermisIci(quote.company_id))) return null;
  const chemin = quote.companies?.logo_path ?? null;
  return chemin ? loadLogo(createAdminClient(), chemin) : null;
}

/** Logo de l'entreprise d'un devis que l'équipe peut lire (aperçu « Voir comme le client ») ; null sinon. */
export async function logoDeLApercu(supabase: SupabaseClient<Database>, quoteId: string): Promise<Logo | null> {
  if (!UUID_RE.test(quoteId)) return null;
  const { data } = await supabase.from("quotes").select("companies(logo_path)").eq("id", quoteId).maybeSingle();
  const chemin = data?.companies?.logo_path ?? null;
  return chemin ? loadLogo(supabase, chemin) : null;
}

/** Taille du logo posé dans le carré de l'icône (marge de 12 %), proportions gardées. */
export function logoDansLeCarre(logo: { width: number; height: number }, cote = ICONE_TAILLE) {
  const place = Math.round(cote * 0.76);
  const echelle = Math.min(place / logo.width, place / logo.height);
  return { width: Math.max(1, Math.round(logo.width * echelle)), height: Math.max(1, Math.round(logo.height * echelle)) };
}
