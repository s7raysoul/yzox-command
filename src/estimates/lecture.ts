import { createHash } from "node:crypto";
import { avecLecture, parsePositionsDuClasseur, type EstimatePosition, type LectureBordereau } from "./positions";
import { readWorkbook } from "./sheet";

// Lire un bordereau pour le chiffrer (lot 4) : les postes de toutes ses feuilles, et la lecture entière, gardée avec le
// chiffrage pour pouvoir remplir ensuite ce fichier-là, et lui seul (son empreinte), en disant tout ce qui n'est pas rempli.

/** L'empreinte d'un fichier : sha256, en hexadécimal. */
export function empreinteFichier(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

/** Le nom du fichier lui-même (sans le chemin dans un ZIP du dossier, « dossier.zip › CFC/serie.xlsx »). */
export const nomDuFichier = (nom: string) => (nom.split(" › ").pop() ?? nom).split("/").pop() ?? nom;

/**
 * Lit la série de prix : les postes (la lecture gardée sur le premier), la lecture, et le nombre de lignes ignorées. Les
 * erreurs de lecture (format, en-tête) sont levées en français, comme readWorkbook et parsePositionsDuClasseur.
 */
export async function lireBordereau(data: Uint8Array, nom: string): Promise<{ positions: EstimatePosition[]; lecture: LectureBordereau; skipped: number }> {
  const lu = parsePositionsDuClasseur(await readWorkbook(data, nom));
  const lecture: LectureBordereau = {
    version: 2,
    fichier: { nom: nomDuFichier(nom), empreinte: empreinteFichier(data), taille: data.length },
    feuilles: lu.feuilles,
    nonLus: lu.nonLus,
    tronque: lu.truncated,
    ...(lu.nonLusTronque ? { nonLusTronque: true } : {}),
    ...(lu.coupe ? { coupe: true } : {}),
    lue_le: new Date().toISOString(),
  };
  return { positions: lu.positions.length > 0 ? avecLecture(lu.positions, lecture) : [], lecture, skipped: lu.skipped };
}
