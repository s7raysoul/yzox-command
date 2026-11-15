import { startJob } from "../../src/jobs/run";

// Chaque matin à 6h15 UTC : relances des envois sans réponse et des permis délivrés (page « À valider »), jamais envoyées
// seules, même collecte du matin arrêtée. « matin » : rattrape aussi l'alerte d'une collecte du matin arrêtée en route.
export default async function dailyFollowUps() {
  await startJob("followups", { matin: true }, null);
}

export const config = { schedule: "15 6 * * *" };
