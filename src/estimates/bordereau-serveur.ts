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
  type ApercuBordereau,
  type ConfirmationApercu,
  type ReponseFeuille,
  type ReponseGardee,
} from "./apercu";
import { lectureDuChiffrage, type EstimatePosition } from "./positions";
import { remplirBordereau, type BordereauRempli } from "./remplir";
import { OFFRE_DEPOSEE_CHIFFRAGE, offreDeposee } from "./run";
import { SERIES_BUCKET } from "./series";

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
  confirmation?: unknown;
  serie_id: string | null;
  updated_at: string;
};

export const CHIFFRAGE_INTROUVABLE = "Chiffrage introuvable : rechargez la page.";
export const APERCU_CHANGE = "L'aperçu a changé depuis votre lecture : relisez-le, puis répondez à nouveau.";
export const CHIFFRAGE_CHANGE = "Le chiffrage a changé entre-temps : rechargez la page.";
export const RIEN_A_CONFIRMER = "Cette feuille ne reçoit pas de prix : rien à confirmer.";

/** Le chiffrage, lu avec les droits de la session (l'équipe) ; son chantier et son entreprise doivent exister. */
async function lireChiffrage(supabase: Client, estimateId: string): Promise<ChiffrageLu | null> {
  const { data } = await supabase.from("estimates").select("*, projects(id), companies(id)").eq("id", estimateId).maybeSingle();
  const d = data as (ChiffrageLu & { projects: { id: string } | null; companies: { id: string } | null }) | null;
  if (!d || !d.projects || !d.companies) return null;
  return d;
}

/** L'aperçu, la lecture et la confirmation gardée d'un chiffrage terminé ; une erreur en clair sinon. */
function etatDe(c: ChiffrageLu) {
  if (c.status !== "done") return { error: "Le chiffrage n'est pas terminé." } as const;
  const lecture = lectureDuChiffrage(c);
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
};

/** L'aperçu d'un chiffrage, avec ce qui est déjà confirmé. */
export async function apercuDuChiffrage(supabase: Client, estimateId: string): Promise<ApercuLu | { error: string }> {
  const c = await lireChiffrage(supabase, estimateId);
  if (!c) return { error: CHIFFRAGE_INTROUVABLE };
  const e = etatDe(c);
  if ("error" in e) return { error: e.error! };
  const valable = confirmationValable(e.confirmation, e.apercu, e.lecture) ? e.confirmation : null;
  const sans = feuillesSansReponse(valable, e.apercu, e.lecture);
  return {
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
  const { data, error } = await (supabase.rpc as unknown as (nom: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>)(
    "bordereau_confirmer",
    { p_estimate: estimateId, p_feuille: rang, p_reponse: reponse, p_empreinte: empreinte, p_lu: lu },
  );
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
  { rang, reponse, empreinteVue, par, le = new Date().toISOString() }: { rang: number; reponse: ReponseFeuille; empreinteVue: string; par: string; le?: string },
): Promise<{ error: string } | { reste: string[] }> {
  if (!Number.isInteger(rang) || (reponse !== "oui" && reponse !== "non") || typeof empreinteVue !== "string") return { error: "Réponse illisible : rechargez la page." };
  const c = await lireChiffrage(supabase, estimateId);
  if (!c) return { error: CHIFFRAGE_INTROUVABLE };
  if (await offreDeposee(supabase, c.project_id, c.company_id)) return { error: OFFRE_DEPOSEE_CHIFFRAGE };
  const e = etatDe(c);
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
): Promise<{ error: string; statut: number } | { rempli: BordereauRempli }> {
  const c = await lireChiffrage(supabase, estimateId);
  if (!c) return { error: CHIFFRAGE_INTROUVABLE, statut: 404 };
  const e = etatDe(c);
  if ("error" in e) return { error: e.error!, statut: 409 };
  const sans = feuillesSansReponse(e.confirmation, e.apercu, e.lecture);
  if (e.apercu.remplissable && sans.length > 0) {
    return { error: `Répondez d'abord pour ${sans.length > 1 ? "les feuilles" : "la feuille"} ${sans.map((f) => `« ${f.nom} »`).join(", ")} : rien n'est rempli.`, statut: 409 };
  }
  if (!c.serie_id) return { error: "La série de prix chiffrée n'est plus gardée : déposez-la à nouveau, puis relancez le chiffrage.", statut: 409 };
  const { data: serie } = await admin.from("dossier_series").select("path, name, project_id").eq("id", c.serie_id).maybeSingle();
  if (!serie || serie.project_id !== c.project_id) return { error: "La série de prix chiffrée n'est plus gardée : déposez-la à nouveau, puis relancez le chiffrage.", statut: 409 };
  const { data: blob, error } = await admin.storage.from(SERIES_BUCKET).download(serie.path);
  if (error || !blob) return { error: "La série de prix gardée est introuvable : déposez-la à nouveau.", statut: 409 };
  const rempli = remplirBordereau({ fichier: new Uint8Array(await blob.arrayBuffer()), nom: serie.name, postes: e.postes, lecture: e.lecture, confirmation: e.confirmation });
  return { rempli };
}

/** Le compte rendu du remplissage, pour l'écran (sans le fichier). */
export async function compteRenduDuChiffrage(supabase: Client, admin: Client, estimateId: string): Promise<{ error: string } | Omit<BordereauRempli, "fichier">> {
  const r = await remplirDuChiffrage(supabase, admin, estimateId);
  if ("error" in r) return { error: r.error };
  const compteRendu: Partial<BordereauRempli> = { ...r.rempli };
  delete compteRendu.fichier;
  return compteRendu as Omit<BordereauRempli, "fichier">;
}
