import { nomSimple } from "@/achats/lecture-facture";
import { cleDeLocalite, ENTREPRISE_NON_LUE } from "./personnes";

// Le nom de l'autre entreprise, une seule forme d'affichage par entreprise. La même entreprise s'imprime de plusieurs façons
// d'un devis à l'autre (« Profil Line », « profil line SA ») : on regroupe par une clé (le nom simplifié — sans majuscules,
// accents, ponctuation ni forme juridique — ET la localité lue), puis on retient le nom de la lecture la plus complète (le plus
// d'éléments lus ; à égalité, la plus récente). Deux entreprises différentes ne sont jamais fusionnées : il faut le même nom
// simplifié et la même localité ; sans localité lue, un devis reste seul. Module pur : rien n'est écrit en base.

export type DevisNomme = { id: string; entreprise: string; localite: string | null; nombre_elements: number; depose_le: string };

/** La forme juridique imprimée dans le nom (« sa », « sarl »…), ramenée à une écriture ; null si le nom n'en porte pas. */
export function formeJuridique(nom: string): string | null {
  const t = nom.split(",")[0].normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\./g, "").replace(/[^a-z0-9]+/g, " ");
  const m = [...t.matchAll(/\b(sa|ag|sarl|sagl|gmbh|snc|ltd|limited|inc|cie)\b/g)].map((x) => x[1]);
  if (!m.length) return null;
  const f = m[m.length - 1];
  return f === "ag" ? "sa" : f === "sagl" || f === "gmbh" ? "sarl" : f === "limited" ? "ltd" : f;
}

/** La clé de regroupement d'un devis ; null s'il ne se regroupe avec aucun autre (entreprise ou localité non lue). */
export function cleDEntreprise(d: Pick<DevisNomme, "entreprise" | "localite">): string | null {
  if (!d.entreprise || d.entreprise === ENTREPRISE_NON_LUE) return null;
  const nom = nomSimple(d.entreprise);
  const lieu = cleDeLocalite(d.localite ?? "");
  return nom && lieu ? `${nom}|${lieu}` : null;
}

/**
 * Pour chaque devis : le nom à afficher (celui retenu pour son entreprise, ou le sien s'il est seul). Même nom simplifié et même
 * localité : une seule entreprise, SAUF si deux formes juridiques différentes y sont imprimées (« Essai SA » et « Essai Sàrl »
 * sont deux entreprises) : chaque forme garde alors son groupe, et un nom sans forme reste seul (on ne sait pas laquelle).
 */
export function nomsRetenus(devis: readonly DevisNomme[]): Map<string, string> {
  const formes = new Map<string, Set<string>>();
  for (const d of devis) {
    const cle = cleDEntreprise(d);
    const f = formeJuridique(d.entreprise);
    if (cle && f) formes.set(cle, (formes.get(cle) ?? new Set()).add(f));
  }
  const groupe = (d: DevisNomme): string | null => {
    const cle = cleDEntreprise(d);
    if (!cle) return null;
    if ((formes.get(cle)?.size ?? 0) <= 1) return cle;
    const f = formeJuridique(d.entreprise);
    return f ? `${cle}|${f}` : null;
  };
  const meilleur = new Map<string, DevisNomme>();
  for (const d of devis) {
    const g = groupe(d);
    if (!g) continue;
    const m = meilleur.get(g);
    if (!m || d.nombre_elements > m.nombre_elements || (d.nombre_elements === m.nombre_elements && d.depose_le > m.depose_le)) meilleur.set(g, d);
  }
  return new Map(devis.map((d) => {
    const g = groupe(d);
    return [d.id, g ? meilleur.get(g)!.entreprise : d.entreprise];
  }));
}
