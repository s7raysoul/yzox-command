import { LienInvalide } from "./lien-invalide";

// Filet de secours de [[...reste]] (jamais atteint, voir ce fichier) : la page neutre, jamais l'outil. Les vrais cas passent
// ailleurs : adresse mal recopiée, par le proxy vers /_lien-introuvable (page introuvable racine, document complet) ; jeton
// inconnu, par la page du devis elle-même.
export default function DevisIntrouvable() {
  return <LienInvalide />;
}
