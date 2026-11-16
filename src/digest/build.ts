import type { SupabaseClient } from "@supabase/supabase-js";
import { buildAgendaEvents } from "@/agenda/events";
import { zurichTime } from "@/agenda/time";
import { expiringDocuments } from "@/documents/expiring";
import { addDays, statusLabel } from "@/documents/status";
import { docTypeShort } from "@/documents/types";
import type { Database } from "@/lib/database.types";
import { escapeHtml } from "@/lib/escape-html";
import { formatDate, todayZurich } from "@/lib/format";
import { NOM_APPLICATION } from "@/brand/nom";
import { lireNombresDuMatin } from "@/today/nombres-du-matin";

// Récapitulatif du matin : contenu de l'e-mail interne (texte et HTML simple), construit avec le client admin.

type Admin = SupabaseClient<Database>;

const DEADLINE_DAYS = 7;
const MAX_DEADLINES = 15;
const MAX_DOCUMENTS = 10;
const MAX_ACTIONS = 10;

export type DigestLine = { text: string; detail?: string; href?: string; urgent?: boolean };
export type DigestGroup = { title?: string; lines: DigestLine[]; more?: { text: string; href?: string } };
export type DigestSection = { title: string; groups: DigestGroup[] };

export type DigestCounts = {
  /** Nouveaux avis du matin, toutes entreprises (le nombre de l'alerte). */
  projects: number;
  /** Dont notés 4 ou 5. */
  forts: number;
  /** Appels d'offres qui finissent dans 7 jours. */
  finProche: number;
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

/** Une ligne de chantiers_page telle que le récapitulatif la lit. */
type LignePage = {
  project_id?: string | null;
  etape?: string | null;
  sorte?: string;
  titre?: string | null;
  titre_court?: string | null;
  commune?: string | null;
  canton?: string | null;
  note_tri?: number | null;
  delai_offre_jour?: string | null;
  delai_offre_heure?: string | null;
  notes?: { entreprise: string; note: number | null; raison: string | null }[];
};

/** Les nouveaux avis du matin d'une entreprise (chantiers_page, liste « nouveaux_du_matin », ses nombres). */
export type NouveauxDeLEntreprise = { company: { id: string; name: string }; total: number; lignes: LignePage[] };

const sorteDe = (l: LignePage) => (l.sorte === "appel_offres" ? "Appel d'offres" : "Mise à l'enquête");
const lieuDe = (l: LignePage) => [l.commune?.trim(), l.canton].filter(Boolean).join(", ");
const titreDe = (l: LignePage) => clip(l.titre_court ?? l.titre ?? "Chantier sans titre", 140);
const MAX_PAR_ENTREPRISE = 10;

/**
 * (1) Nouveaux avis du matin, par entreprise (module pur) : les dix premiers notés 4 ou 5 (note et raison en mots simples,
 * note_tri de la page), puis « et N autres notés 3 ou moins » avec le lien vers Nouveau. Aucun avis n'est écarté par un seuil :
 * ceux qui ne sont pas listés sont comptés, et joignables par le lien. count : avis du matin, toutes entreprises (le nombre de
 * l'alerte et de l'écran).
 */
export function sectionNouveauxAvis(
  parEntreprise: readonly NouveauxDeLEntreprise[],
  total: { nouveaux: number; forts: number },
  link: Link,
): DigestSection {
  const title = "Nouveaux avis ce matin";
  if (total.nouveaux === 0) return { title, groups: [{ lines: [{ text: "Aucun nouvel avis depuis la collecte du matin." }] }] };
  const groups: DigestGroup[] = [{ lines: [{ text: phraseRecap(total.nouveaux, total.forts) }] }];
  for (const { company, total: n, lignes } of parEntreprise) {
    if (n === 0) continue;
    const note = (l: LignePage) => l.notes?.find((x) => x.entreprise === company.id) ?? null;
    const forts = lignes.filter((l) => (note(l)?.note ?? -1) >= 4);
    const montres = forts.slice(0, MAX_PAR_ENTREPRISE);
    const autresForts = forts.length - montres.length;
    const faibles = Math.max(0, n - forts.length);
    const reste = [
      autresForts > 0 ? `${plural(autresForts, "autre noté 4 ou 5", "autres notés 4 ou 5")}` : null,
      faibles > 0 ? `${plural(faibles, montres.length > 0 ? "autre noté 3 ou moins" : "avis noté 3 ou moins", montres.length > 0 ? "autres notés 3 ou moins" : "avis notés 3 ou moins")}` : null,
    ].filter(Boolean);
    groups.push({
      title: `${company.name} : ${plural(n, "nouvel avis", "nouveaux avis")}${forts.length > 0 ? `, dont ${forts.length} ${forts.length > 1 ? "notés" : "noté"} 4 ou 5` : ""}`,
      lines: montres.map((l) => {
        const nt = note(l);
        return {
          text: `${nt?.note}/5 · ${titreDe(l)}`,
          detail: [nt?.raison ? clip(nt.raison, 160) : null, sorteDe(l), lieuDe(l)].filter(Boolean).join(" · "),
          href: l.project_id ? link(`/chantiers/${l.project_id}`) : undefined,
        };
      }),
      more:
        reste.length > 0
          ? { text: `${montres.length > 0 ? "et " : ""}${reste.join(" et ")}, dans Nouveau`, href: link(`/chantiers?etape=nouveau&entreprise=${company.id}`) }
          : undefined,
    });
  }
  return { title, groups };
}

/** « 37 nouveaux avis ce matin, dont 12 notés 4 ou 5. » (la phrase de l'alerte). */
function phraseRecap(nouveaux: number, forts: number) {
  return `${plural(nouveaux, "nouvel avis", "nouveaux avis")} ce matin, ${forts === 0 ? "aucun noté 4 ou 5" : `dont ${forts} ${forts > 1 ? "notés" : "noté"} 4 ou 5`}.`;
}

const MAX_FIN_PROCHE = 15;

/**
 * (2) Appels d'offres qui se terminent dans 7 jours (liste « fin_proche » de chantiers_page : encore à trier ou gardés, toutes
 * notes), les mieux notés d'abord (ordre de la base) ; null s'il n'y en a aucun.
 */
export function sectionFinProche(lignes: readonly LignePage[], link: Link): DigestSection | null {
  if (lignes.length === 0) return null;
  const montres = lignes.slice(0, MAX_FIN_PROCHE);
  return {
    title: "Appels d'offres : fin dans 7 jours",
    groups: [
      {
        lines: montres.map((l) => ({
          text: `${typeof l.note_tri === "number" ? `${l.note_tri}/5 · ` : ""}${titreDe(l)}`,
          detail: [
            l.delai_offre_jour ? `Délai d'offre ${shortDay(l.delai_offre_jour)}${l.delai_offre_heure ? ` ${l.delai_offre_heure}` : ""}` : null,
            l.etape === "garde" ? "Gardé" : l.etape === "nouveau" ? "Pas encore décidé" : null,
            lieuDe(l),
          ]
            .filter(Boolean)
            .join(" · "),
          href: l.project_id ? link(`/chantiers/${l.project_id}`) : undefined,
          urgent: l.etape === "nouveau" && (l.note_tri ?? 0) >= 4,
        })),
        more: lignes.length > MAX_FIN_PROCHE ? { text: `et ${plural(lignes.length - MAX_FIN_PROCHE, "autre")}`, href: link("/chantiers?etape=nouveau") } : undefined,
      },
    ],
  };
}

/** Lit une page de chantiers_page (clé de service) ; une erreur lève. */
async function page(admin: Admin, args: { entreprises: string[] | null; liste: string; limite: number }) {
  const { data, error } = await admin.rpc("chantiers_page", {
    ...(args.entreprises ? { p_companies: args.entreprises } : {}),
    p_liste: args.liste,
    p_limite: args.limite,
    p_chiffres: true,
  });
  fail(`de la liste ${args.liste}`, error);
  const p = (data ?? {}) as { total?: number; lignes?: LignePage[]; chiffres?: Record<string, unknown> | null };
  return { total: Number(p.total) || 0, lignes: p.lignes ?? [], chiffres: p.chiffres ?? null };
}

/** Les nouveaux avis du matin : les nombres de toutes les entreprises (nombres-du-matin.ts), puis la liste de chacune. */
async function nouveauxAvis(admin: Admin, link: Link) {
  const [nombres, finProche, { data: companies, error }] = await Promise.all([
    lireNombresDuMatin(admin, null),
    page(admin, { entreprises: null, liste: "fin_proche", limite: 100 }),
    admin.from("companies").select("id, name").eq("is_active", true).order("name"),
  ]);
  fail("des entreprises", error);
  const parEntreprise: NouveauxDeLEntreprise[] =
    nombres.nouveauxDuMatin === 0
      ? []
      : await Promise.all(
          (companies ?? []).map(async (company) => {
            // Tous les avis du matin de l'entreprise (quelques dizaines, au plus une centaine les jours chargés), triés par note.
            const p = await page(admin, { entreprises: [company.id], liste: "nouveaux_du_matin", limite: 300 });
            return { company, total: p.total, lignes: p.lignes };
          }),
        );
  return {
    nombres,
    section: sectionNouveauxAvis(parEntreprise, { nouveaux: nombres.nouveauxDuMatin, forts: nombres.nouveauxDuMatinForts }, link),
    finProche: { count: finProche.lignes.length, section: sectionFinProche(finProche.lignes, link) },
  };
}

/** (3) Brouillons et relances qui attendent une relecture. */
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

/**
 * (4) Dates clés et fins d'enquête des 7 prochains jours (agenda), dates obligatoires d'abord. Les délais d'offre n'y sont plus :
 * la rubrique des appels d'offres qui finissent dans 7 jours les donne tous, sans le seuil de pertinence de l'agenda.
 */
async function deadlinesSection(admin: Admin, today: string, now: Date, link: Link) {
  const events = (await buildAgendaEvents(admin, { from: today, to: addDays(today, DEADLINE_DAYS) })).filter(
    // Actions et documents ont leur propre rubrique, un début de travaux n'est pas une échéance (récapitulatif inchangé en v3.2) ;
    // une heure déjà passée aujourd'hui n'est plus une échéance.
    (e) => e.type !== "action" && e.type !== "document" && e.type !== "chantier" && e.type !== "delai_offre" && !(e.start && new Date(e.start) < now),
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

/** (5) Attestations expirées ou qui expirent dans les 30 jours. */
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

/** (6) Actions du suivi prévues aujourd'hui ou en retard, sur les affaires encore ouvertes (offres et devis sur plans). */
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
            text: "Aucune recherche de nouveaux projets ce matin : la collecte automatique est arrêtée. Pour la remettre en route : écran Réglages.",
            href: link("/parametres#collecte-du-matin"),
          },
        ],
      },
    ],
  };
}

/** Objet de l'e-mail : les nouveaux avis du matin (dont notés 4 ou 5), ou « collecte automatique arrêtée » s'il n'y en a pas et qu'elle l'est. */
export function digestSubject({
  date,
  projects,
  forts = 0,
  collecteArretee = false,
}: {
  date: string | null;
  projects: number;
  forts?: number;
  collecteArretee?: boolean;
}) {
  const quoi =
    projects > 0
      ? `${plural(projects, "nouvel avis", "nouveaux avis")}, ${forts === 0 ? "aucun noté 4 ou 5" : `dont ${forts} ${forts > 1 ? "notés" : "noté"} 4 ou 5`}`
      : collecteArretee
        ? "collecte automatique arrêtée"
        : "aucun nouvel avis";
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
 * Récapitulatif du matin : nouveaux avis du matin par entreprise (les notés 4 ou 5 d'abord, les autres comptés), appels
 * d'offres qui finissent dans 7 jours, puis les rappels (à valider, dates clés et fins d'enquête, documents, suivi).
 * `isEmpty` si rien à signaler. `collecteArretee` : collecte du matin arrêtée dans les Réglages (sans nouvel avis, la rubrique
 * le dit). `since` : depuis le récapitulatif précédent (la collecte arrêtée est lue sur cette période par l'appelant) ; les
 * nouveaux avis, eux, sont ceux de la collecte du matin (la base, debut_derniere_collecte), comme l'alerte et l'écran.
 */
export async function buildDigest(
  admin: Admin,
  { since, appUrl, now = new Date(), collecteArretee = false }: { since: Date; appUrl: string; now?: Date; collecteArretee?: boolean },
): Promise<Digest> {
  const link = linker(appUrl);
  const today = todayZurich(now);
  void since;
  const [avis, toValidate, deadlines, documents, actions] = await Promise.all([
    nouveauxAvis(admin, link),
    toValidateSection(admin, link),
    deadlinesSection(admin, today, now, link),
    documentsSection(admin, link),
    actionsSection(admin, today, link),
  ]);

  const counts: DigestCounts = {
    projects: avis.nombres.nouveauxDuMatin,
    forts: avis.nombres.nouveauxDuMatinForts,
    finProche: avis.finProche.count,
    drafts: toValidate.counts.drafts,
    followUps: toValidate.counts.followUps,
    deadlines: deadlines.count,
    documents: documents.count,
    actions: actions.count,
  };
  // « Dont notés 4 ou 5 » est une partie des nouveaux avis : il ne fait pas, seul, un récapitulatif.
  const isEmpty = Object.entries(counts).every(([k, n]) => k === "forts" || n === 0);
  const projectsSection = collecteArretee && counts.projects === 0 ? sectionCollecteArretee(link) : avis.section;
  const sections = [projectsSection, avis.finProche.section, toValidate.section, deadlines.section, documents.section, actions.section].filter(
    (s): s is DigestSection => s !== null,
  );
  const date = formatDate(now.toISOString());
  const heading = `Récapitulatif du ${dayHeading.format(now).replace(",", "")}`;
  const subject = digestSubject({ date, projects: counts.projects, forts: counts.forts, collecteArretee });
  const { text, html } = renderDigest({
    heading,
    sections,
    footer: { text: `E-mail interne à l'équipe, envoyé chaque matin par ${NOM_APPLICATION}. Destinataires : écran Réglages.`, href: link("/parametres") },
  });
  return { subject, text, html, isEmpty, counts };
}
