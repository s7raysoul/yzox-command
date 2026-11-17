import { parseChosenOptions } from "@/quotes/positions";

// « La signature » d'un devis signé en ligne : les options que le client a cochées, par leur nom. La preuve les garde telles
// qu'elles lui étaient présentées (accept.ts : { index, designation, quantity, unit, unit_price, total }, comme les lit
// readChosenOptions) ; vu au navigateur, les lire comme des rangs (parseChosenOptions seule) n'en montrait aucune. Une
// preuve qui ne garderait que les rangs reste lue par eux, avec le nom du poste du devis.

type Poste = Parameters<typeof parseChosenOptions>[1][number] & { designation: string };

function enListe(valeur: unknown): unknown[] {
  if (Array.isArray(valeur)) return valeur;
  if (typeof valeur !== "string") return [];
  try {
    const lu: unknown = JSON.parse(valeur);
    return Array.isArray(lu) ? lu : [];
  } catch {
    return [];
  }
}

export function optionsSignees(choisies: unknown, postes: Poste[]): string[] {
  const parNom = enListe(choisies).flatMap((o) => {
    const nom = o && typeof o === "object" ? (o as { designation?: unknown }).designation : null;
    return typeof nom === "string" && nom.trim() ? [nom.trim()] : [];
  });
  if (parNom.length > 0) return parNom;
  return [...(parseChosenOptions(choisies, postes) ?? new Set<number>())].sort((a, b) => a - b).map((i) => postes[i]?.designation ?? `Option ${i + 1}`);
}
