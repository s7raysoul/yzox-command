import { storageName } from "@/lib/storage-name";

// « Ajouter une autre série de prix » depuis l'offre (dernier tour du lot 4), côté écran : module pur. Le fichier va au même
// endroit que pour un chiffrage (`<chantier>/chiffrage/<uuid>/<nom>`, l'espace « dossiers »), puis ajouterSerie (le développeur)
// le garde pour le chantier sans rien chiffrer ; chaque entreprise choisit ensuite « Chiffrer celle-ci » ou « Garder celle-ci ».

export const TYPES_SERIE: Record<string, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xlsm: "application/vnd.ms-excel.sheet.macroEnabled.12",
  csv: "text/csv",
};
const MAX_OCTETS = 20 * 1024 * 1024;

/** Pourquoi ce fichier n'est pas accepté (les règles du dépôt d'un chiffrage) ; null : il part. */
export function refusDuFichierSerie(nom: string, taille: number): string | null {
  const extension = nom.split(".").pop()?.toLowerCase() ?? "";
  if (!TYPES_SERIE[extension]) return extension === "xls" ? "Ancien format Excel (.xls) : enregistrez le fichier au format .xlsx." : "Format non accepté : Excel (.xlsx, .xlsm) ou CSV.";
  if (taille > MAX_OCTETS) return "Le fichier dépasse 20 Mo.";
  return null;
}

/** Le chemin du dépôt, le même que pour un chiffrage (depotValide du développeur l'accepte). */
export function cheminDeLaSerie(projectId: string, unique: string, nom: string): string {
  return `${projectId}/chiffrage/${unique}/${storageName(nom)}`;
}
