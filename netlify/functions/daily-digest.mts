import { RECAPITULATIF_DU_MATIN, lancerLaTacheDuJour } from "../../src/jobs/tache-du-jour";

// Chaque matin à 6h45 UTC, après la collecte, les relances et les architectes : récapitulatif à l'équipe. Collecte du
// matin arrêtée : il ne parle que des rappels (échéances, relances, actions du suivi), et ne part pas s'il n'y en a aucun.
// Un seul par jour : un second déclenchement de l'hébergeur le même jour ne crée rien (src/jobs/tache-du-jour.ts), le
// récapitulatif ne part pas deux fois.
export default async function dailyDigest() {
  await lancerLaTacheDuJour(RECAPITULATIF_DU_MATIN);
}

export const config = { schedule: "45 6 * * *" };
