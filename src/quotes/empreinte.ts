import { createHash } from "node:crypto";

// L'empreinte des postes d'un devis (serveur seulement). Certaines écritures ne changent pas la version quand elle est celle
// qui est chez le client (article rattaché, question écartée : son lien doit continuer de valoir). L'écran garde l'empreinte
// des postes qu'il a lus et la renvoie avec chaque enregistrement (champ « empreinte ») : si les postes ont changé depuis,
// l'enregistrement est refusé en conflit au lieu d'effacer l'écriture. Calculée sur une forme fixe (clés triées), pour que
// la même liste lue deux fois donne la même empreinte, quel que soit l'ordre des clés rendu par la base.

function forme(valeur: unknown): unknown {
  if (Array.isArray(valeur)) return valeur.map(forme);
  if (valeur && typeof valeur === "object") {
    return Object.fromEntries(
      Object.entries(valeur as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, forme(v)]),
    );
  }
  return valeur;
}

/** Empreinte des postes tels qu'ils sont en base (colonne quotes.positions). */
export function empreinteDesPostes(positions: unknown): string {
  return createHash("sha256").update(JSON.stringify(forme(Array.isArray(positions) ? positions : []))).digest("hex").slice(0, 32);
}
