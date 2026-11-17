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
