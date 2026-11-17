import { devisVivantDeLEntreprise } from "@/offers/signe";
import { lienDuDevis } from "@/quotes/lien-du-devis";

// « C'est signé » d'une lettre (lot 8, point 7) devant un devis : le gain se note sur le devis encore vivant de l'entreprise
// (ni perdu ni abandonné), la règle du serveur (devisVivantDeLEntreprise). Son adresse, pour « Un devis existe pour ce
// chantier… » ; null : tous ses devis sont perdus (ou aucun), « C'est signé » se propose sur la lettre. Module pur.

export function lienDuDevisVivant(devis: readonly { id: string; company_id: string | null; outcome?: string | null }[], companyId: string): string | null {
  const q = devisVivantDeLEntreprise(devis, companyId);
  return q ? lienDuDevis(q.id) : null;
}
