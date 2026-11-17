import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import {
  PRIX_APRES_LE_OUI,
  apercuBordereau,
  apercuEnTexte,
  avecReponse,
  confirmationLue,
  confirmationValable,
  feuillesSansReponse,
  jsonCanonique,
  previsionDe,
  type ApercuBordereau,
  type PrevisionApercu,
  type ConfirmationApercu,
  type ReponseFeuille,
  type ReponseGardee,
} from "./apercu";
import { lectureDuChiffrage, type EstimatePosition, type LectureBordereau } from "./positions";
import { bordereauPerime } from "./saisie";
import { lireBordereau } from "./lecture";
import { remplirBordereau, type BordereauRempli } from "./remplir";
import { OFFRE_DEPOSEE_CHIFFRAGE, offreDeposee } from "./run";
import { SANS_LISTE_DE_PRIX, dateDuChiffrageReussi, echecDuChiffrage, type EchecDuChiffrage, etatDuChiffrage, lireDelaiDuChiffrage, texteDuDernierEchec, type EtatDuChiffrage } from "./reservation";
import { LECTURE_IMPOSSIBLE, SERIES_BUCKET, chiffrerLesOffres, choisirLaSerie, lireSeriesEtChoix, serieRetenuePour, seriesPour, type Lancement } from "./series";

// Le bordereau côté serveur (lot 4) : l'aperçu d'un chiffrage, la réponse du patron feuille par feuille, gardée avec le
// chiffrage (estimates.confirmation), et le fichier rempli à la demande. La confirmation est TOUJOURS lue dans la base, jamais
// reçue d'une requête : celui qui appelle ne peut ni la forger ni la recalculer pour un autre chiffrage. Sans Next : les actions
// (src/app/(app)/_bordereau/actions.ts) et la route du fichier passent le client de la session (droits de l'équipe) et, pour
// lire la série gardée, le client de service.

type Client = SupabaseClient<Database>;

/** Le chiffrage tel que le bordereau le lit (estimates, avec sa confirmation gardée). */
type ChiffrageLu = {
  id: string;
  project_id: string;
  company_id: string;
  status: string;
  positions: unknown;
  lecture: unknown;
  confirmation: unknown;
  serie_id: string | null;
  source?: string | null;
  error?: string | null;
  reserve_le?: string | null;
  file_name?: string | null;
  updated_at: string;
  bordereau_telecharge_le?: string | null;
  bordereau_telecharge_prix?: number | null;
  /** 20261117340000 : la version du chiffrage (+1 à chaque changement) et celle du dernier fichier téléchargé. */
  version?: number | null;
  bordereau_telecharge_version?: number | null;
};

export const CHIFFRAGE_INTROUVABLE = "Chiffrage introuvable : rechargez la page.";
export const APERCU_CHANGE = "L'aperçu a changé depuis votre lecture : relisez-le, puis répondez à nouveau.";
export const CHIFFRAGE_CHANGE = "Le chiffrage a changé entre-temps : rechargez la page.";
export const RIEN_A_CONFIRMER = "Cette feuille ne reçoit pas de prix : rien à confirmer.";
export const PRIX_CHANGES = "Les prix ou vos réponses ont changé depuis le compte rendu : relisez-le.";

/** Le chiffrage, lu avec les droits de la session (l'équipe) ; son chantier et son entreprise doivent exister. */
async function lireChiffrage(supabase: Client, estimateId: string): Promise<ChiffrageLu | null> {
  const { data } = await supabase.from("estimates").select("*, projects(id), companies(id)").eq("id", estimateId).maybeSingle();
  const d = data as (ChiffrageLu & { projects: { id: string } | null; companies: { id: string } | null }) | null;
  if (!d || !d.projects || !d.companies) return null;
  return d;
}

/**
 * Le jeton « lu » du compte rendu (M2) : la date du chiffrage ET l'empreinte de sa confirmation gardée, en 32 caractères
 * hexadécimaux (rien à échapper dans une adresse). Un prix changé (nouvelle date) comme une réponse changée (« Non » après
 * coup, autre confirmation) fait un autre jeton : le fichier n'est fabriqué que pour le compte rendu relu.
 */
export function jetonLu(c: { updated_at: string; confirmation?: unknown }): string {
  return createHash("sha256").update(`${c.updated_at}\n${jsonCanonique(c.confirmation ?? null)}`).digest("hex").slice(0, 32);
}

/** L'aperçu, la lecture et la confirmation gardée d'un chiffrage terminé ; une erreur en clair sinon. */
function etatDe(c: ChiffrageLu, lectureAJour?: LectureBordereau) {
  if (c.status !== "done") return { error: "Le chiffrage n'est pas terminé." } as const;
  const lecture = lectureAJour ?? lectureDuChiffrage(c);
  if (!lecture) return { error: "Relancez le chiffrage de ce bordereau." } as const;
  const postes = (Array.isArray(c.positions) ? c.positions : []) as EstimatePosition[];
  const apercu = apercuBordereau(lecture, postes);
  const confirmation = confirmationLue(c.confirmation);
  return { lecture, postes, apercu, confirmation };
}

export type ApercuLu = {
  estimateId: string;
  apercu: ApercuBordereau;
  texte: string;
  /** Les réponses déjà données pour cet aperçu et ce chiffrage (vides si le chiffrage a été refait depuis). */
  reponses: ReponseGardee[];
  /** Les feuilles qui attendent encore une réponse (noms). */
  sansReponse: string[];
  /** Chaque feuille qui peut recevoir des prix a sa réponse : le fichier peut être rempli. */
  pret: boolean;
  prixApresLeOui: string;
  /**
   * Ce qui ira dans chaque case montrée (le prix, ou la raison de la laisser vide) et, par feuille, combien de cases recevront
   * un prix, resteront vides, sont déjà remplies par l'adjudicateur. À part de l'aperçu : elle n'entre pas dans l'empreinte
   * confirmée (les prix peuvent encore changer).
   */
  prevision: PrevisionApercu;
  /** S-3 : l'état du chiffrage, le dernier échec, la série chiffrée et la retenue (autreSerie : la route refuse le fichier). */
  chiffrage: EtatDuBordereau;
  /**
   * Les phrases à mettre en tête de l'écran, toutes, dans cet ordre (vide : rien) : la série chiffrée n'est pas la retenue, ou
   * une plus récente est arrivée (chiffrage.autreSerie : le fichier ne sera pas rempli) ; le dernier chiffrage a échoué
   * (chiffrage.dernierEchec : le tableau montré est l'ancien). L'écran les montre toutes.
   */
  avertissements: string[];
  /** La première des avertissements (gardée pour l'écran déjà construit) ; null : aucune. Préférer avertissements. */
  avertissement: string | null;
};

/** Les phrases de tête de l'aperçu et du compte rendu : l'autre série (ou la plus récente), puis le dernier échec, les deux. */
const avertissementsDe = (c: EtatDuBordereau) => [c.autreSerie, c.dernierEchec].filter((x): x is string => typeof x === "string" && x !== "");
const avertirDe = (c: EtatDuBordereau) => {
  const avertissements = avertissementsDe(c);
  return { avertissements, avertissement: avertissements[0] ?? null };
};

const SERIE_PLUS_GARDEE = "La série de prix chiffrée n'est plus gardée : déposez-la à nouveau, puis relancez le chiffrage.";

/** M7 : « Garder celle-ci » sur une série déjà chiffrée sans échec pour l'entreprise. */
export const DEJA_CHIFFREE = "Série choisie : son chiffrage est déjà fait.";
/** « Garder celle-ci » : la série déjà chiffrée reste, ses prix aussi. */
export const SERIE_GARDEE = "Série gardée : vos prix restent.";

export const AUTRE_SERIE = "Ce chiffrage est celui d'une autre série que celle que vous avez choisie : relancez le chiffrage.";

/**
 * S-3 : l'état du chiffrage que montrent l'aperçu et le compte rendu. etat et dernierEchec (« Le dernier chiffrage a échoué :
 * … Ce tableau est celui de … ») ; la série chiffrée (nom, déposée le, chiffrée le : la lecture du chiffrage réussi) ; la série
 * retenue du chantier (la choisie, ou la seule lisible) ; autreSerie : null si c'est la même (ou un dépôt à part du patron que
 * rien n'a remplacé), sinon la phrase, et la route refuse alors le fichier.
 */
export type EtatDuBordereau = {
  etat: EtatDuChiffrage;
  dernierEchec: string | null;
  serieChiffree: { id: string; nom: string; deposeeLe: string | null; chiffreeLe: string | null } | null;
  serieRetenue: { id: string; nom: string } | null;
  autreSerie: string | null;
  /** Tour 13, 2 : l'échec du dernier chiffrage, dit une fois, relançable ou non (et ce qu'il faut faire à la place) ; null sinon. */
  echec: EchecDuChiffrage | null;
  /** Tour 13, 1 : l'entreprise n'a aucune liste de prix (tous les postes sans prix, à taper dans l'offre) : la phrase ; sinon null. */
  sansListeDePrix: string | null;
  /** Tour 14 : le dernier téléchargement du bordereau rempli (sa date, le nombre de prix mis) ; null : jamais téléchargé. */
  telecharge: { le: string; prix: number | null } | null;
  /** Tour 14 : le chiffrage a changé après ce téléchargement (un prix) : le fichier téléchargé n'a plus les bons prix. */
  bordereauPerime: boolean;
};

export const SERIE_PLUS_RECENTE = "Une série de prix plus récente est arrivée : choisissez laquelle chiffrer.";

async function etatDuBordereau(admin: Client, c: ChiffrageLu): Promise<EtatDuBordereau> {
  // Jugé pour l'entreprise du chiffrage (20261116250000) : SA série choisie, sa date de choix.
  const [lu, delaiMs, { count: prix }] = await Promise.all([
    lireSeriesEtChoix(admin, c.project_id),
    lireDelaiDuChiffrage(admin),
    admin.from("price_items").select("id", { count: "exact", head: true }).eq("company_id", c.company_id),
  ]);
  // Seulement les séries de cette entreprise (du dossier, ou ajoutées depuis son offre : 20261117340000), comme la base.
  const series = seriesPour(lu?.series ?? [], c.company_id);
  const choix = lu?.choix.get(c.company_id);
  const retenue = lu ? serieRetenuePour(series, choix, c.company_id) : { refus: LECTURE_IMPOSSIBLE };
  const chiffree = series.find((x) => x.id === c.serie_id) ?? null;
  const serieChiffree = chiffree
    ? { id: chiffree.id, nom: chiffree.name, deposeeLe: chiffree.deposee_le ?? null, chiffreeLe: dateDuChiffrageReussi({ lecture: c.lecture }) }
    : null;
  const serieRetenue = "serie" in retenue ? { id: retenue.serie.id, nom: retenue.serie.name } : null;
  // La même règle que la base (lettres_et_offres, « plus récente ») : une série lisible du chantier déposée après le choix de la
  // série chiffrée par cette entreprise (ou après son dépôt, si elle ne l'a pas choisie) : un rectificatif peut-être.
  const depuis = chiffree ? Date.parse(choix?.serie_id === chiffree.id ? choix.choisie_le : chiffree.deposee_le) : NaN;
  const plusRecente = chiffree !== null && series.some((x) => x.lisible && x.id !== chiffree.id && Date.parse(x.deposee_le) > depuis);
  // La série chiffrée n'est pas la retenue : une autre choisie depuis par l'entreprise ; une série plus récente arrivée (même
  // après un dépôt à part) ; ou plusieurs séries sans son choix (sauf un dépôt à part du patron, s'il n'existe aucune série plus
  // récente que lui).
  const autreSerie =
    serieRetenue && serieRetenue.id !== c.serie_id
      ? AUTRE_SERIE
      : plusRecente
        ? SERIE_PLUS_RECENTE
        : !serieRetenue && "refus" in retenue && c.source !== "depot"
          ? retenue.refus
          : null;
  return {
    etat: etatDuChiffrage({ status: c.status, error: c.error ?? null, updated_at: c.updated_at, reserve_le: c.reserve_le ?? null }, delaiMs),
    dernierEchec: texteDuDernierEchec({ status: c.status, error: c.error ?? null, file_name: c.file_name ?? null, serie: chiffree?.name ?? null }),
    serieChiffree,
    serieRetenue,
    autreSerie,
    echec: echecDuChiffrage({ status: c.status, error: c.error ?? null, file_name: c.file_name ?? null, serie: chiffree?.name ?? null }),
    sansListeDePrix: prix === 0 ? SANS_LISTE_DE_PRIX : null,
    telecharge: c.bordereau_telecharge_le ? { le: c.bordereau_telecharge_le, prix: c.bordereau_telecharge_prix ?? null } : null,
    bordereauPerime: bordereauPerime(c),
  };
}

/** La série gardée d'un chiffrage (lue avec le client de service), ou la phrase qui dit pourquoi elle manque. */
async function serieDuChiffrage(admin: Client, c: ChiffrageLu): Promise<{ error: string } | { fichier: Uint8Array; nom: string }> {
  if (!c.serie_id) return { error: SERIE_PLUS_GARDEE };
  const { data: serie } = await admin.from("dossier_series").select("path, name, project_id").eq("id", c.serie_id).maybeSingle();
  if (!serie || serie.project_id !== c.project_id) return { error: SERIE_PLUS_GARDEE };
  const { data: blob, error } = await admin.storage.from(SERIES_BUCKET).download(serie.path);
  if (error || !blob) return { error: "La série de prix gardée est introuvable : déposez-la à nouveau." };
  return { fichier: new Uint8Array(await blob.arrayBuffer()), nom: serie.name };
}

/**
 * La lecture gardée, ses lignes « Fourniture | Pose » plus bas recalculées depuis le fichier de la série (lireBordereau, aucun
 * appel à l'IA) : la détection a pu s'élargir depuis le chiffrage, un bordereau déjà chiffré est prévenu lui aussi. Seulement
 * pour le même fichier (même empreinte) ; sinon, ou sans fichier lisible, la lecture gardée telle quelle. Quand ces lignes
 * changent, l'empreinte de l'aperçu change : une confirmation donnée sans les voir ne vaut plus (le patron répond en les voyant).
 */
async function lectureAJour(c: ChiffrageLu, serie: { fichier: Uint8Array; nom: string } | { error: string }): Promise<LectureBordereau | undefined> {
  const lecture = lectureDuChiffrage(c);
  if (!lecture || "error" in serie) return undefined;
  try {
    const relu = await lireBordereau(serie.fichier, serie.nom);
    if (relu.lecture.fichier.empreinte !== lecture.fichier.empreinte) return undefined;
    return {
      ...lecture,
      feuilles: lecture.feuilles.map((f) => {
        const r = relu.lecture.feuilles.find((x) => x.rang === f.rang && x.nom === f.nom);
        const { lignesDeuxPrix: _avant, ...sans } = f;
        void _avant;
        return r?.lignesDeuxPrix?.length ? { ...sans, lignesDeuxPrix: r.lignesDeuxPrix } : sans;
      }),
    };
  } catch (e) {
    console.error("Bordereau : relecture des lignes « Fourniture | Pose » impossible", { estimateId: c.id, classe: e instanceof Error ? e.constructor.name : typeof e });
    return undefined;
  }
}

/** L'aperçu d'un chiffrage, avec ce qui est déjà confirmé, et ce qui ira dans chaque case montrée (remplissage à blanc). */
export async function apercuDuChiffrage(supabase: Client, admin: Client, estimateId: string): Promise<ApercuLu | { error: string }> {
  const c = await lireChiffrage(supabase, estimateId);
  if (!c) return { error: CHIFFRAGE_INTROUVABLE };
  if (c.status !== "done") return { error: "Le chiffrage n'est pas terminé." };
  const [serie, chiffrage] = await Promise.all([serieDuChiffrage(admin, c), etatDuBordereau(admin, c)]);
  const e = etatDe(c, await lectureAJour(c, serie));
  if ("error" in e) return { error: e.error! };
  const valable = confirmationValable(e.confirmation, e.apercu, e.lecture) ? e.confirmation : null;
  const sans = feuillesSansReponse(valable, e.apercu, e.lecture);
  const prevision: PrevisionApercu =
    "error" in serie
      ? { raison: serie.error, feuilles: [] }
      : previsionDe(
          e.apercu,
          // Les réponses déjà données comptent : une feuille « Non » ne reçoit rien (S-2).
          remplirBordereau({ fichier: serie.fichier, nom: serie.nom, postes: e.postes, lecture: e.lecture, confirmation: valable, aBlanc: true }),
          valable?.feuilles ?? [],
        );
  return {
    prevision,
    chiffrage,
    ...avertirDe(chiffrage),
    estimateId,
    apercu: e.apercu,
    texte: apercuEnTexte(e.apercu),
    reponses: valable?.feuilles ?? [],
    sansReponse: sans.map((f) => f.nom),
    pret: e.apercu.remplissable && sans.length === 0,
    prixApresLeOui: PRIX_APRES_LE_OUI,
  };
}

/**
 * Écrit la réponse d'une feuille par la fonction de la base (bordereau_confirmer, migration 20261116200000 : seule voie
 * d'écriture, sans changer la date du chiffrage ; refuse si le chiffrage n'est plus celui lu, lu). Rend la confirmation gardée.
 */
async function ecrireConfirmation(
  supabase: Client,
  estimateId: string,
  { rang, reponse, empreinte, lu }: { rang: number; reponse: ReponseFeuille; empreinte: string; lu: string },
): Promise<{ error: string } | { confirmation: ConfirmationApercu | null }> {
  const { data, error } = await supabase.rpc("bordereau_confirmer", { p_estimate: estimateId, p_feuille: rang, p_reponse: reponse, p_empreinte: empreinte, p_lu: lu });
  if (error) {
    if (error.code === "YZ003") return { error: CHIFFRAGE_CHANGE };
    if (error.code === "55000") return { error: /déposée/.test(error.message ?? "") ? OFFRE_DEPOSEE_CHIFFRAGE : "Le chiffrage n'est pas prêt : relancez-le avant de confirmer la colonne." };
    if (error.code === "42501") return { error: "Ce geste est réservé à l'équipe : reconnectez-vous, puis réessayez." };
    if (error.code === "P0002") return { error: CHIFFRAGE_INTROUVABLE };
    return { error: "Enregistrement impossible : réessayez." };
  }
  return { confirmation: confirmationLue((data as { confirmation?: unknown } | null)?.confirmation) };
}

/**
 * La réponse du patron pour une feuille (« Oui, c'est la bonne colonne » / « Non, ce n'est pas ça »), gardée avec le chiffrage :
 * qui, quand, pour l'aperçu qu'il a lu (empreinteVue : s'il a changé depuis, rien n'est gardé). Rend les feuilles qui attendent
 * encore une réponse.
 */
export async function confirmerUneFeuille(
  supabase: Client,
  estimateId: string,
  {
    rang,
    reponse,
    empreinteVue,
    par,
    le = new Date().toISOString(),
    admin,
  }: {
    rang: number;
    reponse: ReponseFeuille;
    empreinteVue: string;
    par: string;
    le?: string;
    /** Le client de service : l'aperçu est recalculé comme à l'écran (lectureAJour), sinon l'empreinte vue ne correspond pas. */
    admin?: Client;
  },
): Promise<{ error: string } | { reste: string[] }> {
  if (!Number.isInteger(rang) || (reponse !== "oui" && reponse !== "non") || typeof empreinteVue !== "string") return { error: "Réponse illisible : rechargez la page." };
  const c = await lireChiffrage(supabase, estimateId);
  if (!c) return { error: CHIFFRAGE_INTROUVABLE };
  if (await offreDeposee(supabase, c.project_id, c.company_id)) return { error: OFFRE_DEPOSEE_CHIFFRAGE };
  const e = etatDe(c, admin && c.status === "done" ? await lectureAJour(c, await serieDuChiffrage(admin, c)) : undefined);
  if ("error" in e) return { error: e.error! };
  if (e.apercu.empreinte !== empreinteVue) return { error: APERCU_CHANGE };
  // Seule une feuille qui peut recevoir des prix se confirme (avecReponse le dit sans rien écrire).
  if (!avecReponse(e.confirmation, e.apercu, e.lecture, { rang, reponse, par, le })) return { error: RIEN_A_CONFIRMER };
  const ecrit = await ecrireConfirmation(supabase, estimateId, { rang, reponse, empreinte: e.apercu.empreinte, lu: c.updated_at });
  if ("error" in ecrit) return { error: ecrit.error };
  return { reste: feuillesSansReponse(ecrit.confirmation, e.apercu, e.lecture).map((f) => f.nom) };
}

/**
 * Le bordereau rempli, à la demande : la série gardée (lue avec le client de service), les postes et la lecture du chiffrage, et
 * la confirmation telle que la base la garde. Refusé tant qu'une feuille attend sa réponse. Rien n'est gardé ni mis en cache.
 */
export async function remplirDuChiffrage(
  supabase: Client,
  admin: Client,
  estimateId: string,
  /** Le jeton du compte rendu affiché (jetonLu : date du chiffrage et confirmation) : le fichier n'est fabriqué que s'il n'a pas changé. */
  lu?: string,
  /** false : le compte rendu seul, par le remplissage à blanc avec les réponses gardées (aucun fichier fabriqué). */
  { fabriquer = true }: { fabriquer?: boolean } = {},
): Promise<{ error: string; statut: number } | { rempli: BordereauRempli; lu: string; chiffrage: EtatDuBordereau; version: number | null }> {
  const c = await lireChiffrage(supabase, estimateId);
  if (!c) return { error: CHIFFRAGE_INTROUVABLE, statut: 404 };
  if (lu !== undefined && lu !== jetonLu(c)) return { error: PRIX_CHANGES, statut: 409 };
  if (c.status !== "done") return { error: "Le chiffrage n'est pas terminé.", statut: 409 };
  const [serie, chiffrage] = await Promise.all([serieDuChiffrage(admin, c), etatDuBordereau(admin, c)]);
  // La même lecture à jour que l'aperçu : une confirmation donnée sans voir une ligne « Fourniture | Pose » ne vaut pas.
  const e = etatDe(c, await lectureAJour(c, serie));
  if ("error" in e) return { error: e.error!, statut: 409 };
  const sans = feuillesSansReponse(e.confirmation, e.apercu, e.lecture);
  if (e.apercu.remplissable && sans.length > 0) {
    return { error: `Répondez d'abord pour ${sans.length > 1 ? "les feuilles" : "la feuille"} ${sans.map((f) => `« ${f.nom} »`).join(", ")} : rien n'est rempli.`, statut: 409 };
  }
  if ("error" in serie) return { error: serie.error, statut: 409 };
  // Toutes les feuilles ont leur réponse (vérifié plus haut) : le remplissage à blanc les suit, sans fabriquer le fichier.
  const rempli = remplirBordereau({ fichier: serie.fichier, nom: serie.nom, postes: e.postes, lecture: e.lecture, confirmation: e.confirmation, aBlanc: !fabriquer });
  // La version lue pour fabriquer ce fichier (20261117340000) : la trace du téléchargement la garde (bordereau périmé).
  return { rempli, lu: jetonLu(c), chiffrage, version: typeof c.version === "number" ? c.version : null };
}

/** Le compte rendu du remplissage, pour l'écran (sans le fichier), avec le jeton à renvoyer à la route (lu : jetonLu). */
export async function compteRenduDuChiffrage(
  supabase: Client,
  admin: Client,
  estimateId: string,
): Promise<{ error: string } | (Omit<BordereauRempli, "fichier"> & { lu: string; chiffrage: EtatDuBordereau; avertissements: string[]; avertissement: string | null })> {
  // Le compte rendu seul : rien n'est fabriqué (le fichier ne l'est qu'à la route).
  const r = await remplirDuChiffrage(supabase, admin, estimateId, undefined, { fabriquer: false });
  if ("error" in r) return { error: r.error };
  const compteRendu: Partial<BordereauRempli> = { ...r.rempli };
  delete compteRendu.fichier;
  return { ...(compteRendu as Omit<BordereauRempli, "fichier">), lu: r.lu, chiffrage: r.chiffrage, ...avertirDe(r.chiffrage) };
}

/**
 * La réponse de la route du fichier rempli (src/app/api/estimations/[estimateId]/bordereau/route.ts), sans Next : 401 sans
 * session, 404 pour un chiffrage introuvable, 400 sans la date du compte rendu (lu), 409 si les prix ont changé depuis, si une
 * feuille attend sa réponse ou si rien n'est rempli ; sinon le fichier, sous son nom d'origine, ni gardé ni mis en cache.
 */
export async function reponseDuBordereau({
  connecte,
  supabase,
  admin,
  estimateId,
  lu,
}: {
  connecte: boolean;
  supabase: Client;
  admin: Client;
  estimateId: string;
  lu: string | null;
}): Promise<Response> {
  const pasDeCache = { "Cache-Control": "no-store, private", Pragma: "no-cache" };
  const json = (corps: unknown, status: number) => new Response(JSON.stringify(corps), { status, headers: { ...pasDeCache, "Content-Type": "application/json" } });
  if (!connecte) return json({ error: "Session expirée : reconnectez-vous." }, 401);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(estimateId)) return json({ error: "Chiffrage introuvable." }, 404);
  if (!lu) return json({ error: "Relisez le compte rendu avant de télécharger le bordereau." }, 400);
  const r = await remplirDuChiffrage(supabase, admin, estimateId, lu);
  if ("error" in r) return json({ error: r.error }, r.statut);
  // Jamais un fichier que le patron n'a pas choisi : la série chiffrée doit être la série retenue (S-3).
  if (r.chiffrage.autreSerie) return json({ error: r.chiffrage.autreSerie }, 409);
  if (!r.rempli.fichier) return json({ error: r.rempli.raison ?? "Rien n'est rempli." }, 409);
  // La trace du téléchargement (bordereau_telecharge, 20261117310000) : la date et le nombre de prix mis. Elle ne retient
  // jamais le fichier : un échec se note au journal, le fichier part quand même.
  await noterLeTelechargement(supabase, estimateId, r.rempli.mis.length, r.version);
  const nom = r.rempli.nom.replace(/[\\/:*?"<>|\r\n]/g, "-");
  const xlsm = nom.toLowerCase().endsWith(".xlsm");
  return new Response(new Uint8Array(r.rempli.fichier), {
    headers: {
      ...pasDeCache,
      "Content-Type": xlsm ? "application/vnd.ms-excel.sheet.macroEnabled.12" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="bordereau.${xlsm ? "xlsm" : "xlsx"}"; filename*=UTF-8''${encodeURIComponent(nom)}`,
    },
  });
}

/**
 * Note le téléchargement du bordereau rempli dans la base (bordereau_telecharge : la date de la base et le nombre de prix mis ;
 * ni updated_at ni les réponses par feuille ne changent). Jamais d'exception : un refus ou une panne se note au journal (le code
 * seulement) et rend false.
 */
export async function noterLeTelechargement(supabase: Client, estimateId: string, prix: number, version: number | null = null): Promise<boolean> {
  try {
    // Avec la version lue pour fabriquer le fichier (20261117340000, p_version) : un prix gardé pendant la fabrication rend la
    // trace périmée, jamais à jour à tort. Une base sans ce paramètre : sans elle.
    const rpc = (supabase as unknown as { rpc: (n: string, a: object) => PromiseLike<{ error: { code?: string | null } | null }> }).rpc.bind(supabase);
    let { error } = await rpc("bordereau_telecharge", { p_estimate: estimateId, p_prix: prix, ...(version !== null ? { p_version: version } : {}) });
    if (error?.code === "PGRST202" && version !== null) ({ error } = await rpc("bordereau_telecharge", { p_estimate: estimateId, p_prix: prix }));
    if (!error) return true;
    console.error("Téléchargement du bordereau non noté", { code: error.code ?? null });
  } catch (e) {
    console.error("Téléchargement du bordereau non noté", { classe: e instanceof Error ? e.constructor.name : typeof e, code: e && typeof e === "object" && "code" in e ? String((e as { code: unknown }).code) : null });
  }
  return false;
}

/** Une exception du lancement : notée au journal (le geste, la classe et le code seulement, jamais le message), puis null. */
function journalDuChiffrage(geste: string, e: unknown): null {
  const code = e && typeof e === "object" && "code" in e ? String((e as { code: unknown }).code) : null;
  console.error("Chiffrage non lancé", { geste, classe: e instanceof Error ? e.constructor.name : typeof e, code });
  return null;
}

/**
 * « Relancer le chiffrage » d'une entreprise sur la série retenue du chantier (relancerLeChiffrage) : un geste du patron, qui
 * relance pour de bon, même après un échec ou une série déjà tentée (S4). L'offre est relue avec la session (l'équipe).
 */
export async function relancerUnChiffrage(
  supabase: Client,
  admin: Client,
  { projectId, companyId, lancer }: { projectId: string; companyId: string; lancer: (p: Lancement) => Promise<unknown> },
): Promise<{ error?: string; message?: string }> {
  const { data: offre } = await supabase.from("offer_drafts").select("id").eq("project_id", projectId).eq("company_id", companyId).eq("kind", "offre").maybeSingle();
  if (!offre) return { error: "Offre introuvable : rechargez la page." };
  const r = await chiffrerLesOffres(admin, projectId, lancer, Date.now(), { entreprise: companyId }).catch((e) => journalDuChiffrage("Relancer le chiffrage", e));
  if (!r || r.echecs > 0) return { error: "Le chiffrage n'a pas pu partir : réessayez." };
  if (r.lances > 0) return { message: "Le chiffrage est relancé." };
  return { error: r.refus ?? "Cette offre n'est plus en préparation : son chiffrage ne se relance pas." };
}

/**
 * Choisir la série à chiffrer pour une entreprise (choisirSerie) : la série et l'offre sont relues avec la session (l'équipe),
 * le choix écrit par serie_choisir (20261116250000, un choix par chantier et par entreprise), puis le chiffrage de CETTE
 * entreprise seulement est lancé. « Série choisie. » seulement si ce qui devait partir est parti.
 */
export async function choisirEtChiffrer(
  supabase: Client,
  admin: Client,
  {
    projectId,
    serieId,
    companyId,
    lancer,
    garder = false,
  }: { projectId: string; serieId: string; companyId: string; lancer: (p: Lancement) => Promise<unknown>; /** « Garder celle-ci » (la série déjà chiffrée). */ garder?: boolean },
): Promise<{ error?: string; message?: string }> {
  const [{ data: serie }, { data: offre }] = await Promise.all([
    supabase.from("dossier_series").select("id, project_id").eq("id", serieId).maybeSingle(),
    supabase.from("offer_drafts").select("id").eq("project_id", projectId).eq("company_id", companyId).eq("kind", "offre").maybeSingle(),
  ]);
  if (!serie || serie.project_id !== projectId) return { error: "Série introuvable : rechargez la page." };
  if (!offre) return { error: "Offre introuvable : rechargez la page." };
  const choix = await choisirLaSerie(admin, projectId, serieId, companyId);
  if (choix.error) return { error: choix.error };
  // Un geste du patron : il relance pour de bon, même une série déjà tentée (S4) ; seulement le chiffrage de cette entreprise.
  const lancement = await chiffrerLesOffres(admin, projectId, lancer, Date.now(), { geste: true, seulement: companyId }).catch((e) => journalDuChiffrage("Choisir la série", e));
  if (!lancement || lancement.echecs > 0) return { error: "Série choisie, mais le chiffrage n'a pas pu partir : relancez-le depuis la page de l'offre." };
  const { lances, aLaMain } = lancement;
  if (lances === 0 && aLaMain.length === 0) {
    if (lancement.refus) return { message: `Série choisie. ${lancement.refus}` };
    // M7 : rien n'est parti parce que cette série est déjà chiffrée sans échec pour cette entreprise : c'est dit.
    const [{ data: chiffrage }, { data: choisie }] = await Promise.all([
      admin.from("estimates").select("status, error, source_empreinte, serie_id").eq("project_id", projectId).eq("company_id", companyId).maybeSingle(),
      admin.from("dossier_series").select("empreinte").eq("id", serieId).maybeSingle(),
    ]);
    const dejaFait = chiffrage?.status === "done" && !chiffrage.error && choisie !== null && chiffrage.source_empreinte === choisie.empreinte;
    return { message: dejaFait ? (garder ? SERIE_GARDEE : DEJA_CHIFFREE) : "Série choisie. Aucune offre en préparation n'est à chiffrer pour l'instant." };
  }
  return {
    message: [
      lances > 0 ? "Série choisie : le chiffrage est lancé." : "Série choisie.",
      aLaMain.length > 0 ? "Le chiffrage est à lancer depuis la page de l'offre." : null,
    ]
      .filter(Boolean)
      .join(" "),
  };
}
