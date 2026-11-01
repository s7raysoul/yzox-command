import type { SupabaseClient } from "@supabase/supabase-js";
import { zurichToUtc } from "@/agenda/time";
import { collectionHealth } from "@/collectors/health";
import { materialFor, type Material } from "@/components/ui/matiere";
import { contactEmail, contactMailto, placeholderCount, readContactContent, sentTexts } from "@/contacts/content";
import { resolveRecipient } from "@/contacts/resolve";
import type { SendVia } from "@/contacts/next-action";
import type { Database, Tables } from "@/lib/database.types";
import { analysisSummary, projectHeading, todayZurich } from "@/lib/format";
import { officialReference, vaudFaoNumber } from "@/lib/references";
import { companiesWithMail } from "@/mail/send";
import { TRI_BATCH } from "@/triage/config";
import { compareTriage, triagePriority, triageSignals } from "@/triage/priority";
import { recipientPhrase, shortCompanyName, type Channel } from "./labels";

// Données de l'écran /tri : la file classée (les 20 premières cartes seulement sont lues en détail), les compteurs du jour,
// le plateau « Prêts à partir » et les appels d'offres gardés. loadReadyContacts sert aussi à « À valider ».

type Client = SupabaseClient<Database>;

const PAGE = 1000;
// Messages communs encore à faire partir (ou à reprendre après un échec).
const OPEN_STATUSES = ["preparation", "pret", "a_imprimer", "erreur"] as const;
const READY_SHOWN = 100;
const TENDERS_SHOWN = 30;

export type TriageCompany = {
  id: string;
  name: string;
  shortName: string;
  material: Material;
  score: number;
  /** Un envoi existe déjà pour ce projet : la puce est décochée et inactive. */
  sent: boolean;
  /** Brouillon individuel non envoyé (« Brouillon déjà prêt pour … »). */
  draft: boolean;
  /** L'envoi d'e-mails est configuré pour cette entreprise. */
  canSend: boolean;
  /** Ce qui manque au profil pour signer (« le signataire », « le téléphone », « l'e-mail »). */
  missing: string[];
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

export type TriageData = {
  today: string;
  reserve: boolean;
  cards: TriageCard[];
  /** Chantiers du jour (due_today) et de la réserve, dans toute la file. */
  dueCount: number;
  reserveCount: number;
  decisionsToday: { garder: number; ecarter: number; plus_tard: number };
  ready: ReadyContact[];
  tenders: KeptTender[];
  collection: { stale: boolean; lastSuccessAt: string | null };
};

type CandidateRow = Database["public"]["Views"]["triage_candidates"]["Row"];

/** File complète (ou celle du jour), par pages de 1000. */
async function readCandidates(supabase: Client, dueOnly: boolean) {
  const rows: CandidateRow[] = [];
  for (let from = 0; ; from += PAGE) {
    let query = supabase.from("triage_candidates").select("*").order("project_id").range(from, from + PAGE - 1);
    if (dueOnly) query = query.eq("due_today", true);
    const { data, error } = await query;
    if (error) throw new Error(`Lecture de la file impossible : ${error.message}`);
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return rows;
  }
}

/** Ce qui manque au profil d'une entreprise pour signer un message sans « [à compléter] ». */
function missingProfile(c: Pick<Tables<"companies">, "signatory_name" | "phone" | "email">) {
  return [!c.signatory_name?.trim() && "le signataire", !c.phone?.trim() && "le téléphone", !c.email?.trim() && "l'e-mail"].filter(
    (m): m is string => Boolean(m),
  );
}

function cartoucheReference(p: Pick<Tables<"projects">, "source" | "source_ref" | "raw">) {
  const ref = officialReference(p);
  if (!ref) return null;
  // « N° FRIAC » devient « FRIAC » dans le cartouche ; « N° de dossier » (Genève) laisse le numéro seul.
  return ref.label === "N° de dossier" ? ref.value : `${ref.label.replace(/^N°\s*/, "")} ${ref.value}`;
}

/** Les 20 premières cartes, lues en détail : projet, analyse, entreprises, architecte, brouillons, destinataire. */
async function buildCards(supabase: Client, top: { row: CandidateRow; reasons: string[]; contacted: string | null }[], mail: Set<string>, today: string) {
  const ids = top.map((t) => t.row.project_id);
  if (ids.length === 0) return [];
  const [{ data: projects }, { data: matches }, { data: companies }, { data: drafts }] = await Promise.all([
    supabase
      .from("projects")
      .select(
        "id, kind, source, source_ref, raw, canton, commune, address, parcel, title, description, nature, published_on, inquiry_end, offer_deadline, lat, lon, architect, architect_contact, applicant, owner, architect_id, contracting_authority, project_analyses(summary)",
      )
      .in("id", ids),
    supabase.from("project_matches").select("project_id, company_id, score").in("project_id", ids).gte("score", 2),
    supabase.from("companies").select("id, name, cfc_codes, is_active, signatory_name, phone, email"),
    supabase.from("offer_drafts").select("project_id, company_id, status").in("project_id", ids).in("status", ["brouillon", "pret", "envoye"]),
  ]);
  const architectIds = [...new Set((projects ?? []).flatMap((p) => (p.architect_id ? [p.architect_id] : [])))];
  const { data: architects } = architectIds.length
    ? await supabase.from("architects").select("id, email, phone, address").in("id", architectIds)
    : { data: [] };

  const projectById = new Map((projects ?? []).map((p) => [p.id, p]));
  const companyById = new Map((companies ?? []).map((c) => [c.id, c]));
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
            material: materialFor(c.cfc_codes),
            score: m.score ?? 0,
            sent: own.some((d) => d.status === "envoye"),
            draft: own.some((d) => d.status === "brouillon" || d.status === "pret"),
            canSend: mail.has(c.id),
            missing: missingProfile(c),
          },
        ];
      })
      // Le signataire probable d'abord : meilleur score, puis ordre alphabétique (comme keepProject).
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "fr"));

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
      } satisfies TriageCard,
    ];
  });
}

/** Messages communs à faire partir (plateau « Prêts à partir », et « Messages communs » dans À valider). */
export async function loadReadyContacts(supabase: Client, mail?: Set<string>): Promise<ReadyContact[]> {
  const [{ data: contacts }, { data: companies }, withMail] = await Promise.all([
    supabase
      .from("project_contacts")
      .select(
        "id, project_id, status, channel, recipient_name, recipient_email, recipient_phone, recipient_address, content, error, lead_company_id, company_ids, projects(title, description, nature, source, source_ref, raw, official_url, project_analyses(summary))",
      )
      .in("status", [...OPEN_STATUSES])
      .order("created_at", { ascending: false })
      .limit(READY_SHOWN),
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
    if (channel === "email" && lead) {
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
      canSend: withMail.has(c.lead_company_id),
      mailto,
      copyText,
      callScript: content.call_script,
      placeholders: placeholderCount(...sentTexts(via, content)),
      error: c.error,
      reference,
      officialUrl: p?.official_url ?? null,
    };
  });
}

/** Appels d'offres gardés au tri dont l'offre n'est pas encore partie (délai pas encore passé). */
async function loadKeptTenders(supabase: Client): Promise<KeptTender[]> {
  const { data } = await supabase
    .from("project_triage")
    .select("project_id, decided_at, projects!inner(kind, title, description, nature, commune, offer_deadline, project_analyses(summary))")
    .eq("decision", "garder")
    .eq("projects.kind", "appel_offres")
    .order("decided_at", { ascending: false })
    .limit(TENDERS_SHOWN);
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

/** Décisions prises aujourd'hui (depuis minuit à Zurich), par toute l'équipe. */
async function loadDecisionsToday(supabase: Client, today: string) {
  const since = zurichToUtc(today, "00:00");
  const [garder, ecarter, plusTard] = await Promise.all(
    ["garder", "ecarter", "plus_tard"].map(async (decision) => {
      const { count } = await supabase
        .from("project_triage")
        .select("project_id", { count: "exact", head: true })
        .eq("decision", decision)
        .gte("decided_at", since);
      return count ?? 0;
    }),
  );
  return { garder, ecarter, plus_tard: plusTard };
}

/** Tout l'écran /tri. reserve : toute la file (« Continuer avec la réserve »), pas seulement les chantiers du jour. */
export async function loadTriage(supabase: Client, { reserve }: { reserve: boolean }): Promise<TriageData> {
  const now = new Date();
  const today = todayZurich(now);
  const mail = await companiesWithMail();
  const [rows, reserveHead, decisionsToday, ready, tenders, health] = await Promise.all([
    readCandidates(supabase, !reserve),
    reserve
      ? Promise.resolve(null)
      : supabase.from("triage_candidates").select("project_id", { count: "exact", head: true }).eq("due_today", false),
    loadDecisionsToday(supabase, today),
    loadReadyContacts(supabase, mail),
    loadKeptTenders(supabase),
    collectionHealth(supabase, now.getTime()),
  ]);

  const ranked = rows
    .map((row) => ({ row, ...triagePriority(triageSignals(row), now) }))
    .sort((a, b) =>
      compareTriage(
        { projectId: a.row.project_id, points: a.points, windowEnd: a.row.window_end, createdAt: a.row.created_at },
        { projectId: b.row.project_id, points: b.points, windowEnd: b.row.window_end, createdAt: b.row.created_at },
      ),
    );
  const cards = await buildCards(supabase, ranked.slice(0, TRI_BATCH), mail, today);

  const dueCount = reserve ? rows.filter((r) => r.due_today === true).length : rows.length;
  const reserveCount = reserve ? rows.length - dueCount : (reserveHead?.count ?? 0);
  return {
    today,
    reserve,
    cards,
    dueCount,
    reserveCount,
    decisionsToday,
    ready,
    tenders,
    collection: { stale: health.stale, lastSuccessAt: health.lastSuccessAt },
  };
}
