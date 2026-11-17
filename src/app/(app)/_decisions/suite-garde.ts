import type { SuiteLettres } from "@/triage/lettres";

// Ce qui suit un « Garder », dit dans le message (module pur, lu par le serveur comme par le navigateur). Une lettre par
// entreprise, jamais de lettre commune (décision du patron, 15.11.2026) : chaque entreprise gardée a la sienne, à son nom.

export type SuiteGarde =
  | "offre"
  | "offre_reecrite"
  | "reecrite"
  | "lettre_architecte"
  | "lettres_architecte"
  | "sans_destinataire"
  | "lettres_sans_destinataire"
  | "existe"
  | "deja_ecrit"
  | "echec"
  | "en_partie";

/** La phrase qui suit « Onex gardé pour Chauffage. » ; null : rien de sûr à dire (la réponse n'est pas encore là). */
export function texteSuiteGarde(suite: SuiteGarde | null | undefined): string | null {
  switch (suite) {
    case "offre":
      return "L'offre est à préparer.";
    case "lettre_architecte":
      return "La lettre à l'architecte se prépare.";
    case "lettres_architecte":
      return "Une lettre par entreprise se prépare, chacune à son nom, pour l'architecte.";
    case "sans_destinataire":
      return "La lettre se prépare, mais on ne sait pas encore à qui l'envoyer : il faudra l'indiquer.";
    case "lettres_sans_destinataire":
      return "Une lettre par entreprise se prépare, chacune à son nom, mais on ne sait pas encore à qui l'envoyer : il faudra l'indiquer.";
    case "existe":
      return "Déjà préparée : rien n'est refait.";
    case "reecrite":
      return "La lettre existante n'avait jamais été modifiée : elle est réécrite avec la nouvelle mise en forme.";
    case "offre_reecrite":
      return "L'offre existante n'avait jamais été modifiée : elle est réécrite avec la nouvelle mise en forme.";
    case "deja_ecrit":
      return "Ces entreprises ont déjà écrit pour ce chantier : aucune nouvelle lettre.";
    case "echec":
      // Le bouton du bas dit « Réessayer la lettre » (tâche en erreur) ou « Préparer la lettre » (aucune tâche) : pas nommé ici.
      return "La rédaction de la lettre n'a pas pu démarrer : réessayez depuis la page du chantier.";
    case "en_partie":
      return "Une lettre se prépare, mais une autre n'a pas pu démarrer : réessayez depuis la page du chantier.";
    default:
      return null;
  }
}

/** La suite d'après le plan des lettres (src/triage/lettres.ts) : combien se préparent, et si l'architecte a une adresse. */
export function suiteDesLettres(s: SuiteLettres): SuiteGarde {
  switch (s.sorte) {
    case "preparation":
      if (s.architecte) return s.n > 1 ? "lettres_architecte" : "lettre_architecte";
      return s.n > 1 ? "lettres_sans_destinataire" : "sans_destinataire";
    case "existe":
      return "existe";
    case "deja_ecrit":
      return "deja_ecrit";
    case "echec":
      return "echec";
    case "en_partie":
      return "en_partie";
  }
}
