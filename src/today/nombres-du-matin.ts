import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { chosesHorsTri } from "./rules";
import type { DayCountKey } from "./types";

// Les nombres du matin (lot 13, « tout montrer, trié par note ») : une seule lecture pour la pastille de l'icône, l'alerte du
// matin, l'écran Aujourd'hui et le récapitulatif, qui disent ainsi la même chose au même moment. Source : la base
// (chantiers_page, liste « fin_proche », avec ses nombres, qui sont ceux de chantiers_chiffres), lue avec la clé de service
// (alerte, récapitulatif) ou le client de l'utilisateur (pastille, écran). Chaque nombre affiché vient d'un compte de la base
// (chiffres, total), jamais de la longueur d'une liste lue en partie. Jamais le total de « Nouveau » dans la pastille :
// seulement ce qui demande son attention aujourd'hui (règles de l'orchestrateur, 16.11.2026, que le patron pourra ajuster) :
//   - nouveaux avis (depuis la collecte du matin) notés 4 ou 5 ;
//   - appels d'offres notés 4 ou 5 qui se terminent dans les 7 jours et sur lesquels rien n'est décidé (encore dans Nouveau),
//     sans compter une seconde fois ceux qui sont déjà parmi les nouveaux avis ;
//   - plus, comme avant, les lettres à valider et les rappels (chosesHorsTri).

type Client = SupabaseClient<Database>;

/** Une note « forte » : 4 ou 5 sur 5. */
export const NOTE_FORTE = 4;

/**
 * Depuis quand on compte les nouveaux avis. Aujourd'hui, la base ne sait compter que depuis la collecte du matin. Avec la
 * migration 20261115240000 (paramètre p_depuis), chaque lecteur passera son instant : l'alerte, le début de son lot de
 * collecte ; le récapitulatif, le récapitulatif précédent ; la pastille, le début de la journée à Zurich.
 */
export type Depuis = { sorte: "collecte_du_matin" } | { sorte: "instant"; instant: string; /** « depuis la collecte de 15 h » */ libelle: string };

export const DEPUIS_LA_COLLECTE_DU_MATIN: Depuis = { sorte: "collecte_du_matin" };

/** Ce que la phrase dit de la période : « ce matin », ou le libellé de l'instant. */
export function libelleDepuis(depuis: Depuis) {
  return depuis.sorte === "collecte_du_matin" ? "ce matin" : depuis.libelle;
}

/** Les paramètres de la lecture pour ce « depuis » ; un instant ne se lit pas encore (la base ne le sait pas avant 240000). */
function parametresDepuis(depuis: Depuis): Record<string, never> {
  if (depuis.sorte === "instant") throw new Error("Compter depuis un instant demande la migration 20261115240000 (p_depuis).");
  return {};
}

const NOTES = ["0", "1", "2", "3", "4", "5"] as const;
export type ParNote = Record<(typeof NOTES)[number], number>;

export type NombresDuMatin = {
  /** Jour des nombres (Zurich) et début de la collecte du matin (null : aucune). */
  jour: string | null;
  derniereCollecte: string | null;
  /** Le stock de « Nouveau » (pour information : jamais dans la pastille). */
  nouveau: number;
  /** Arrivés depuis la collecte du matin : tous, par note, pas encore notés, et notés 4 ou 5. */
  nouveauxDuMatin: number;
  nouveauxDuMatinParNote: ParNote;
  nouveauxDuMatinSansNote: number;
  nouveauxDuMatinForts: number;
  /** Appels d'offres qui finissent dans 7 jours (encore à trier ou gardés, toutes notes : la liste « fin_proche »). */
  finProche: number;
  /** Parmi eux, notés 4 ou 5 et encore dans Nouveau (rien de décidé) ; dont arrivés depuis la collecte du matin. */
  finProcheADecider: number;
  finProcheADeciderDuMatin: number;
};

/** Une ligne de la liste « fin_proche » telle que les lecteurs la prennent (le récapitulatif en montre les premières). */
export type LigneFinProche = Record<string, unknown> & {
  project_id?: string | null;
  etape?: string | null;
  sorte?: string;
  note_tri?: number | null;
  fin_proche?: boolean;
  nouveau_du_matin?: boolean;
};

const entier = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);

/** Les nombres d'une page de chantiers_page (nombres seulement) ; une réponse sans nombres lève. */
export function lireChiffres(chiffres: unknown): Omit<NombresDuMatin, "finProcheADecider" | "finProcheADeciderDuMatin" | "jour"> {
  const c = chiffres as Record<string, unknown> | null | undefined;
  if (!c || typeof c !== "object") throw new Error("chantiers_page : nombres absents");
  const etapes = (c.etapes ?? {}) as Record<string, unknown>;
  const brut = (c.nouveaux_du_matin_par_note ?? {}) as Record<string, unknown>;
  const parNote = Object.fromEntries(NOTES.map((n) => [n, entier(brut[n])])) as ParNote;
  return {
    derniereCollecte: typeof c.derniere_collecte === "string" ? c.derniere_collecte : null,
    nouveau: entier(etapes.nouveau),
    nouveauxDuMatin: entier(c.nouveaux_du_matin),
    nouveauxDuMatinParNote: parNote,
    nouveauxDuMatinSansNote: entier(c.nouveaux_du_matin_sans_note),
    nouveauxDuMatinForts: parNote["4"] + parNote["5"],
    finProche: entier(c.fin_proche),
  };
}

const forte = (l: LigneFinProche) => l.etape === "nouveau" && l.sorte === "appel_offres" && l.fin_proche === true && typeof l.note_tri === "number" && l.note_tri >= NOTE_FORTE;

/**
 * Les nombres du matin (module pur) à partir des nombres de la page et de toute la liste « fin_proche » (lue en entier :
 * lignes.length doit être le total de la base, sinon lève).
 */
export function nombresDeLaPage(page: { jour?: unknown; chiffres: unknown; total: number }, lignes: readonly LigneFinProche[]): NombresDuMatin {
  if (lignes.length !== page.total) throw new Error(`chantiers_page : liste « fin_proche » lue en partie (${lignes.length} sur ${page.total})`);
  const fortes = lignes.filter(forte);
  return {
    jour: typeof page.jour === "string" ? page.jour : null,
    ...lireChiffres(page.chiffres),
    finProcheADecider: fortes.length,
    finProcheADeciderDuMatin: fortes.filter((l) => l.nouveau_du_matin === true).length,
  };
}

/** Une page de la liste « fin_proche » ; au-delà de la première, sans les nombres (déjà lus). */
const PAGE_FIN_PROCHE = 100;

/**
 * Les nombres du matin et toute la liste « fin_proche » (quelques dizaines d'appels d'offres ; 29 en local le 16.11.2026), pour
 * ces entreprises (null : toutes), depuis le « depuis » donné. Une erreur lève : la pastille, l'alerte et le récapitulatif ne
 * disent jamais « 0 » à la place d'une lecture manquée.
 */
export async function lireNombresEtFinProche(
  client: Client,
  entreprises: readonly string[] | null,
  depuis: Depuis = DEPUIS_LA_COLLECTE_DU_MATIN,
): Promise<{ nombres: NombresDuMatin; finProche: LigneFinProche[] }> {
  const lignes: LigneFinProche[] = [];
  let premiere: { jour?: unknown; chiffres: unknown; total: number } | null = null;
  for (let apres = 0; ; ) {
    const { data, error } = await client.rpc("chantiers_page", {
      ...(entreprises ? { p_companies: [...entreprises] } : {}),
      ...parametresDepuis(depuis),
      p_liste: "fin_proche",
      p_limite: PAGE_FIN_PROCHE,
      p_apres: apres,
      p_chiffres: premiere === null,
    });
    if (error) throw new Error(`Lecture des nombres du matin impossible : ${error.message}`);
    const p = (data ?? {}) as { jour?: unknown; chiffres?: unknown; total?: unknown; suite?: unknown; lignes?: unknown };
    const page = Array.isArray(p.lignes) ? (p.lignes as LigneFinProche[]) : [];
    premiere ??= { jour: p.jour, chiffres: p.chiffres, total: entier(p.total) };
    lignes.push(...page);
    if (p.suite !== true || page.length === 0 || lignes.length >= premiere.total) break;
    apres = lignes.length;
  }
  return { nombres: nombresDeLaPage(premiere, lignes), finProche: lignes };
}

/** Les nombres du matin seuls (pastille, alerte, écran). */
export async function lireNombresDuMatin(client: Client, entreprises: readonly string[] | null, depuis: Depuis = DEPUIS_LA_COLLECTE_DU_MATIN): Promise<NombresDuMatin> {
  return (await lireNombresEtFinProche(client, entreprises, depuis)).nombres;
}

/**
 * La pastille de l'icône : un chantier compte une fois. Les nouveaux avis forts, plus les appels d'offres forts qui finissent
 * dans 7 jours sans décision et ne sont pas déjà parmi ces nouveaux avis, plus les lettres à valider et les rappels comme
 * avant. Jamais le total de « Nouveau ».
 */
export function pastilleDuJour(
  counts: Record<DayCountKey, number>,
  n: Pick<NombresDuMatin, "nouveauxDuMatinForts" | "finProcheADecider" | "finProcheADeciderDuMatin">,
) {
  return n.nouveauxDuMatinForts + (n.finProcheADecider - n.finProcheADeciderDuMatin) + chosesHorsTri(counts);
}

/**
 * Au-delà de ce nombre, la pastille se dit « 99+ » (proposition faite au patron, 16.11.2026) ; null : le vrai nombre toujours.
 * Le nombre posé sur l'icône par le navigateur reste le vrai : l'interface de l'icône n'accepte qu'un nombre (le système
 * l'abrège lui-même, ou non) ; textePastille sert à toute pastille écrite par l'application.
 */
export const PLAFOND_PASTILLE: number | null = 99;

/** Le texte d'une pastille (« 99+ » au-delà du plafond) et ce que disent les lecteurs d'écran (le vrai nombre). */
export function textePastille(n: number, plafond: number | null = PLAFOND_PASTILLE): { texte: string; lu: string } {
  const lu = `${n} ${n > 1 ? "choses demandent" : "chose demande"} votre attention aujourd'hui`;
  return { texte: plafond !== null && n > plafond ? `${plafond}+` : String(n), lu };
}

/**
 * « dont 12 notés 4 ou 5 et 8 pas encore notés », « aucun noté 4 ou 5 », « pas encore notés » : ce qu'on sait des notes d'un
 * ensemble d'avis (total), sans jamais dire « noté 3 ou moins » ou « aucun noté 4 ou 5 » d'un avis que l'IA n'a pas encore lu.
 */
export function detailDesNotes(total: number, forts: number, sansNote: number): string {
  const s = (n: number, un: string, plusieurs: string) => (n > 1 ? plusieurs : un);
  if (total > 0 && sansNote >= total) return total === 1 ? "pas encore noté" : "pas encore notés";
  const parts = [
    forts > 0 ? (total === 1 ? "noté 4 ou 5" : `${forts} ${s(forts, "noté", "notés")} 4 ou 5`) : null,
    sansNote > 0 ? `${sansNote} pas encore ${s(sansNote, "noté", "notés")}` : null,
  ].filter((p): p is string => p !== null);
  if (forts === 0) return sansNote > 0 ? `aucun noté 4 ou 5, ${parts[0]}` : "aucun noté 4 ou 5";
  if (total === 1) return parts[0];
  return `dont ${parts.join(" et ")}`;
}

const avis = (n: number) => (n === 1 ? "1 nouvel avis" : `${n} nouveaux avis`);

/**
 * La phrase des nouveautés : « 37 nouveaux avis ce matin, dont 12 notés 4 ou 5. » ; avec des avis pas encore lus par l'IA :
 * « … dont 12 notés 4 ou 5 et 8 pas encore notés. » ; null s'il n'y en a aucun (pas d'alerte de nouveautés).
 */
export function phraseNouveautes(
  n: Pick<NombresDuMatin, "nouveauxDuMatin" | "nouveauxDuMatinForts"> & Partial<Pick<NombresDuMatin, "nouveauxDuMatinSansNote">>,
  depuis: Depuis = DEPUIS_LA_COLLECTE_DU_MATIN,
): string | null {
  if (n.nouveauxDuMatin <= 0) return null;
  return `${avis(n.nouveauxDuMatin)} ${libelleDepuis(depuis)}, ${detailDesNotes(n.nouveauxDuMatin, n.nouveauxDuMatinForts, n.nouveauxDuMatinSansNote ?? 0)}.`;
}
