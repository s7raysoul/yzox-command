import { startJob } from "../../src/jobs/run";

// Chaque matin, 45 minutes après la collecte : brouillons des projets très pertinents (page « À valider »).
export default async function dailyDrafts() {
  await startJob("drafts", {}, null);
}

export const config = { schedule: "45 5 * * *" };
