import type { ChampCarte } from "@/companies/carte";

// Ce que dit le message après « Enregistrer la carte » (lot 4, étape 4, G3), module pur : avec l'élision (« Carte d'Uniform »),
// et, quand c'est vrai, que le téléphone, l'e-mail et le signataire se mettent sous la signature (signatureBlock les écrit
// sous chaque e-mail et chaque lettre).

/** deCourt : « d'Uniform », « de Chauffage » (deNom) ; reste : les champs qui manquent encore, en mots, ou null. */
export function texteCarteEnregistree(deCourt: string, reste: string | null, valeurs: Partial<Record<ChampCarte, string>>): string {
  const carte = `Carte ${deCourt} enregistrée`;
  if (reste) return `${carte}. Il manque encore ${reste}.`;
  const sous = Boolean(valeurs.phone?.trim() && valeurs.email?.trim() && valeurs.signatory_name?.trim());
  return `${carte} : ses lettres seront signées avec.${sous ? " Téléphone, e-mail et signataire sont sous la signature." : ""}`;
}
