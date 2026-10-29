import { startJob } from "../../src/jobs/run";

// Chaque matin à 6h30 UTC, après les brouillons : e-mails des architectes qui manquent aux prises de contact à valider.
export default async function dailyArchitects() {
  await startJob("architects", {}, null);
}

export const config = { schedule: "30 6 * * *" };
