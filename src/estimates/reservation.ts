import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

// Un seul chiffrage à la fois par chantier et par entreprise (relecture du 16.11.2026). La réservation est faite par la base
// (chiffrage_reserver, migration 20261116210000) : sous verrou, elle refuse une offre déposée, un délai d'offre passé et un
// chiffrage en cours (son délai : 15 minutes, le seul). La date d'enregistrement posée par la réservation devient la marque que
// la tâche vérifie. L'ancien chiffrage (postes, total, lecture, prix saisis) reste entier tant que le nouveau n'a pas abouti.
// Sans Next : le serveur l'appelle, les tests lui passent un faux client.

type Client = SupabaseClient<Database>;

/** Tour 13, 1 : l'entreprise n'a pas de liste de prix ; le bordereau se remplit des prix tapés à la main. */
export const SANS_LISTE_DE_PRIX = "Aucune liste de prix pour cette entreprise : tapez vos prix dans l'offre.";

export const CHIFFRAGE_EN_COURS = "Un chiffrage est déjà en cours pour cette entreprise : attendez sa fin.";
const OFFRE_DEPOSEE = "L'offre est déposée : son chiffrage ne se modifie plus.";
const DELAI_PASSE = "Le délai d'offre est passé : le chiffrage ne se relance plus.";
/** La base a refusé : l'entreprise a choisi une autre série que celle à chiffrer. */
export const AUTRE_SERIE_CHOISIE = "Cette entreprise a choisi une autre série de prix : choisissez d'abord celle-ci, ou relancez le chiffrage sur la série choisie.";

/** La réservation : le chiffrage, la marque posée par la réservation (reserve_le), et son état d'avant (null : il n'existait pas). */
export type Reservation = { estimateId: string; reserveLe: string; avant: { status: string; error: string | null } | null };

/**
 * Le délai après lequel la base tient un chiffrage resté « en cours » pour bloqué, lu dans la base (chiffrage_delai(), migration
 * 20261116220000 : le seul délai, jamais recopié ici), en millisecondes ; null si la lecture manque (rien n'est dit « bloqué »).
 */
export async function lireDelaiDuChiffrage(client: Client): Promise<number | null> {
  const { data, error } = await client.rpc("chiffrage_delai");
  if (error || typeof data !== "string") return null;
  return intervalleEnMs(data);
}

/** Un intervalle de Postgres (« 00:15:00 », « 1 day 02:00:00 », « 00:00:30.5 ») en millisecondes ; null s'il ne se lit pas. */
export function intervalleEnMs(t: string): number | null {
  const m = /^(?:(\d+) days? )?(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(t.trim());
  if (!m) return null;
  return ((Number(m[1] ?? 0) * 24 + Number(m[2])) * 3600 + Number(m[3]) * 60 + Number(m[4])) * 1000;
}

/**
 * L'état d'un chiffrage pour l'écran : en cours ; bloqué (resté « en cours » au-delà du délai de la base, compté depuis sa
 * réservation : « Chiffrage bloqué : relancez-le. ») ; terminé ; terminé mais le dernier chiffrage a échoué (l'ancien reste
 * utilisable, error dit l'échec) ; erreur. delaiMs : lireDelaiDuChiffrage (null : jamais « bloqué »).
 */
export type EtatDuChiffrage = "en_cours" | "bloque" | "termine" | "termine_dernier_echec" | "erreur";
export function etatDuChiffrage(
  e: { status: string; error?: string | null; updated_at: string; reserve_le?: string | null },
  delaiMs: number | null,
  maintenant = Date.now(),
): EtatDuChiffrage {
  if (e.status === "processing") return delaiMs !== null && maintenant - Date.parse(e.reserve_le ?? e.updated_at) >= delaiMs ? "bloque" : "en_cours";
  if (e.status === "done") return e.error ? "termine_dernier_echec" : "termine";
  return "erreur";
}

/** Le texte de l'écran pour un chiffrage en cours ou bloqué. */
export const TEXTE_ETAT: Partial<Record<EtatDuChiffrage, string>> = {
  en_cours: "Chiffrage en cours…",
  bloque: "Chiffrage bloqué : relancez-le.",
};

/**
 * Le début de la phrase d'un échec après un chiffrage réussi. estimates.error ne garde que la raison (run.ts, setError) : la base
 * (lettres_et_offres.bordereau_raison) et l'écran (texteDuDernierEchec) ajoutent ce début, une seule fois.
 */
export const DERNIER_ECHEC = "Le dernier chiffrage a échoué : ";

/**
 * La date du chiffrage réussi que le tableau montre : celle de sa lecture (lecture.lue_le, posée par le chiffrage qui a abouti,
 * jamais par une tentative ratée), et non updated_at, que l'échec a reposée. null : chiffrage d'avant la lecture gardée.
 */
export function dateDuChiffrageReussi(e: { lue_le?: string | null; lecture?: unknown }): string | null {
  const lue = e.lue_le ?? ((e.lecture as { lue_le?: unknown } | null)?.lue_le as string | undefined);
  return typeof lue === "string" && !Number.isNaN(Date.parse(lue)) ? lue : null;
}

/**
 * S-1 : un chiffrage resté « terminé » après un échec le dit en tête, dans la phrase de la base (lettres_et_offres.
 * bordereau_raison, 20261116230000), mot pour mot : « Le dernier chiffrage a échoué : <raison>. Le chiffrage affiché est celui
 * de « <série> ». » (série : le nom de la série chiffrée, sinon le fichier, entre guillemets ; sinon « la série d'avant »). La date du chiffrage
 * réussi se dit à part (dateDuChiffrageReussi). null : pas d'échec gardé.
 */
export function texteDuDernierEchec(e: { status: string; error?: string | null; file_name?: string | null; serie?: string | null }): string | null {
  if (e.status !== "done" || !e.error?.trim()) return null;
  // Comme la base (d6b7970) : le début d'une ancienne ligne ôté (sans tenir compte des majuscules), puis rtrim(…, ' .') ; le
  // nom de la série (sinon le fichier) entre guillemets, sinon « la série d'avant ».
  const raison = e.error.trim().replace(/^le dernier chiffrage a échoué\s*:\s*/i, "").replace(/[ .]+$/, "");
  const nom = e.serie ?? (e.file_name?.trim() || null);
  return `${DERNIER_ECHEC}${raison}. Le chiffrage affiché est celui de ${nom !== null ? `« ${nom} »` : "la série d'avant"}.`;
}

/**
 * Tour 13, 2 : l'échec d'un chiffrage pour l'écran — une seule phrase (sans double point), si une relance peut réussir, et sinon
 * ce qu'il faut faire à la place. null : pas d'échec.
 */
export type EchecDuChiffrage = { phrase: string; relancable: boolean; aFaire: string | null };

// Les échecs qu'une relance ne guérit pas, et ce qu'il faut faire à la place (dans l'ordre : le premier qui convient).
const NON_RELANCABLES: [RegExp, string][] = [
  [/offre est déposée/i, "L'offre est déposée : son chiffrage ne se change plus."],
  [/délai d'offre est passé/i, "Le délai d'offre est passé : le chiffrage ne se relance plus."],
  [/aucune position avec une quantité/i, "Déposez une série de prix qui a les colonnes « Désignation » et « Quantité »."],
  [/dépasse 20 Mo/i, "Déposez un fichier plus léger (20 Mo au plus)."],
  [/(fichier|série de prix) (gardée )?introuvable|n'est plus gardée|aucune série de prix à chiffrer/i, "Déposez de nouveau la série de prix."],
  [/illisible|ne se lit pas|format non pris en charge|\bpdf\b|ancien format|\.xls\b|ne se remplit pas/i, "Déposez la série de prix au format Excel (.xlsx), lisible."],
  [/clé api anthropic manquante/i, "Le rapprochement automatique n'est pas disponible : tapez vos prix dans l'offre."],
];

/** La raison seule d'un échec gardé (sans le début « Le dernier chiffrage a échoué : », sans point final). */
const raisonSeule = (error: string) => error.trim().replace(/^le dernier chiffrage a échoué\s*:\s*/i, "").replace(/[ .]+$/, "");

/** L'échec d'un chiffrage, dit une fois (la phrase de la base pour un chiffrage resté « terminé »), relançable ou non. */
export function echecDuChiffrage(e: { status: string; error?: string | null; file_name?: string | null; serie?: string | null }): EchecDuChiffrage | null {
  if ((e.status !== "done" && e.status !== "error") || !e.error?.trim()) return null;
  const raison = raisonSeule(e.error);
  const phrase = e.status === "done" ? texteDuDernierEchec(e)! : `Le chiffrage a échoué : ${raison}.`;
  const non = NON_RELANCABLES.find(([re]) => re.test(raison));
  return non ? { phrase, relancable: false, aFaire: non[1] } : { phrase, relancable: true, aFaire: null };
}

/** Le texte de l'écran pour un chiffrage : en cours, bloqué, ou terminé après un échec (texteDuDernierEchec) ; null sinon. */
export function texteDuChiffrage(
  e: { status: string; error?: string | null; updated_at: string; reserve_le?: string | null; file_name?: string | null; serie?: string | null },
  delaiMs: number | null,
  maintenant = Date.now(),
): string | null {
  const etat = etatDuChiffrage(e, delaiMs, maintenant);
  if (etat === "termine_dernier_echec") return texteDuDernierEchec(e);
  if (etat === "erreur") return e.error?.trim() ? echecDuChiffrage(e)!.phrase : "Le chiffrage a échoué : relancez-le.";
  return TEXTE_ETAT[etat] ?? null;
}

/**
 * Réserve le chiffrage de cette entreprise sur ce chantier par la base (chiffrage_reserver). Rend la réservation (la date
 * qu'elle a posée), ou un refus en clair : offre déposée, délai d'offre passé, chiffrage déjà en cours.
 */
export async function reserverChiffrage(
  client: Client,
  projectId: string,
  companyId: string,
  /**
   * L'empreinte (sha256) de la série qui va être chiffrée : la base refuse si l'entreprise a choisi une autre série
   * (20261116250000) ; deux protections valent mieux qu'une. null : une tâche d'avant, sans série connue.
   */
  serieEmpreinte: string | null = null,
): Promise<Reservation | { error: string }> {
  const { data: avant, error: lecture } = await client.from("estimates").select("id, status, error").eq("project_id", projectId).eq("company_id", companyId).maybeSingle();
  if (lecture) return { error: "Lecture du chiffrage impossible : réessayez." };
  const { data: ok, error } = await client.rpc("chiffrage_reserver", { p_project: projectId, p_company: companyId, ...(serieEmpreinte ? { p_serie_empreinte: serieEmpreinte } : {}) });
  if (error) return { error: error.code === "P0002" ? "Projet ou entreprise introuvable." : "Enregistrement impossible : réessayez." };
  if (!ok) {
    // Ce que la base a refusé, dit en clair (elle a vérifié sous verrou ; relu ici pour le mot juste).
    const [{ data: offre }, { data: projet }, { data: choix }] = await Promise.all([
      client.from("offer_drafts").select("depose_le").eq("project_id", projectId).eq("company_id", companyId).eq("kind", "offre").maybeSingle(),
      client.from("projects").select("offer_deadline").eq("id", projectId).maybeSingle(),
      client.from("dossier_series_choix").select("serie_id").eq("project_id", projectId).eq("company_id", companyId).maybeSingle(),
    ]);
    if (offre?.depose_le) return { error: OFFRE_DEPOSEE };
    if (projet?.offer_deadline && Date.parse(projet.offer_deadline) <= Date.now()) return { error: DELAI_PASSE };
    if (serieEmpreinte && choix?.serie_id) {
      const { data: choisie } = await client.from("dossier_series").select("empreinte").eq("id", choix.serie_id).maybeSingle();
      if (choisie && choisie.empreinte !== serieEmpreinte) return { error: AUTRE_SERIE_CHOISIE };
    }
    return { error: CHIFFRAGE_EN_COURS };
  }
  // La marque de la réservation : reserve_le, posée par la base (20261116220000) ; les écritures de la tâche ne valent que sur elle.
  const { data: e } = await client.from("estimates").select("id, status, reserve_le").eq("project_id", projectId).eq("company_id", companyId).maybeSingle();
  if (!e || e.status !== "processing" || !e.reserve_le) return { error: CHIFFRAGE_EN_COURS };
  return { estimateId: e.id, reserveLe: e.reserve_le, avant: avant ? { status: avant.status, error: avant.error } : null };
}

/** Le dépôt refusé : l'entreprise n'a pas encore d'offre sur ce chantier (rien n'est gardé). */
export const DEPOT_SANS_OFFRE = "Cette entreprise n'a pas encore d'offre sur ce chantier : attendez qu'elle soit écrite, puis déposez la série. Rien n'a été changé.";

/** M1 : le dépôt refusé avant d'être gardé et choisi (rien n'a changé). */
export const DEPOT_CHIFFRAGE_EN_COURS = "Un chiffrage est déjà en cours pour cette entreprise : attendez sa fin, puis déposez de nouveau la série. Rien n'a été changé.";

/**
 * Avant de garder et de choisir un dépôt à part (M1) : ce qui ferait refuser sa réservation, dit avant que le choix de
 * l'entreprise change — un chiffrage en cours depuis moins que le délai de la base, un délai d'offre passé. null : rien ne
 * s'y oppose (la base le revérifie sous verrou à la réservation).
 */
export async function refusAvantLeDepot(client: Client, projectId: string, companyId: string, maintenant = Date.now()): Promise<string | null> {
  const [{ data: e, error }, { data: projet }, { data: offres, error: erreurOffre }, delaiMs] = await Promise.all([
    client.from("estimates").select("status, reserve_le, updated_at").eq("project_id", projectId).eq("company_id", companyId).maybeSingle(),
    client.from("projects").select("offer_deadline").eq("id", projectId).maybeSingle(),
    client.from("offer_drafts").select("id").eq("project_id", projectId).eq("company_id", companyId).eq("kind", "offre").limit(1),
    lireDelaiDuChiffrage(client),
  ]);
  if (error || erreurOffre) return "Lecture du chiffrage impossible : réessayez. Rien n'a été changé.";
  // Pas encore d'offre (juste après « Garder », pendant que la tâche l'écrit) : la base refuserait le choix ; rien n'est gardé.
  if (!offres?.length) return DEPOT_SANS_OFFRE;
  if (projet?.offer_deadline && Date.parse(projet.offer_deadline) <= maintenant) return `${DELAI_PASSE} Rien n'a été changé.`;
  // Le délai inconnu : un chiffrage « en cours » est tenu pour en cours (rien n'est changé dans le doute).
  if (e?.status === "processing" && (delaiMs === null || maintenant - Date.parse(e.reserve_le ?? e.updated_at) < delaiMs)) return DEPOT_CHIFFRAGE_EN_COURS;
  return null;
}

/**
 * La réservation refusée après que le dépôt a été gardé et choisi : quand c'est un chiffrage arrivé en cours entre-temps (deux
 * gestes en même temps), la série gardée et choisie est dite ; tout autre refus est rendu tel quel.
 */
export const apresLeDepot = (refus: string) =>
  refus === CHIFFRAGE_EN_COURS ? `${refus} La série déposée est gardée et choisie pour cette entreprise : relancez le chiffrage une fois celui-ci terminé.` : refus;

/**
 * La tâche n'a pas pu partir : la réservation est rendue. Un chiffrage d'avant reprend son état ; une ligne créée par la
 * réservation dit l'échec. Seulement la nôtre (même date de réservation, encore « en cours »). Rien d'autre n'est écrit : ni la
 * confirmation, ni l'empreinte, ni la lecture d'un chiffrage resté valable.
 */
export async function rendreLaReservation(client: Client, r: Reservation, message: string) {
  // Un chiffrage d'avant resté bloqué « en cours » ne le redevient pas : il dit l'échec.
  const etat = r.avant && r.avant.status !== "processing" ? r.avant : { status: "error", error: message };
  await client.from("estimates").update(etat).eq("id", r.estimateId).eq("reserve_le", r.reserveLe).eq("status", "processing");
}
