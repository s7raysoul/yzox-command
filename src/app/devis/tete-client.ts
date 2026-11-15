import type { Metadata, Viewport } from "next";
import { shortCompanyName } from "@/app/(app)/tri/labels";

// En-tête technique des pages du client (src/app/devis, src/app/apercu) : rien de l'outil. Ni icône ni manifeste d'Erigo,
// ni son nom : l'icône de l'onglet et de l'écran d'accueil est le logo de l'entreprise du devis quand elle en a un, servi
// par une route qui exige le lien du devis (ou la session de l'équipe pour l'aperçu) ; sans logo, aucune icône (le
// navigateur pose la sienne). Le nom sous l'icône est celui de l'entreprise. La mise en page racine ne déclare rien de
// l'outil (src/brand/metadonnees.ts) : une page du client ne peut pas en hériter.

/** Barre du navigateur aux couleurs v3.3 de la page du client, quel que soit le réglage d'Affichage de l'équipe. */
export const VIEWPORT_CLIENT: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f1f2ee" },
    { media: "(prefers-color-scheme: dark)", color: "#0f1113" },
  ],
};

export const DESCRIPTION_CLIENT = "Consultez et acceptez votre devis en ligne.";

/**
 * Métadonnées d'une page du client. icone : adresse de l'icône au logo de l'entreprise (route …/icone), seulement si elle a
 * un logo. Sans entreprise connue (lien inconnu) : « Votre devis », sans rien qui révèle si un devis existe.
 */
export function teteClient({ titre, entreprise, icone }: { titre: string; entreprise: string | null; icone: string | null }): Metadata {
  return {
    title: titre,
    description: DESCRIPTION_CLIENT,
    robots: { index: false, follow: false },
    referrer: "no-referrer",
    // Ajoutée à l'écran d'accueil : le nom de l'entreprise sous l'icône, jamais celui de l'application. Seul le titre est
    // donné, comme avant le lot 9 ; Next y ajoute de lui-même « mobile-web-app-capable » et la barre d'état « default »
    // (valeurs par défaut de appleWebApp) : le client reçoit les mêmes trois balises qu'avant le lot.
    appleWebApp: { title: entreprise ? shortCompanyName(entreprise) : "Votre devis" },
    ...(icone
      ? { icons: { icon: [{ url: icone, sizes: "180x180", type: "image/png" }], apple: [{ url: icone, sizes: "180x180", type: "image/png" }] } }
      : {}),
  };
}
