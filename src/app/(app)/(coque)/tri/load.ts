import type { SupabaseClient } from "@supabase/supabase-js";
import { lireGestesDuJour } from "@/triage/gestes-du-jour";
import { companyMarksFrom, type CompanyMark } from "@/brand/company-marks-from";
import { collectionHealth } from "@/collectors/health";
import { manquesFiche, type ManqueFiche } from "@/companies/fiche";
import { materialFor, type Material } from "@/components/ui/matiere";
import { contactEmail, contactMailto, placeholderCount, readContactContent, sentTexts } from "@/contacts/content";
import { resolveRecipient } from "@/contacts/resolve";
import type { SendVia } from "@/contacts/next-action";
import { MESSAGE_COMMUN_DEPUIS_L_APPLICATION } from "@/contacts/send";
import { crochetsRestants, refusDesCrochets } from "@/offers/crochets";
import { signatureBlock } from "@/offers/emails";
import type { Database, Tables } from "@/lib/database.types";
import { analysisSummary, projectHeading, todayZurich } from "@/lib/format";
import { officialReference, vaudFaoNumber } from "@/lib/references";
import { companiesWithMail } from "@/mail/send";
import type { TriDecision } from "@/today/types";
import { TRI_BATCH } from "@/triage/config";
import { nomPublie } from "@/triage/liasses";
import { compareTriage, triagePriority, triageSignals } from "@/triage/priority";
import type { TriageReason } from "./actions";
import { recipientPhrase, shortCompanyName, type Channel } from "@/app/(app)/tri/labels";

// Données de l'écran /tri : la file classée (les 20 premières cartes seulement sont lues en détail), ses liasses, les décisions
// du jour, le plateau « Prêts à partir » et les appels d'offres gardés. Les décomptes viennent de day_counts (comme la
// pastille). loadReadyContacts sert aussi à « À valider ». Avec une entreprise choisie, chaque lecture ne garde que ce qui la
// concerne (règle « concerne » : chantier à score 2 ou plus, message commun ou décision « Garder » qui la comptent).

type Client = SupabaseClient<Database>;

const PAGE = 1000;
// Messages communs encore à faire partir (ou à reprendre après un échec).
const OPEN_STATUSES = ["preparation", "pret", "a_imprimer", "erreur"] as const;
const READY_SHOWN = 100;
const TENDERS_SHOWN = 30;
// Identifiants par lecture .in() : au-delà d'environ 200, l'adresse est refusée (« 414 URI too long »).
const CHUNK = 100;

export type TriageCompany = {
  id: string;
  name: string;
  shortName: string;
  /** Lettres du sceau, avec voisines (« FSC », « FSP ») : le libellé de l'interrupteur. */
  letters: string;
  material: Material;
  score: number;
  /** Un envoi existe déjà pour ce projet : la puce est décochée et inactive. */
  sent: boolean;
  /** Brouillon individuel non envoyé (« Brouillon déjà prêt pour … »). */
  draft: boolean;
  /** L'envoi d'e-mails est configuré pour cette entreprise. */
  canSend: boolean;
  /** Champs vides de la feuille des entreprises (manquesFiche) : les messages auraient des trous. */
  missing: ManqueFiche[];
};

export type TriageCard = {
  projectId: string;
  kind: "enquete" | "appel_offres";
  source: string;
  canton: string;
  commune: string | null;
  heading: string;
  address: string | null;
  parcel: string | null;
  /** N° de dossier du cartouche (« FRIAC 2026-1-1234 »). */
  reference: string | null;
  publishedOn: string | null;
  windowEnd: string | null;
  offerDeadline: string | null;
  lat: number | null;
  lon: number | null;
  bestScore: number;
  reasons: string[];
  /** « Bureau contacté le 12 oct. » quand le bureau a reçu un envoi depuis moins de 30 jours. */
  contacted: string | null;
  dueToday: boolean;
  companies: TriageCompany[];
  channel: Channel | null;
  /** Phrase « Joindre » : « Courrier à … », « E-mail à … », « Contact à trouver : … ». */
  reach: string;
  /** Neuchâtel publie les plans : un devis est possible avant même le contact. */
  planPublished: boolean;
  /** Auteur publié qui est peut-être l'installateur (liasse « Installateur déjà nommé ») : la carte le signale « À vérifier ». */
  installateur: string | null;
};

export type ReadyContact = {
  id: string;
  projectId: string;
  status: (typeof OPEN_STATUSES)[number];
  heading: string;
  companies: { id: string; shortName: string; name: string; material: Material }[];
  channel: Channel | null;
  recipientName: string | null;
  recipientEmail: string | null;
  recipientPhone: string | null;
  /** Phrase du destinataire (« Courrier à …, Moudon »). */
  recipient: string;
  /** Envoi configuré pour l'entreprise qui signe : l'e-mail peut partir de l'application. */
  canSend: boolean;
  /** Lien « Ouvrir dans ma messagerie » (destinataire, objet, texte et signature), calculé ici. */
  mailto: string | null;
  /** Texte complet à copier quand le lien mailto ne garde que l'objet (trop long). */
  copyText: string | null;
  callScript: string;
  /** « [à compléter] » restant dans le texte qui partirait par ce moyen. */
  placeholders: number;
  error: string | null;
  /** N° à copier pour retrouver l'avis (« n° FAO P-132-86-3-2026-ME »). */
  reference: { label: string; value: string } | null;
  officialUrl: string | null;
};

export type KeptTender = { projectId: string; heading: string; commune: string | null; deadline: string | null };

/** Décisions prises aujourd'hui par l'équipe : dans l'ordre pour le mètre du Tri, et comptées par sorte pour le bilan du lot. */
export type TriageDecisions = { segments: TriDecision[]; garder: number; ecarter: number; plus_tard: number };

/** Ligne de la file avec sa liasse (vue triage_classee). */
export type TriageClasseeRow = Database["public"]["Views"]["triage_classee"]["Row"];

/** Motif d'écartement qui peut se reprendre d'un appui (« Comme la précédente »). */
export type DernierMotif = Exclude<TriageReason, "autre">;

export type TriageData = {
  today: string;
  reserve: boolean;
  cards: TriageCard[];
  /** Chantiers du jour classés dans une liasse, installateurs compris (grouperLiasses les range). */
  liasses: TriageClasseeRow[];
  /** Sceaux de toutes les entreprises (lettres avec voisines), pour les lignes d'une liasse ouverte. */
  sceaux: CompanyMark[];
  /** Décomptes de la file lue, pour le cas où day_counts échoue : chantiers du jour, dont ceux des liasses à viser. */
  file: { due: number; enLiasse: number; liasses: number };
  decisionsToday: TriageDecisions;
  /** Motif de la dernière décision « Écarter » prise carte par carte aujourd'hui par l'équipe (« autre » : aucun). */
  dernierMotif: DernierMotif | null;
  ready: ReadyContact[];
  tenders: KeptTender[];
  collection: { stale: boolean; lastSuccessAt: string | null };
};

// Liasses qui ont une réponse proposée (un visa) : leurs chantiers sortent de la pile. Les installateurs y restent.
const A_VISER = new Set(["autre_metier", "sans_contact"]);
const MOTIFS: readonly DernierMotif[] = ["trop_petit", "trop_loin", "pas_notre_metier", "deja_attribue", "carnet_plein", "delai_trop_court"];

/** File complète (ou celle du jour) avec la liasse de chaque chantier, par pages de 1000 ; entreprise : ses chantiers seulement. */
async function readCandidates(supabase: Client, dueOnly: boolean, entreprise: string | null) {
  const rows: TriageClasseeRow[] = [];
  for (let from = 0; ; from += PAGE) {
    let query = supabase.from("triage_classee").select("*").order("project_id").range(from, from + PAGE - 1);
    if (dueOnly) query = query.eq("due_today", true);
    if (entreprise) query = query.contains("company_ids", [entreprise]);
    const { data, error } = await query;
    if (error) throw new Error(`Lecture de la file impossible : ${error.message}`);
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return rows;
  }
}

function chunks<T>(items: readonly T[]): T[][] {
  const parts: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) parts.push(items.slice(i, i + CHUNK));
  return parts;
}

/**
 * Chantiers de ids où l'entreprise a au moins ce score (2 : ils la concernent ; 3 : « Très pertinent » pour elle), par
 * paquets de 100 lancés ensemble. Une lecture manquée ne compte rien : jamais un « Très pertinent » qui ne serait pas vrai.
 */
async function chantiersAuScore(supabase: Client, entreprise: string, ids: readonly string[], score: 2 | 3) {
  const parts = await Promise.all(
    chunks([...new Set(ids)]).map((part) => {
      const query = supabase.from("project_matches").select("project_id").eq("company_id", entreprise).in("project_id", part);
      return score === 3 ? query.eq("score", 3) : query.gte("score", 2);
    }),
  );
  return new Set(parts.flatMap(({ data }) => (data ?? []).flatMap((m) => (m.project_id ? [m.project_id] : []))));
}

function cartoucheReference(p: Pick<Tables<"projects">, "source" | "source_ref" | "raw">) {
  const ref = officialReference(p);
  if (!ref) return null;
  // « N° FRIAC » devient « FRIAC » dans le cartouche ; « N° de dossier » (Genève) laisse le numéro seul.
  return ref.label === "N° de dossier" ? ref.value : `${ref.label.replace(/^N°\s*/, "")} ${ref.value}`;
}

type CardCompany = Pick<
  Tables<"companies">,
  "id" | "name" | "mark_letters" | "cfc_codes" | "is_active" | "signatory_name" | "phone" | "email" | "base_locality"
>;

/** Les 20 premières cartes, lues en détail : projet, analyse, entreprises, architecte, brouillons, destinataire. */
async function buildCards(
  supabase: Client,
  top: { row: TriageClasseeRow; reasons: string[]; contacted: string | null }[],
  companies: CardCompany[],
  marks: Map<string, CompanyMark>,
  mail: Set<string>,
  today: string,
  entreprise: string | null,
) {
  const ids = top.map((t) => t.row.project_id);
  if (ids.length === 0) return [];
  const [{ data: projects }, { data: matches }, { data: drafts }] = await Promise.all([
    supabase
      .from("projects")
      .select(
        "id, kind, source, source_ref, raw, canton, commune, address, parcel, title, description, nature, published_on, inquiry_end, offer_deadline, lat, lon, architect, architect_contact, applicant, owner, architect_id, contracting_authority, project_analyses(summary)",
      )
      .in("id", ids),
    supabase.from("project_matches").select("project_id, company_id, score").in("project_id", ids).gte("score", 2),
    supabase.from("offer_drafts").select("project_id, company_id, status").in("project_id", ids).in("status", ["brouillon", "pret", "envoye"]),
  ]);
  const architectIds = [...new Set((projects ?? []).flatMap((p) => (p.architect_id ? [p.architect_id] : [])))];
  const { data: architects } = architectIds.length
    ? await supabase.from("architects").select("id, email, phone, address").in("id", architectIds)
    : { data: [] };

  const projectById = new Map((projects ?? []).map((p) => [p.id, p]));
  const companyById = new Map(companies.map((c) => [c.id, c]));
  const architectById = new Map((architects ?? []).map((a) => [a.id, a]));

  return top.flatMap(({ row, reasons, contacted }) => {
    const p = projectById.get(row.project_id);
    if (!p) return [];
    const kind = p.kind === "appel_offres" ? "appel_offres" : "enquete";
    const projectDrafts = (drafts ?? []).filter((d) => d.project_id === p.id);
    const cardCompanies: TriageCompany[] = (matches ?? [])
      .filter((m) => m.project_id === p.id && m.company_id)
      .flatMap((m) => {
        const c = companyById.get(m.company_id!);
        if (!c?.is_active) return [];
        const own = projectDrafts.filter((d) => d.company_id === c.id);
        return [
          {
            id: c.id,
            name: c.name,
            shortName: shortCompanyName(c.name),
            letters: marks.get(c.id)?.letters ?? "?",
            material: materialFor(c.cfc_codes),
            score: m.score ?? 0,
            sent: own.some((d) => d.status === "envoye"),
            draft: own.some((d) => d.status === "brouillon" || d.status === "pret"),
            canSend: mail.has(c.id),
            missing: manquesFiche(c),
          },
        ];
      })
      // L'entreprise choisie d'abord (Tri filtré), puis le signataire probable : meilleur score, puis ordre alphabétique (comme
      // keepProject). Toutes restent cochées : un message commun au nom de plusieurs est l'avantage du groupe.
      .sort((a, b) => Number(b.id === entreprise) - Number(a.id === entreprise) || b.score - a.score || a.name.localeCompare(b.name, "fr"));

    let channel: Channel | null = null;
    let reach: string;
    if (kind === "appel_offres") {
      reach = p.contracting_authority ? `Adjudicateur : ${p.contracting_authority}` : "Offre à préparer depuis la fiche du projet";
    } else {
      const architect = p.architect_id ? architectById.get(p.architect_id) : null;
      const r = resolveRecipient({
        source: p.source,
        architect: p.architect,
        architectContact: p.architect_contact,
        applicant: p.applicant,
        owner: p.owner,
        architectRecord: architect ? { email: architect.email, phone: architect.phone, address: architect.address } : null,
      });
      channel = r.channel;
      reach = recipientPhrase(r);
    }

    const windowEnd = row.window_end;
    return [
      {
        projectId: p.id,
        kind,
        source: p.source,
        canton: p.canton,
        commune: p.commune,
        heading: analysisSummary(p.project_analyses) ?? projectHeading(p),
        address: p.address,
        parcel: p.parcel,
        reference: cartoucheReference(p),
        publishedOn: p.published_on,
        windowEnd,
        offerDeadline: p.offer_deadline,
        lat: p.lat,
        lon: p.lon,
        bestScore: row.best_score ?? 0,
        reasons,
        contacted,
        dueToday: row.due_today === true,
        companies: cardCompanies,
        channel,
        reach,
        planPublished: p.source === "ne_sitn" && kind === "enquete" && windowEnd !== null && windowEnd >= today,
        // Le nom seul (sans l'adresse ni le reste de l'avis neuchâtelois) : il entre dans la phrase de l'avis.
        installateur: row.liasse_regle === "installateur" ? nomPublie(row.architect ?? p.architect) : null,
      } satisfies TriageCard,
    ];
  });
}

/**
 * Messages communs à faire partir (plateau « Prêts à partir », et « Messages communs » dans À valider). entreprise : seulement
 * ceux qui la comptent parmi leurs entreprises (règle « message commun »).
 */
export async function loadReadyContacts(supabase: Client, mail?: Set<string>, entreprise?: string | null): Promise<ReadyContact[]> {
  let query = supabase
    .from("project_contacts")
    .select(
      "id, project_id, status, channel, recipient_name, recipient_email, recipient_phone, recipient_address, content, error, lead_company_id, company_ids, projects(title, description, nature, source, source_ref, raw, official_url, project_analyses(summary))",
    )
    .in("status", [...OPEN_STATUSES]);
  if (entreprise) query = query.contains("company_ids", [entreprise]);
  const [{ data: contacts }, { data: companies }, withMail] = await Promise.all([
    query.order("created_at", { ascending: false }).limit(READY_SHOWN),
    supabase.from("companies").select("id, name, cfc_codes, signature, signatory_name, signatory_role, legal_name, phone, website"),
    mail ? Promise.resolve(mail) : companiesWithMail(),
  ]);
  const companyById = new Map((companies ?? []).map((c) => [c.id, c]));

  return (contacts ?? []).map((c) => {
    const content = readContactContent(c.content);
    const channel = c.channel === "email" || c.channel === "courrier" || c.channel === "telephone" ? c.channel : null;
    const via: SendVia = channel === "courrier" ? "courrier" : channel === "telephone" ? "telephone" : "messagerie";
    const lead = companyById.get(c.lead_company_id);
    const addressLines = (c.recipient_address ?? "").split("\n").filter(Boolean);

    let mailto: string | null = null;
    let copyText: string | null = null;
    // Refus de dernier recours : tout crochet resté dans ce qui partirait (texte, signature de la fiche) : pas de lien.
    const crochets = refusDesCrochets(sentTexts(via, content), channel === "email" && lead ? signatureBlock(lead) : null);
    if (channel === "email" && lead && !crochets) {
      const email = contactEmail(content, lead);
      const link = contactMailto(c.recipient_email, email.subject, email.text);
      mailto = link.href;
      if (!link.full) copyText = email.text;
    }

    const p = c.projects;
    const fao = p?.source === "vd_camac" ? vaudFaoNumber(p.raw) : null;
    const ref = p ? officialReference(p) : null;
    const reference = fao
      ? { label: "n° FAO", value: fao }
      : ref
        ? { label: ref.label === "N° de dossier" ? "n° de dossier" : ref.label.replace(/^N°/, "n°"), value: ref.value }
        : null;

    return {
      id: c.id,
      projectId: c.project_id,
      status: c.status as ReadyContact["status"],
      heading: projectHeading(p, "Chantier"),
      companies: c.company_ids.flatMap((id) => {
        const company = companyById.get(id);
        return company ? [{ id, name: company.name, shortName: shortCompanyName(company.name), material: materialFor(company.cfc_codes) }] : [];
      }),
      channel,
      recipientName: c.recipient_name,
      recipientEmail: c.recipient_email,
      recipientPhone: c.recipient_phone,
      recipient: recipientPhrase({
        channel,
        name: c.recipient_name,
        email: c.recipient_email,
        phone: c.recipient_phone,
        addressLines,
        missing: "aucun destinataire n'est connu.",
      }),
      // Envoi direct des anciens messages communs fermé (lot 4) : jamais de bouton « Envoyer l'e-mail » sans issue.
      canSend: MESSAGE_COMMUN_DEPUIS_L_APPLICATION && withMail.has(c.lead_company_id),
      mailto,
      copyText,
      callScript: content.call_script,
      // Les « [à compléter] », et tout autre crochet resté (« [Nom du signataire] ») : à compléter avant l'envoi.
      placeholders: Math.max(placeholderCount(...sentTexts(via, content)), crochetsRestants(...sentTexts(via, content)).length, crochets ? 1 : 0),
      error: c.error,
      reference,
      officialUrl: p?.official_url ?? null,
    };
  });
}

/** Appels d'offres gardés au tri dont l'offre n'est pas encore partie (délai pas encore passé) ; entreprise : gardés pour elle. */
async function loadKeptTenders(supabase: Client, entreprise: string | null): Promise<KeptTender[]> {
  let query = supabase
    .from("project_triage")
    .select("project_id, decided_at, projects!inner(kind, title, description, nature, commune, offer_deadline, project_analyses(summary))")
    .eq("decision", "garder")
    .eq("projects.kind", "appel_offres");
  if (entreprise) query = query.contains("company_ids", [entreprise]);
  const { data } = await query.order("decided_at", { ascending: false }).limit(TENDERS_SHOWN);
  const rows = (data ?? []).filter((t) => !t.projects.offer_deadline || Date.parse(t.projects.offer_deadline) > Date.now());
  if (rows.length === 0) return [];
  const { data: sent } = await supabase
    .from("offer_drafts")
    .select("project_id")
    .eq("status", "envoye")
    .in("project_id", rows.map((t) => t.project_id));
  const done = new Set((sent ?? []).map((d) => d.project_id));
  return rows
    .filter((t) => !done.has(t.project_id))
    .map((t) => ({ projectId: t.project_id, heading: projectHeading(t.projects, "Appel d'offres"), commune: t.projects.commune, deadline: t.projects.offer_deadline }))
    .sort((a, b) => (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999"));
}

/**
 * Décisions prises aujourd'hui (depuis minuit à Zurich), une par geste, hors mise de côté en bloc (gestes-du-jour.ts, comme la
 * pastille et l'accueil). Le motif du dernier écartement sert à « Comme la précédente ». entreprise : les gestes qui ont décidé
 * pour elle.
 */
async function loadDecisionsToday(
  supabase: Client,
  today: string,
  entreprise: string | null,
): Promise<{ decisions: TriageDecisions; dernierMotif: DernierMotif | null }> {
  // Une lecture manquée lève (la page le dit) : jamais un « 0 » à la place.
  const { gestes } = await lireGestesDuJour(supabase, today, entreprise);
  const segments = gestes.slice(0, PAGE).map((g) => g.decision as TriDecision);
  const count = (decision: TriDecision) => segments.filter((d) => d === decision).length;
  const last = gestes.findLast((g) => g.decision === "ecarter")?.reason;
  return {
    decisions: { segments, garder: count("garder"), ecarter: count("ecarter"), plus_tard: count("plus_tard") },
    dernierMotif: MOTIFS.find((m) => m === last) ?? null,
  };
}

/**
 * Tout l'écran /tri. reserve : toute la file (« Continuer avec la réserve »), pas seulement les chantiers du jour.
 * cartes (?carte=) : ces chantiers en tête, dans l'ordre, même s'ils sont dans une liasse ; un identifiant hors de la file
 * lue (inconnu, décidé entre-temps, pas du jour, pas de l'entreprise) est ignoré. Le lot reste de 20 cartes.
 * entreprise : la file, les liasses, le Mètre, le plateau et les appels d'offres gardés de cette entreprise ; l'ordre du lot
 * et « Pourquoi en tête » suivent son score à elle, et elle passe en premier dans « Garder pour ».
 */
export async function loadTriage(
  supabase: Client,
  { reserve, cartes = [], entreprise = null }: { reserve: boolean; cartes?: readonly string[]; entreprise?: string | null },
): Promise<TriageData> {
  const now = new Date();
  const today = todayZurich(now);
  const mail = await companiesWithMail();
  const head = new Set(cartes);
  const [{ rows, tres }, { decisions: decisionsToday, dernierMotif }, ready, tenders, health, { data: companies }] = await Promise.all([
    // Tri filtré : le score 3 de l'entreprise se lit sur les chantiers qui peuvent devenir des cartes, une fois la file
    // connue ; seule lecture en série de plus (les autres lectures de ce Promise.all sont plus courtes que la file).
    readCandidates(supabase, !reserve, entreprise).then(async (rows) => {
      if (!entreprise) return { rows, tres: null };
      const cartesPossibles = rows.filter((row) => head.has(row.project_id) || !A_VISER.has(row.liasse_regle ?? "")).map((row) => row.project_id);
      return { rows, tres: await chantiersAuScore(supabase, entreprise, cartesPossibles, 3) };
    }),
    loadDecisionsToday(supabase, today, entreprise),
    loadReadyContacts(supabase, mail, entreprise),
    loadKeptTenders(supabase, entreprise),
    collectionHealth(supabase, now.getTime()),
    supabase.from("companies").select("id, name, mark_letters, cfc_codes, is_active, signatory_name, phone, email, base_locality").order("name"),
  ]);
  // Lettres avec voisines : une entreprise inactive compte comme voisine (« FSC » et « FSP »), comme partout ailleurs.
  const marks = companyMarksFrom(companies ?? []);

  const byId = new Map(rows.map((row) => [row.project_id, row]));
  // Les chantiers d'une liasse à viser sortent de la pile (ils se décident d'un visa), sauf ceux mis en tête par ?carte=.
  const pile = rows.filter((row) => !head.has(row.project_id) && !A_VISER.has(row.liasse_regle ?? ""));
  // Tri filtré : le score de l'entreprise (2 ou 3, la ligne est dans sa file) remplace le meilleur score de toutes, pour le
  // rang, « Très pertinent » et la carte ; le bonus « n de vos entreprises » reste.
  const scored = (row: TriageClasseeRow) => (tres ? { ...row, best_score: tres.has(row.project_id) ? 3 : 2 } : row);
  const rank = (candidate: TriageClasseeRow) => {
    const row = scored(candidate);
    return { row, ...triagePriority(triageSignals(row), now) };
  };
  const ranked = pile.map(rank).sort((a, b) =>
    compareTriage(
      { projectId: a.row.project_id, points: a.points, windowEnd: a.row.window_end, createdAt: a.row.created_at },
      { projectId: b.row.project_id, points: b.points, windowEnd: b.row.window_end, createdAt: b.row.created_at },
    ),
  );
  const first = cartes.flatMap((id) => {
    const row = byId.get(id);
    return row ? [rank(row)] : [];
  });
  const cards = await buildCards(supabase, [...first, ...ranked].slice(0, TRI_BATCH), companies ?? [], marks, mail, today, entreprise);

  const due = rows.filter((row) => row.due_today === true);
  const enLiasse = due.filter((row) => A_VISER.has(row.liasse_regle ?? ""));
  return {
    today,
    reserve,
    cards,
    liasses: rows.filter((row) => row.liasse_regle !== null),
    sceaux: [...marks.values()],
    file: { due: due.length, enLiasse: enLiasse.length, liasses: new Set(enLiasse.map((row) => row.liasse_regle)).size },
    decisionsToday,
    dernierMotif,
    ready,
    tenders,
    collection: { stale: health.stale, lastSuccessAt: health.lastSuccessAt },
  };
}
