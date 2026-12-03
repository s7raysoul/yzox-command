import type { SupabaseClient } from "@supabase/supabase-js";
import { refusEnvoiNePlusContacter } from "@/architects/ne-plus-contacter";
import type { Database, Tables } from "@/lib/database.types";
import { avecLaCivilite, formulesAuDepart } from "@/contacts/mise-en-page";
import { todayZurich } from "@/lib/format";
import { CROCHET_ESSAI, refusDesCrochets, refusEssaiDeLaLettre, type LettreDEssai } from "./crochets";
import { chantierEcartePour, relanceTerminee, suiviTermine } from "@/followups/send";
import { porteLaMarqueEssai } from "./holes";
import { dateDeDepart, lireDeparts } from "./depart";
import type { LettreAImprimer, SocieteDeLaLettre } from "./courrier-pdf";
import { contracterLaCommune, deuxiemeLettre, libelleDeLaRelance, prochaineRelanceProposee, texteAImprimer } from "./relance-postale";

// La deuxième lettre par la poste, côté serveur : la table relances_postales et ses fonctions (migration 20261117330000, branche
// relance-postale de l'agent de la base ; formes-base.md § 15, noms arrêtés). Tout passe par la session (l'équipe) : la base écrit, refuse et date ; le code n'écrit jamais la table.
// Rien ne part seul : aucune tâche n'envoie une relance par la poste ; on l'imprime, puis le patron dit « Oui, postée ».

type Client = SupabaseClient<Database>;

/** Une relance par la poste, telle que la table la garde (20261117330000, types générés). */
export type RelancePostale = Omit<Tables<"relances_postales">, "postee_par" | "prepare_par" | "statut"> & { statut: "preparation" | "postee" | "annulee" };

/** Un passage à compléter (relance_postale_trous : les colonnes de draft_holes). */
export type TrouDeRelance = Database["public"]["Functions"]["relance_postale_trous"]["Returns"][number];

type Erreur = { code?: string; message?: string } | null;

const COLONNES =
  "id, draft_id, rang, statut, objet, texte, recipient_civilite, recipient_name, recipient_address, date_lettre, imprimee_le, postee_le, prochaine_relance_le, prepare_le, updated_at, formule_appel, formule_politesse, annulee_le, annulee_raison";
const SOCIETE = "companies(name, legal_name, address, phone, email, base_locality, signatory_name, signatory_role, logo_path)";

export const RELANCE_INTROUVABLE = "Relance introuvable : rechargez la page.";
/** 20261117340000 : la relance en préparation est annulée d'office quand le suivi de la lettre se termine (gagné, perdu). */
/** 20261117340000 : « postée » exige l'impression du texte tel qu'il est (un texte changé depuis remet « à imprimer »). */
export const IMPRIMEZ_D_ABORD = "Imprimez-la d'abord : le texte a changé depuis l'impression.";
export const RELANCE_ANNULEE = "Cette relance est annulée : le suivi de la lettre est terminé.";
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

// Un refus de la base qui arrive sans code (la passerelle locale remplace par « Something went wrong » une réponse 500 dont le
// message a un accent, ce que PostgREST rend pour 55000) : la raison est relue dans l'état de la relance, jamais devinée.
export const POSTEE_NE_CHANGE_PLUS = "Cette relance est postée : elle ne change plus.";
export const POSTEE_NE_SE_RETIRE_PLUS = "Cette relance est postée : elle ne se retire plus.";
export const DEJA_POSTEE = "Cette relance est déjà notée postée.";
export const SUIVI_TERMINE = "Le suivi de cette lettre est terminé : pas de relance.";
const illisible = (e: Erreur) => Boolean(e) && !e?.code;

/** Ce qui retient l'impression ou « postée », relu (la règle de relance_postale_manque) ; null : rien de connu. */
async function raisonRelue(supabase: Client, relanceId: string, siPostee: string, pourPostee = false): Promise<string | null> {
  const [{ data: r }, { data: trous }] = await Promise.all([
    supabase.from("relances_postales").select("statut, recipient_name, recipient_address, imprimee_le, draft_id").eq("id", relanceId).maybeSingle(),
    supabase.rpc("relance_postale_trous", { p_relance: relanceId }),
  ]);
  if (!r) return RELANCE_INTROUVABLE;
  if (r.statut === "postee") return siPostee;
  if (r.statut === "annulee") return RELANCE_ANNULEE;
  const n = trous?.length ?? 0;
  if (n > 0) return `Il reste ${n} passage${n > 1 ? "s" : ""} à compléter : la relance ne s'imprime pas encore.`;
  if (!adresseComplete(r)) return "Le destinataire est incomplet (un nom et une adresse avec un NPA) : la relance ne s'imprime pas encore.";
  // « Oui, postée » (20261117340000) : jamais sans une impression du texte tel qu'il est ; et jamais pour un suivi terminé.
  if (pourPostee && !r.imprimee_le) return IMPRIMEZ_D_ABORD;
  if (pourPostee) {
    const { data: lettre } = await supabase.from("offer_drafts").select("outcome").eq("id", r.draft_id).maybeSingle();
    if (lettre?.outcome === "gagne" || lettre?.outcome === "perdu") return SUIVI_TERMINE;
  }
  return null;
}

/** Le refus dit en clair : traduit s'il a un code, sinon relu dans l'état de la relance. */
async function refusDe(supabase: Client, e: Erreur, relanceId: string, siPostee: string, defaut = IMPOSSIBLE, pourPostee = false): Promise<string> {
  if (!illisible(e)) return traduire(e, defaut);
  return (await raisonRelue(supabase, relanceId, siPostee, pourPostee).catch(() => null)) ?? defaut;
}

/**
 * « Lui écrire une deuxième lettre » : seulement le geste du patron (rien n'est préparé tout seul). Le texte vient du modèle fixe
 * (deuxiemeLettre : la date de départ de la première lettre, la commune du chantier, sa politesse et son objet) ; la base copie
 * le destinataire de la lettre et refuse une lettre qui n'est pas partie par la poste, ou une deuxième relance en préparation.
 */
export async function preparerDeuxiemeLettre(supabase: Client, draftId: string, maintenant = new Date()): Promise<{ id: string; rang: number; libelle: string } | { error: string }> {
  const { data: d, error } = await supabase
    .from("offer_drafts")
    .select("kind, status, sent_via, sent_at, outcome, project_id, company_id, content, recipient_kind, projects(commune)")
    .eq("id", draftId)
    .maybeSingle();
  if (error) return { error: "Lecture de la lettre impossible : réessayez." };
  if (!d) return { error: "Lettre introuvable : rechargez la page." };
  // La même règle que la base (relance_postale_preparer) : partie, et partie par la poste (sent_via).
  if (d.kind !== "prise_de_contact" || d.status !== "envoye" || d.sent_via !== "courrier") return { error: PAS_PARTIE_PAR_LA_POSTE };
  // Une deuxième lettre pose une date de relance : pas sur un chantier signé, perdu ou écarté pour l'entreprise.
  const termine = await suiviTermine(supabase, d);
  if (termine) return { error: termine };
  // « Ne plus contacter » : pas de deuxième lettre à un architecte marqué.
  const marque = await refusEnvoiNePlusContacter(supabase, { projectId: d.project_id, kind: d.kind, recipientKind: d.recipient_kind, email: null });
  if (marque) return { error: marque };
  const lettre = (d.content as { cover_letter?: unknown } | null)?.cover_letter;
  // « Nous vous avons écrit le … » : la date de la DERNIÈRE lettre partie — la dernière relance postée (sa date_lettre), sinon
  // la première lettre (depart_date_lettre, le jour de son impression ; avant ce code, le jour de son départ).
  const [departs, { data: postees }] = await Promise.all([
    lireDeparts(supabase, [draftId]),
    supabase.from("relances_postales").select("rang, date_lettre").eq("draft_id", draftId).eq("statut", "postee").order("rang", { ascending: false }).limit(1),
  ]);
  const derniere = postees?.[0]?.date_lettre ?? null;
  const partieLe = derniere ?? dateDeDepart({ depart_date_lettre: departs.get(draftId)?.depart_date_lettre, sent_at: d.sent_at });
  const { objet, texte } = deuxiemeLettre({ texte: typeof lettre === "string" ? lettre : "", partieLe }, d.projects?.commune ?? null, maintenant);
  const { data, error: refus } = await supabase.rpc("relance_postale_preparer", { p_draft: draftId, p_texte: texte, p_objet: objet ?? undefined });
  const id = (data as { id?: unknown } | null)?.id;
  const rang = Number((data as { rang?: unknown } | null)?.rang) || 1;
  if (refus || typeof id !== "string") {
    if (!illisible(refus)) return { error: traduire(refus) };
    // Refus sans code : relu (une relance déjà en préparation, un suivi terminé).
    const [{ data: deja }, { data: lettre }] = await Promise.all([
      supabase.from("relances_postales").select("id").eq("draft_id", draftId).eq("statut", "preparation").limit(1),
      supabase.from("offer_drafts").select("outcome").eq("id", draftId).maybeSingle(),
    ]);
    if (deja?.length) return { error: DEJA_EN_PREPARATION };
    if (lettre?.outcome === "gagne" || lettre?.outcome === "perdu") return { error: SUIVI_TERMINE };
    return { error: IMPOSSIBLE };
  }
  return { id, rang, libelle: libelleDeLaRelance(rang) };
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
  /** « Deuxième lettre », « Troisième lettre »… (son rang), pour les libellés de l'écran. */
  libelle: string;
};

const adresseComplete = (r: Pick<RelancePostale, "recipient_name" | "recipient_address">) => Boolean(r.recipient_name?.trim()) && /\b[1-9]\d{3}\b/.test(r.recipient_address ?? "");

/** Lire une relance (l'écran de la deuxième lettre) : la ligne, l'aperçu avec la civilité, ses passages à compléter. */
export async function lireRelancePostale(supabase: Client, relanceId: string, maintenant = new Date()): Promise<RelanceLue | { error: string }> {
  const [{ data, error }, { data: trous, error: erreurTrous }] = await Promise.all([
    supabase.from("relances_postales").select(`${COLONNES}, offer_drafts(projects(commune))`).eq("id", relanceId).maybeSingle(),
    supabase.rpc("relance_postale_trous", { p_relance: relanceId }),
  ]);
  if (error) return { error: traduire(error, "Lecture de la relance impossible : réessayez.") };
  if (!data) return { error: RELANCE_INTROUVABLE };
  const r = data as RelancePostale & { offer_drafts?: { projects?: { commune?: string | null } | null } | null };
  const commune = r.offer_drafts?.projects?.commune;
  const relance: RelancePostale = { ...r };
  delete (relance as { offer_drafts?: unknown }).offer_drafts;
  const passages: TrouDeRelance[] = erreurTrous ? [] : (trous ?? []);
  return {
    relance,
    apercu: texteAImprimer({ objet: relance.objet, texte: avecLaCivilite(relance.texte, relance.recipient_name, relance.recipient_civilite, commune ? [commune] : []) }),
    trous: passages,
    // Les passages illisibles (lecture en panne) : jamais dite prête.
    pret: !erreurTrous && passages.length === 0 && adresseComplete(relance) && refusDesCrochets([relance.objet, relance.texte]) === null,
    prochaineProposee: prochaineRelanceProposee(todayZurich(maintenant)),
    libelle: libelleDeLaRelance(relance.rang),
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
  // La commune tapée à la place du passage : « à Le Mont… » devient « au Mont… » (« aux » pour « Les »).
  if ("texte" in propres) propres.texte = contracterLaCommune(propres.texte);
  const { data, error } = await supabase.rpc("relance_postale_modifier", { p_relance: relanceId, p_modifs: propres });
  if (error) return { error: await refusDe(supabase, error, relanceId, POSTEE_NE_CHANGE_PLUS) };
  return { imprimeeLe: ((data as { imprimee_le?: string | null } | null)?.imprimee_le ?? null) };
}

/** « Oui, postée » (geste du patron) : fige la date de la lettre et pose la prochaine relance (la date choisie, ou la règle). */
export async function relancePostee(supabase: Client, relanceId: string, prochaine: string | null): Promise<{ posteeLe: string; prochaineRelanceLe: string | null } | { error: string }> {
  if (prochaine !== null && !/^\d{4}-\d{2}-\d{2}$/.test(prochaine)) return { error: "Date de relance invalide." };
  // « Oui, postée » : signée ou perdue, la base la refuse (elle est annulée). Écarté pour l'entreprise après l'impression : elle
  // est partie, elle se note postée, mais sans prochaine relance (effacée sur la lettre juste après).
  const { data: sa } = await supabase.from("relances_postales").select("offer_drafts(id, outcome, project_id, company_id)").eq("id", relanceId).maybeSingle();
  const lettre = (sa as { offer_drafts?: { id: string; outcome: string | null; project_id: string; company_id: string } | null } | null)?.offer_drafts;
  const terminee = relanceTerminee(lettre);
  if (terminee) return { error: terminee };
  const ecarte = lettre ? await chantierEcartePour(supabase, lettre.project_id, lettre.company_id) : false;
  // La garde d'essai (pas une règle du patron) : une relance qui porte la marque [Essai], dans son texte, son destinataire ou
  // l'entreprise qui signe, n'est jamais dite postée.
  const { data: lue } = await supabase
    .from("relances_postales")
    .select(`objet, texte, recipient_name, recipient_address, offer_drafts(content, recipient_name, recipient_address, ${SOCIETE})`)
    .eq("id", relanceId)
    .maybeSingle();
  if (lue) {
    const essai = refusEssai(lue as unknown as LigneEssai);
    if (essai) return { error: essai };
  }
  const { data, error } = await supabase.rpc("relance_postale_postee", { p_relance: relanceId, p_prochaine: prochaine ?? undefined });
  const r = data as { postee_le?: string; prochaine_relance_le?: string | null } | null;
  if (error || !r?.postee_le) return { error: error?.code === "22023" ? "Choisissez une date de relance entre demain et dans 180 jours." : await refusDe(supabase, error, relanceId, DEJA_POSTEE, IMPOSSIBLE, true) };
  if (ecarte && lettre) {
    // La base pose toujours une prochaine relance sur la lettre : sur un chantier écarté, il n'y en a plus à prévoir.
    const { error: efface } = await supabase.from("offer_drafts").update({ next_action_on: null }).eq("id", lettre.id);
    if (efface) console.error("Prochaine relance non effacée (chantier écarté)", { code: efface.code ?? null });
    return { posteeLe: r.postee_le, prochaineRelanceLe: null };
  }
  return { posteeLe: r.postee_le, prochaineRelanceLe: r.prochaine_relance_le ?? null };
}

type LigneEssai = Pick<RelancePostale, "objet" | "texte" | "recipient_name" | "recipient_address"> & {
  offer_drafts?: (LettreDEssai & { companies?: Partial<SocieteDeLaLettre> | null }) | null;
};

/**
 * La garde d'essai d'une relance (comme pour la lettre) : la marque [Essai] dans l'objet, le texte, le nom ou l'adresse du
 * destinataire, ou le nom de l'entreprise et de son signataire ; ou dans la lettre relancée elle-même (refusEssaiDeLaLettre) ;
 * CROCHET_ESSAI, sinon null.
 */
export function refusEssai(r: LigneEssai): string | null {
  const c = r.offer_drafts?.companies ?? {};
  const textes = [r.objet, r.texte, r.recipient_name, r.recipient_address, c.name, c.legal_name, c.signatory_name, c.signatory_role, c.address];
  return porteLaMarqueEssai(...textes) ? CROCHET_ESSAI : refusEssaiDeLaLettre(r.offer_drafts);
}

/** Annuler une relance en préparation (elle est retirée) ; une relance postée ne s'annule plus. */
export async function retirerRelancePostale(supabase: Client, relanceId: string): Promise<{ retiree: boolean } | { error: string }> {
  const { data, error } = await supabase.rpc("relance_postale_retirer", { p_relance: relanceId });
  if (error) return { error: await refusDe(supabase, error, relanceId, POSTEE_NE_SE_RETIRE_PLUS) };
  return { retiree: Boolean((data as { retiree?: unknown } | null)?.retiree) };
}

/**
 * Les relances à mettre dans le PDF du courrier (`/api/courrier?relances=…`), dans l'ordre demandé. Rien n'est écrit ici : une
 * relance en préparation est vérifiée (passages à compléter, destinataire : la règle de la base) et datée du jour ; une relance
 * postée ressort telle qu'elle est partie (sa date figée). La route ne la note imprimée (noterRelancesImprimees) qu'une fois le
 * PDF fabriqué. Une lecture manquée lève ; un refus met la relance de côté, avec sa raison (jamais un nom ni une adresse).
 */
export async function relancesDuPdf(
  supabase: Client,
  ids: readonly string[],
  maintenant = new Date(),
): Promise<{ lettres: LettreDeRelance[]; refusees: { id: string; raison: string }[] }> {
  if (ids.length === 0) return { lettres: [], refusees: [] };
  const { data, error } = await supabase
    .from("relances_postales")
    .select(`${COLONNES}, offer_drafts(project_id, content, recipient_kind, recipient_name, recipient_address, projects(commune), ${SOCIETE})`)
    .in("id", [...ids]);
  if (error) {
    if (traduire(error) === BASE_PAS_A_JOUR) return { lettres: [], refusees: ids.map((id) => ({ id, raison: BASE_PAS_A_JOUR })) };
    throw new Error("Lecture des relances impossible.");
  }
  type Ligne = RelancePostale & { offer_drafts?: { projects?: { commune?: string | null } | null; companies?: SocieteDeLaLettre | null } | null };
  const lignes = (data ?? []) as Ligne[];
  const lettres: LettreDeRelance[] = [];
  const refusees: { id: string; raison: string }[] = [];
  for (const id of ids) {
    const r = lignes.find((l) => l.id === id);
    const company = r?.offer_drafts?.companies;
    if (!r || !company) {
      refusees.push({ id, raison: RELANCE_INTROUVABLE });
      continue;
    }
    if (r.statut === "annulee") {
      refusees.push({ id, raison: RELANCE_ANNULEE });
      continue;
    }
    // Le dernier recours du code, avant la base : un crochet resté dans l'objet ou le texte ; la marque [Essai] aussi dans le
    // destinataire et l'entreprise (refusEssai).
    const crochets = refusEssai(r as unknown as LigneEssai) ?? refusDesCrochets([r.objet, r.texte]);
    if (crochets) {
      refusees.push({ id, raison: crochets });
      continue;
    }
    // « Ne plus contacter » : une relance préparée avant la marque ne s'imprime pas.
    const lettreDeLaRelance = r.offer_drafts as { project_id?: string; recipient_kind?: string | null } | null | undefined;
    const marque = await refusEnvoiNePlusContacter(supabase, { projectId: lettreDeLaRelance?.project_id ?? null, kind: "prise_de_contact", recipientKind: lettreDeLaRelance?.recipient_kind ?? null, email: null });
    if (marque) {
      refusees.push({ id, raison: marque });
      continue;
    }
    // En préparation : ce qui retiendrait l'impression (la base le redira en la notant imprimée).
    if (r.statut === "preparation") {
      const retenue = await raisonRelue(supabase, id, "");
      if (retenue) {
        refusees.push({ id, raison: retenue });
        continue;
      }
    }
    // Postée : la date figée (celle qui est partie) ; en préparation : le jour de l'impression, à Zurich (celui que la base posera).
    const dateLettre = r.statut === "postee" ? r.date_lettre : todayZurich(maintenant);
    if (!dateLettre || !/^\d{4}-\d{2}-\d{2}$/.test(dateLettre)) {
      refusees.push({ id, raison: "Cette relance n'a pas de date de départ lisible : réessayez." });
      continue;
    }
    const commune = r.offer_drafts?.projects?.commune?.trim();
    const communes = commune ? [commune] : [];
    // Postée : la formule imprimée gardée (relances_postales.formule_appel) vaut telle quelle. En préparation (ou postée avant
    // ce code, rien de gardé) : la civilité choisie (un document écrit après cette règle), et ses formules à garder à
    // l'impression.
    const gardee = r.statut === "postee" ? r.formule_appel : null;
    lettres.push({
      company,
      name: r.recipient_name,
      address: r.recipient_address,
      civilite: r.recipient_civilite,
      partie: Boolean(gardee),
      formule: gardee,
      communes,
      texte: texteAImprimer(r),
      // Le jour de la lettre (une date de Zurich, sans heure) : midi UTC, le même jour à Zurich.
      date: new Date(`${dateLettre}T12:00:00Z`),
      relanceId: id,
      aNoter: r.statut === "preparation",
      formulesAGarder: r.statut === "preparation" ? formulesAuDepart(r.texte, r.recipient_name, r.recipient_civilite, communes) : null,
    });
  }
  return { lettres, refusees };
}

/** Une deuxième lettre du PDF : où elle en est, et les formules à garder quand elle est notée imprimée. */
export type LettreDeRelance = LettreAImprimer & { date: Date; relanceId: string; aNoter: boolean; formulesAGarder?: { appel: string; politesse: string } | null };

/**
 * Après la fabrication du PDF : note imprimées les relances en préparation qu'il contient (relance_postale_imprimee : la date
 * du jour, le retour « est-elle partie ? »). Un PDF qui échoue n'appelle jamais ceci. Une note refusée (un passage ajouté
 * entre-temps…) se garde au journal (le code seulement) : la relance reste « à imprimer », jamais dite imprimée à tort.
 */
export async function noterRelancesImprimees(supabase: Client, items: readonly { id: string; appel?: string | null; politesse?: string | null }[]): Promise<string[]> {
  const notees: string[] = [];
  for (const { id, appel, politesse } of items) {
    try {
      // Avec les formules imprimées (20261117340000 : p_appel, p_politesse), figées avec la relance postée.
      const { error } = await supabase.rpc("relance_postale_imprimee", { p_relance: id, p_appel: appel ?? undefined, p_politesse: politesse ?? undefined });
      if (!error) notees.push(id);
      else console.error("Relance non notée imprimée", { code: error.code ?? null });
    } catch (e) {
      console.error("Relance non notée imprimée", { classe: e instanceof Error ? e.constructor.name : typeof e });
    }
  }
  return notees;
}
