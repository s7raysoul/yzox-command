// Ce qui suit un « Garder », dit dans le message (module pur, lu par le serveur comme par le navigateur).

export type SuiteGarde =
  | "offre"
  | "lettre_architecte"
  | "appel_architecte"
  | "lettre_requerant"
  | "lettre_proprietaire"
  | "requerant_sans_adresse_architecte"
  | "proprietaire_sans_adresse_architecte"
  | "sans_destinataire"
  | "existe"
  | "deja_ecrit"
  | "echec";

/** La phrase qui suit « Onex gardé pour Chauffage. » ; null : rien de sûr à dire (la réponse n'est pas encore là). */
export function texteSuiteGarde(suite: SuiteGarde | null | undefined): string | null {
  switch (suite) {
    case "offre":
      return "L'offre est à préparer.";
    case "lettre_architecte":
      return "La lettre à l'architecte se prépare.";
    case "appel_architecte":
      return "On n'a que le téléphone de l'architecte : le texte de l'appel se prépare, avec la lettre.";
    case "lettre_requerant":
      return "Pas d'architecte connu : la lettre au requérant se prépare, pour la poste.";
    case "lettre_proprietaire":
      return "Pas d'architecte connu : la lettre au propriétaire se prépare, pour la poste.";
    case "requerant_sans_adresse_architecte":
      return "Pas d'adresse pour l'architecte : la lettre ira au requérant, par la poste.";
    case "proprietaire_sans_adresse_architecte":
      return "Pas d'adresse pour l'architecte : la lettre ira au propriétaire, par la poste.";
    case "sans_destinataire":
      return "La lettre se prépare, mais on ne sait pas encore à qui l'envoyer : il faudra l'indiquer.";
    case "existe":
      return "La lettre commune existe déjà : elle n'est pas refaite.";
    case "deja_ecrit":
      return "Ces entreprises ont déjà écrit pour ce chantier : aucune nouvelle lettre.";
    case "echec":
      return "La rédaction de la lettre n'a pas pu démarrer : relancez-la depuis la page du chantier.";
    default:
      return null;
  }
}

/**
 * La suite d'après le destinataire choisi pour la lettre commune (src/contacts/resolve.ts) : architecte joint par e-mail ou par
 * courrier, ou seulement par téléphone (la rédaction prépare aussi le texte de l'appel) ; requérant ou propriétaire, en disant
 * si l'architecte est nommé sans adresse ; personne (aucun moyen de joindre).
 */
export function suiteDuDestinataire(d: { kind: string | null; channel: string | null; architecte: string | null }): SuiteGarde {
  if (!d.channel) return "sans_destinataire";
  const architecteNomme = Boolean(d.architecte?.trim());
  if (d.kind === "requerant") return architecteNomme ? "requerant_sans_adresse_architecte" : "lettre_requerant";
  if (d.kind === "proprietaire") return architecteNomme ? "proprietaire_sans_adresse_architecte" : "lettre_proprietaire";
  return d.channel === "telephone" ? "appel_architecte" : "lettre_architecte";
}
