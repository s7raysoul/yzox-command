import { joinFr } from "@/app/(app)/tri/labels";
import { valeurCarte, type FicheCarte } from "./carte";
import { deNom } from "@/lettres/mots";

// Ce que la carte de l'entreprise doit porter pour qu'une lettre parte (relecture du 16.11.2026, S3). Depuis le tour 8, le texte
// de la lettre ne porte plus de coordonnées : l'en-tête et la signature viennent de la fiche. Une fiche vide donnerait donc
// une lettre sans adresse ni signataire. Module pur : le courrier à poster, l'impression et l'envoi par e-mail s'en servent.

export type CanalDeDepart = "courrier" | "email";

/** Ce qui manque (dans les mots de l'écran) pour l'en-tête et la signature d'une lettre par ce canal ; vide : rien. */
export function manquesPourLeDepart(fiche: FicheCarte, canal: CanalDeDepart): { entete: string[]; signature: string[] } {
  const vide = (c: Parameters<typeof valeurCarte>[1]) => valeurCarte(fiche, c) === null;
  const signature = [...(vide("signatory_name") ? ["le signataire"] : []), ...(vide("signatory_role") ? ["la fonction du signataire"] : [])];
  if (canal === "courrier") {
    // L'en-tête : l'adresse (rue, numéro postal et localité) et au moins un moyen de joindre l'entreprise.
    // Sans rue ni numéro postal : « l'adresse » ; sinon ce qui manque des deux.
    const entete = [
      ...(vide("address") && vide("npa_localite") ? ["l'adresse"] : vide("address") ? ["la rue de l'adresse"] : vide("npa_localite") ? ["le numéro postal et la localité"] : []),
      ...(vide("phone") && vide("email") ? ["un téléphone ou un e-mail"] : []),
    ];
    return { entete, signature };
  }
  // L'e-mail : le bloc de signature (signataire, fonction, téléphone, e-mail).
  return { entete: [], signature: [...signature, ...(vide("phone") ? ["le téléphone"] : []), ...(vide("email") ? ["l'e-mail"] : [])] };
}

/**
 * Le refus d'un départ quand la carte n'a pas de quoi faire l'en-tête et la signature : « Il manque l'adresse de MS Charpente
 * pour l'en-tête de la lettre : remplissez la carte de l'entreprise. » ; null : rien ne manque.
 */
export function refusCarteAuDepart(fiche: FicheCarte & { short_name?: string | null }, canal: CanalDeDepart): string | null {
  const { entete, signature } = manquesPourLeDepart(fiche, canal);
  if (entete.length === 0 && signature.length === 0) return null;
  const nom = fiche.short_name?.trim() || fiche.name;
  const ou =
    canal === "email"
      ? "la signature de l'e-mail"
      : entete.length > 0 && signature.length > 0
        ? "l'en-tête et la signature de la lettre"
        : entete.length > 0
          ? "l'en-tête de la lettre"
          : "la signature de la lettre";
  return `Il manque ${joinFr([...entete, ...signature])} ${deNom(nom)} pour ${ou} : remplissez la carte de l'entreprise.`;
}
