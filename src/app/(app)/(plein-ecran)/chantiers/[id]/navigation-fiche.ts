import { avecEntreprise, lienListe, lireAutreListe, lireEtape } from "@/chantiers/chantiers";
import { DEPUIS_COMMUNE, retourCommune } from "@/chantiers/commune";
import type { LigneChantier } from "@/chantiers/rail";
import { lireNoteChantier, lireTypeChantier, type FiltresChantiers } from "@/chantiers/type-chantier";
import { entrepriseDuLien } from "@/companies/choix";
import { lienDeLaLettre } from "@/lettres/lien-de-la-lettre";
import { nomRetour, retourSur } from "@/lettres/retour";
import { originHref, originParam } from "@/lib/origins";
import { UUID_RE } from "@/lib/validation";

export type ParametresFiche = Partial<Record<"depuis" | "entreprise" | "type" | "note", string | string[]>>;
export type ParametresLettreOffre = ParametresFiche & { retour?: string | string[] };
type NavigationFiche = { depuis: string | null; lien: string | null; filtres: FiltresChantiers };

function origineFiche(depuis: string | null) {
  if (depuis === "tour" || depuis === "recherche" || depuis === "chantiers" || depuis === DEPUIS_COMMUNE) return depuis;
  if (depuis?.startsWith("chantiers:")) {
    const cible = depuis.slice("chantiers:".length);
    return lireEtape(cible) || lireAutreListe(cible) ? depuis : null;
  }
  return originParam(depuis);
}

/** Seule la sélection de la liste suit la fiche et ses lettres ou offres. La pagination reste sur la liste. */
export function lireNavigationFiche(recherche: ParametresFiche, actives: readonly { id: string }[]): NavigationFiche {
  const depuis = Array.isArray(recherche.depuis) ? recherche.depuis[0] : recherche.depuis;
  return {
    depuis: origineFiche(depuis ?? null),
    lien: entrepriseDuLien(recherche.entreprise, actives),
    filtres: {
      type: lireTypeChantier(recherche.type),
      note: lireNoteChantier(Array.isArray(recherche.note) ? recherche.note[0] : recherche.note),
    },
  };
}

/** L'écran lit déjà l'entreprise du document. Seul le lien d'une autre entreprise nécessite la liste des actives. */
export function autreEntrepriseDuLien({ entreprise }: ParametresFiche, companyId: string): boolean {
  const id = Array.isArray(entreprise) ? entreprise[0] : entreprise;
  return Boolean(id && UUID_RE.test(id) && id.toLowerCase() !== companyId.toLowerCase());
}

/** L'entreprise du document peut différer de celle de la liste, notamment avec « Toutes ». */
export function lienLettreOffre(id: string, companyId: string, offre: boolean, { depuis, lien, filtres }: NavigationFiche) {
  const chemin = lienDeLaLettre({ project_id: id, company_id: companyId, kind: offre ? "offre" : "prise_de_contact" }, depuis);
  return avecEntreprise(chemin, lien, filtres);
}

/** Une liste qui ouvre directement le document garde la priorité sur le retour à la fiche. */
export function retourLettreOffre(id: string, retour: ParametresLettreOffre["retour"], { depuis, lien, filtres }: NavigationFiche) {
  const direct = retourSur(retour);
  if (direct) return { href: direct, label: nomRetour(direct) };
  const fiche = `/chantiers/${id}${depuis ? `?depuis=${encodeURIComponent(depuis)}` : ""}`;
  return { href: avecEntreprise(fiche, lien, filtres), label: "le chantier" };
}

/** La flèche de la fiche retrouve aussi la liste quand la page précédente est une lettre ou une offre. */
export function retourDeFiche(
  { depuis, lien, filtres }: NavigationFiche,
  ligne: Pick<LigneChantier, "etape" | "horsRail"> | null,
  lieu: { commune: string | null; canton: string | null },
): { href: string; label: string; arriere?: boolean; marque?: string } {
  const commune = retourCommune(depuis, lieu, lien, filtres);
  if (commune) return commune;
  if (depuis === "accueil") return { href: "/", label: "Aujourd'hui", arriere: true };
  if (depuis === "tour") return { href: "/tour", label: "le tour", arriere: true };
  if (depuis === "recherche") return { href: "/chercher", label: "la recherche", arriere: true, marque: "recherche:retour" };
  if (depuis?.startsWith("chantiers")) {
    const cible = depuis.slice("chantiers:".length);
    const etape = lireEtape(cible);
    const autre = lireAutreListe(cible);
    // RondRetour garde la position si l'on vient de la liste. Après un détour, c'est cette adresse qui fait foi.
    const href = autre ? lienListe({ liste: autre, ...filtres }, lien) : lienListe({ etape: etape ?? "nouveau", ...filtres }, lien);
    return { href, label: "Chantiers", arriere: true };
  }
  const origine = originHref(depuis);
  if (origine) return { href: origine.href, label: origine.label };
  if (ligne?.etape) return { href: lienListe({ etape: ligne.etape, ...filtres }, lien), label: "Chantiers" };
  const autre = lireAutreListe(ligne?.horsRail);
  return { href: autre ? lienListe({ liste: autre, ...filtres }, lien) : lienListe({ etape: "nouveau", ...filtres }, lien), label: "Chantiers" };
}
