import { startJob } from "../../src/jobs/run";

// Chaque matin à 6h15 UTC : relances des envois sans réponse et des permis délivrés (page « À valider »), jamais envoyées seules.
export default async function dailyFollowUps() {
  await startJob("followups", {}, null);
}

export const config = { schedule: "15 6 * * *" };
