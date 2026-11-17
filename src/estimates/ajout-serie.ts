import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { supprimerDuStockage } from "@/lib/stockage";
import { UUID_RE } from "@/lib/validation";
import { PRICE_BUCKET } from "./library";
import { DEPOT_CHIFFRAGE_EN_COURS, refusAvantLeDepot } from "./reservation";
import { OFFRE_DEPOSEE_CHIFFRAGE, offreDeposee } from "./run";
import { garderLeDepot } from "./series";

// « Ajouter une autre série » depuis la page de l'offre (tour 14, point 3) : une série arrivée plus tard (un rectificatif, une
// série d'un autre lot) est gardée pour CETTE entreprise seule (dossier_series.company_id, 20261117340000), SANS devenir son
// choix ni lancer de chiffrage. Elle est alors « la plus récente » pour elle seule (etatDuBordereau : SERIE_PLUS_RECENTE), qui
// décide : « Chiffrer celle-ci » ou « Garder celle-ci » (choisirSerie). Les autres entreprises ne la voient pas. Sans Next : l'action serveur passe la clé de service.

type Admin = SupabaseClient<Database>;

const MAX_DEPOT_BYTES = 20 * 1024 * 1024;

export const SERIE_AJOUTEE = "Série gardée : choisissez si vous la chiffrez ou si vous gardez celle d'avant.";
export const SERIE_DEJA_GARDEE = "Cette série de prix est déjà gardée pour ce chantier : rien n'a changé.";

/**
 * Le chemin d'un fichier déposé pour le chiffrage : `<chantier>/chiffrage/<uuid>/<nom>` dans l'espace des dossiers (le même
 * que startEstimate). Tout autre chemin est refusé (jamais un fichier d'un autre chantier ou d'un autre dossier).
 */
export function depotValide(projectId: string, path: string): boolean {
  const [folder, kind, unique, name, ...rest] = String(path ?? "").split("/");
  return (
    UUID_RE.test(projectId) &&
    folder === projectId &&
    kind === "chiffrage" &&
    UUID_RE.test(unique ?? "") &&
    /^[\w.-]+$/.test(name ?? "") &&
    name !== "." &&
    name !== ".." &&
    rest.length === 0
  );
}

/**
 * Garde la série déposée pour le chantier, sans la choisir ni la chiffrer. Refusée : une offre déposée (son chiffrage ne change
 * plus), pas encore d'offre pour cette entreprise, le délai d'offre passé. Un chiffrage en cours n'empêche pas de la garder (le
 * choix ne change pas). Le fichier déposé est toujours retiré ensuite (gardé à part, ou refusé).
 */
export async function ajouterUneSerie(
  admin: Admin,
  { projectId, companyId, path, par }: { projectId: string; companyId: string; path: string; par: string | null },
): Promise<{ serieId: string; nouvelle: boolean; message: string } | { error: string }> {
  if (!depotValide(projectId, path)) return { error: "Fichier invalide : déposez-le à nouveau." };
  const retirer = () => supprimerDuStockage(admin.storage.from(PRICE_BUCKET), [path], "série ajoutée : dépôt retiré");
  const refus = !UUID_RE.test(companyId)
    ? "Entreprise introuvable."
    : (await offreDeposee(admin, projectId, companyId))
      ? OFFRE_DEPOSEE_CHIFFRAGE
      : await refusAvantLeDepot(admin, projectId, companyId);
  if (refus && refus !== DEPOT_CHIFFRAGE_EN_COURS) {
    await retirer();
    return { error: refus };
  }
  const { data: blob, error } = await admin.storage.from(PRICE_BUCKET).download(path);
  if (error || !blob) return { error: "Fichier introuvable : déposez-le à nouveau." };
  let gardee: { id: string; nouvelle: boolean };
  try {
    if (blob.size > MAX_DEPOT_BYTES) throw new Error("Le fichier dépasse 20 Mo.");
    // Ajoutée depuis l'offre de CETTE entreprise : elle ne vaut que pour elle (les autres entreprises du chantier ne la voient pas).
    gardee = await garderLeDepot(admin, projectId, { name: path.split("/").pop() ?? "serie-de-prix", data: new Uint8Array(await blob.arrayBuffer()) }, par, companyId);
  } catch (e) {
    await retirer();
    return { error: (e as Error).message };
  }
  await retirer();
  return { serieId: gardee.id, nouvelle: gardee.nouvelle, message: gardee.nouvelle ? SERIE_AJOUTEE : SERIE_DEJA_GARDEE };
}
