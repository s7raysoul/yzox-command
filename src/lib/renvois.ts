import { lienDeLaLettre } from "@/lettres/lien-de-la-lettre";
import { lienDuDevis } from "@/quotes/lien-du-devis";
import { UUID_RE } from "@/lib/validation";

// Les anciennes adresses de l'outil (anciens écrans retirés au lot 8, ménage) et l'écran qui les remplace. Module pur : chaque
// page ancienne ne fait plus que renvoyer ici (redirect), après le proxy, donc jamais sur l'adresse des devis d'un client.
// Aucun renvoi dans next.config.ts : ceux-là passent avant le proxy, donc aussi chez le client.
// Des liens anciens vivent dans les e-mails du matin déjà envoyés, les alertes reçues et le calendrier abonné : une ancienne
// adresse mène toujours quelque part, même avec un identifiant inconnu ou abîmé (jamais une erreur).

export type Recherche = Record<string, string | string[] | undefined>;

function un(valeur: string | string[] | undefined): string | null {
  const v = Array.isArray(valeur) ? valeur[0] : valeur;
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

/** Un identifiant bien formé (UUID), en minuscules ; sinon null. */
function identifiant(valeur: string | string[] | undefined): string | null {
  const v = un(valeur);
  return v && UUID_RE.test(v) ? v.toLowerCase() : null;
}

/** L'entreprise du lien (?entreprise=) : un identifiant ou « toutes » ; sinon rien. */
function entrepriseDuLien(r: Recherche): string | null {
  const v = un(r.entreprise);
  return v === "toutes" ? v : identifiant(v ?? undefined);
}

function avec(chemin: string, params: Record<string, string | null>): string {
  const q = new URLSearchParams();
  for (const [cle, valeur] of Object.entries(params)) if (valeur) q.set(cle, valeur);
  const s = q.toString();
  return s ? `${chemin}${chemin.includes("?") ? "&" : "?"}${s}` : chemin;
}

/** Toute la requête reçue, clés répétées comprises, sauf les clés données. */
function requete(r: Recherche, sauf: readonly string[] = []): string {
  const q = new URLSearchParams();
  for (const [cle, valeur] of Object.entries(r)) {
    if (sauf.includes(cle) || valeur === undefined) continue;
    for (const v of Array.isArray(valeur) ? valeur : [valeur]) q.append(cle, v);
  }
  return q.toString();
}

/** /tri (l'ancien Tri) : Nouveau, avec l'entreprise du lien. */
export function renvoiTri(r: Recherche): string {
  return avec("/chantiers?etape=nouveau", { entreprise: entrepriseDuLien(r) });
}

/**
 * /projets (l'ancienne liste) : une recherche (?q=) ou une commune sans canton mènent à Chercher ; une commune avec son canton,
 * à sa liste dans Chantiers ; tout le reste (rien, une commune vide, d'anciens filtres), à Chantiers. Chantiers relit lui-même
 * la commune, le canton et les anciens filtres : la requête suit.
 */
export function renvoiAncienneListe(r: Recherche): string {
  if (r.q !== undefined) {
    const q = un(r.q);
    return q ? `/chercher?${new URLSearchParams({ q })}` : "/chercher";
  }
  const commune = un(r.commune);
  if (commune && r.canton === undefined) return `/chercher?${new URLSearchParams({ q: commune })}`;
  const suite = requete(r, commune ? [] : ["commune"]);
  return suite ? `/chantiers?${suite}` : "/chantiers";
}

/** /projets/{id} (l'ancienne fiche, ?fiche=complete compris) : la page du chantier, requête gardée ; abîmé : Chantiers. */
export function renvoiAncienneFiche(id: string, r: Recherche): string {
  const p = identifiant(id);
  if (!p) return "/chantiers";
  const suite = requete(r);
  return suite ? `/chantiers/${p}?${suite}` : `/chantiers/${p}`;
}

/** /tri/courrier : les lettres à imprimer. */
export function renvoiCourrier(): string {
  return "/lettres-a-imprimer";
}

/** /suivi : un devis (?devis=) mène à sa page ; sinon Chantiers › Devis, avec l'entreprise du lien. */
export function renvoiSuivi(r: Recherche): string {
  const devis = identifiant(r.devis);
  if (devis) return lienDuDevis(devis, un(r.depuis));
  return avec("/chantiers?etape=devis", { entreprise: entrepriseDuLien(r) });
}

/** /gagne/devis/{id} : la page du devis signé (le début des travaux s'y fixe). */
export function renvoiGagneDevis(id: string, r: Recherche): string {
  const devis = identifiant(id);
  return devis ? lienDuDevis(devis, un(r.depuis)) : "/chantiers?etape=signe";
}

/** /gagne/envoi/{id} : la page de la lettre ou de l'offre gagnée, lue par la page ; introuvable : Chantiers › Signés. */
export function renvoiGagneEnvoi(envoi: { kind: string | null; project_id: string; company_id: string } | null, r: Recherche): string {
  return envoi ? lienDeLaLettre(envoi, un(r.depuis)) : "/chantiers?etape=signe";
}

/** /entreprises/{id}/devis : Chantiers › Devis, pour cette entreprise. */
export function renvoiDevisDeLEntreprise(companyId: string): string {
  return avec("/chantiers?etape=devis", { entreprise: identifiant(companyId) });
}

/** /entreprises/{id}/devis/{quoteId} : la page du devis. */
export function renvoiAncienDevis(quoteId: string, r: Recherche): string {
  const devis = identifiant(quoteId);
  return devis ? lienDuDevis(devis, un(r.depuis)) : "/chantiers?etape=devis";
}

/** /devis/nouveau : le nouveau devis, avec le chantier, l'entreprise et le client donnés. */
export function renvoiNouveauDevis(r: Recherche): string {
  return avec("/chantiers/devis/nouveau", { projet: identifiant(r.projet), entreprise: identifiant(r.entreprise), client: identifiant(r.client) });
}

/** /entreprises/feuille : la carte de l'entreprise (?entreprise=) ; sans entreprise, la liste des entreprises. */
export function renvoiFeuille(r: Recherche): string {
  const entreprise = identifiant(r.entreprise);
  return entreprise ? `/carte-entreprise/${entreprise}` : "/entreprises";
}

/** Les vues de l'ancien « À valider » et la famille de « Vos lettres et offres » qui les remplace. */
const FAMILLE_DE_LA_VUE: Record<string, string> = {
  relances: "a_relancer",
  lettres: "lettres_a_relire",
  partir: "lettres_a_relire",
  trous: "lettres_a_relire",
  bloques: "lettres_a_relire",
  questions: "offres_a_preparer",
};

/** /a-valider : « Vos lettres et offres », à la famille de la vue demandée. */
export function renvoiAValider(r: Recherche): string {
  const vue = un(r.vue);
  return avec("/lettres-et-offres", { famille: vue ? (FAMILLE_DE_LA_VUE[vue] ?? null) : null });
}

/**
 * /projets/{id}/offre/{companyId} (l'ancien éditeur) : la page de la lettre ou de l'offre, selon le chantier lu par la page ;
 * chantier introuvable : sa page (elle dit qu'il n'existe pas) ou, sans identifiant valable, Chantiers.
 */
export function renvoiAncienEditeur(projectId: string, companyId: string, projet: { kind: string | null } | null, r: Recherche): string {
  const p = identifiant(projectId);
  const c = identifiant(companyId);
  if (!p) return "/chantiers";
  if (!projet || !c) return `/chantiers/${p}`;
  return lienDeLaLettre({ kind: projet.kind === "appel_offres" ? "offre" : "prise_de_contact", project_id: p, company_id: c }, un(r.depuis));
}
