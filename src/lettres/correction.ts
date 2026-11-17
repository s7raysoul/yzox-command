// « Corriger le texte » sur place (lettre, offre ; étape 14) : le formulaire envoyé à saveDraft, sans statut ni destinataire
// (ils ne changent pas), avec l'état lu à l'ouverture. Module pur, testé.

export type EtatLuPourCorrection = { statut: string; envoyeLe: string | null; empreinte?: string | null };

/** Le formulaire de saveDraft pour ces seuls textes corrigés (« intent » save : rien ne part). */
export function formulaireCorrection(lu: EtatLuPourCorrection, textes: Readonly<Record<string, string>>): FormData {
  const form = new FormData();
  form.set("statut_lu", lu.statut);
  form.set("envoye_le", lu.envoyeLe ?? "");
  form.set("contenu_lu", lu.empreinte ?? "");
  form.set("intent", "save");
  for (const [cle, valeur] of Object.entries(textes)) form.set(cle, valeur);
  return form;
}

/** Les textes de l'offre que « Corriger le texte » écrit, et leur nom à l'écran. */
export const TEXTES_DE_L_OFFRE = {
  cover_letter: "la lettre d'accompagnement",
  approach: "l'organisation et la méthodologie",
  references_intro: "les références",
  questions: "les questions à l'adjudicateur",
} as const;
export type TexteDeLOffre = keyof typeof TEXTES_DE_L_OFFRE;

/**
 * L'offre a changé ailleurs depuis l'ouverture de la correction (relecture finale du lot 4) : lesquels de ses textes, d'après
 * ceux lus à l'ouverture et ceux relus maintenant ; vide si la page n'a pas encore été relue (ou si seul autre chose a changé).
 */
export function textesChangesAilleurs(ouverture: Record<TexteDeLOffre, string>, maintenant: Record<TexteDeLOffre, string>): TexteDeLOffre[] {
  return (Object.keys(TEXTES_DE_L_OFFRE) as TexteDeLOffre[]).filter((cle) => ouverture[cle].trim() !== maintenant[cle].trim());
}

/** « La lettre d'accompagnement a changé entre-temps (sur un autre écran) : … » ; sans nom connu, l'offre. */
export function texteOffreChangee(changes: readonly TexteDeLOffre[]): string {
  const noms = changes.map((c) => TEXTES_DE_L_OFFRE[c]);
  const sujet =
    noms.length === 0 ? "L'offre a changé" : noms.length === 1 ? `${noms[0].replace(/^./, (x) => x.toUpperCase())} a changé` : `${[noms.slice(0, -1).join(", "), noms[noms.length - 1]].join(" et ").replace(/^./, (x) => x.toUpperCase())} ont changé`;
  return `${sujet} entre-temps, sur un autre écran : vos corrections n'ont pas été enregistrées, pour ne pas l'écraser. Copiez-les, puis rouvrez la correction.`;
}

/**
 * « Copier mon texte » quand l'offre a changé ailleurs (rien n'est enregistré) : les seuls textes que le patron a corrigés,
 * chacun sous son nom, pour les recoller dans l'offre à jour. Rien de corrigé : vide (pas de bouton).
 */
export function texteACopier(avant: Readonly<Record<TexteDeLOffre, string>>, valeurs: Readonly<Record<TexteDeLOffre, string>>): string {
  return (Object.keys(TEXTES_DE_L_OFFRE) as TexteDeLOffre[])
    .filter((cle) => (valeurs[cle] ?? "").trim() !== (avant[cle] ?? "").trim())
    .map((cle) => `${TEXTES_DE_L_OFFRE[cle].replace(/^./, (x) => x.toUpperCase())} :\n${valeurs[cle].trim()}`)
    .join("\n\n");
}
