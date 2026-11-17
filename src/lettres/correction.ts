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

/**
 * « La lettre d'accompagnement a changé entre-temps (sur un autre écran) : … » ; sans nom connu, l'offre. Accordé au pluriel
 * (« Les références ont changé … pour ne pas les écraser » : vu au navigateur, l'écran disait « Les références a changé »).
 */
export function texteOffreChangee(changes: readonly TexteDeLOffre[]): string {
  const noms = changes.map((c) => TEXTES_DE_L_OFFRE[c]);
  const pluriel = noms.length > 1 || (noms.length === 1 && /^les | et /.test(noms[0]));
  const sujet = noms.length === 0 ? "l'offre" : noms.length === 1 ? noms[0] : [noms.slice(0, -1).join(", "), noms[noms.length - 1]].join(" et ");
  const accord = pluriel ? { verbe: "ont", pronom: "les " } : { verbe: "a", pronom: "l'" };
  return `${sujet.replace(/^./, (x) => x.toUpperCase())} ${accord.verbe} changé entre-temps, sur un autre écran : vos corrections n'ont pas été enregistrées, pour ne pas ${accord.pronom}écraser. Copiez-les, puis rouvrez la correction.`;
}

/**
 * « Copier mon texte » quand l'offre a changé ailleurs (rien n'est enregistré) : ce que le patron a corrigé, chaque partie sous
 * son nom, pour le recoller dans l'offre à jour — les textes, la liste des pièces à joindre (si une pièce a été retirée ou
 * ajoutée) et l'adresse de l'adjudicateur (si elle a été corrigée). Rien de corrigé : vide (pas de bouton).
 */
export function texteACopier(
  avant: Readonly<Record<TexteDeLOffre, string>>,
  valeurs: Readonly<Record<TexteDeLOffre, string>>,
  autres: { pieces?: { changees: boolean; gardees: readonly string[] }; adresse?: { avant: string; apres: string } } = {},
): string {
  const textes = (Object.keys(TEXTES_DE_L_OFFRE) as TexteDeLOffre[])
    .filter((cle) => (valeurs[cle] ?? "").trim() !== (avant[cle] ?? "").trim())
    .map((cle) => `${TEXTES_DE_L_OFFRE[cle].replace(/^./, (x) => x.toUpperCase())} :\n${valeurs[cle].trim()}`);
  const pieces = autres.pieces?.changees
    ? [autres.pieces.gardees.length > 0 ? `Pièces à joindre :\n${autres.pieces.gardees.map((p) => `- ${p}`).join("\n")}` : "Pièces à joindre : aucune"]
    : [];
  const adresse =
    autres.adresse && autres.adresse.apres.trim() !== autres.adresse.avant.trim()
      ? [`Adresse de l'adjudicateur : ${autres.adresse.apres.trim() || "effacée"}`]
      : [];
  return [...textes, ...pieces, ...adresse].join("\n\n");
}
