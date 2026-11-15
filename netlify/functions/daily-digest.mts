import { startJob } from "../../src/jobs/run";

// Chaque matin à 6h45 UTC, après la collecte, les relances et les architectes : récapitulatif à l'équipe. Collecte du
// matin arrêtée : il ne parle que des rappels (échéances, relances, actions du suivi), et ne part pas s'il n'y en a aucun.
export default async function dailyDigest() {
  await startJob("digest", {}, null);
}

export const config = { schedule: "45 6 * * *" };
