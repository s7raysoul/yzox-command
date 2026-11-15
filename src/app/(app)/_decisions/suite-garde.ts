// Ce qui suit un « Garder », dit dans le message (module pur, lu par le serveur comme par le navigateur).

export type SuiteGarde =
  | "offre"
  | "lettre_architecte"
  | "lettre_requerant"
  | "lettre_proprietaire"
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
    case "lettre_requerant":
      return "Pas d'architecte connu : la lettre au requérant se prépare, pour la poste.";
    case "lettre_proprietaire":
      return "Pas d'architecte connu : la lettre au propriétaire se prépare, pour la poste.";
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
