import { titreDuDevis } from "./ecriture";
import { titreReditLeClient } from "./titre-redit";

// Le chantier tel que le client le lit (décision du patron du 17.11.2026, point A) : un devis créé sans chantier indiqué a
// pour titre le nom du client (le titre est obligatoire en base) ; le client ne lit jamais son propre nom comme
// « chantier ». La base ne garde aucune trace d'un chantier non indiqué : la règle est celle des écrans de l'équipe
// (titreReditLeClient). Un chantier nommé exprès comme le client ne se distingue pas à coup sûr : sa ligne disparaît aussi.

/** Le chantier à écrire chez le client (PDF, Excel, page, e-mails), ou null : aucun chantier indiqué. */
export function chantierEcrit(title: string | null | undefined, clientName: string | null | undefined): string | null {
  const titre = titreDuDevis(title ?? "");
  if (!titre || titreReditLeClient(titre, clientName)) return null;
  return titre;
}
