import type { AgendaEvent } from "@/agenda/events";
import { lotOwnership } from "@/agenda/lots";
import { UUID_RE } from "@/lib/validation";

// Choix d'entreprise de cet appareil (« Je travaille pour », cookie, jamais en base) : lecture des valeurs reçues, adresse et
// onglets après un choix, gestes de la palette et filtre des échéances de l'agenda. Module pur, lu par le module serveur du
// choix, l'action, le fournisseur, la palette, les listes, l'accueil et les tests.

/** Nom du cookie du choix d'entreprise (§ 2.1) ; écrit ici et nulle part ailleurs. */
export const COOKIE_ENTREPRISE = "yzox-entreprise";

/** Valeur du paramètre d'adresse qui montre toutes les entreprises malgré le choix de l'appareil (§ 2.9). */
export const LIEN_TOUTES = "toutes";

/**
 * Valeur du cookie : l'identifiant (en minuscules) d'une entreprise de `actives`, sinon null (« Toutes les entreprises »).
 * Inconnu, abîmé, absent, d'une entreprise inactive : null.
 */
export function lireEntreprise(value: string | undefined, actives: readonly { id: string }[]): string | null {
  if (!value || !UUID_RE.test(value)) return null;
  const id = value.toLowerCase();
  return actives.some((c) => c.id.toLowerCase() === id) ? id : null;
}

/**
 * Paramètre `?entreprise=` d'une liste (Chantiers, Carte) : "toutes", l'identifiant d'une entreprise active (en
 * minuscules), ou null (absent, abîmé, inconnu, inactive : la liste suit l'appareil). Un tableau : sa première valeur.
 */
export function entrepriseDuLien(value: string | string[] | undefined, actives: readonly { id: string }[]): "toutes" | string | null {
  const lien = Array.isArray(value) ? value[0] : value;
  if (lien === LIEN_TOUTES) return LIEN_TOUTES;
  return lireEntreprise(lien, actives);
}

/** Entreprise montrée par une liste : celle du lien s'il en porte une ("toutes" : aucune), sinon celle de l'appareil. */
export function entrepriseAffichee(lien: "toutes" | string | null, appareil: string | null): string | null {
  if (lien === LIEN_TOUTES) return null;
  return lien ?? appareil;
}

/** Pages où ?entreprise= est un lien de liste (§ 2.9) : seul endroit où choisir() le retire de l'adresse. */
export const LISTES_A_LIEN: readonly string[] = ["/chantiers", "/carte"];

/**
 * Adresse de la page après un choix, ou null quand elle ne change pas. Sur une liste à lien, ?entreprise= s'en va, même sans
 * changement de choix (la liste montrait le lien). Chantiers garde le type et la note mais repart de la première page.
 * Sur la Carte, un changement retire aussi ?tous= (« possibles »), comme
 * l'onglet « Toutes les entreprises » de v3.4 : invisible en « Toutes », il s'appliquerait en silence à l'entreprise suivante.
 */
export function adresseApresChoix(adresse: { pathname: string; search: string; hash: string }, change: boolean): string | null {
  if (!LISTES_A_LIEN.includes(adresse.pathname)) return null;
  const params = new URLSearchParams(adresse.search);
  const aRetirer = ["entreprise"];
  if (change && adresse.pathname === "/carte") aRetirer.push("tous");
  if (adresse.pathname === "/chantiers" && (change || params.has("entreprise"))) aRetirer.push("n", "a", "p", "pour", "apres", "dn", "deposees");
  const retires = aRetirer.filter((cle) => params.has(cle));
  if (retires.length === 0) return null;
  for (const cle of retires) params.delete(cle);
  const search = params.toString();
  return `${adresse.pathname}${search ? `?${search}` : ""}${adresse.hash}`;
}

/** Clé de localStorage qui prévient les autres onglets d'un nouveau choix ; le choix lui-même reste le cookie. */
export const CLE_ONGLETS = "yzox:entreprise";

/** Valeur écrite dans la clé après un choix réussi : l'identifiant, ou "toutes". */
export function valeurOnglets(id: string | null): string {
  return id ?? LIEN_TOUTES;
}

/** Vrai quand la clé annonce un autre choix que celui de la page (un autre onglet a choisi) ; absente ou abîmée : faux. */
export function choixChangeAilleurs(valeur: string | null | undefined, choix: string | null): boolean {
  if (valeur === LIEN_TOUTES) return choix !== null;
  if (!valeur || !UUID_RE.test(valeur)) return false;
  return valeur.toLowerCase() !== choix?.toLowerCase();
}

/** Texte en mots comparables : minuscules, sans accents, séparés par une seule espace. */
function mots(texte: string) {
  return texte
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Saisie de la palette qui trouve un geste « Travailler pour … » : le début d'un mot de son libellé (qui porte le nom de
 * l'entreprise) ou des mots clés du choix, ou les lettres entières du sceau. Jamais le milieu d'un mot : une recherche
 * ordinaire ne doit pas proposer de changer le filtre de tout l'appareil.
 */
export function gesteTrouve(saisie: string, geste: { libelle: string; lettres?: string }, motsCles: string): boolean {
  const q = mots(saisie);
  if (!q) return false;
  if (geste.lettres && q === mots(geste.lettres)) return true;
  return [geste.libelle, motsCles].some((texte) => ` ${mots(texte)}`.includes(` ${q}`));
}

/** Ce que le filtre lit d'une échéance : companyIds (affichés) et pourEntreprises (réservé au filtre, § 2.8). */
export type EcheanceFiltrable = Pick<AgendaEvent, "uid" | "type" | "companyIds" | "lot"> & { pourEntreprises?: string[] };

/**
 * Échéances de l'agenda qui concernent l'entreprise, dans le même ordre : `pourEntreprises ?? companyIds` la contient.
 * Pour un délai d'offre à lots CFC officiels, lot.own, lot.ownCode et lot.ownCompanyId sont recalculés pour cette seule
 * entreprise (lotOwnership de src/agenda/lots.ts avec [{ id, cfc: cfcCodes }]) ; une entreprise sans code CFC garde le lot
 * tel quel. entreprise null : une copie du tableau, mêmes échéances, inchangées. Une échéance sans aucune des deux listes
 * n'est gardée que sans entreprise. Les objets reçus ne sont jamais modifiés (une échéance au lot recalculé est une copie).
 */
export function filtrerEvenements<T extends EcheanceFiltrable>(events: readonly T[], entreprise: { id: string; cfcCodes: readonly string[] } | null): T[] {
  if (!entreprise) return [...events];
  const cfc = entreprise.cfcCodes;
  return events.flatMap((event) => {
    if (!(event.pourEntreprises ?? event.companyIds)?.includes(entreprise.id)) return [];
    // « Votre métier » se juge alors pour l'entreprise seule : un lot 242 est celui de FS Chauffage, pas de MS Charpente.
    if (event.type !== "delai_offre" || !event.lot || cfc.length === 0) return [event];
    return [{ ...event, lot: { ...event.lot, ...lotOwnership(event.lot.codes, [{ id: entreprise.id, cfc }]) } }];
  });
}
