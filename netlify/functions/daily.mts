import { startJob } from "../../src/jobs/run";

// Chaque matin à 5h UTC (6h en hiver, 7h en été, heure suisse) : la fonction planifiée est limitée à 30 secondes,
// elle ne fait donc que déclencher la tâche « daily », qui lance une collecte (avec analyse) par source. « matin » : la
// tâche obéit à l'interrupteur « Collecte automatique chaque matin » des Réglages (arrêtée, elle ne collecte rien et le dit
// dans son résultat).
export default async function daily() {
  await startJob("daily", { matin: true }, null);
}

export const config = { schedule: "0 5 * * *" };
