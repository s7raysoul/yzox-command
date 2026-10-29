import { startJob } from "../../src/jobs/run";

// Chaque matin à 6h45 UTC, après la collecte, les brouillons, les relances et les architectes : récapitulatif à l'équipe.
export default async function dailyDigest() {
  await startJob("digest", {}, null);
}

export const config = { schedule: "45 6 * * *" };
