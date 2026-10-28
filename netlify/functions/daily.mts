import { startJob } from "../../src/jobs/run";

// Chaque matin à 5h UTC (6h en hiver, 7h en été, heure suisse) : la fonction planifiée est limitée à 30 secondes,
// elle ne fait donc que déclencher la tâche « daily », qui lance une collecte (avec analyse) par source.
export default async function daily() {
  await startJob("daily", {}, null);
}

export const config = { schedule: "0 5 * * *" };
