import { seriesPour } from "@/estimates/series";

// Les séries de prix montrées sur l'offre d'une entreprise (relecture finale du lot 4, point 6 de la base, 20261117340000) :
// celles du dossier du chantier (sans entreprise) et celles ajoutées depuis l'offre de CETTE entreprise ; jamais celles d'une
// autre entreprise du groupe (seriesPour, la règle de la base). Lue sans la colonne (base d'avant) : toutes, comme avant.

export type SerieLue = { id: string; name: string; lisible: boolean; remplissable: boolean; raison: string | null; deposee_le: string; company_id?: string | null };

export type SerieDeLOffre = { id: string; nom: string; lisible: boolean; remplissable: boolean; raison: string | null; choisie: boolean; deposeeLe: string; chiffree: boolean };

export function seriesDeLOffre(lues: readonly SerieLue[], companyId: string, choisieId: string | null | undefined, chiffreeId: string | null | undefined): SerieDeLOffre[] {
  return seriesPour(lues, companyId).map((x) => ({
    id: x.id,
    nom: x.name,
    lisible: x.lisible,
    remplissable: x.remplissable,
    raison: x.raison,
    choisie: x.id === choisieId,
    deposeeLe: x.deposee_le,
    chiffree: x.id === chiffreeId,
  }));
}
