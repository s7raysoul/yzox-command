import { FILTRE_PARTI_OU_DEPOSE } from "@/offers/envoi-gagne";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/documents/status";
import { docTypeShort } from "@/documents/types";
import type { Database } from "@/lib/database.types";
import { projectHeading } from "@/lib/format";
import { isIsoDay } from "@/lib/validation";
import { decisionPour, parChantier, type LigneTri } from "@/triage/decisions-lues";
import { lotOwnership, procurementLots } from "./lots";
import { parseTime, zurichDate, zurichToUtc } from "./time";
import { lienDuDevis } from "@/quotes/lien-du-devis";

// Échéances de l'agenda : délais d'offre, dates clés des dossiers, fins d'enquête, actions du suivi, documents à renouveler,
// débuts des travaux des affaires gagnées. Chaque échéance porte ses entreprises (sceaux) et, pour un délai d'offre, ses
// lots CFC officiels ; celles que les sceaux ne disent pas (date clé, message commun) sont dans un champ réservé au filtre
// du choix d'entreprise (pourEntreprises).

type Client = SupabaseClient<Database>;

export type AgendaEventType = "delai_offre" | "date_cle" | "fin_enquete" | "action" | "document" | "chantier";

export type AgendaEvent = {
  /** Identifiant stable d'un passage à l'autre (calendriers abonnés). */
  uid: string;
  type: AgendaEventType;
  /** Jour suisse, AAAA-MM-JJ. */
  date: string;
  /** Instant UTC (ISO) quand l'heure est connue ; sinon événement sur la journée. */
  start?: string;
  title: string;
  detail?: string;
  mandatory: boolean;
  projectId?: string;
  href: string;
  /** Entreprises concernées (sceaux de la ligne), de la plus pertinente à la moins pertinente. */
  companyIds?: string[];
  /**
   * Réservé au filtre du choix d'entreprise (filtrerEvenements), jamais affiché : entreprises actives à score 2 ou 3 du
   * chantier d'une date clé ([] si aucune) ; entreprises du message commun d'une action ou d'un début des travaux d'envoi.
   * Absent : companyIds sert.
   */
  pourEntreprises?: string[];
  /** Échéance d'un devis sur plans (relance, début des travaux) : son numéro, pour le sigle « MS 2026-002 » de la page Agenda. */
  quoteNumber?: string;
  /** Appel d'offres dont le marché porte ses lots CFC officiels : votre métier (et l'entreprise), ou celui d'un autre. */
  lot?: { codes: { code: string; label: string }[]; own: boolean; ownCode: string | null; ownCompanyId: string | null };
};

export const EVENT_TYPES: Record<AgendaEventType, { label: string }> = {
  delai_offre: { label: "Délai d'offre" },
  date_cle: { label: "Date clé" },
  fin_enquete: { label: "Fin d'enquête" },
  action: { label: "Suivi" },
  document: { label: "Document" },
  chantier: { label: "Début des travaux" },
};

const CHUNK = 100;
const UID_DOMAIN = "yzox-command";

type KeyDate = { label?: unknown; date?: unknown; time?: unknown; mandatory?: unknown; note?: unknown };

function clip(text: string, max: number) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/** Titre du projet, le même que dans le reste de l'application (titre, sinon résumé de l'IA, sinon texte de l'avis). */
function projectTitle(p: Parameters<typeof projectHeading>[0], fallback: string) {
  return clip(projectHeading(p, fallback), 140);
}

function place(commune: string | null, canton: string | null) {
  return [commune?.trim(), canton].filter(Boolean).join(", ");
}

function chunks<T>(items: T[], size: number) {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function fail(what: string, error: { message: string } | null) {
  if (error) throw new Error(`Lecture ${what} impossible : ${error.message}`);
}

/** Entreprises lues par l'agenda : noms et métiers des actives (sceaux, lots CFC). */
export type AgendaCompany = { id: string; name: string; cfc_codes: string[]; is_active: boolean };

async function readActiveCompanies(client: Client): Promise<AgendaCompany[]> {
  const { data, error } = await client.from("companies").select("id, name, cfc_codes, is_active").eq("is_active", true);
  fail("des entreprises", error);
  return data ?? [];
}

/**
 * Échéances entre deux jours suisses inclus (AAAA-MM-JJ), triées par jour, puis heure (heures précises d'abord), puis titre.
 * Le client de l'utilisateur (page Agenda) ou le client admin (flux .ics) : chaque requête est bornée par la période.
 * companies : entreprises déjà lues par l'appelant (l'accueil passe celles du plan du jour, actives ou non), au lieu de les
 * relire.
 */
export async function buildAgendaEvents(
  client: Client,
  { from, to }: { from: string; to: string },
  { companies: knownCompanies }: { companies?: Promise<readonly AgendaCompany[]> } = {},
): Promise<AgendaEvent[]> {
  const fromUtc = zurichToUtc(from, "00:00");
  const endUtc = zurichToUtc(addDays(to, 1), "00:00");

  const [companies, tenders, dossiers, inquiries, keptInquiries, actions, quoteActions, documents, quoteStarts, draftStarts] = await Promise.all([
    knownCompanies ?? readActiveCompanies(client),
    client
      .from("projects")
      .select("id, title, description, nature, commune, canton, offer_deadline, bkp:raw->detail->procurement->bkpCodes, project_analyses(summary)")
      .eq("kind", "appel_offres")
      .gte("offer_deadline", fromUtc)
      .lt("offer_deadline", endUtc)
      .order("offer_deadline")
      .limit(1000),
    // Dossiers lus par l'IA pour les appels d'offres encore ouverts (ou sans délai connu).
    client
      .from("tender_dossiers")
      .select("project_id, key_dates:extraction->key_dates, projects!inner(title, description, nature, offer_deadline, project_analyses(summary))")
      .eq("status", "done")
      .or(`offer_deadline.is.null,offer_deadline.gte."${fromUtc}"`, { referencedTable: "projects" })
      .limit(500),
    // Enquêtes pour lesquelles un brouillon existe (prise de contact préparée ou envoyée).
    client
      .from("offer_drafts")
      .select("project_id, company_id, companies(name), projects!inner(title, description, nature, commune, canton, kind, inquiry_end, project_analyses(summary))")
      .neq("status", "ignore")
      .eq("projects.kind", "enquete")
      .gte("projects.inquiry_end", from)
      .lte("projects.inquiry_end", to)
      .limit(1000),
    // Enquêtes gardées au tri, même sans brouillon (message commun en préparation ou à envoyer).
    client
      .from("project_triage")
      .select("project_id, company_ids, projects!inner(title, description, nature, commune, canton, kind, inquiry_end, project_analyses(summary))")
      .eq("decision", "garder")
      .eq("projects.kind", "enquete")
      .gte("projects.inquiry_end", from)
      .lte("projects.inquiry_end", to)
      .limit(1000),
    client
      .from("offer_drafts")
      .select(
        "id, project_id, company_id, next_action_on, outcome_note, projects(title, description, nature, project_analyses(summary)), companies(name), project_contacts(company_ids)",
      )
      .eq("status", "envoye")
      // Message commun : la prochaine action est sur la ligne de l'entreprise signataire.
      .eq("group_member", false)
      .or("outcome.is.null,outcome.not.in.(gagne,perdu)")
      .gte("next_action_on", from)
      .lte("next_action_on", to)
      .order("next_action_on")
      .limit(500),
    // Même suivi pour les devis sur plans envoyés au client.
    client
      .from("quotes")
      .select("id, company_id, number, title, client_name, next_action_on, outcome_note, companies(name)")
      .not("sent_at", "is", null)
      .or("outcome.is.null,outcome.not.in.(gagne,perdu)")
      .gte("next_action_on", from)
      .lte("next_action_on", to)
      .order("next_action_on")
      .limit(500),
    client
      .from("company_documents")
      .select("id, company_id, doc_type, label, expires_on, companies(name)")
      .gte("expires_on", from)
      .lte("expires_on", to)
      .order("expires_on")
      .limit(500),
    // Débuts des travaux fixés sur « Chantier signé » : devis sur plans et envois d'offre gagnés. Une affaire qui n'est plus
    // gagnée garde sa date, mais sort de l'agenda tant qu'elle ne repasse pas à « Gagné ».
    client
      .from("quotes")
      .select("id, company_id, number, title, accepted_title, client_name, works_start_on, companies(name)")
      .eq("outcome", "gagne")
      .gte("works_start_on", from)
      .lte("works_start_on", to)
      .order("works_start_on")
      .limit(500),
    client
      .from("offer_drafts")
      .select("id, kind, project_id, company_id, works_start_on, projects(title, description, nature, project_analyses(summary)), companies(name), project_contacts(company_ids)")
      // Parti ou déposé (une offre remise sur simap) : la règle « envoi gagné » de l'écriture (porteLeDebutDesTravaux).
      .or(FILTRE_PARTI_OU_DEPOSE)
      .eq("group_member", false)
      .eq("outcome", "gagne")
      .gte("works_start_on", from)
      .lte("works_start_on", to)
      .order("works_start_on")
      .limit(500),
  ]);
  fail("des appels d'offres", tenders.error);
  fail("des dossiers", dossiers.error);
  fail("des enquêtes", inquiries.error);
  fail("des enquêtes gardées", keptInquiries.error);
  fail("du suivi", actions.error);
  fail("du suivi des devis", quoteActions.error);
  fail("des documents", documents.error);
  fail("des débuts de travaux", quoteStarts.error ?? draftStarts.error);
  // Un gain par chantier et par entreprise : quand l'entreprise a un devis gagné daté sur le chantier, c'est lui qui porte le
  // début des travaux ; la date de la lettre ou de l'offre sort des Délais. Tant que le devis gagné n'a pas de date, celle de
  // la lettre reste (elle n'est jamais perdue).
  const draftProjects = [...new Set((draftStarts.data ?? []).map((d) => d.project_id))];
  const datesDuDevis = draftProjects.length
    ? await client
        .from("quotes")
        .select("project_id, company_id")
        .eq("outcome", "gagne")
        .not("works_start_on", "is", null)
        .in("project_id", draftProjects)
        .limit(1000)
    : null;
  fail("des débuts de travaux", datesDuDevis?.error ?? null);
  const surLeDevis = new Set((datesDuDevis?.data ?? []).map((q) => `${q.project_id}|${q.company_id}`));

  const events: AgendaEvent[] = [];
  // Entreprises actives seulement, comme la lecture de l'agenda (celles de l'accueil comprennent les inactives).
  const active = companies.filter((c) => c.is_active);
  const companyNames = new Map(active.map((c) => [c.id, c.name]));
  const companyCfc = new Map(active.map((c) => [c.id, c.cfc_codes]));

  // Correspondances (score 2 ou 3) des appels d'offres et des projets des dossiers, appels d'offres écartés au tri et
  // attestations plus récentes : une seule vague de lectures, par paquets de 100 lancés ensemble (aucune ne dépend d'une autre).
  const tenderRows = tenders.data ?? [];
  const docRows = documents.data ?? [];
  const tenderIds = [...new Set([...tenderRows.map((t) => t.id), ...(dossiers.data ?? []).map((d) => d.project_id)])];
  const idChunks = chunks(tenderIds, CHUNK);
  const [matchReads, discardReads, newerDocs] = await Promise.all([
    Promise.all(idChunks.map((ids) => client.from("project_matches").select("project_id, company_id, score").in("project_id", ids).gte("score", 2))),
    // Décisions du Tri, entreprise par entreprise (une ligne par entreprise, ou pour tout le chantier).
    Promise.all(idChunks.map((ids) => client.from("project_company_triage").select("project_id, company_id, decision, cochees").in("project_id", ids))),
    docRows.length > 0
      ? client
          .from("company_documents")
          .select("company_id, doc_type, expires_on")
          .in("company_id", [...new Set(docRows.map((d) => d.company_id))])
          .gt("expires_on", docRows[0].expires_on!)
          .limit(1000)
      : null,
  ]);
  const matched = new Map<string, Map<string, number>>();
  for (const { data, error } of matchReads) {
    fail("des correspondances", error);
    for (const m of data ?? []) {
      if (!m.project_id || !m.company_id) continue;
      const scores = matched.get(m.project_id) ?? new Map<string, number>();
      scores.set(m.company_id, m.score ?? 0);
      matched.set(m.project_id, scores);
    }
  }
  // Appels d'offres écartés au tri, entreprise par entreprise : une entreprise qui l'a écarté (sa décision, sinon celle de
  // tout le chantier) ne voit ni son délai, ni les dates clés de son dossier ; écarté pour toutes : rien n'est montré.
  const triParChantier = new Map<string, LigneTri[]>();
  for (const { data, error } of discardReads) {
    fail("du tri", error);
    for (const [projectId, lignes] of parChantier((data ?? []) as LigneTri[])) triParChantier.set(projectId, [...(triParChantier.get(projectId) ?? []), ...lignes]);
  }
  const ecarteePour = (projectId: string, companyId: string) => decisionPour(triParChantier.get(projectId) ?? [], companyId)?.decision === "ecarter";
  /** Entreprises actives à score 2 ou 3 d'un chantier qui ne l'ont pas écarté, la plus pertinente d'abord (puis par nom). */
  const concernees = (projectId: string) => {
    const scores = matched.get(projectId);
    if (!scores) return [];
    return [...scores.keys()]
      .filter((id) => companyNames.has(id) && !ecarteePour(projectId, id))
      .sort((a, b) => scores.get(b)! - scores.get(a)! || companyNames.get(a)!.localeCompare(companyNames.get(b)!, "fr"));
  };
  /** Écarté pour toutes ses entreprises actives concernées ; sans entreprise concernée, écarté par toutes ses décisions. */
  const discarded = {
    has: (projectId: string) => {
      const actives = [...(matched.get(projectId)?.keys() ?? [])].filter((id) => companyNames.has(id));
      if (actives.length > 0) return actives.every((id) => ecarteePour(projectId, id));
      const lignes = triParChantier.get(projectId) ?? [];
      return lignes.length > 0 && lignes.every((l) => l.decision === "ecarter");
    },
  };

  // (a) Délais d'offre des appels d'offres pertinents (score 2 ou 3) pour une entreprise active, sauf ceux écartés au tri.
  const deadlineDays = new Map<string, string>();
  for (const t of tenderRows) {
    if (!matched.has(t.id) || !t.offer_deadline || discarded.has(t.id)) continue;
    const companyIds = concernees(t.id);
    const names = companyIds.map((id) => companyNames.get(id)!).sort((a, b) => a.localeCompare(b, "fr"));
    const codes = procurementLots(t.bkp);
    const lot = codes.length
      ? { codes, ...lotOwnership(codes, companyIds.map((id) => ({ id, cfc: companyCfc.get(id) ?? [] }))) }
      : undefined;
    deadlineDays.set(t.id, zurichDate(t.offer_deadline));
    events.push({
      uid: `offre-${t.id}@${UID_DOMAIN}`,
      type: "delai_offre",
      date: zurichDate(t.offer_deadline),
      start: new Date(t.offer_deadline).toISOString(),
      title: `Délai d'offre — ${projectTitle(t, "Appel d'offres")}`,
      detail: [names.join(", "), place(t.commune, t.canton)].filter(Boolean).join(" · ") || undefined,
      mandatory: false,
      projectId: t.id,
      href: `/chantiers/${t.id}`,
      companyIds,
      lot,
    });
  }

  // (b) Dates clés des fiches de dossier (visite, questions, ouverture des offres…).
  for (const d of dossiers.data ?? []) {
    if (discarded.has(d.project_id)) continue;
    const keyDates = Array.isArray(d.key_dates) ? (d.key_dates as unknown as KeyDate[]) : [];
    keyDates.forEach((k, index) => {
      const date = typeof k?.date === "string" ? k.date.trim() : "";
      if (!isIsoDay(date) || date < from || date > to) return;
      const label = typeof k.label === "string" && k.label.trim() ? clip(k.label, 80) : "Date clé";
      // Le délai de remise figure déjà en (a) : on ne le répète pas.
      if (deadlineDays.get(d.project_id) === date && /remise|d[ée]p[ôo]t|offres?\b|soumission/i.test(label)) return;
      const time = parseTime(typeof k.time === "string" ? k.time : null);
      const note = typeof k.note === "string" ? clip(k.note, 300) : "";
      events.push({
        uid: `cle-${d.project_id}-${index}-${date}@${UID_DOMAIN}`,
        type: "date_cle",
        date,
        start: time ? zurichToUtc(date, time) : undefined,
        title: `${label} — ${projectTitle(d.projects, "Appel d'offres")}`,
        detail: note || undefined,
        mandatory: k.mandatory === true,
        projectId: d.project_id,
        // La fiche du dossier et le chiffrage ne sont encore que sur la fiche complète (ancien écran), pas sur la page du chantier.
        href: `/projets/${d.project_id}?fiche=complete#dossier`,
        // Ni sceau ni nom sur la ligne (inchangée) : les entreprises du chantier ne servent qu'au filtre.
        pourEntreprises: concernees(d.project_id),
      });
    });
  }

  // (c) Fins d'enquête publique, une par projet (plusieurs entreprises peuvent avoir un brouillon), projets gardés au tri compris.
  type InquiryRow = NonNullable<typeof inquiries.data>[number];
  const inquiryByProject = new Map<string, { project: InquiryRow["projects"]; names: Set<string>; ids: Set<string> }>();
  for (const row of inquiries.data ?? []) {
    const entry = inquiryByProject.get(row.project_id) ?? { project: row.projects, names: new Set<string>(), ids: new Set<string>() };
    if (row.companies?.name) entry.names.add(row.companies.name);
    entry.ids.add(row.company_id);
    inquiryByProject.set(row.project_id, entry);
  }
  for (const row of keptInquiries.data ?? []) {
    const entry = inquiryByProject.get(row.project_id) ?? { project: row.projects, names: new Set<string>(), ids: new Set<string>() };
    for (const id of row.company_ids) {
      const name = companyNames.get(id);
      if (name) {
        entry.names.add(name);
        entry.ids.add(id);
      }
    }
    inquiryByProject.set(row.project_id, entry);
  }
  for (const [projectId, { project, names, ids }] of inquiryByProject) {
    if (!project?.inquiry_end) continue;
    events.push({
      uid: `enquete-${projectId}@${UID_DOMAIN}`,
      type: "fin_enquete",
      date: project.inquiry_end,
      title: `Fin d'enquête — ${projectTitle(project, "Mise à l'enquête")}`,
      detail:
        [[...names].sort((a, b) => a.localeCompare(b, "fr")).join(", "), place(project.commune, project.canton)]
          .filter(Boolean)
          .join(" · ") || undefined,
      mandatory: false,
      projectId,
      href: `/chantiers/${projectId}`,
      companyIds: [...ids],
    });
  }

  // (d) Prochaines actions notées dans le suivi commercial (affaires encore ouvertes).
  for (const a of actions.data ?? []) {
    if (!a.next_action_on) continue;
    events.push({
      uid: `action-${a.id}@${UID_DOMAIN}`,
      type: "action",
      date: a.next_action_on,
      title: `Action : ${a.companies?.name ?? "Entreprise"} — ${projectTitle(a.projects, "Projet")}`,
      detail: a.outcome_note ? clip(a.outcome_note, 300) : undefined,
      mandatory: false,
      projectId: a.project_id,
      href: `/projets/${a.project_id}/offre/${a.company_id}`,
      companyIds: [a.company_id],
      // Message commun : l'action vaut pour toutes ses entreprises (règle « envoi »), la ligne garde le sceau du signataire.
      ...(a.project_contacts && { pourEntreprises: a.project_contacts.company_ids }),
    });
  }

  for (const q of quoteActions.data ?? []) {
    if (!q.next_action_on) continue;
    const label = q.client_name ? `Devis sur plans pour ${clip(q.client_name, 80)}` : "Devis sur plans";
    events.push({
      uid: `devis-${q.id}@${UID_DOMAIN}`,
      type: "action",
      date: q.next_action_on,
      title: `Action : ${q.companies?.name ?? "Entreprise"} — ${clip(q.title, 140)}`,
      detail: q.outcome_note ? `${label} : ${clip(q.outcome_note, 300)}` : label,
      mandatory: false,
      href: lienDuDevis(q.id, "agenda"),
      companyIds: [q.company_id],
      quoteNumber: q.number,
    });
  }

  // (e) Attestations qui arrivent à échéance, sauf celles déjà remplacées par une plus récente du même type.
  const latest = new Map<string, string>();
  if (newerDocs) {
    fail("des documents", newerDocs.error);
    for (const d of newerDocs.data ?? []) {
      const key = `${d.company_id}|${d.doc_type}`;
      if (d.expires_on && d.expires_on > (latest.get(key) ?? "")) latest.set(key, d.expires_on);
    }
  }
  for (const d of docRows) {
    if (!d.expires_on) continue;
    if (d.doc_type !== "autre" && (latest.get(`${d.company_id}|${d.doc_type}`) ?? "") > d.expires_on) continue;
    const company = d.companies?.name ?? "Entreprise";
    events.push({
      uid: `doc-${d.id}@${UID_DOMAIN}`,
      type: "document",
      date: d.expires_on,
      title: `Échéance : ${clip(d.label ?? docTypeShort(d.doc_type), 80)} — ${company}`,
      detail: "Attestation à renouveler",
      mandatory: false,
      href: `/entreprises/${d.company_id}#documents`,
      companyIds: [d.company_id],
    });
  }

  // (f) Débuts des travaux : l'identifiant reste le même quand la date change (l'événement est déplacé, pas dupliqué).
  for (const q of quoteStarts.data ?? []) {
    if (!q.works_start_on) continue;
    events.push({
      uid: `chantier-devis-${q.id}@${UID_DOMAIN}`,
      type: "chantier",
      date: q.works_start_on,
      title: `Début des travaux — ${clip(q.client_name?.trim() || q.accepted_title || q.title, 140)}`,
      detail: q.companies?.name ?? undefined,
      mandatory: false,
      href: `/gagne/devis/${q.id}`,
      companyIds: [q.company_id],
      quoteNumber: q.number,
    });
  }
  for (const d of draftStarts.data ?? []) {
    if (!d.works_start_on || surLeDevis.has(`${d.project_id}|${d.company_id}`)) continue;
    events.push({
      uid: `chantier-envoi-${d.id}@${UID_DOMAIN}`,
      type: "chantier",
      date: d.works_start_on,
      title: `Début des travaux — ${projectTitle(d.projects, "Projet")}`,
      detail: d.companies?.name ?? undefined,
      mandatory: false,
      projectId: d.project_id,
      // Une offre : sa page dans la nouvelle interface (l'ancienne page refuse une offre déposée jamais partie).
      href: d.kind === "offre" ? `/chantiers/${d.project_id}/offre/${d.company_id}` : `/gagne/envoi/${d.id}`,
      companyIds: [d.company_id],
      // Envoi d'un message commun : gagné pour toutes ses entreprises, comme au Suivi (règle « envoi »).
      ...(d.project_contacts && { pourEntreprises: d.project_contacts.company_ids }),
    });
  }

  // Comparaison simple (pas localeCompare) pour les dates et heures ISO.
  const compare = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
  return events.sort(
    (a, b) =>
      compare(a.date, b.date) ||
      (a.start ? 0 : 1) - (b.start ? 0 : 1) ||
      compare(a.start ?? "", b.start ?? "") ||
      a.title.localeCompare(b.title, "fr"),
  );
}
