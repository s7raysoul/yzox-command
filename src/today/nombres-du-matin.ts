import type { SupabaseClient } from "@supabase/supabase-js";
import { zurichToUtc } from "@/agenda/time";
import type { Database, Json } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { erreurDeLecture } from "@/lib/supabase/base-occupee";
import { chosesHorsTri } from "./rules";
import type { ComptesDuJour } from "./types";

// Les nombres du matin (lot 13, « tout montrer, trié par note ») : la pastille de l'icône, l'alerte, l'écran Aujourd'hui et le
// récapitulatif lisent les mêmes nombres de la base (chantiers_chiffres, chantiers_page ; migration 20261115240000), lus avec
// la clé de service (alerte, récapitulatif) ou le client de l'utilisateur (pastille, écran). Chaque nombre affiché vient d'un
// compte de la base, jamais de la longueur d'une liste lue en partie. Chaque lecteur dit depuis quand il compte :
//   - « du matin » (sans instant) : les avis entrés depuis la collecte de ce matin, seulement si elle est faite ; sinon 0
//     partout, et collecte dit pourquoi (arretee, en_erreur, pas_encore) : jamais les avis de la veille annoncés « ce matin » ;
//   - l'alerte après une collecte lancée à la main : depuis le début de son lot (« depuis la collecte de 15 h ») ;
//   - le récapitulatif : depuis le récapitulatif précédent ;
//   - la pastille : depuis minuit à Zurich.
// Jamais le total de « Nouveau » dans la pastille : seulement ce qui demande son attention aujourd'hui (règles de
// l'orchestrateur, 16.11.2026, que le patron pourra ajuster) :
//   - nouveaux avis (depuis minuit) notés 4 ou 5 ;
//   - appels d'offres notés 4 ou 5 qui se terminent dans les 7 jours et sur lesquels rien n'est décidé (encore dans Nouveau),
//     sans compter une seconde fois ceux qui sont déjà parmi les nouveaux avis ;
//   - plus, comme avant, les lettres à valider et les rappels (chosesHorsTri).

type Client = SupabaseClient<Database>;

/** Une note « forte » : 4 ou 5 sur 5. */
export const NOTE_FORTE = 4;

/**
 * L'état de la collecte complète de ce matin (collecte_du_matin() de la base) : faite (aussi après une relance à la main
 * réussie le même jour), arrêtée, en erreur, pas encore partie, ou en cours (des collectes par source tournent encore).
 */
export type EtatCollecte = "faite" | "arretee" | "en_erreur" | "pas_encore" | "en_cours";
const ETATS: readonly EtatCollecte[] = ["faite", "arretee", "en_erreur", "pas_encore", "en_cours"];

/** Un état que ce code connaît ; tout autre (null, inconnu) n'est jamais traité comme « faite ». */
export function etatConnu(v: unknown): v is EtatCollecte {
  return ETATS.includes(v as EtatCollecte);
}

/**
 * Depuis quand on compte les nouveaux avis : la collecte de ce matin (si elle est faite), ou un instant (p_depuis), avec ce
 * que la phrase en dit (« depuis la collecte de 15 h », « depuis le dernier récapitulatif »).
 */
export type Depuis = { sorte: "collecte_du_matin" } | { sorte: "instant"; instant: string; libelle: string };

export const DEPUIS_LA_COLLECTE_DU_MATIN: Depuis = { sorte: "collecte_du_matin" };

/** Ce que la phrase dit de la période : « ce matin », ou le libellé de l'instant. */
export function libelleDepuis(depuis: Depuis) {
  return depuis.sorte === "collecte_du_matin" ? "ce matin" : depuis.libelle;
}

/** Les paramètres de la lecture pour ce « depuis ». */
function parametresDepuis(depuis: Depuis): { p_depuis?: string } {
  return depuis.sorte === "instant" ? { p_depuis: depuis.instant } : {};
}

const heureZurich = new Intl.DateTimeFormat("fr-CH", { hour: "numeric", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/Zurich" });

/** « 15 h », « 9 h 30 » : l'heure à Zurich d'un instant, comme on la dit. */
export function heureDite(instant: string) {
  const [h, m] = heureZurich.format(new Date(instant)).split(":");
  return m === "00" ? `${Number(h)} h` : `${Number(h)} h ${m}`;
}

/** Depuis le début d'un lot de collecte lancé à la main : « depuis la collecte de 15 h ». */
export function depuisLaCollecteDe(instant: string): Depuis {
  return { sorte: "instant", instant, libelle: `depuis la collecte de ${heureDite(instant)}` };
}

/** Minuit à Zurich (instant ISO) du jour de `maintenant`, heure d'été comprise. */
export function minuitAZurich(maintenant = new Date()) {
  return zurichToUtc(todayZurich(maintenant), "00:00");
}

/**
 * Ce que l'écran, l'alerte et le récapitulatif disent d'une collecte de ce matin qui n'est pas faite ; null seulement si elle
 * l'est. Un état inconnu (null) n'est jamais « faite » : il se dit sobrement, comme une collecte en cours.
 */
export function phraseCollecteDuMatin(etat: EtatCollecte | null): string | null {
  if (etat === "faite") return null;
  if (etat === "arretee") return "Pas de collecte ce matin : la collecte automatique est arrêtée.";
  if (etat === "en_erreur") return "Pas de collecte ce matin : elle a échoué.";
  if (etat === "pas_encore") return "Pas de collecte ce matin pour l'instant : elle n'a pas encore eu lieu.";
  return "Collecte de ce matin en cours : les nouveaux avis arrivent.";
}

const NOTES = ["0", "1", "2", "3", "4", "5"] as const;
export type ParNote = Record<(typeof NOTES)[number], number>;

export type NombresDuMatin = {
  /** Jour des nombres (Zurich) et début de la dernière collecte du matin qui a collecté (même ancienne ; null : aucune). */
  jour: string | null;
  derniereCollecte: string | null;
  /** L'état de la collecte de ce matin ; null si la base ne l'a pas dit. */
  collecte: EtatCollecte | null;
  /** L'instant depuis lequel on compte (p_depuis), ou null : la collecte de ce matin. */
  depuis: string | null;
  /** Le stock de « Nouveau » (pour information : jamais dans la pastille). */
  nouveau: number;
  /** Arrivés depuis « depuis » (encore dans Nouveau) : tous, par note, pas encore notés, et notés 4 ou 5. */
  nouveauxDuMatin: number;
  nouveauxDuMatinParNote: ParNote;
  nouveauxDuMatinSansNote: number;
  nouveauxDuMatinForts: number;
  /** Appels d'offres qui finissent dans 7 jours (encore à trier ou gardés, toutes notes : la liste « fin_proche »). */
  finProche: number;
  /** Parmi eux, notés 4 ou 5 et encore dans Nouveau (rien de décidé) : fin_proche_a_decider_par_note. */
  finProcheADecider: number;
};

/** Une ligne de chantiers_page telle que les lecteurs la prennent (le récapitulatif montre les premières de « fin_proche »). */
export type LigneFinProche = Record<string, unknown> & {
  project_id?: string | null;
  etape?: string | null;
  sorte?: string;
  note_tri?: number | null;
  fin_proche?: boolean;
  nouveau_du_matin?: boolean;
};

const entier = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
const parNote = (v: unknown) => {
  const brut = (v ?? {}) as Record<string, unknown>;
  return Object.fromEntries(NOTES.map((n) => [n, entier(brut[n])])) as ParNote;
};

/** L'état lu ; un état absent ou inconnu est null (jamais « faite »), et un état inconnu est écrit dans le journal du serveur. */
function etatDeLaCollecte(v: unknown): EtatCollecte | null {
  if (etatConnu(v)) return v;
  if (v !== null && v !== undefined) console.error("Nombres du matin : état de la collecte inconnu :", String(v).slice(0, 40));
  return null;
}

/** Les nombres de chantiers_page ou de chantiers_chiffres ; une réponse sans nombres lève. */
export function lireChiffres(chiffres: unknown): Omit<NombresDuMatin, "jour"> {
  const c = chiffres as Record<string, unknown> | null | undefined;
  if (!c || typeof c !== "object") throw new Error("chantiers_page : nombres absents");
  const etapes = (c.etapes ?? {}) as Record<string, unknown>;
  const duMatin = parNote(c.nouveaux_du_matin_par_note);
  const finProche = parNote(c.fin_proche_a_decider_par_note);
  return {
    derniereCollecte: typeof c.derniere_collecte === "string" ? c.derniere_collecte : null,
    collecte: etatDeLaCollecte(c.collecte_du_matin),
    depuis: typeof c.depuis === "string" ? c.depuis : null,
    nouveau: entier(etapes.nouveau),
    nouveauxDuMatin: entier(c.nouveaux_du_matin),
    nouveauxDuMatinParNote: duMatin,
    nouveauxDuMatinSansNote: entier(c.nouveaux_du_matin_sans_note),
    nouveauxDuMatinForts: duMatin["4"] + duMatin["5"],
    finProche: entier(c.fin_proche),
    finProcheADecider: finProche["4"] + finProche["5"],
  };
}

/** Un appel d'offres noté 4 ou 5 qui finit dans 7 jours, encore dans Nouveau. */
const forte = (l: LigneFinProche) => l.etape === "nouveau" && l.sorte === "appel_offres" && l.fin_proche === true && typeof l.note_tri === "number" && l.note_tri >= NOTE_FORTE;

/**
 * Les nombres du matin (module pur) à partir des nombres de la page et de toute la liste lue (lignes.length doit être le total
 * de la base, sinon lève).
 */
export function nombresDeLaPage(page: { jour?: unknown; chiffres: unknown; total: number }, lignes: readonly LigneFinProche[]): NombresDuMatin {
  if (lignes.length !== page.total) throw new Error(`chantiers_page : liste lue en partie (${lignes.length} sur ${page.total})`);
  return { jour: typeof page.jour === "string" ? page.jour : null, ...lireChiffres(page.chiffres) };
}

/** Une page de liste ; au-delà de la première, sans les nombres (déjà lus). */
const PAGE_LISTE = 100;

/** Toute une liste de chantiers_page, page après page, et les nombres de la première ; une erreur lève. */
async function lireListe(client: Client, args: { entreprises: readonly string[] | null; liste: string; depuis: Depuis; noteMin?: number }) {
  const lignes: LigneFinProche[] = [];
  let premiere: { jour?: unknown; chiffres: unknown; total: number } | null = null;
  for (let apres = 0; ; ) {
    const { data, error } = await client.rpc("chantiers_page", {
      ...(args.entreprises ? { p_companies: [...args.entreprises] } : {}),
      ...parametresDepuis(args.depuis),
      ...(args.noteMin !== undefined ? { p_note_min: args.noteMin } : {}),
      p_liste: args.liste,
      p_limite: PAGE_LISTE,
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
  return { premiere, lignes };
}

/**
 * Les nombres et toute la liste « fin_proche » (quelques dizaines d'appels d'offres ; 29 en local le 16.11.2026), pour ces
 * entreprises (null : toutes), depuis le « depuis » donné (le récapitulatif). Une erreur lève : rien ne dit jamais « 0 » à la
 * place d'une lecture manquée.
 */
export async function lireNombresEtFinProche(
  client: Client,
  entreprises: readonly string[] | null,
  depuis: Depuis = DEPUIS_LA_COLLECTE_DU_MATIN,
): Promise<{ nombres: NombresDuMatin; finProche: LigneFinProche[] }> {
  const { premiere, lignes } = await lireListe(client, { entreprises, liste: "fin_proche", depuis });
  return { nombres: nombresDeLaPage(premiere, lignes), finProche: lignes };
}

/** Les nombres seuls (alerte, écran) : chantiers_chiffres, sans liste. Une erreur lève. */
export async function lireNombresDuMatin(client: Client, entreprises: readonly string[] | null, depuis: Depuis = DEPUIS_LA_COLLECTE_DU_MATIN): Promise<NombresDuMatin> {
  const { data, error } = await client.rpc("chantiers_chiffres", {
    ...(entreprises ? { p_companies: [...entreprises] } : {}),
    ...parametresDepuis(depuis),
  });
  if (error) throw new Error(`Lecture des nombres du matin impossible : ${error.message}`);
  return nombresDesChiffres(data);
}

/**
 * Les nombres du matin à partir de nombres déjà lus : ceux de chantiers_chiffres, ou ceux qu'une page de chantiers_page a
 * rendus avec ses lignes (`chiffres` : les mêmes, pour les mêmes entreprises, la même note minimale et le même « depuis »).
 * L'écran Aujourd'hui prend ceux de sa lecture « À trier » au lieu de les relire. Des nombres absents lèvent.
 */
export function nombresDesChiffres(chiffres: unknown): NombresDuMatin {
  return { jour: null, ...lireChiffres(chiffres) };
}

/** Les nombres de la pastille : depuis minuit à Zurich, toutes les entreprises. */
export type NombresDeLaPastille = {
  /** Nouveaux avis depuis minuit notés 4 ou 5. */
  nouveauxForts: number;
  /** Appels d'offres notés 4 ou 5 qui finissent dans 7 jours, encore dans Nouveau (fin_proche_a_decider_par_note). */
  finProcheForts: number;
  /** Ceux de ces appels d'offres qui sont aussi des nouveaux avis depuis minuit (comptés une seule fois). */
  finProcheFortsDuJour: number;
};

/**
 * Lit les nombres de la pastille : chantiers_chiffres depuis minuit à Zurich (nouveaux forts, fin_proche_a_decider_par_note
 * 4 et 5) ; et, seulement s'il y a des deux, la liste des nouveaux avis forts du jour (note 4 ou 5 : quelques lignes), pour
 * ne pas compter deux fois un appel d'offres arrivé aujourd'hui qui finit dans 7 jours. Une erreur lève.
 */
export async function lireNombresDeLaPastille(client: Client, maintenant = new Date()): Promise<NombresDeLaPastille> {
  const depuis: Depuis = { sorte: "instant", instant: minuitAZurich(maintenant), libelle: "aujourd'hui" };
  const n = await lireNombresDuMatin(client, null, depuis);
  let communs = 0;
  if (n.nouveauxDuMatinForts > 0 && n.finProcheADecider > 0) {
    const { premiere, lignes } = await lireListe(client, { entreprises: null, liste: "nouveaux_du_matin", depuis, noteMin: NOTE_FORTE });
    if (lignes.length !== premiere.total) throw new Error(`chantiers_page : liste lue en partie (${lignes.length} sur ${premiere.total})`);
    communs = lignes.filter((l) => forte(l) && l.nouveau_du_matin === true).length;
  }
  return { nouveauxForts: n.nouveauxDuMatinForts, finProcheForts: n.finProcheADecider, finProcheFortsDuJour: communs };
}

/**
 * La pastille en une lecture (fonction SQL pastille, migration 20261125100000) : le jour, les trois nombres des avis (les mêmes
 * que lireNombresDeLaPastille) et, demandés, les décomptes de toutes les entreprises (la réponse de day_counts(jour, nul), ce
 * que la pastille lisait de getDayCounts : counts.toutes ?? counts) ; dayCounts null : pas demandés.
 */
export type PastilleLue = { jour: string; nombres: NombresDeLaPastille; dayCounts: Json | null };

/** Un compte de la réponse : un entier positif ou nul ; absent ou illisible, lève (jamais un zéro inventé). */
function compteDeLaPastille(v: unknown, quoi: string): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0) throw new Error(`Lecture de la pastille impossible : ${quoi} absent ou illisible dans la réponse.`);
  return v;
}

/** La réponse de la fonction pastille, lue champ par champ. Un champ absent ou illisible lève. */
export function pastilleDeLaReponse(data: unknown, { jour, decomptes }: { jour: string; decomptes: boolean }): PastilleLue {
  const p = data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
  if (!p) throw new Error("Lecture de la pastille impossible : réponse vide.");
  if (p.jour !== jour) throw new Error(`Lecture de la pastille impossible : jour ${String(p.jour).slice(0, 12)} au lieu de ${jour}.`);
  const nombres = {
    nouveauxForts: compteDeLaPastille(p.nouveaux_forts, "nouveaux_forts"),
    finProcheForts: compteDeLaPastille(p.fin_proche_forts, "fin_proche_forts"),
    finProcheFortsDuJour: compteDeLaPastille(p.fin_proche_forts_du_jour, "fin_proche_forts_du_jour"),
  };
  if (decomptes && (p.day_counts === null || typeof p.day_counts !== "object" || Array.isArray(p.day_counts))) {
    throw new Error("Lecture de la pastille impossible : décomptes absents de la réponse.");
  }
  return { jour, nombres, dayCounts: decomptes ? (p.day_counts as Json) : null };
}

/**
 * La pastille en une lecture, pour ce jour de Zurich (todayZurich : le jour exact de la requête, même autour de minuit), avec
 * ou sans les décomptes. Une erreur lève avec le code de la base (PGRST202, 42883 : fonction absente, voir pastilleAbsente ;
 * YZ503 : base occupée).
 */
export async function lirePastille(client: Client, { jour, decomptes }: { jour: string; decomptes: boolean }): Promise<PastilleLue> {
  const { data, error } = await client.rpc("pastille", { p_jour: jour, p_decomptes: decomptes });
  if (error) throw erreurDeLecture("Lecture de la pastille impossible", error);
  return pastilleDeLaReponse(data, { jour, decomptes });
}

/**
 * L'erreur dit-elle que la base ne connaît pas la fonction pastille ? PGRST202 (PostgREST : pas encore en base, ou sa liste de
 * fonctions pas encore relue) ; 42883 (Postgres : PostgREST la croit encore là, le court instant après le script pour défaire).
 */
export function pastilleAbsente(erreur: unknown): boolean {
  if (!erreur || typeof erreur !== "object") return false;
  const { code, message } = erreur as { code?: unknown; message?: unknown };
  if (code === "PGRST202") return true;
  // 42883 seulement quand c'est pastille elle-même qui manque (« function public.pastille(date, boolean) does not exist ») :
  // le même code sort quand une fonction qu'elle appelle a disparu, et ce serait alors une vraie panne à voir, pas un repli
  // silencieux sur les deux ou trois lectures lourdes d'avant à chaque page.
  return code === "42883" && typeof message === "string" && /\bpastille\s*\(/i.test(message);
}

/** Durée du cache de la pastille : les nombres des avis se relisent au plus une fois par minute (par serveur). */
export const PASTILLE_CACHE_MS = 60_000;

let pastilleEnCache: { jour: string; expire: number; valeur: Promise<NombresDeLaPastille> } | null = null;

/**
 * Les nombres des avis gardés pour ce jour, s'ils ont moins d'une minute ; null sinon, ou pour un compte qui n'est pas de
 * l'équipe (jamais servi depuis le cache).
 */
export function nombresDeLaPastilleGardes({ membre, maintenant = new Date() }: { membre: boolean; maintenant?: Date }): Promise<NombresDeLaPastille> | null {
  if (!membre || !pastilleEnCache) return null;
  return pastilleEnCache.jour === todayZurich(maintenant) && pastilleEnCache.expire > maintenant.getTime() ? pastilleEnCache.valeur : null;
}

/**
 * Garde une lecture des nombres des avis (en cours ou faite) pour une minute : seulement celle d'un membre de l'équipe ; une
 * lecture manquée est retirée dès qu'elle échoue (la suivante réessaie).
 */
export function garderNombresDeLaPastille(valeur: Promise<NombresDeLaPastille>, { membre, maintenant = new Date() }: { membre: boolean; maintenant?: Date }) {
  if (!membre) return;
  const entree = { jour: todayZurich(maintenant), expire: maintenant.getTime() + PASTILLE_CACHE_MS, valeur };
  pastilleEnCache = entree;
  valeur.catch(() => {
    if (pastilleEnCache === entree) pastilleEnCache = null;
  });
}

/**
 * Les nombres de la pastille, gardés une minute (la mise en page les demande à chaque page). Le cache ne contient que des
 * nombres communs à toute l'équipe : trois comptes (nouveaux avis notés 4 ou 5 depuis minuit, appels d'offres notés 4 ou 5 qui
 * finissent dans 7 jours, leur recoupement), pour toutes les entreprises, sans aucun nom, titre ni identifiant ; rien qui
 * dépende de la personne connectée. Il ne se remplit qu'avec une lecture faite par un membre de l'équipe (membre : un profil,
 * comme is_team_member() dans la base) : la lecture d'un compte connecté qui n'en est pas un (RLS : il ne voit rien) n'est ni
 * gardée ni servie depuis le cache. Il change avec le jour à Zurich, et une lecture manquée n'est pas gardée (la suivante
 * réessaie). lire : la lecture à faire s'ils manquent (par défaut, les lectures d'avant la fonction pastille).
 */
export function lireNombresDeLaPastilleEnCache(
  client: Client,
  { membre, maintenant = new Date(), lire = () => lireNombresDeLaPastille(client, maintenant) }: { membre: boolean; maintenant?: Date; lire?: () => Promise<NombresDeLaPastille> },
): Promise<NombresDeLaPastille> {
  const gardes = nombresDeLaPastilleGardes({ membre, maintenant });
  if (gardes) return gardes;
  const valeur = lire();
  garderNombresDeLaPastille(valeur, { membre, maintenant });
  return valeur;
}

/** Vide le cache de la pastille (tests). */
export function viderCacheDeLaPastille() {
  pastilleEnCache = null;
}

/**
 * La pastille de l'icône : un chantier compte une fois. Les nouveaux avis forts du jour, plus les appels d'offres forts qui
 * finissent dans 7 jours sans décision et ne sont pas déjà parmi ces nouveaux avis, plus les lettres à valider et les rappels
 * comme avant. Jamais le total de « Nouveau ».
 */
export function pastilleDuJour(counts: ComptesDuJour, n: NombresDeLaPastille) {
  return n.nouveauxForts + (n.finProcheForts - n.finProcheFortsDuJour) + chosesHorsTri(counts);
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
