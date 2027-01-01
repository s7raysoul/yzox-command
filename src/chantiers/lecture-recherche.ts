import type { SupabaseClient } from "@supabase/supabase-js";
import { sansAdressesMarquees } from "@/architects/ne-plus-contacter";
import type { Database } from "@/lib/database.types";
import { erreurDeLecture } from "@/lib/supabase/base-occupee";
import { FAMILLES, LIGNES_MAX, rangDeLaPage, rechercheValable, RECHERCHE_MAX, type ChoixEntreprises, type Famille, type ResultatRecherche } from "./lecture";
import { chantierEcrit } from "@/quotes/chantier-ecrit";
import { lireChiffres, lireLigne, type ChiffresDuJour, type LigneBrute, type LigneChantier, type Liste } from "./rail";
import type { TypeChantier } from "./type-chantier";

// Lectures de la migration 20261117300000 (lot 7a) : la recherche par entreprise (recherche_generale avec p_companies, la
// commune et le total de chaque famille), plusieurs chantiers d'un coup (chantiers_page p_cles) et la liste d'une commune
// (chantiers_page p_commune et p_canton). Fichier à part de lecture.ts, que d'autres lots modifient : mêmes règles (aucun
// nombre inventé, une réponse incomplète lève une erreur).

type Client = SupabaseClient<Database>;

function companies(entreprises: ChoixEntreprises) {
  return entreprises && entreprises.length > 0 ? [...entreprises] : undefined;
}

/** Un résultat de la recherche, avec la commune du chantier (chantier, lettre) telle qu'écrite. */
export type Resultat = ResultatRecherche & { commune: string | null };

/** Une famille : ses lignes (au plus la limite) et son total avant la limite (« 20 sur 57 »). */
export type FamilleLue = { lignes: Resultat[]; total: number };

type Brut = {
  famille: string;
  id: string;
  project_id: string | null;
  titre: string | null;
  detail: string | null;
  sorte: string | null;
  canton: string | null;
  quand: string | null;
  company_ids: string[] | null;
  commune: string | null;
  total: number | null;
};

/**
 * Un devis trouvé : la base rend son titre et « numéro · client ». Un devis sans chantier indiqué a pour titre le nom du
 * client (chantierEcrit) : la ligne le dirait deux fois (« M. Dupont / 2026-001, M. Dupont »). Le client devient alors le
 * titre, le numéro seul le détail (« M. Dupont / 2026-001 »).
 */
export function ligneDeDevis(titre: string | null, detail: string | null): { titre: string; detail: string | null } {
  const [numero, ...reste] = (detail ?? "").split(" · ");
  const client = reste.join(" · ").trim() || null;
  if (client && !chantierEcrit(titre, client)) return { titre: client, detail: numero.trim() || null };
  return { titre: titre ?? "", detail };
}

/** Les lignes brutes rangées par famille ; le total d'une famille est lu sur ses lignes (le même sur chacune). */
export function rangerResultats(rows: readonly Brut[]): Record<Famille, FamilleLue> {
  const groupes = Object.fromEntries(FAMILLES.map((f) => [f, { lignes: [] as Resultat[], total: 0 }])) as Record<Famille, FamilleLue>;
  for (const row of rows) {
    if (!(FAMILLES as readonly string[]).includes(row.famille)) continue;
    const g = groupes[row.famille as Famille];
    if (typeof row.total !== "number" || !Number.isInteger(row.total) || row.total < 0) throw new Error("Recherche : total manquant.");
    g.total = Math.max(g.total, row.total);
    const { titre, detail } = row.famille === "devis" ? ligneDeDevis(row.titre, row.detail) : { titre: row.titre ?? "", detail: row.detail };
    g.lignes.push({
      famille: row.famille as Famille,
      id: row.id,
      projectId: row.project_id,
      titre,
      detail,
      sorte: row.sorte,
      canton: row.canton,
      quand: row.quand,
      entreprises: row.company_ids ?? [],
      commune: row.commune?.trim() || null,
    });
  }
  for (const f of FAMILLES) {
    // Un total plus petit que les lignes rendues : la réponse est abîmée (jamais un « 6 sur 4 »).
    if (groupes[f].total < groupes[f].lignes.length) throw new Error(`Recherche : total de ${f} incohérent.`);
  }
  return groupes;
}

/**
 * La recherche générale pour un choix d'entreprises : clients, lettres et devis de ces entreprises seulement (filtrés par la
 * base avant le classement) ; chantiers et architectes de toutes. Au plus `limite` lignes par famille (1 à 20), et le total.
 */
export async function chercherPour(client: Client, texte: string, limite: number, entreprises: ChoixEntreprises): Promise<Record<Famille, FamilleLue>> {
  if (!rechercheValable(texte)) return rangerResultats([]);
  const { data, error } = await client.rpc("recherche_generale", {
    p_q: texte.slice(0, RECHERCHE_MAX),
    p_limite: limite,
    p_companies: companies(entreprises),
  });
  if (error) throw erreurDeLecture("Recherche impossible", error);
  // « Ne plus contacter » : l'adresse d'une fiche marquée ne s'écrit pas dans le détail d'un résultat.
  return rangerResultats(await sansAdressesMarquees(client, (data ?? []) as unknown as Brut[]));
}

/** La ligne d'un chantier pour le choix demandé ; horsChoix : il ne concerne pas l'entreprise choisie (lu pour toutes). */
export type ChantierParCle = { ligne: LigneChantier; horsChoix: boolean };

const CLES_MAX = 100;

async function lignesParCles(client: Client, projets: readonly string[], entreprises: ChoixEntreprises): Promise<LigneChantier[]> {
  const lignes: LigneChantier[] = [];
  for (let i = 0; i < projets.length; i += CLES_MAX) {
    const cles = projets.slice(i, i + CLES_MAX).map((id) => `p:${id}`);
    const { data, error } = await client.rpc("chantiers_page", { p_companies: companies(entreprises), p_cles: cles, p_chiffres: false });
    if (error) throw erreurDeLecture("Lecture des chantiers impossible", error);
    const page = (data ?? {}) as { lignes?: unknown };
    if (!Array.isArray(page.lignes)) throw new Error("Lecture des chantiers impossible : réponse incomplète.");
    lignes.push(...(page.lignes as LigneBrute[]).map(lireLigne));
  }
  return lignes;
}

/**
 * Les lignes de plusieurs chantiers, en deux lectures au plus : pour l'entreprise choisie, puis pour toutes celles qui lui
 * manquent (« Pas pour … »). Un chantier sur aucune liste est absent de la carte rendue.
 */
export async function lireChantiers(client: Client, projets: readonly string[], entreprises: ChoixEntreprises): Promise<Map<string, ChantierParCle>> {
  const sortie = new Map<string, ChantierParCle>();
  const uniques = [...new Set(projets)];
  if (uniques.length === 0) return sortie;
  for (const ligne of await lignesParCles(client, uniques, entreprises)) {
    if (ligne.projectId) sortie.set(ligne.projectId, { ligne, horsChoix: false });
  }
  const manquants = uniques.filter((id) => !sortie.has(id));
  if (manquants.length > 0 && entreprises && entreprises.length > 0) {
    for (const ligne of await lignesParCles(client, manquants, null)) {
      if (ligne.projectId) sortie.set(ligne.projectId, { ligne, horsChoix: true });
    }
  }
  return sortie;
}

/** État d'un avis terminé sans décision, dans la liste d'une commune seulement (20261117320000). */
export const TERMINE = "termine";

/**
 * Une ligne « termine » : les mêmes champs qu'une ligne du rail, sans étape. lireLigne (rail.ts, module commun) ne connaît pas
 * cet état, propre à la liste d'une commune : la ligne est lue comme une ligne fermée, puis rangée à part (termines), jamais
 * mêlée aux « Fermé sans décision » du rail.
 */
function lireTermine(brute: LigneBrute): LigneChantier {
  return { ...lireLigne({ ...brute, hors_rail: "clos" }), sousEtat: TERMINE };
}

/** La liste d'une commune : ses lignes, leur total, la suite, et le nombre d'avis connus dans la commune. */
export type PageCommune = {
  /**
   * Avis terminés sans décision (état « termine », 20261117320000) : fermés depuis plus de 7 jours, rien de décidé, d'envoyé
   * ni de devis. Rendus à la fin, le plus récemment fermé d'abord ; à part des lignes ouvertes (lignes).
   */
  termines: LigneChantier[];
  /** Combien la commune en compte en tout (commune.termines), même au-delà de cette page. */
  nombreTermines: number;
  jour: string;
  commune: string;
  canton: string;
  /** Avis connus dans la commune, même ceux qui ne sont sur aucune liste. */
  chantiersConnus: number;
  liste: Liste | null;
  total: number;
  apres: number;
  lignes: LigneChantier[];
  suite: boolean;
  /** Clé de la place de la dernière ligne (suite_cle) : passée en apresCle, elle donne la page suivante ; null sans suite. */
  suiteCle: string | null;
  premierRang?: number;
  chiffres: ChiffresDuJour | null;
};

/**
 * Les chantiers d'une commune et de son canton (toujours ensemble : Cressier NE n'est pas Cressier FR), pour le choix
 * d'entreprises ; sans liste, tous (sur le rail ou hors du rail). Mêmes garde-fous que lirePage.
 */
export async function lireCommune(
  client: Client,
  {
    entreprises,
    commune,
    canton,
    type,
    liste = null,
    limite = 300,
    apres = 0,
    apresCle = null,
    chiffres = false,
  }: {
    entreprises?: ChoixEntreprises;
    commune: string;
    canton: string;
    type?: TypeChantier;
    liste?: Liste | null;
    limite?: number;
    apres?: number;
    /** Reprendre après cette clé (suite_cle d'une page précédente) : une commune de plus de `limite` avis, page après page. */
    apresCle?: string | null;
    chiffres?: boolean;
  },
): Promise<PageCommune> {
  const parPage = Math.min(Math.max(0, Math.floor(limite)), LIGNES_MAX);
  // Après une clé : la position n'est plus un nombre (p_apres et p_apres_cle ne vont pas ensemble).
  const depart = apresCle ? 0 : Math.max(0, Math.floor(apres));
  const { data, error } = await client.rpc("chantiers_page", {
    p_companies: companies(entreprises),
    p_commune: commune,
    p_canton: canton,
    ...(type ? { p_sorte: type } : {}),
    p_liste: liste ?? undefined,
    p_limite: parPage,
    p_apres: depart,
    p_chiffres: chiffres,
    ...(apresCle ? { p_apres_cle: apresCle } : {}),
  });
  if (error) throw erreurDeLecture("Lecture de la commune impossible", error, { cleRefusee: Boolean(apresCle) && error.code === "22023" });
  const page = (data ?? {}) as { jour?: unknown; total?: unknown; lignes?: unknown; suite?: unknown; suite_cle?: unknown; premier_rang?: unknown; commune?: unknown; chiffres?: unknown };
  const c = (page.commune ?? {}) as { chantiers?: unknown; termines?: unknown };
  if (
    typeof page.jour !== "string" ||
    typeof page.total !== "number" ||
    !Array.isArray(page.lignes) ||
    typeof page.suite !== "boolean" ||
    typeof c.chantiers !== "number"
  ) {
    throw new Error("Lecture de la commune impossible : réponse incomplète.");
  }
  if (apresCle) {
    // Après une clé, ne pas déduire la taille à partir de l’ancienne position.
    if (page.lignes.length > parPage) throw new Error(`Lecture de la commune coupée : ${page.lignes.length} lignes reçues pour ${parPage} demandées.`);
  } else {
    const attendues = Math.max(0, Math.min(parPage, page.total - depart));
    if (page.lignes.length !== attendues) throw new Error(`Lecture de la commune coupée : ${page.lignes.length} lignes reçues sur ${attendues} annoncées.`);
  }
  // Sans liste, la base dit combien d'avis sont terminés ; avec une liste, il n'y en a jamais (0).
  const nombreTermines = typeof c.termines === "number" && Number.isInteger(c.termines) && c.termines >= 0 ? c.termines : 0;
  const ouvertes: LigneChantier[] = [];
  const termines: LigneChantier[] = [];
  for (const brute of page.lignes as LigneBrute[]) {
    if (brute.hors_rail === TERMINE) termines.push(lireTermine(brute));
    else ouvertes.push(lireLigne(brute));
  }
  if (termines.length > nombreTermines || nombreTermines > page.total) throw new Error("Lecture de la commune impossible : avis terminés incohérents.");
  return {
    termines,
    nombreTermines,
    jour: page.jour,
    commune,
    canton,
    chantiersConnus: c.chantiers,
    liste,
    total: page.total,
    apres: depart,
    lignes: ouvertes,
    suite: page.suite,
    ...rangDeLaPage(page.premier_rang, page.total, page.lignes.length, page.suite),
    suiteCle: page.suite && typeof page.suite_cle === "string" ? page.suite_cle : null,
    chiffres: chiffres ? lireChiffres(page.chiffres) : null,
  };
}
