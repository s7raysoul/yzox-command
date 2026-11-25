import { ARCHITECTES_DU_MATIN, lancerLaTacheDuJour } from "../../src/jobs/tache-du-jour";

// Chaque matin à 6h30 UTC : e-mails des architectes qui manquent aux prises de contact à valider. « matin » : la tâche
// s'arrête avec la collecte du matin (interrupteur des Réglages) et le dit dans son résultat. Une seule par jour : un second
// déclenchement de l'hébergeur le même jour ne crée rien (src/jobs/tache-du-jour.ts), les recherches ne sont pas payées deux fois.
export default async function dailyArchitects() {
  await lancerLaTacheDuJour(ARCHITECTES_DU_MATIN);
}

export const config = { schedule: "30 6 * * *" };
