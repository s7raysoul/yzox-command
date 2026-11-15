import type { SupabaseClient } from "@supabase/supabase-js";
import { buildAgendaEvents } from "@/agenda/events";
import { zurichTime } from "@/agenda/time";
import { expiringDocuments } from "@/documents/expiring";
import { addDays, statusLabel } from "@/documents/status";
import { docTypeShort } from "@/documents/types";
import type { Database } from "@/lib/database.types";
import { escapeHtml } from "@/lib/escape-html";
import { formatDate, formatDateTime, todayZurich } from "@/lib/format";
import { NOM_APPLICATION } from "@/brand/nom";

// Récapitulatif du matin : contenu de l'e-mail interne (texte et HTML simple), construit avec le client admin.

type Admin = SupabaseClient<Database>;

const TOP_PROJECTS = 5;
const DEADLINE_DAYS = 7;
const MAX_DEADLINES = 15;
const MAX_DOCUMENTS = 10;
const MAX_ACTIONS = 10;
const CHUNK = 100;

export type DigestLine = { text: string; detail?: string; href?: string; urgent?: boolean };
export type DigestGroup = { title?: string; lines: DigestLine[]; more?: { text: string; href?: string } };
export type DigestSection = { title: string; groups: DigestGroup[] };

export type DigestCounts = {
  projects: number;
  drafts: number;
  followUps: number;
  deadlines: number;
  documents: number;
  actions: number;
};

export type Digest = { subject: string; text: string; html: string; isEmpty: boolean; counts: DigestCounts };

const dayHeading = new Intl.DateTimeFormat("fr-CH", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/Zurich",
});
const weekday = new Intl.DateTimeFormat("fr-CH", { weekday: "long", timeZone: "Europe/Zurich" });

function clip(text: string, max: number) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function plural(n: number, singular: string, pluralForm = `${singular}s`) {
  return `${n} ${n > 1 ? pluralForm : singular}`;
}

function chunks<T>(items: T[], size: number) {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function fail(what: string, error: { message: string } | null) {
  if (error) throw new Error(`Lecture ${what} impossible : ${error.message}`);
}

/** « lundi 02.11 » pour un jour AAAA-MM-JJ. */
function shortDay(day: string) {
  return `${weekday.format(new Date(`${day}T12:00:00Z`))} ${day.slice(8, 10)}.${day.slice(5, 7)}`;
}

/** Liens absolus vers l'application, seulement si l'adresse du site est en http(s) ; sinon pas de lien. */
function linker(appUrl: string) {
  let base: string | null = null;
  try {
    const url = new URL(appUrl);
    if (url.protocol === "http:" || url.protocol === "https:") base = appUrl.replace(/\/+$/, "");
  } catch {
    base = null;
  }
  return (path: string) => (base ? `${base}${path}` : undefined);
}

type Link = ReturnType<typeof linker>;

type Match = { project_id: string; company_id: string; score: number; published_on: string | null };

/**
 * Projets analysés depuis `since` et pertinents (score 2 ou 3) pour une entreprise active, groupés par entreprise.
 * Date de l'analyse et non de la collecte : un projet analysé en retard (panne de l'IA, collecte encore en cours)
 * figure dans le récapitulatif suivant au lieu de n'apparaître dans aucun. Repris par les alertes du matin.
 */
export async function newRelevantMatches(admin: Admin, since: Date) {
  const ids: string[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin
      .from("project_analyses")
      .select("project_id")
      .gte("analyzed_at", since.toISOString())
      .is("error", null)
      .order("analyzed_at")
      .order("project_id")
      .range(from, from + 999);
    fail("des nouveaux projets", error);
    ids.push(...(data ?? []).map((a) => a.project_id));
    if (!data || data.length < 1000) break;
  }

  // La vue ne garde que les entreprises actives.
  const byCompany = new Map<string, Match[]>();
  for (const part of chunks(ids, CHUNK)) {
    const { data, error } = await admin
      .from("project_matches")
      .select("project_id, company_id, score, published_on")
      .in("project_id", part)
      .gte("score", 2);
    fail("des correspondances", error);
    for (const m of data ?? []) {
      if (!m.project_id || !m.company_id || m.score == null) continue;
      const list = byCompany.get(m.company_id) ?? [];
      list.push({ project_id: m.project_id, company_id: m.company_id, score: m.score, published_on: m.published_on });
      byCompany.set(m.company_id, list);
    }
  }
  return byCompany;
}

/** (1) Nouveaux projets pertinents, groupés par entreprise. */
async function newProjectsSection(admin: Admin, since: Date, link: Link) {
  const byCompany = await newRelevantMatches(admin, since);
  const relevant = new Set([...byCompany.values()].flat().map((m) => m.project_id));
  const title = `Nouveaux projets pertinents depuis le ${formatDateTime(since.toISOString())}`;
  if (relevant.size === 0) return { count: 0, section: { title, groups: [{ lines: [{ text: "Aucun nouveau projet pertinent." }] }] } };

  const { data: companies, error } = await admin.from("companies").select("id, name").eq("is_active", true).order("name");
  fail("des entreprises", error);

  // Les plus pertinents d'abord, puis les plus récents.
  const tops = new Map<string, Match[]>();
  for (const [companyId, list] of byCompany) {
    list.sort(
      (a, b) =>
        b.score - a.score ||
        (b.published_on ?? "").localeCompare(a.published_on ?? "") ||
        a.project_id.localeCompare(b.project_id),
    );
    tops.set(companyId, list.slice(0, TOP_PROJECTS));
  }
  const topIds = [...new Set([...tops.values()].flat().map((m) => m.project_id))];
  const details = new Map<string, { title: string | null; description: string | null; commune: string | null; canton: string; kind: string }>();
  for (const part of chunks(topIds, CHUNK)) {
    const { data, error: detailError } = await admin
      .from("projects")
      .select("id, title, description, commune, canton, kind")
      .in("id", part);
    fail("des projets", detailError);
    for (const p of data ?? []) details.set(p.id, p);
  }

  const groups: DigestGroup[] = [];
  for (const company of companies ?? []) {
    const list = byCompany.get(company.id);
    if (!list?.length) continue;
    const strong = list.filter((m) => m.score >= 3).length;
    groups.push({
      title: `${company.name} : ${plural(list.length, "nouveau projet pertinent", "nouveaux projets pertinents")}${
        strong > 0 ? ` (dont ${plural(strong, "très pertinent")})` : ""
      }`,
      lines: (tops.get(company.id) ?? []).map((m) => {
        const p = details.get(m.project_id);
        return {
          text: `${m.score >= 3 ? "Très pertinent" : "Pertinent"} · ${clip(p?.title ?? p?.description ?? "Projet sans titre", 140)}`,
          detail: [p?.kind === "appel_offres" ? "Appel d'offres" : "Mise à l'enquête", [p?.commune?.trim(), p?.canton].filter(Boolean).join(", ")]
            .filter(Boolean)
            .join(" · "),
          href: link(`/projets/${m.project_id}`),
        };
      }),
      more:
        list.length > TOP_PROJECTS
          ? { text: `et ${plural(list.length - TOP_PROJECTS, "autre")} dans la liste de l'entreprise`, href: link(`/projets?entreprise=${company.id}`) }
          : undefined,
    });
  }
  return { count: relevant.size, section: { title, groups } };
}

/** (2) Brouillons et relances qui attendent une relecture. */
async function toValidateSection(admin: Admin, link: Link) {
  const [drafts, followUps] = await Promise.all([
    admin.from("offer_drafts").select("id", { count: "exact", head: true }).in("status", ["brouillon", "pret"]),
    admin.from("follow_ups").select("id", { count: "exact", head: true }).eq("status", "a_valider"),
  ]);
  fail("des brouillons", drafts.error);
  fail("des relances", followUps.error);
  const counts = { drafts: drafts.count ?? 0, followUps: followUps.count ?? 0 };
  const lines: DigestLine[] = [];
  if (counts.drafts > 0) {
    lines.push({ text: `${plural(counts.drafts, "brouillon")} à relire (e-mails et offres)`, href: link("/a-valider") });
  }
  if (counts.followUps > 0) lines.push({ text: `${plural(counts.followUps, "relance")} à valider`, href: link("/a-valider") });
  return { counts, section: lines.length > 0 ? { title: "À valider", groups: [{ lines }] } : null };
}

/** (3) Délais d'offre, dates clés et fins d'enquête des 7 prochains jours (agenda), dates obligatoires d'abord. */
async function deadlinesSection(admin: Admin, today: string, now: Date, link: Link) {
  const events = (await buildAgendaEvents(admin, { from: today, to: addDays(today, DEADLINE_DAYS) })).filter(
    // Actions et documents ont leur propre rubrique, un début de travaux n'est pas une échéance (récapitulatif inchangé en v3.2) ;
    // une heure déjà passée aujourd'hui n'est plus une échéance.
    (e) => e.type !== "action" && e.type !== "document" && e.type !== "chantier" && !(e.start && new Date(e.start) < now),
  );
  if (events.length === 0) return { count: 0, section: null };
  const picked = new Set([...events.filter((e) => e.mandatory), ...events.filter((e) => !e.mandatory)].slice(0, MAX_DEADLINES));
  const lines = events
    .filter((e) => picked.has(e))
    .map((e) => ({
      text: `${shortDay(e.date)}${e.start ? ` ${zurichTime(e.start)}` : ""} — ${e.mandatory ? "[Obligatoire] " : ""}${e.title}`,
      detail: e.detail,
      href: link(e.href),
      urgent: e.mandatory,
    }));
  return {
    count: events.length,
    section: {
      title: `Échéances des ${DEADLINE_DAYS} prochains jours`,
      groups: [
        {
          lines,
          more: events.length > MAX_DEADLINES ? { text: `et ${plural(events.length - MAX_DEADLINES, "autre")} dans l'agenda`, href: link("/agenda") } : undefined,
        },
      ],
    },
  };
}

/** (4) Attestations expirées ou qui expirent dans les 30 jours. */
async function documentsSection(admin: Admin, link: Link) {
  const documents = await expiringDocuments(admin, 30);
  if (documents.length === 0) return { count: 0, section: null };
  const lines = documents.slice(0, MAX_DOCUMENTS).map((d) => ({
    text: `${clip(d.label ?? docTypeShort(d.doc_type), 80)} — ${d.company_name ?? "Entreprise"}`,
    detail: d.status.kind === "expire" ? `Expiré le ${formatDate(d.expires_on)}` : `${statusLabel(d.status)} (${formatDate(d.expires_on)})`,
    href: link(`/entreprises/${d.company_id}#documents`),
    urgent: d.status.kind === "expire",
  }));
  return {
    count: documents.length,
    section: {
      title: "Documents à renouveler",
      groups: [{ lines, more: documents.length > MAX_DOCUMENTS ? { text: `et ${plural(documents.length - MAX_DOCUMENTS, "autre")}` } : undefined }],
    },
  };
}

/** (5) Actions du suivi prévues aujourd'hui ou en retard, sur les affaires encore ouvertes (offres et devis sur plans). */
async function actionsSection(admin: Admin, today: string, link: Link) {
  const [offers, quotes] = await Promise.all([
    admin
      .from("offer_drafts")
      .select("id, project_id, company_id, next_action_on, outcome_note, projects(title, description), companies(name)", { count: "exact" })
      .eq("status", "envoye")
      .lte("next_action_on", today)
      .or("outcome.is.null,outcome.not.in.(gagne,perdu)")
      .order("next_action_on")
      .order("id")
      .limit(MAX_ACTIONS),
    admin
      .from("quotes")
      .select("id, company_id, title, client_name, next_action_on, outcome_note, companies(name)", { count: "exact" })
      .not("sent_at", "is", null)
      .lte("next_action_on", today)
      .or("outcome.is.null,outcome.not.in.(gagne,perdu)")
      .order("next_action_on")
      .order("id")
      .limit(MAX_ACTIONS),
  ]);
  fail("du suivi", offers.error);
  fail("du suivi des devis", quotes.error);
  const total = (offers.count ?? 0) + (quotes.count ?? 0);
  if (total === 0) return { count: 0, section: null };
  const rows = [
    ...(offers.data ?? []).map((a) => ({
      day: a.next_action_on ?? today,
      text: `${a.companies?.name ?? "Entreprise"} — ${clip(a.projects?.title ?? a.projects?.description ?? "Projet", 140)}`,
      note: a.outcome_note,
      href: `/projets/${a.project_id}/offre/${a.company_id}`,
    })),
    ...(quotes.data ?? []).map((q) => ({
      day: q.next_action_on ?? today,
      text: `${q.companies?.name ?? "Entreprise"} — ${clip(q.title, 140)} (devis sur plans${q.client_name ? `, ${clip(q.client_name, 80)}` : ""})`,
      note: q.outcome_note,
      href: `/entreprises/${q.company_id}/devis/${q.id}`,
    })),
  ]
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
    .slice(0, MAX_ACTIONS);
  const lines = rows.map((a) => {
    const late = a.day < today;
    return {
      text: a.text,
      detail: [`Prévue le ${formatDate(a.day)}${late ? " (en retard)" : ""}`, a.note ? clip(a.note, 140) : ""].filter(Boolean).join(" · "),
      href: link(a.href),
      urgent: late,
    };
  });
  return {
    count: total,
    section: {
      title: "Actions du suivi à faire",
      groups: [{ lines, more: total > MAX_ACTIONS ? { text: `et ${plural(total - MAX_ACTIONS, "autre")} dans le suivi`, href: link("/suivi") } : undefined }],
    },
  };
}

/**
 * Collecte du matin arrêtée et aucun nouveau projet (pas de collecte lancée à la main) : à la place de « Aucun nouveau
 * projet pertinent », qui ferait croire à une collecte faite, le récapitulatif dit qu'elle est arrêtée et où la remettre.
 */
export function sectionCollecteArretee(link: (path: string) => string | undefined): DigestSection {
  return {
    title: "Collecte automatique arrêtée",
    groups: [
      {
        lines: [
          {
            text: "Aucune recherche de nouveaux projets ce matin : la collecte automatique est arrêtée. Pour la remettre en route : page Réglages.",
            href: link("/parametres#collecte-du-matin"),
          },
        ],
      },
    ],
  };
}

/** Objet de l'e-mail : le nombre de nouveaux projets, ou « collecte automatique arrêtée » s'il n'y en a pas et qu'elle l'est. */
export function digestSubject({ date, projects, collecteArretee = false }: { date: string | null; projects: number; collecteArretee?: boolean }) {
  const quoi =
    projects > 0
      ? plural(projects, "nouveau projet pertinent", "nouveaux projets pertinents")
      : collecteArretee
        ? "collecte automatique arrêtée"
        : "aucun nouveau projet pertinent";
  return `${NOM_APPLICATION} — récapitulatif du ${date} : ${quoi}`;
}

/** Texte brut et HTML d'un récapitulatif. Tout le texte est échappé dans le HTML ; seuls les liens http(s) sont gardés. */
export function renderDigest({ heading, sections, footer }: { heading: string; sections: DigestSection[]; footer: DigestLine }) {
  const safeHref = (href?: string) => (href && /^https?:\/\//i.test(href) ? href : undefined);

  const text: string[] = [heading, ""];
  for (const section of sections) {
    text.push(section.title.toUpperCase(), "");
    for (const group of section.groups) {
      if (group.title) text.push(group.title);
      for (const line of group.lines) {
        text.push(`- ${line.text}`);
        if (line.detail) text.push(`  ${line.detail}`);
        const href = safeHref(line.href);
        if (href) text.push(`  ${href}`);
      }
      if (group.more) {
        const href = safeHref(group.more.href);
        text.push(`  ${group.more.text}${href ? ` : ${href}` : ""}`);
      }
      text.push("");
    }
  }
  const footerHref = safeHref(footer.href);
  text.push("--", footer.text, ...(footerHref ? [footerHref] : []));

  const link = (label: string, href?: string) => {
    const url = safeHref(href);
    return url ? `<a href="${escapeHtml(url)}" style="color:#2a4fd6;text-decoration:none">${escapeHtml(label)}</a>` : escapeHtml(label);
  };
  const html: string[] = [
    '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(heading)}</title></head>`,
    '<body style="margin:0;padding:24px 16px;background:#ffffff;color:#1f2937;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5">',
    '<div style="max-width:640px;margin:0 auto">',
    `<p style="margin:0;color:#2a4fd6;font-size:13px;font-weight:600">${NOM_APPLICATION}</p>`,
    `<h1 style="margin:4px 0 8px;font-size:22px;line-height:1.3">${escapeHtml(heading)}</h1>`,
  ];
  for (const section of sections) {
    html.push(
      `<h2 style="margin:28px 0 8px;padding-bottom:4px;border-bottom:1px solid #e5e7eb;font-size:17px">${escapeHtml(section.title)}</h2>`,
    );
    for (const group of section.groups) {
      if (group.title) html.push(`<p style="margin:14px 0 6px;font-weight:600">${escapeHtml(group.title)}</p>`);
      html.push('<ul style="margin:0;padding-left:20px">');
      for (const line of group.lines) {
        const detail = line.detail
          ? `<br><span style="color:${line.urgent ? "#b91c1c" : "#6b7280"};font-size:13px">${escapeHtml(line.detail)}</span>`
          : "";
        html.push(`<li style="margin:0 0 8px">${link(line.text, line.href)}${detail}</li>`);
      }
      html.push("</ul>");
      if (group.more) html.push(`<p style="margin:4px 0 0 20px;font-size:13px;color:#6b7280">${link(group.more.text, group.more.href)}</p>`);
    }
  }
  html.push(`<p style="margin:32px 0 0;color:#6b7280;font-size:12px">${link(footer.text, footer.href)}</p>`, "</div></body></html>");

  return { text: text.join("\n"), html: html.join("\n") };
}

/**
 * Récapitulatif depuis `since` : nouveaux projets pertinents par entreprise, brouillons et relances à valider,
 * échéances des 7 prochains jours, documents à renouveler, actions du suivi en retard. `isEmpty` si rien à signaler.
 * `collecteArretee` : collecte du matin arrêtée dans les Réglages (sans nouveau projet, la rubrique le dit).
 */
export async function buildDigest(
  admin: Admin,
  { since, appUrl, now = new Date(), collecteArretee = false }: { since: Date; appUrl: string; now?: Date; collecteArretee?: boolean },
): Promise<Digest> {
  const link = linker(appUrl);
  const today = todayZurich(now);
  const [projects, toValidate, deadlines, documents, actions] = await Promise.all([
    newProjectsSection(admin, since, link),
    toValidateSection(admin, link),
    deadlinesSection(admin, today, now, link),
    documentsSection(admin, link),
    actionsSection(admin, today, link),
  ]);

  const counts: DigestCounts = {
    projects: projects.count,
    drafts: toValidate.counts.drafts,
    followUps: toValidate.counts.followUps,
    deadlines: deadlines.count,
    documents: documents.count,
    actions: actions.count,
  };
  const isEmpty = Object.values(counts).every((n) => n === 0);
  const projectsSection = collecteArretee && projects.count === 0 ? sectionCollecteArretee(link) : projects.section;
  const sections = [projectsSection, toValidate.section, deadlines.section, documents.section, actions.section].filter(
    (s): s is DigestSection => s !== null,
  );
  const date = formatDate(now.toISOString());
  const heading = `Récapitulatif du ${dayHeading.format(now).replace(",", "")}`;
  const subject = digestSubject({ date, projects: counts.projects, collecteArretee });
  const { text, html } = renderDigest({
    heading,
    sections,
    footer: { text: `E-mail interne à l'équipe, envoyé chaque matin par ${NOM_APPLICATION}. Réglages et destinataires : page Paramètres.`, href: link("/parametres") },
  });
  return { subject, text, html, isEmpty, counts };
}
