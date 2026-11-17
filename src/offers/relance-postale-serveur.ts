import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { avecLaCivilite } from "@/contacts/mise-en-page";
import { todayZurich } from "@/lib/format";
import { refusDesCrochets } from "./crochets";
import type { LettreAImprimer, SocieteDeLaLettre } from "./courrier-pdf";
import { deuxiemeLettre, prochaineRelanceProposee, texteAImprimer } from "./relance-postale";

// La deuxième lettre par la poste, côté serveur : la table relances_postales et ses fonctions (migration 20261117330000, branche
// relance-postale de l'agent de la base ; formes-base.md § 15, noms arrêtés). Types écrits à la main en attendant la migration
// dans cette branche. Tout passe par la session (l'équipe) : la base écrit, refuse et date ; le code n'écrit jamais la table.
// Rien ne part seul : aucune tâche n'envoie une relance par la poste ; on l'imprime, puis le patron dit « Oui, postée ».

type Client = SupabaseClient<Database>;

/** Une relance par la poste, telle que la table la garde (20261117330000). */
export type RelancePostale = {
  id: string;
  draft_id: string;
  rang: number;
  statut: "preparation" | "postee";
  objet: string | null;
  texte: string;
  recipient_civilite: string | null;
  recipient_name: string | null;
  recipient_address: string | null;
  date_lettre: string | null;
  imprimee_le: string | null;
  postee_le: string | null;
  prochaine_relance_le: string | null;
  prepare_le: string;
  updated_at: string;
};

/** Un passage à compléter (relance_postale_trous : les colonnes de draft_holes). */
export type TrouDeRelance = { champ: string; indice: number; jeton: string; libelle: string; contexte: string | null; champ_fiche: string | null; zone: string | null; bloque: boolean };

type Erreur = { code?: string; message?: string } | null;
type Rpc = (nom: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: Erreur }>;
type Requete = {
  select: (c: string) => Requete;
  eq: (c: string, v: unknown) => Requete;
  in: (c: string, v: unknown[]) => Requete;
  maybeSingle: () => PromiseLike<{ data: unknown; error: Erreur }>;
  then: PromiseLike<{ data: unknown[] | null; error: Erreur }>["then"];
};
/** Le client, vu sans les types générés (la table et les fonctions n'y sont pas encore). */
const brut = (c: Client) => c as unknown as { rpc: Rpc; from: (t: string) => Requete };

const COLONNES = "id, draft_id, rang, statut, objet, texte, recipient_civilite, recipient_name, recipient_address, date_lettre, imprimee_le, postee_le, prochaine_relance_le, prepare_le, updated_at";
const SOCIETE = "companies(name, legal_name, address, phone, email, base_locality, signatory_name, signatory_role, logo_path)";

export const RELANCE_INTROUVABLE = "Relance introuvable : rechargez la page.";
export const PAS_PARTIE_PAR_LA_POSTE = "Cette lettre n'est pas partie par la poste : pas de relance par la poste.";
export const DEJA_EN_PREPARATION = "Une relance par la poste est déjà en préparation pour cette lettre.";
export const BASE_PAS_A_JOUR = "La deuxième lettre par la poste n'est pas encore installée dans la base : rien n'a été changé.";
const IMPOSSIBLE = "Enregistrement impossible : réessayez.";

/** Un refus de la base dit en clair (ses phrases de 55000 sont écrites pour le patron ; jamais un autre message brut). */
export function traduire(e: Erreur, defaut = IMPOSSIBLE): string {
  switch (e?.code) {
    case "42501":
      return "Réservé aux membres de l'équipe.";
    case "55000":
      return e.message && /^[A-ZÀ-Ý][^\n]{0,200}\.$/.test(e.message) ? e.message : defaut;
    case "23505":
      return DEJA_EN_PREPARATION;
    case "P0002":
      return RELANCE_INTROUVABLE;
    case "22023":
      return "Texte invalide : la lettre ne peut pas être vide (20 000 caractères au plus).";
    case "42P01":
    case "42883":
    case "PGRST202":
    case "PGRST205":
      return BASE_PAS_A_JOUR;
    default:
      return defaut;
  }
}

/**
 * « Lui écrire une deuxième lettre » : seulement le geste du patron (rien n'est préparé tout seul). Le texte vient du modèle fixe
 * (deuxiemeLettre : la date de départ de la première lettre, la commune du chantier, sa politesse et son objet) ; la base copie
 * le destinataire de la lettre et refuse une lettre qui n'est pas partie par la poste, ou une deuxième relance en préparation.
 */
export async function preparerDeuxiemeLettre(supabase: Client, draftId: string, maintenant = new Date()): Promise<{ id: string } | { error: string }> {
  const { data: d, error } = await supabase
    .from("offer_drafts")
    .select("kind, status, channel, sent_at, content, projects(commune)")
    .eq("id", draftId)
    .maybeSingle();
  if (error) return { error: "Lecture de la lettre impossible : réessayez." };
  if (!d) return { error: "Lettre introuvable : rechargez la page." };
  if (d.kind !== "prise_de_contact" || d.status !== "envoye" || d.channel !== "courrier") return { error: PAS_PARTIE_PAR_LA_POSTE };
  const lettre = (d.content as { cover_letter?: unknown } | null)?.cover_letter;
  const { objet, texte } = deuxiemeLettre({ texte: typeof lettre === "string" ? lettre : "", partieLe: d.sent_at }, d.projects?.commune ?? null, maintenant);
  const { data, error: refus } = await brut(supabase).rpc("relance_postale_preparer", { p_draft: draftId, p_texte: texte, p_objet: objet });
  const id = (data as { id?: unknown } | null)?.id;
  if (refus || typeof id !== "string") return { error: traduire(refus) };
  return { id };
}

export type RelanceLue = {
  relance: RelancePostale;
  /** Le texte tel qu'il sera imprimé (objet, formule selon la civilité, politesse qui suit) : ce que le patron relit. */
  apercu: string;
  trous: TrouDeRelance[];
  /** Prête à imprimer : aucun passage à compléter, un nom et une adresse avec un NPA (la règle de la base). */
  pret: boolean;
  /** « Oui, postée » sans date : la date que la base posera (à montrer avant le geste). */
  prochaineProposee: string;
};

const adresseComplete = (r: Pick<RelancePostale, "recipient_name" | "recipient_address">) => Boolean(r.recipient_name?.trim()) && /\b[1-9]\d{3}\b/.test(r.recipient_address ?? "");

/** Lire une relance (l'écran de la deuxième lettre) : la ligne, l'aperçu avec la civilité, ses passages à compléter. */
export async function lireRelancePostale(supabase: Client, relanceId: string, maintenant = new Date()): Promise<RelanceLue | { error: string }> {
  const [{ data, error }, { data: trous, error: erreurTrous }] = await Promise.all([
    brut(supabase).from("relances_postales").select(`${COLONNES}, offer_drafts(projects(commune))`).eq("id", relanceId).maybeSingle(),
    brut(supabase).rpc("relance_postale_trous", { p_relance: relanceId }),
  ]);
  if (error) return { error: traduire(error, "Lecture de la relance impossible : réessayez.") };
  if (!data) return { error: RELANCE_INTROUVABLE };
  const r = data as RelancePostale & { offer_drafts?: { projects?: { commune?: string | null } | null } | null };
  const commune = r.offer_drafts?.projects?.commune;
  const relance: RelancePostale = { ...r };
  delete (relance as { offer_drafts?: unknown }).offer_drafts;
  const passages = erreurTrous ? [] : ((trous ?? []) as TrouDeRelance[]);
  return {
    relance,
    apercu: texteAImprimer({ objet: relance.objet, texte: avecLaCivilite(relance.texte, relance.recipient_name, relance.recipient_civilite, commune ? [commune] : []) }),
    trous: passages,
    // Les passages illisibles (lecture en panne) : jamais dite prête.
    pret: !erreurTrous && passages.length === 0 && adresseComplete(relance) && refusDesCrochets([relance.objet, relance.texte]) === null,
    prochaineProposee: prochaineRelanceProposee(todayZurich(maintenant)),
  };
}

const CLES = ["texte", "objet", "recipient_civilite", "recipient_name", "recipient_address"] as const;
export type ModifsRelance = Partial<Record<(typeof CLES)[number], string>>;

/**
 * Enregistrer le texte (ou l'objet, ou le destinataire, sur la relance seule) : seulement en préparation. Un changement remet
 * la relance « à imprimer » (la base). Une relance retouchée n'est jamais réécrite : aucun geste ne la refait d'après le modèle.
 */
export async function modifierRelancePostale(supabase: Client, relanceId: string, modifs: ModifsRelance): Promise<{ imprimeeLe: string | null } | { error: string }> {
  const propres: Record<string, string> = {};
  for (const [k, v] of Object.entries(modifs ?? {})) {
    if (!(CLES as readonly string[]).includes(k) || typeof v !== "string") return { error: "Champ inconnu : rechargez la page." };
    propres[k] = v;
  }
  if (Object.keys(propres).length === 0) return { error: "Rien à enregistrer." };
  if ("texte" in propres && !propres.texte.trim()) return { error: "Le texte de la lettre ne peut pas être vide." };
  const { data, error } = await brut(supabase).rpc("relance_postale_modifier", { p_relance: relanceId, p_modifs: propres });
  if (error) return { error: traduire(error) };
  return { imprimeeLe: ((data as { imprimee_le?: string | null } | null)?.imprimee_le ?? null) };
}

/** « Oui, postée » (geste du patron) : fige la date de la lettre et pose la prochaine relance (la date choisie, ou la règle). */
export async function relancePostee(supabase: Client, relanceId: string, prochaine: string | null): Promise<{ posteeLe: string; prochaineRelanceLe: string | null } | { error: string }> {
  if (prochaine !== null && !/^\d{4}-\d{2}-\d{2}$/.test(prochaine)) return { error: "Date de relance invalide." };
  const { data, error } = await brut(supabase).rpc("relance_postale_postee", { p_relance: relanceId, p_prochaine: prochaine });
  const r = data as { postee_le?: string; prochaine_relance_le?: string | null } | null;
  if (error || !r?.postee_le) return { error: error?.code === "22023" ? "Choisissez une date de relance entre demain et dans 180 jours." : traduire(error) };
  return { posteeLe: r.postee_le, prochaineRelanceLe: r.prochaine_relance_le ?? null };
}

/** Annuler une relance en préparation (elle est retirée) ; une relance postée ne s'annule plus. */
export async function retirerRelancePostale(supabase: Client, relanceId: string): Promise<{ retiree: boolean } | { error: string }> {
  const { data, error } = await brut(supabase).rpc("relance_postale_retirer", { p_relance: relanceId });
  if (error) return { error: traduire(error) };
  return { retiree: Boolean((data as { retiree?: unknown } | null)?.retiree) };
}

/**
 * Les relances à mettre dans le PDF du courrier (`/api/courrier?relances=…`), dans l'ordre demandé. Chacune est notée imprimée
 * par la base juste avant (relance_postale_imprimee : refus tant qu'un passage reste ou que le destinataire est incomplet) ; la
 * date imprimée est celle que la base rend (le jour de l'impression ; figée pour une relance postée : elle se réimprime telle
 * qu'elle est partie). Une lecture manquée lève ; un refus met la relance de côté, avec sa raison (jamais un nom ni une adresse).
 */
export async function relancesDuPdf(supabase: Client, ids: readonly string[]): Promise<{ lettres: (LettreAImprimer & { date: Date })[]; refusees: { id: string; raison: string }[] }> {
  if (ids.length === 0) return { lettres: [], refusees: [] };
  const { data, error } = await brut(supabase)
    .from("relances_postales")
    .select(`${COLONNES}, offer_drafts(project_id, projects(commune), ${SOCIETE})`)
    .in("id", [...ids]);
  if (error) {
    if (traduire(error) === BASE_PAS_A_JOUR) return { lettres: [], refusees: ids.map((id) => ({ id, raison: BASE_PAS_A_JOUR })) };
    throw new Error("Lecture des relances impossible.");
  }
  type Ligne = RelancePostale & { offer_drafts?: { projects?: { commune?: string | null } | null; companies?: SocieteDeLaLettre | null } | null };
  const lignes = (data ?? []) as Ligne[];
  const lettres: (LettreAImprimer & { date: Date })[] = [];
  const refusees: { id: string; raison: string }[] = [];
  for (const id of ids) {
    const r = lignes.find((l) => l.id === id);
    const company = r?.offer_drafts?.companies;
    if (!r || !company) {
      refusees.push({ id, raison: RELANCE_INTROUVABLE });
      continue;
    }
    // Le dernier recours du code, avant la base : un crochet resté dans l'objet ou le texte.
    const crochets = refusDesCrochets([r.objet, r.texte]);
    if (crochets) {
      refusees.push({ id, raison: crochets });
      continue;
    }
    const { data: note, error: refus } = await brut(supabase).rpc("relance_postale_imprimee", { p_relance: id });
    const dateLettre = (note as { date_lettre?: string | null } | null)?.date_lettre;
    if (refus || !dateLettre || !/^\d{4}-\d{2}-\d{2}$/.test(dateLettre)) {
      refusees.push({ id, raison: traduire(refus, "Cette relance n'a pas pu être notée imprimée : réessayez.") });
      continue;
    }
    const commune = r.offer_drafts?.projects?.commune?.trim();
    lettres.push({
      company,
      name: r.recipient_name,
      address: r.recipient_address,
      civilite: r.recipient_civilite,
      // Un document nouveau, écrit après la règle de la civilité : la civilité choisie vaut toujours (même réimprimée postée,
      // elle ne change plus : la base refuse toute modification d'une relance postée).
      partie: false,
      communes: commune ? [commune] : [],
      texte: texteAImprimer(r),
      // Le jour de la lettre (une date de Zurich, sans heure) : midi UTC, le même jour à Zurich.
      date: new Date(`${dateLettre}T12:00:00Z`),
    });
  }
  return { lettres, refusees };
}
