// Numéro officiel du dossier selon la source : c'est celui que l'architecte, la commune ou l'adjudicateur utilisent.
const LABELS: Record<string, string> = {
  vd_camac: "N° CAMAC",
  fr_fo: "N° FRIAC",
  ne_sitn: "N° SATAC",
  ge_sitg: "N° de dossier",
  simap: "N° simap",
};

type ProjectRef = { source: string; source_ref: string; raw?: unknown; simap_number?: string | null };

function simapNumber(raw: unknown) {
  const search = (raw as { search?: { projectNumber?: unknown } } | null)?.search;
  return typeof search?.projectNumber === "string" ? search.projectNumber : null;
}

export function officialReference(p: ProjectRef): { label: string; value: string } | null {
  const label = LABELS[p.source];
  if (!label) return null;
  if (p.source === "simap") {
    const value = p.simap_number ?? simapNumber(p.raw);
    return value ? { label, value } : null;
  }
  // Fribourg : référence de secours générée quand l'avis n'a pas de n° FRIAC.
  if (p.source === "fr_fo" && p.source_ref.startsWith("FO-")) return null;
  return { label, value: p.source_ref };
}

/** N° FAO vaudois (n° de dossier communal, ex. P-132-86-3-2026-ME), utile pour retrouver l'avis dans la FAO. */
export function vaudFaoNumber(raw: unknown) {
  const value = (raw as { NO_FAO?: unknown } | null)?.NO_FAO;
  return typeof value === "string" && value ? value : null;
}
