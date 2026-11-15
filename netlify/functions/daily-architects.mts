import { startJob } from "../../src/jobs/run";

// Chaque matin à 6h30 UTC : e-mails des architectes qui manquent aux prises de contact à valider. « matin » : la tâche
// s'arrête avec la collecte du matin (interrupteur des Réglages) et le dit dans son résultat.
export default async function dailyArchitects() {
  await startJob("architects", { matin: true }, null);
}

export const config = { schedule: "30 6 * * *" };
