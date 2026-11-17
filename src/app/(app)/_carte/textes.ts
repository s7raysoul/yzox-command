import type { ChampCarte } from "@/companies/carte";
import { joinFr } from "@/app/(app)/tri/labels";

// Ce que dit le message après « Enregistrer la carte » (lot 4, G3 ; étape 9, N5), module pur : avec l'élision (« Carte
// d'Uniform »), et ce que le bloc de signature contient vraiment. Le bloc (signatureBlock, src/offers/emails.ts) est la
// signature écrite à la main de l'entreprise quand elle en a une ; sinon le signataire, sa fonction, la raison sociale, le
// téléphone et le site : jamais l'e-mail. On le lit, on ne le suppose pas.

/** Ce que le bloc de signature porte, parmi ce que la carte vient d'enregistrer : « le signataire, sa fonction et le téléphone ». */
export function ceQuiEstSousLaSignature(valeurs: Partial<Record<ChampCarte, string>>, signatureEcrite: string | null | undefined): string[] {
  const v = (c: ChampCarte) => valeurs[c]?.trim() || "";
  const champs: [ChampCarte, string][] = [
    ["signatory_name", "le signataire"],
    ["signatory_role", "sa fonction"],
    ["phone", "le téléphone"],
    ["email", "l'e-mail"],
  ];
  const ecrite = signatureEcrite?.trim();
  if (ecrite) return champs.filter(([c]) => v(c) && ecrite.includes(v(c))).map(([, mot]) => mot);
  return champs.filter(([c]) => c !== "email" && v(c)).map(([, mot]) => mot);
}

/** La phrase « Le signataire, sa fonction et le téléphone sont sous la signature. » ; vide s'il n'y a rien. */
export function phraseSousLaSignature(valeurs: Partial<Record<ChampCarte, string>>, signatureEcrite: string | null | undefined, canal: string | null = null): string {
  // Par la poste (étape 14) : le téléphone et l'e-mail sont dans l'en-tête de la lettre, le signataire et sa fonction la signent.
  if (canal === "courrier") {
    const v = (c: ChampCarte) => Boolean(valeurs[c]?.trim());
    const signe = [v("signatory_name") ? "le signataire" : null, v("signatory_role") ? "sa fonction" : null].filter((x): x is string => Boolean(x));
    const entete = [v("phone") ? "le téléphone" : null, v("email") ? "l'e-mail" : null].filter((x): x is string => Boolean(x));
    const morceaux = [
      signe.length ? `${joinFr(signe)} ${signe.length > 1 ? "signent" : "signe"} la lettre` : null,
      entete.length ? `${joinFr(entete)} ${entete.length > 1 ? "sont" : "est"} dans l'en-tête` : null,
    ].filter(Boolean);
    if (morceaux.length === 0) return "";
    const p = morceaux.join(" ; ");
    return `${p.charAt(0).toUpperCase()}${p.slice(1)}.`;
  }
  const mots = ceQuiEstSousLaSignature(valeurs, signatureEcrite);
  if (mots.length === 0) return "";
  const liste = joinFr(mots);
  return `${liste.charAt(0).toUpperCase()}${liste.slice(1)} ${mots.length > 1 ? "sont" : "est"} sous la signature.`;
}

/** deCourt : « d'Uniform », « de Chauffage » (deNom) ; reste : les champs qui manquent encore, en mots, ou null. */
export function texteCarteEnregistree(deCourt: string, reste: string | null, valeurs: Partial<Record<ChampCarte, string>>, signatureEcrite: string | null = null, canal: string | null = null): string {
  const carte = `Carte ${deCourt} enregistrée`;
  if (reste) return `${carte}. Il manque encore ${reste}.`;
  const sous = phraseSousLaSignature(valeurs, signatureEcrite, canal);
  return `${carte} : ses lettres seront signées avec.${sous ? ` ${sous}` : ""}`;
}
