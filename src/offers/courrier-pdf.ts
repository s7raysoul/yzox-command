import type { SupabaseClient } from "@supabase/supabase-js";
import { refusDesCrochets } from "./crochets";
import { readContactContent } from "@/contacts/content";
import type { Database } from "@/lib/database.types";
import { verifierLettresAuCourrier, type LettreLue } from "./courrier";
import { dateDeDepart, lireDeparts } from "./depart";

// Les lettres du PDF de « Courrier à poster » (route /api/courrier) : les messages communs demandés (ids) et les lettres par
// entreprise par la poste (lettres), lus avec la session de l'utilisateur, dans l'ordre demandé. Une lettre par entreprise ne
// s'imprime que si elle passe refusDuCourrier (complète, enquête ouverte, pas de message commun ouvert pour la même entreprise
// et le même chantier), sauf une lettre déjà postée (réimpression) ; et jamais deux lettres au même destinataire pour le même
// chantier dans un PDF : une lettre par entreprise dont l'entreprise est déjà dans un message commun du PDF pour ce chantier
// est laissée de côté. Aucun nom ni aucune adresse dans un message d'erreur.

type Client = SupabaseClient<Database>;

// Messages dont la lettre peut s'imprimer : prête, dans le courrier, ou déjà postée (réimpression).
const PRINTABLE = ["pret", "a_imprimer", "envoye"];
// Lettres par entreprise : au courrier à poster (« prête »), ou déjà postée (réimpression).
const LETTRES_IMPRIMABLES = ["pret", "envoye"];

const SOCIETE = "companies(name, legal_name, address, phone, email, base_locality, signatory_name, signatory_role, logo_path)";

export type SocieteDeLaLettre = {
  name: string;
  legal_name: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  base_locality: string | null;
  signatory_name: string | null;
  signatory_role: string | null;
  logo_path: string | null;
};

export type LettreAImprimer = {
  company: SocieteDeLaLettre;
  name: string | null;
  address: string | null;
  civilite?: string | null;
  /** Déjà postée (une réimpression) : la formule d'appel d'avant, la lettre sort telle qu'elle est partie. */
  partie?: boolean;
  /** Déjà postée : la date imprimée au départ (depart_date_lettre, sinon le jour de sent_at), celle que la réimpression porte. */
  posteeLe?: string | null;
  /** Partie depuis ce code : la formule d'appel gardée au départ (depart_appel), qui vaut telle quelle à la réimpression. */
  formule?: string | null;
  /** Une lettre par entreprise pas encore partie : à noter imprimée (lettre_imprimee) une fois le PDF fabriqué. */
  lettreANoter?: string | null;
  /** La commune du chantier : jamais prise pour le nom du destinataire dans « Monsieur X, ». */
  communes?: string[];
  texte: string;
};

const communeDe = (p: unknown) => {
  const c = (p as { commune?: unknown } | null)?.commune;
  return typeof c === "string" && c.trim() ? [c.trim()] : [];
};

/** Le texte de la lettre d'une lettre par entreprise (OfferContent.cover_letter). */
function texteDeLaLettre(content: unknown) {
  const c = content && typeof content === "object" ? (content as Record<string, unknown>) : {};
  return typeof c.cover_letter === "string" ? c.cover_letter : "";
}

/**
 * Les lettres à mettre dans le PDF, et les lettres par entreprise laissées de côté (leur identifiant et la raison). Une
 * lecture manquée lève.
 */
export async function lettresDuPdf(
  supabase: Client,
  ids: readonly string[],
  lettres: readonly string[],
): Promise<{ lettres: LettreAImprimer[]; refusees: { id: string; raison: string }[] }> {
  const [{ data: contacts, error }, { data: brouillons, error: erreurLettres }] = await Promise.all([
    ids.length > 0
      ? supabase
          .from("project_contacts")
          .select(`id, status, sent_at, project_id, company_ids, recipient_name, recipient_address, content, projects(commune), ${SOCIETE}`)
          .in("id", [...ids])
          .in("status", PRINTABLE)
      : Promise.resolve({ data: [], error: null }),
    lettres.length > 0
      ? supabase
          .from("offer_drafts")
          .select(
            `id, kind, status, channel, recipient_name, recipient_address, recipient_email, sent_at, send_error, content, project_id, company_id, projects(commune), ${SOCIETE}`,
          )
          .in("id", [...lettres])
          .eq("kind", "prise_de_contact")
          .eq("channel", "courrier")
          .in("status", LETTRES_IMPRIMABLES)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (error || erreurLettres) throw new Error("Lecture des lettres impossible.");

  const communs = ids.flatMap((id) => {
    const c = (contacts ?? []).find((x) => x.id === id);
    return c ? [c] : [];
  });
  const parEntreprise = lettres.flatMap((id) => {
    const d = (brouillons ?? []).find((x) => x.id === id);
    return d ? [d] : [];
  });
  // La civilité enregistrée du destinataire (offer_drafts.recipient_civilite), lue à part : tant que la colonne manque (base pas
  // encore à jour), la formule d'appel se lit dans le nom seul, et le PDF sort quand même.
  const civilites = new Map<string, string | null>();
  if (parEntreprise.length > 0) {
    const { data: civ, error: erreurCiv } = await supabase.from("offer_drafts").select("id, recipient_civilite").in("id", parEntreprise.map((d) => d.id));
    if (!erreurCiv) for (const c of (civ ?? []) as { id: string; recipient_civilite?: string | null }[]) civilites.set(c.id, c.recipient_civilite ?? null);
  }
  const [verdicts, departs] = await Promise.all([
    verifierLettresAuCourrier(supabase, parEntreprise as unknown as LettreLue[]),
    lireDeparts(
      supabase,
      parEntreprise.map((d) => d.id),
    ),
  ]);
  const refusees: { id: string; raison: string }[] = [];
  const dejaDansUnCommun = (projet: string, entreprise: string) =>
    communs.some((c) => c.project_id === projet && (c.company_ids ?? []).includes(entreprise));

  const sortie: LettreAImprimer[] = [];
  for (const c of communs) {
    const texte = readContactContent(c.content).cover_letter;
    if (!c.companies || !texte.trim()) continue;
    // Refus de dernier recours : un crochet resté dans la lettre d'un ancien message commun (« [Nom du signataire] »).
    const crochets = refusDesCrochets([texte]);
    if (crochets) {
      refusees.push({ id: c.id, raison: crochets });
      continue;
    }
    // Déjà posté (une réimpression) : comme la lettre par entreprise, il ressort tel qu'il est parti (sa politesse comprise).
    sortie.push({ company: c.companies, name: c.recipient_name, address: c.recipient_address, partie: c.status === "envoye", posteeLe: c.status === "envoye" ? (c.sent_at ?? null) : null, communes: communeDe(c.projects), texte });
  }
  for (const d of parEntreprise) {
    const raison = verdicts.get(d.id) ?? (dejaDansUnCommun(d.project_id, d.company_id) ? "Un message commun de ce chantier est déjà dans ce courrier." : null);
    if (raison) {
      refusees.push({ id: d.id, raison });
      continue;
    }
    const texte = texteDeLaLettre(d.content);
    if (!d.companies || !texte.trim()) continue;
    sortie.push({
      company: d.companies,
      name: d.recipient_name,
      address: d.recipient_address,
      civilite: civilites.get(d.id) ?? null,
      partie: d.status === "envoye" || Boolean(d.sent_at),
      // La date et la formule gardées au départ (depart.ts) ; une lettre partie avant ce code : sent_at et la règle d'avant.
      posteeLe: d.status === "envoye" ? dateDeDepart({ depart_date_lettre: departs.get(d.id)?.depart_date_lettre, sent_at: d.sent_at }) : null,
      formule: d.status === "envoye" ? (departs.get(d.id)?.depart_appel ?? null) : null,
      lettreANoter: d.status === "envoye" || d.sent_at ? null : d.id,
      communes: communeDe(d.projects),
      texte,
    });
  }
  return { lettres: sortie, refusees };
}

/**
 * La date que porte la lettre (« Fribourg, le … ») : une lettre déjà postée ressort telle qu'elle est partie, datée du jour où
 * elle a été postée ; une lettre à poster porte la date du jour. Une date de poste illisible : la date du jour.
 */
export function dateDeLaLettre(lettre: Pick<LettreAImprimer, "posteeLe">, maintenant: Date): Date {
  // Une date sans heure (depart_date_lettre, un jour de Zurich) : midi UTC, le même jour à Zurich.
  const iso = lettre.posteeLe && /^\d{4}-\d{2}-\d{2}$/.test(lettre.posteeLe) ? `${lettre.posteeLe}T12:00:00Z` : lettre.posteeLe;
  const le = iso ? new Date(iso) : null;
  return le && !Number.isNaN(le.getTime()) ? le : maintenant;
}

/**
 * Après la fabrication du PDF : note imprimées les lettres par entreprise pas encore parties qu'il contient (lettre_imprimee :
 * la date que portera la lettre partie). Un PDF qui échoue n'appelle jamais ceci ; une note refusée se garde au journal.
 */
export async function noterLettresImprimees(supabase: Client, ids: readonly string[]): Promise<void> {
  for (const id of ids) {
    try {
      const { error } = await (supabase as unknown as { rpc: (n: string, a: object) => PromiseLike<{ error: { code?: string } | null }> }).rpc("lettre_imprimee", { p_draft: id });
      if (error) console.error("Lettre non notée imprimée", { code: error.code ?? null });
    } catch (e) {
      console.error("Lettre non notée imprimée", { classe: e instanceof Error ? e.constructor.name : typeof e });
    }
  }
}
