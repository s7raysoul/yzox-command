import type { SupabaseClient } from "@supabase/supabase-js";
import { sansAdressesMarquees } from "@/architects/ne-plus-contacter";
import type { Database } from "@/lib/database.types";
import { erreurDeLecture } from "@/lib/supabase/base-occupee";
import { todayZurich } from "@/lib/format";
import { lireChiffres, lireLigne, lireLignes, type ChiffresDuJour, type Etape, type LigneBrute, type LigneChantier, type Liste } from "./rail";
import type { TypeChantier } from "./type-chantier";

// Lectures du rail des chantiers, des nombres du jour et de la recherche générale (fonctions SQL de la migration
// 20261115100000_rail_des_chantiers.sql). Les pages de la v4.0 lisent par ici : elles n'écrivent pas de SQL. Chaque lecture
// est faite avec le client de l'utilisateur (règles d'accès de l'équipe).

type Client = SupabaseClient<Database>;

/** Choix d'entreprises : null ou vide pour toutes. */
export type ChoixEntreprises = readonly string[] | null | undefined;

/** Lignes par page : 300 par défaut, 500 au plus (la base refuse au-delà). */
export const LIGNES_PAR_PAGE = 300;
export const LIGNES_MAX = 500;

function companies(entreprises: ChoixEntreprises) {
  return entreprises && entreprises.length > 0 ? [...entreprises] : undefined;
}

/** En complément du tableau par état, les dépôts et les devis signalés depuis une lettre. */
type ListePage = Liste | "suivis_devis";

export type PageChantiers = {
  /** Jour de Zurich du calcul (AAAA-MM-JJ), lu par la base : c'est lui que l'écran affiche. */
  jour: string;
  chiffres: ChiffresDuJour;
  /** La liste lue ; null : le rail (les cinq étapes, qui portent tous les à-faire). */
  liste: ListePage | null;
  /** Lignes de la liste, toutes pages comprises. */
  total: number;
  /** Position de la première ligne de cette page (0 pour la première page). */
  apres: number;
  lignes: LigneChantier[];
  /** Il reste des lignes après cette page. */
  suite: boolean;
  /**
   * Clé de la place de la dernière ligne (suite_cle, migration 270000) : passée en apresCle, elle donne la page suivante même si
   * la liste a changé entre-temps (pour une entreprise : ni avis sauté ni revu ; en « Toutes », un avis dont la meilleure note
   * restante change peut revenir plus bas, ou ne se retrouver qu'au début). null si la base ne l'a pas rendue.
   */
  suiteCle?: string | null;
  /** Chaque colonne de Gardé à Signé a sa propre clé, indépendante de celle de Nouveau. */
  suitesEtapes?: Partial<Record<Exclude<Etape, "nouveau">, string>>;
  /** Début actuel de la page après une clé, calculé avant la limite. La première ligne a le rang 1. */
  premierRang?: number;
  /** Nombre d’offres déposées sur toute la liste Devis, y compris après la dernière ligne visible. */
  offresDeposees?: number;
  /** Dans Tout › Devis, seuls les suivis absents du tableau restent à paginer. */
  totalSuivisDevis?: number;
};

/**
 * Une page en une lecture : tous les nombres du jour et les lignes d'une liste, calculés sur le même instant, pour le jour de
 * Zurich que la base lit elle-même (renvoyé dans `jour`). Sans liste : le rail (Nouveau à Signé), dans l'ordre des échéances.
 * Une réponse incomplète (moins de lignes que la page n'en annonce) lève une erreur au lieu d'afficher une liste coupée.
 *
 * Pagination par position : entre deux pages, une ligne peut avoir changé de place (une décision prise entre-temps, minuit
 * passé) ; l'écran qui ajoute la page suivante dédoublonne par `cle`.
 */
export async function lirePage(client: Client, options: OptionsPage = {}): Promise<PageChantiers> {
  return (await lirePageEtNombres(client, options)).page;
}

type OptionsPage = { entreprises?: ChoixEntreprises; liste?: ListePage | null; type?: TypeChantier; limite?: number; apres?: number; apresCle?: string | null; noteMin?: number | null };

/**
 * lirePage, avec les nombres du jour tels que la base les rend (`chiffres` de chantiers_page) : exactement ce que rend
 * chantiers_chiffres en « Tout ». Sur un type, les nombres sont ceux du même ensemble filtré que les lignes, avant la limite.
 */
async function lirePageEtNombres(
  client: Client,
  { entreprises, liste = null, type, limite = LIGNES_PAR_PAGE, apres = 0, apresCle = null, noteMin = null }: OptionsPage = {},
): Promise<{ page: PageChantiers; chiffresBruts: unknown }> {
  const parPage = Math.min(Math.max(0, Math.floor(limite)), LIGNES_MAX);
  // Après une clé : la position n'est plus un nombre (p_apres et p_apres_cle ne vont pas ensemble).
  const depart = apresCle ? 0 : Math.max(0, Math.floor(apres));
  const { data, error } = await client.rpc("chantiers_page", {
    p_companies: companies(entreprises),
    p_liste: liste ?? undefined,
    ...(type ? { p_sorte: type } : {}),
    p_limite: parPage,
    p_apres: depart,
    // Lot 13 : Nouveau sans les avis notés sous ce seuil (un avis sans note reste) ; null : tout.
    p_note_min: noteMin ?? undefined,
    ...(apresCle ? { p_apres_cle: apresCle } : {}),
  });
  if (error) {
    // Le code de la base suit (22023 : une clé de suite illisible ou mal posée) : l'écran distingue une clé refusée d'une panne.
    throw erreurDeLecture("Lecture des chantiers impossible", error, { cleRefusee: Boolean(apresCle) && error.code === "22023" });
  }
  return pageDeLaReponse(data, { liste, parPage, depart, apresCle });
}

/** Une clé garde la place dans le tri. Le rang peut avoir changé depuis la page précédente. */
export function rangDeLaPage(valeur: unknown, total: number, lues: number, suite: boolean): { premierRang?: number } {
  if (valeur == null) return {};
  if (typeof valeur !== "number" || !Number.isSafeInteger(valeur) || valeur < 1 || lues === 0 ||
      valeur + lues - 1 > total || suite !== (valeur + lues - 1 < total)) {
    throw new Error("Lecture des chantiers impossible : rang de page incohérent.");
  }
  return { premierRang: valeur };
}

/** Le titre d'une étape ou de sa suite décrit la liste entière, même après 300 chantiers. */
export function depotsDeLaListe(valeur: unknown, total: number): { offresDeposees?: number } {
  if (valeur == null) return {};
  if (typeof valeur !== "number" || !Number.isSafeInteger(valeur) || valeur < 0 || valeur > total) {
    throw new Error("Lecture des chantiers impossible : nombre de dépôts incohérent.");
  }
  return { offresDeposees: valeur };
}

/**
 * Une page lue dans une réponse de chantiers_page avec les nombres (celle de l'appel, ou la même réponse rendue dans celle
 * de l'accueil) : mêmes garde-fous partout (réponse incomplète, liste coupée).
 */
export function pageDeLaReponse(
  data: unknown,
  { liste, parPage, depart, apresCle = null }: { liste: ListePage | null; parPage: number; depart: number; apresCle?: string | null },
): { page: PageChantiers; chiffresBruts: unknown } {
  const page = (data ?? {}) as { jour?: unknown; chiffres?: unknown; total?: unknown; lignes?: unknown; suite?: unknown; suite_cle?: unknown; premier_rang?: unknown; offres_deposees?: unknown };
  if (
    typeof page.jour !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(page.jour) ||
    typeof page.total !== "number" ||
    !Array.isArray(page.lignes) ||
    typeof page.suite !== "boolean"
  ) {
    throw new Error("Lecture des chantiers impossible : réponse incomplète.");
  }
  if (apresCle) {
    // Après une clé, ne pas déduire la taille à partir de l’ancienne position.
    if (page.lignes.length > parPage) throw new Error(`Lecture des chantiers coupée : ${page.lignes.length} lignes reçues pour ${parPage} demandées.`);
  } else {
    const attendues = Math.max(0, Math.min(parPage, page.total - depart));
    if (page.lignes.length !== attendues || page.suite !== page.total > depart + parPage) {
      throw new Error(`Lecture des chantiers coupée : ${page.lignes.length} lignes reçues sur ${attendues} annoncées.`);
    }
  }
  return {
    page: {
      jour: page.jour,
      chiffres: lireChiffres(page.chiffres),
      liste,
      total: page.total,
      apres: depart,
      lignes: lireLignes(page.lignes as LigneBrute[]),
      suite: page.suite,
      suiteCle: typeof page.suite_cle === "string" ? page.suite_cle : null,
      ...rangDeLaPage(page.premier_rang, page.total, page.lignes.length, page.suite),
      ...depotsDeLaListe(page.offres_deposees, page.total),
    },
    chiffresBruts: page.chiffres,
  };
}

/** Une liste sans les nombres du jour (p_chiffres = false) : une étape 2 à 5 ou hors du rail ne lit pas Nouveau. */
export type ListeLue = { jour: string; liste: Liste; total: number; apres: number; lignes: LigneChantier[]; suite: boolean };

/**
 * Les lignes d'une liste seules, sans les nombres du jour : la base ne parcourt pas Nouveau pour une étape 2 à 5 (40 à 60 ms).
 * Mêmes garde-fous que lirePage (une réponse coupée lève une erreur).
 */
export async function lireListe(
  client: Client,
  { entreprises, liste, limite = LIGNES_PAR_PAGE, apres = 0, noteMin = null }: { entreprises?: ChoixEntreprises; liste: Liste; limite?: number; apres?: number; noteMin?: number | null },
): Promise<ListeLue> {
  const parPage = Math.min(Math.max(0, Math.floor(limite)), LIGNES_MAX);
  const depart = Math.max(0, Math.floor(apres));
  const { data, error } = await client.rpc("chantiers_page", {
    p_companies: companies(entreprises),
    p_liste: liste,
    p_limite: parPage,
    p_apres: depart,
    p_note_min: noteMin ?? undefined,
    p_chiffres: false,
  });
  if (error) throw erreurDeLecture("Lecture des chantiers impossible", error);
  return listeDeLaReponse(data, { liste, parPage, depart });
}

/** Une liste lue dans une réponse de chantiers_page sans les nombres (celle de l'appel, ou la même rendue dans l'accueil). */
export function listeDeLaReponse(data: unknown, { liste, parPage, depart }: { liste: Liste; parPage: number; depart: number }): ListeLue {
  const page = (data ?? {}) as { jour?: unknown; total?: unknown; lignes?: unknown; suite?: unknown };
  if (typeof page.jour !== "string" || typeof page.total !== "number" || !Array.isArray(page.lignes) || typeof page.suite !== "boolean") {
    throw new Error("Lecture des chantiers impossible : réponse incomplète.");
  }
  const attendues = Math.max(0, Math.min(parPage, page.total - depart));
  if (page.lignes.length !== attendues) throw new Error(`Lecture des chantiers coupée : ${page.lignes.length} lignes reçues sur ${attendues} annoncées.`);
  return { jour: page.jour, liste, total: page.total, apres: depart, lignes: lireLignes(page.lignes as LigneBrute[]), suite: page.suite };
}

/** Les nombres du jour seuls (pastilles), pour un choix d'entreprises. */
export async function lireChiffresDuJour(
  client: Client,
  { entreprises }: { entreprises?: ChoixEntreprises } = {},
): Promise<ChiffresDuJour> {
  const { data, error } = await client.rpc("chantiers_chiffres", { p_companies: companies(entreprises) });
  if (error) throw erreurDeLecture("Lecture des nombres du jour impossible", error);
  return lireChiffres(data);
}

/** Nouveau d'une entreprise : ses avis notés 5 et 4, et son total (chantiers_chiffres pour elle seule). */
export type NouveauDUneEntreprise = { id: string; cinq: number; quatre: number; total: number; sousTrois: number };

/**
 * Nouveau entreprise par entreprise à partir des nombres de chacune ({ "<id>": chiffres }, tels que la base les rend), dans
 * l'ordre des entreprises données. Une entreprise absente ou aux nombres illisibles est laissée de côté (jamais un zéro
 * inventé). Aucune entreprise lisible alors qu'il y en a plusieurs : la rangée manquera, et le journal du serveur le dit.
 */
export function nouveauParEntreprise(parEntreprise: unknown, ids: readonly string[]): NouveauDUneEntreprise[] {
  const nombres = parEntreprise && typeof parEntreprise === "object" && !Array.isArray(parEntreprise) ? (parEntreprise as Record<string, unknown>) : {};
  const lues = ids.flatMap((id) => {
    try {
      const c = lireChiffres(nombres[id]);
      const par = c.nouveauParNote;
      return par ? [{ id, cinq: par["5"], quatre: par["4"], total: c.etapes.nouveau, sousTrois: par["0"] + par["1"] + par["2"] }] : [];
    } catch {
      return [];
    }
  });
  if (lues.length === 0 && ids.length > 1) {
    console.error("Nombres par entreprise : aucune entreprise lisible dans la réponse, la rangée manque", { entreprises: ids.length, recues: Object.keys(nombres).length });
  }
  return lues;
}

/** PostgREST ne connaît pas la fonction appelée (pas encore en base, ou sa liste de fonctions pas encore relue), ou pas avec ces paramètres. */
export const FONCTION_ABSENTE = "PGRST202";

/** Les nombres de chaque entreprise active ({ "<id>": chiffres }), en une lecture (chantiers_chiffres_par_entreprise). Une erreur lève. */
async function lireNombresParEntreprise(client: Client): Promise<unknown> {
  const { data, error } = await client.rpc("chantiers_chiffres_par_entreprise", {});
  if (error) throw erreurDeLecture("Lecture des nombres par entreprise impossible", error);
  return data;
}

/** Durée du cache des nombres par entreprise : ils se relisent au plus une fois par minute (par serveur). */
export const PAR_ENTREPRISE_CACHE_MS = 60_000;

const parEntrepriseEnCache = new Map<TypeChantier, { jour: string; expire: number; valeur: Promise<unknown> }>();

/**
 * Les nombres de chaque entreprise, gardés une minute (19.11.2026). La rangée « Par entreprise » et les boutons du geste en
 * bloc les demandent à chaque affichage de Chantiers et d'Aujourd'hui en « Toutes », donc après chaque décision : la lecture
 * repartait à chaque fois, et retenait le geste suivant dans la file (une lecture partie n'est jamais coupée). Comme les
 * nombres de la pastille (lireNombresDeLaPastilleEnCache) : le cache ne contient que des nombres communs à toute l'équipe
 * (des comptes d'avis par entreprise et par note), sans nom, titre ni rien qui dépende de la personne connectée. Il ne se
 * remplit qu'avec une lecture faite par un membre de l'équipe (un profil, comme is_team_member() dans la base) : la lecture
 * d'un compte connecté qui n'en est pas un (RLS : il ne voit rien) n'est ni gardée ni servie depuis le cache. Il change avec
 * le jour à Zurich, et une lecture manquée n'est pas gardée (la suivante réessaie). Aujourd'hui et la lecture d'avant ne
 * lisent que les nombres de « Tout ». Seul chantiers_ecran peut remplir les entrées propres à chaque type d'avis.
 */
export function lireNombresParEntrepriseEnCache(client: Client, { membre, maintenant = new Date() }: { membre: boolean; maintenant?: Date }): Promise<unknown> {
  if (!membre) return lireNombresParEntreprise(client);
  const garde = nombresParEntrepriseGardes({ maintenant });
  if (garde) return garde;
  const valeur = lireNombresParEntreprise(client);
  garderNombresParEntreprise(valeur, { maintenant });
  return valeur;
}

/**
 * Les nombres par entreprise gardés et encore valables (même jour à Zurich, moins d'une minute), sans rien lire ; null : rien
 * de gardé. À ne servir qu'à un membre de l'équipe (voir lireNombresParEntrepriseEnCache).
 */
export function nombresParEntrepriseGardes({ maintenant = new Date(), type = null }: { maintenant?: Date; type?: TypeChantier } = {}): Promise<unknown> | null {
  const garde = parEntrepriseEnCache.get(type);
  return garde && garde.jour === todayZurich(maintenant) && garde.expire > maintenant.getTime() ? garde.valeur : null;
}

/**
 * Garde une minute des nombres par entreprise lus par un membre de l'équipe : ceux de chantiers_chiffres_par_entreprise, ou
 * les mêmes rendus par la lecture de l'écran Chantiers (chantiers_ecran, p_par_entreprise). Une lecture manquée n'est pas
 * gardée (la suivante réessaie).
 */
export function garderNombresParEntreprise(valeur: Promise<unknown>, { maintenant = new Date(), type = null }: { maintenant?: Date; type?: TypeChantier } = {}) {
  const entree = { jour: todayZurich(maintenant), expire: maintenant.getTime() + PAR_ENTREPRISE_CACHE_MS, valeur };
  parEntrepriseEnCache.set(type, entree);
  valeur.catch(() => {
    if (parEntrepriseEnCache.get(type) === entree) parEntrepriseEnCache.delete(type);
  });
}

/** Vide le cache des nombres par entreprise (tests). */
export function viderCacheParEntreprise() {
  parEntrepriseEnCache.clear();
}

/**
 * Nouveau entreprise par entreprise (« Carrelage : 8 à 5/5 · 291 à 4/5 ») : une seule lecture pour toutes les entreprises
 * actives (chantiers_chiffres_par_entreprise, 20261119100000 : le rail calculé une fois), gardée une minute (membre : la
 * personne connectée est de l'équipe). Une lecture manquée, ou la fonction absente de la base, laisse la rangée de côté
 * (jamais un zéro inventé) et se dit au journal du serveur.
 */
export async function lireNouveauParEntreprise(client: Client, ids: readonly string[], { membre, maintenant }: { membre: boolean; maintenant?: Date }): Promise<NouveauDUneEntreprise[]> {
  try {
    return nouveauParEntreprise(await lireNombresParEntrepriseEnCache(client, { membre, maintenant }), ids);
  } catch (erreur) {
    const code = (erreur as { code?: unknown } | null)?.code ?? null;
    console.error("Nombres par entreprise : lecture impossible", { code, fonctionAbsente: code === FONCTION_ABSENTE });
    return [];
  }
}

/** Familles de la recherche générale, dans l'ordre où elle les rend. */
export const FAMILLES = ["chantier", "architecte", "client", "lettre", "devis"] as const;

export type Famille = (typeof FAMILLES)[number];

export type ResultatRecherche = {
  famille: Famille;
  /** Le projet, l'architecte, le dernier devis du client, le brouillon ou le message commun, le devis. */
  id: string;
  projectId: string | null;
  titre: string;
  /** Pour un client : sa localité (jamais sa rue) et son nombre de devis. */
  detail: string | null;
  /** enquete ou appel_offres (chantier), offre, prise_de_contact ou message_commun (lettre), statut du devis. */
  sorte: string | null;
  canton: string | null;
  quand: string | null;
  entreprises: string[];
};

type ResultatBrut = {
  famille: string;
  id: string;
  project_id: string | null;
  titre: string | null;
  detail: string | null;
  sorte: string | null;
  canton: string | null;
  quand: string | null;
  company_ids: string[] | null;
};

/** Longueur lue par la recherche : la base ne lit que les 100 premiers caractères. */
export const RECHERCHE_MAX = 100;

/** Texte assez long pour chercher : 2 caractères au moins, hors espaces (la base applique la même règle). */
export function rechercheValable(texte: string) {
  return texte.slice(0, RECHERCHE_MAX).trim().replace(/\s+/g, " ").length >= 2;
}

/**
 * Recherche générale : chaque mot doit être présent, dans n'importe quel ordre ; au plus `limite` résultats par famille
 * (1 à 20), rangés par famille. Un texte trop court ne fait pas d'aller-retour et rend des familles vides.
 */
export async function chercher(client: Client, texte: string, limite = 5): Promise<Record<Famille, ResultatRecherche[]>> {
  const groupes = Object.fromEntries(FAMILLES.map((f) => [f, [] as ResultatRecherche[]])) as Record<Famille, ResultatRecherche[]>;
  if (!rechercheValable(texte)) return groupes;
  const { data, error } = await client.rpc("recherche_generale", { p_q: texte.slice(0, RECHERCHE_MAX), p_limite: limite });
  if (error) throw erreurDeLecture("Recherche impossible", error);
  // « Ne plus contacter » : l'adresse d'une fiche marquée ne s'écrit pas dans le détail d'un résultat.
  for (const row of await sansAdressesMarquees(client, (data ?? []) as unknown as ResultatBrut[])) {
    if (!(FAMILLES as readonly string[]).includes(row.famille)) continue;
    groupes[row.famille as Famille].push({
      famille: row.famille as Famille,
      id: row.id,
      projectId: row.project_id,
      titre: row.titre ?? "",
      detail: row.detail,
      sorte: row.sorte,
      canton: row.canton,
      quand: row.quand,
      entreprises: row.company_ids ?? [],
    });
  }
  return groupes;
}

// ——— Lectures complètes (lot 3 : Aujourd'hui, la liste des chantiers, la page d'un chantier) ———

/** Pages de 500 lues au plus par une lecture complète (2 500 lignes) : au-delà, la liste dit qu'il en reste. */
const PAGES_MAX = 5;

/**
 * Une liste lue jusqu'à `nombre` lignes (le rail sans liste, ou une liste), par pages de 500 au plus : la première lecture donne
 * les nombres, les suivantes complètent les lignes, dédoublonnées par clé (une ligne qui a bougé entre deux pages est au pire
 * montrée à sa place d'avant). `suite` : il reste des lignes au-delà de celles rendues.
 */
export async function lireJusqua(
  client: Client,
  { entreprises, liste = null, nombre }: { entreprises?: ChoixEntreprises; liste?: Liste | null; nombre: number },
): Promise<PageChantiers> {
  const voulu = Math.max(0, Math.min(Math.floor(nombre), LIGNES_MAX * PAGES_MAX));
  const page = await lirePage(client, { entreprises, liste, limite: Math.min(voulu, LIGNES_MAX) });
  if (!page.suite || voulu <= LIGNES_MAX) return page;
  const lignes = [...page.lignes];
  const vues = new Set(lignes.map((l) => l.cle));
  let apres = page.lignes.length;
  let suite: boolean = page.suite;
  while (suite && apres < voulu) {
    const p = await lirePage(client, { entreprises, liste, limite: Math.min(LIGNES_MAX, voulu - apres), apres });
    for (const l of p.lignes) {
      if (vues.has(l.cle)) continue;
      vues.add(l.cle);
      lignes.push(l);
    }
    apres += p.lignes.length;
    suite = p.suite;
    if (p.lignes.length === 0) break;
  }
  return { ...page, lignes, suite };
}

/** Ligne d'un chantier, lue dans sa liste par chantiers_page (avec ce qu'elle seule rend : titre court, lots, entreprises). */
export type ChantierLu = {
  /** Jour de Zurich de la lecture. */
  jour: string;
  ligne: LigneChantier;
  /** La liste où la ligne a été trouvée : son étape, sinon son état hors du rail. */
  liste: Liste;
  /** La ligne n'a pas été trouvée pour le choix d'entreprises demandé : elle vient de la lecture de toutes les entreprises. */
  horsChoix: boolean;
};

/**
 * La ligne d'un chantier (« p:<projet> »), lue directement (p_cle, lot 13 : une lecture, sans liste ni nombres). Avec une
 * entreprise choisie que le chantier ne concerne pas, la lecture se refait pour toutes les entreprises. null : le chantier
 * n'est sur aucune liste (projet inconnu, ou sorti des listes).
 */
export async function lireChantier(client: Client, projectId: string, entreprises: ChoixEntreprises): Promise<ChantierLu | null> {
  const cle = `p:${projectId}`;
  const pour = async (choix: ChoixEntreprises): Promise<Omit<ChantierLu, "horsChoix"> | null> => {
    const { data, error } = await client.rpc("chantiers_page", { p_companies: companies(choix), p_cle: cle, p_chiffres: false });
    if (error) throw erreurDeLecture("Lecture du chantier impossible", error);
    const page = (data ?? {}) as { jour?: unknown; lignes?: unknown };
    if (typeof page.jour !== "string" || !Array.isArray(page.lignes)) throw new Error("Lecture du chantier impossible : réponse incomplète.");
    const brute = (page.lignes as LigneBrute[]).find((l) => l.cle === cle);
    if (!brute) return null;
    let ligne: LigneChantier;
    try {
      ligne = lireLigne(brute);
    } catch (e) {
      // Ligne illisible (étape inconnue) : journalisée, le chantier se lit comme hors des listes plutôt que de tout casser.
      console.error(`chantiers_rail : chantier ${cle} illisible : ${(e as Error).message}`);
      return null;
    }
    const liste = (ligne.etape ?? ligne.horsRail) as Liste | null;
    if (!liste) return null;
    return { jour: page.jour, ligne, liste };
  };
  const choisie = await pour(entreprises);
  if (choisie) return { ...choisie, horsChoix: false };
  if (!entreprises || entreprises.length === 0) return null;
  const toutes = await pour(null);
  return toutes ? { ...toutes, horsChoix: true } : null;
}

/** Les étapes après Nouveau, lues chacune à part, sans les nombres du jour. */
const ETAPES_SUIVANTES = ["garde", "contacte", "devis", "signe"] as const;

/** Une promesse dont l'échec est attendu ailleurs : ne passe jamais pour un rejet oublié dans les journaux du serveur. */
function tenue<T>(promesse: Promise<T>): Promise<T> {
  promesse.catch(() => undefined);
  return promesse;
}

/** Ce qu'Aujourd'hui lit, morceau par morceau (lancerAujourdhui) ; chaque promesse lève si sa lecture échoue. */
export type LecturesAujourdhui = {
  /** La première lecture : « À trier » (ses premières lignes) et les nombres du jour (chiffresBruts : tels que la base les rend). */
  trier: Promise<PageChantiers & { chiffresBruts: unknown }>;
  /** Les appels d'offres qui ferment bientôt : la liste lue ; null quand les nombres disent qu'il n'y en a aucun (rien n'est lu). */
  decider: Promise<ListeLue | null>;
  /** Tout, comme une page du rail (lireAujourdhui) : « À trier », les appels d'offres à décider, et Gardé à Signé. */
  tout: Promise<PageChantiers & { chiffresBruts: unknown }>;
  /** Tenue dès que les listes d'après les nombres sont parties (ou que la première lecture a échoué) : la suite de l'écran se lance après. */
  listesLancees: Promise<void>;
};

/**
 * Ce qu'Aujourd'hui lit (lot 13), sans traverser tout Nouveau, dans l'ordre de l'écran (18.11.2026 : les lectures passent une
 * par une, chaque bloc s'affiche dès que la sienne est faite) :
 *   1. « À trier » (les huit mieux notés) avec les nombres du jour : le premier bloc de l'écran n'attend que cette lecture ;
 *   2. dès que les nombres sont là : les appels d'offres qui ferment bientôt, puis les étapes Gardé à Signé (qui portent tous
 *      les autres à-faire). Une liste que les nombres de la première lecture disent vide n'est pas lue : la base compte une
 *      liste et la rend avec la même règle (la ligne porte le nom de la liste) : offres_a_decider pour les appels d'offres
 *      qui ferment, etapes pour Gardé, Contacté, Devis et Signé. Une liste à zéro est donc vide, et l'écran affiche ce qu'il
 *      affichait pour une liste vide.
 *
 * chiffresBruts : les nombres du jour tels que la base les a rendus avec « À trier » (ceux de chantiers_chiffres pour les mêmes
 * entreprises) : l'écran y lit aussi les nombres du matin, sans seconde lecture.
 * Les lignes de `tout` sont rendues comme une page du rail (dédoublonnées par clé) ; suite : Nouveau n'est pas lu en entier.
 * Chaque liste lit 500 lignes au plus : une carte qui en montre moins que son nombre le dit (« Et 3 autres »).
 */
export function lancerAujourdhui(client: Client, entreprises: ChoixEntreprises, aTrier = 8): LecturesAujourdhui {
  const trier = tenue(lirePageEtNombres(client, { entreprises, liste: "a_trier", limite: aTrier }).then(({ page, chiffresBruts }) => ({ ...page, chiffresBruts })));
  // Lancées ensemble dès que les nombres sont là : la file les fait passer dans cet ordre.
  const listes = tenue(
    trier.then(({ chiffres: c }) => {
      const lire = (liste: Liste, nombre: number) => tenue(nombre > 0 ? lireListe(client, { entreprises, liste, limite: LIGNES_MAX }) : Promise.resolve(null));
      return {
        decider: lire("offres_a_decider", c.offresADecider),
        suivantes: ETAPES_SUIVANTES.map((liste) => lire(liste, c.etapes[liste])),
      };
    }),
  );
  const decider = tenue(listes.then((l) => l.decider));
  const tout = tenue(
    Promise.all([trier, listes]).then(async ([page, l]) => {
      const lues = await Promise.all([l.decider, ...l.suivantes]);
      const vues = new Set<string>();
      const lignes = [...page.lignes, ...lues.flatMap((lue) => lue?.lignes ?? [])].filter((ligne) => !vues.has(ligne.cle) && vues.add(ligne.cle));
      return { ...page, liste: null, total: lignes.length, apres: 0, lignes, suite: true };
    }),
  );
  return { trier, decider, tout, listesLancees: listes.then(() => undefined, () => undefined) };
}

/** Tout ce qu'Aujourd'hui lit, d'un bloc (lancerAujourdhui) : une page du rail ; une lecture manquée lève. */
export function lireAujourdhui(client: Client, entreprises: ChoixEntreprises, aTrier = 8): Promise<PageChantiers & { chiffresBruts: unknown }> {
  return lancerAujourdhui(client, entreprises, aTrier).tout;
}

/**
 * Les lignes de la carte « Appels d'offres qui ferment bientôt », dès que leur liste est lue : celles que le rangement de toute
 * la lecture donnerait (rangerAujourdhui : les lignes de « À trier » puis de la liste, sans doublon, qui portent cette liste).
 * null : la liste dépasse ce qu'une lecture rend (500 lignes) ; seule toute la lecture peut alors le dire.
 */
export function lignesADecider(trier: Pick<PageChantiers, "lignes">, decider: ListeLue | null): LigneChantier[] | null {
  if (decider && decider.lignes.length < decider.total) return null;
  const vues = new Set<string>();
  return [...trier.lignes, ...(decider?.lignes ?? [])].filter((l) => !vues.has(l.cle) && vues.add(l.cle)).filter((l) => l.listes.includes("offres_a_decider"));
}

/** Ce que Chantiers lit, morceau par morceau (lancerChantiers) ; chaque promesse lève si sa lecture échoue. */
export type LecturesChantiers = {
  /** La première lecture : Nouveau (ses lignes, ou aucune sur une autre étape) avec les nombres du jour. */
  nouveau: Promise<PageChantiers>;
  /** Tout le rail de la page : Nouveau puis Gardé à Signé ; suite : une de ces étapes dépasse 300 lignes. */
  page: Promise<PageChantiers>;
};

/**
 * Ce que Chantiers lit (lot 13 : une lecture par liste), dans l'ordre de l'écran (18.11.2026) : Nouveau avec les nombres du
 * jour (la liste et le sélecteur des étapes n'attendent que cette lecture), puis, dès que les nombres sont là, Gardé à Signé
 * (300 lignes au plus chacune, sans les nombres : la base ne relit pas Nouveau). Une étape que les nombres disent vide n'est
 * pas lue (la base compte une étape et rend sa liste avec la même règle).
 */
export function lancerChantiers(
  client: Client,
  options: { entreprises?: ChoixEntreprises; limite?: number; apres?: number; apresCle?: string | null; noteMin?: number | null },
): LecturesChantiers {
  const { entreprises } = options;
  const nouveau = tenue(lirePage(client, { ...options, liste: "nouveau" }));
  const page = tenue(
    nouveau.then(async (n) => {
      const suivantes = await Promise.all(ETAPES_SUIVANTES.map((liste) => (n.chiffres.etapes[liste] > 0 ? lireListe(client, { entreprises, liste, limite: 300 }) : null)));
      // suite : une étape de Gardé à Signé dépasse 300 lignes (Nouveau a son propre « Voir la suite »).
      return { ...n, liste: null, lignes: [...n.lignes, ...suivantes.flatMap((l) => l?.lignes ?? [])], suite: suivantes.some((l) => l?.suite === true) };
    }),
  );
  return { nouveau, page };
}
