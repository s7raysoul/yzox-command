// Recherche rapide (⌘ K), lot 7a : le numéro officiel d'un avis, sigle gardé (le patron le lit sur les avis) mais dit en clair
// (module pur). Les libellés de src/lib/references.ts ne changent pas : ils servent aussi aux lettres envoyées.

const EN_CLAIR: Record<string, string> = {
  vd_camac: "N° de dossier (CAMAC)",
  fr_fo: "N° de dossier (FRIAC)",
  ne_sitn: "N° de dossier (SATAC)",
  ge_sitg: "N° de dossier",
  simap: "N° simap (marchés publics)",
};

/** « N° de dossier (CAMAC) 197823 », « N° simap (marchés publics) 45343 » ; une source inconnue garde son libellé. */
export function referenceEnClair(source: string, reference: { label: string; value: string } | null): string | null {
  if (!reference) return null;
  return `${EN_CLAIR[source] ?? reference.label} ${reference.value}`;
}
