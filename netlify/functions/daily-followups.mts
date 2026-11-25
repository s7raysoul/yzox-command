import { RELANCES_DU_MATIN, lancerLaTacheDuJour } from "../../src/jobs/tache-du-jour";

// Chaque matin à 6h15 UTC : relances des envois sans réponse et des permis délivrés (page « À valider »), jamais envoyées
// seules, même collecte du matin arrêtée. « matin » : rattrape aussi l'alerte d'une collecte du matin arrêtée en route.
// Une seule par jour : un second déclenchement de l'hébergeur le même jour ne crée rien (src/jobs/tache-du-jour.ts).
export default async function dailyFollowUps() {
  await lancerLaTacheDuJour(RELANCES_DU_MATIN);
}

export const config = { schedule: "15 6 * * *" };
