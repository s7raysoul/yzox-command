import { LienInvalide } from "./lien-invalide";

// Page neutre de toutes les adresses sous /devis qui ne sont pas un lien valide (jeton inconnu, chemin mal recopié), avec
// un code 404 : notFound() est appelé avant tout rendu (doc not-found.md). Titre et couleurs : ceux de la page qui l'appelle.
export default function DevisIntrouvable() {
  return <LienInvalide />;
}
