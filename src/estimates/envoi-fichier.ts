// Un envoi de fichier refusé par le stockage (Supabase Storage), dit en clair pour le patron : une phrase par cas, jamais le
// message brut du stockage (souvent en anglais). Module pur, utilisable par un écran (relecture finale du lot 4, point 9).

export type RefusDuStockage = { message?: string; statusCode?: string | number; error?: string; name?: string } | null | undefined;

export const ENVOI_TROP_GROS = "Le fichier dépasse la taille permise (20 Mo).";
export const ENVOI_FORMAT = "Format non accepté : Excel (.xlsx, .xlsm) ou CSV.";
export const ENVOI_SESSION = "Session expirée : reconnectez-vous, puis déposez le fichier à nouveau.";
export const ENVOI_DEJA = "Ce fichier est déjà en cours d'envoi : réessayez dans un instant.";
export const ENVOI_RESEAU = "Pas de réseau : le fichier n'a pas été envoyé. Réessayez.";
export const ENVOI_IMPOSSIBLE = "Envoi du fichier impossible : réessayez.";

/** La phrase d'un envoi refusé ; ENVOI_IMPOSSIBLE pour un cas inconnu. */
export function phraseDuStockage(e: RefusDuStockage): string {
  if (!e) return ENVOI_IMPOSSIBLE;
  const statut = Number(e.statusCode);
  const texte = `${e.error ?? ""} ${e.message ?? ""} ${e.name ?? ""}`.toLowerCase();
  if (statut === 413 || /too large|maximum allowed size|payload/.test(texte)) return ENVOI_TROP_GROS;
  if (/mime|content type|invalid_mime_type/.test(texte)) return ENVOI_FORMAT;
  if (statut === 401 || statut === 403 || /jwt|unauthori[sz]ed|row-level security|row level security|permission/.test(texte)) return ENVOI_SESSION;
  if (statut === 409 || /already exists|duplicate/.test(texte)) return ENVOI_DEJA;
  if (/failed to fetch|fetch failed|networkerror|network request failed|load failed/.test(texte)) return ENVOI_RESEAU;
  return ENVOI_IMPOSSIBLE;
}
