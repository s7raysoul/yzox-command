import type { SupabaseClient } from "@supabase/supabase-js";
import { zurichDate } from "@/agenda/time";
import { companyMarksFrom } from "@/brand/company-marks-from";
import { materialFor } from "@/brand/material";
import { collectionHealth } from "@/collectors/health";
import { expiringDocuments } from "@/documents/expiring";
import type { Database, Json } from "@/lib/database.types";
import { round2 } from "@/estimates/numbers";
import { projectHeading, todayZurich } from "@/lib/format";
import { displayPositions, isAcceptedVersion, wonNet } from "@/quotes/amounts";
import { coupeLayers, hasCoupe } from "@/quotes/coupe";
import { parseChosenOptions } from "@/quotes/positions";
import { pickQuoteSite } from "@/quotes/site";
import { TRI_BATCH } from "@/triage/config";
import { lireGestesDuJour, type GestesDuJour } from "@/triage/gestes-du-jour";
import { triageAViser } from "@/triage/liasses";
import { ailleursDe, buildGestures, gestureCount, messageSansTrou, triProgress, type PlanDocument, type PlanKept, type PlanReady } from "./rules";
import {
  DAY_COUNT_KEYS,
  type DayCountKey,
  type DayCounts,
  type DayCountsBase,
  type DayPlan,
  type Geste,
  type LastWin,
  type Stakes,
  type TriDecision,
  type TriProgress,
} from "./types";

// Calcul du plan du jour, sans Next ni React : la mise en page et l'accueil (client de l'utilisateur, sous RLS, pour le choix
// d'entreprise de l'appareil) et l'alerte du matin (client admin, toutes les entreprises). Deux vagues de requêtes au plus.

type Client = SupabaseClient<Database>;

// Dernier chantier gagné : affiché pendant 14 jours.
const LAST_WIN_DAYS = 14;

const monthFormat = new Intl.DateTimeFormat("fr-CH", { month: "long", timeZone: "UTC" });

function fail(what: string, error: { message: string } | null) {
  if (error) throw new Error(`Plan du jour : lecture ${what} impossible : ${error.message}`);
}

function record(data: Json | null): Record<string, Json | undefined> {
  return data && typeof data === "object" && !Array.isArray(data) ? data : {};
}

function readCounts(data: Json | null): Record<DayCountKey, number> {
  const row = record(data);
  return Object.fromEntries(DAY_COUNT_KEYS.map((key) => [key, Number(row[key] ?? 0) || 0])) as Record<DayCountKey, number>;
}

function readStakes(data: Json | null, today: string): Stakes {
  const row = record(data);
  const part = (key: string) => {
    const value = record(row[key] ?? null);
    return { amount: Number(value.amount ?? 0) || 0, count: Number(value.count ?? 0) || 0 };
  };
  // Le devis quand la case n'en compte qu'un (lien direct vers sa feuille du Suivi).
  const quoteId = (key: string) => {
    const value = record(row[key] ?? null).quote_id;
    return typeof value === "string" ? value : null;
  };
  return {
    toSign: { ...part("to_sign"), quoteId: quoteId("to_sign") },
    readWeek: { ...part("read_week"), quoteId: quoteId("read_week") },
    wonMonth: { ...part("won_month"), month: monthFormat.format(new Date(`${today}T12:00:00Z`)) },
    handed: { count: part("handed").count, quoteId: quoteId("handed") },
  };
}

/**
 * Lot de cartes du Tri : les décisions prises carte par carte aujourd'hui et la pile du jour (hors liasses à viser, comme
 * triageAViser) ; les liasses à viser sont comptées à part.
 */
function triFromCounts(counts: Record<DayCountKey, number>, today: string, segments: TriDecision[]): TriProgress {
  const progress = triProgress({
    decided: counts.triage_decided_cards_today,
    due: triageAViser(counts).pile,
    segments,
    closingSoon: counts.triage_closing_2d,
    missed: counts.triage_missed_yesterday,
    reserve: counts.triage_reserve,
    today,
  });
  return { ...progress, liasses: counts.triage_liasses };
}

/** Pastilles d'une portée : décisions du Tri, « À valider » et choses à faire, par les mêmes fonctions pour chaque portée. */
function withBadges(counts: Record<DayCountKey, number>): DayCountsBase {
  return {
    ...counts,
    toTriage: triageAViser(counts).total,
    toValidate: counts.drafts_letters_ready + counts.drafts_questions_ready + counts.followups_to_validate + counts.contacts_ready_clean,
    gestures: gestureCount(counts),
  };
}

/**
 * Décomptes du jour en un aller-retour (fonction SQL day_counts), plus les pastilles : décisions du Tri (triageAViser, le
 * seul calcul du compteur), « À valider » (lettres prêtes, questions prêtes, relances, messages communs sans trou) et le
 * nombre de choses à faire. entreprise : la portée d'une seule entreprise ; la réponse porte alors aussi « toutes » (les
 * décomptes de toutes les entreprises, calculés dans le même passage), lu par le même lecteur.
 */
export async function computeDayCounts(client: Client, now = new Date(), entreprise: string | null = null): Promise<DayCounts> {
  const today = todayZurich(now);
  const [{ data, error }, gestes, gestesToutes] = await Promise.all([
    client.rpc("day_counts", { p_today: today, p_company: entreprise ?? undefined }),
    lireGestesDuJour(client, today, entreprise),
    entreprise ? lireGestesDuJour(client, today, null) : Promise.resolve(null),
  ]);
  fail("des décomptes", error);
  const toutes = record(data).toutes;
  // Décisions du jour : une par geste (tri_gestes_du_jour, compte exact), à la place du nombre de day_counts (qui compte encore
  // l'ancien résumé, une ligne par chantier) ; la pastille, le Mètre et le compteur lisent ce même nombre.
  const avecGestes = (c: Record<DayCountKey, number>, g: GestesDuJour) => ({ ...c, triage_decided_cards_today: g.total });
  return {
    ...withBadges(avecGestes(readCounts(data), gestes)),
    entreprise,
    toutes: entreprise && toutes !== undefined ? withBadges(avecGestes(readCounts(toutes), gestesToutes ?? gestes)) : null,
  };
}

const QUOTE_COLUMNS =
  "id, number, title, client_name, client_email, sent_to, client_phone, company_id, accepted_at, accepted_gross, outcome_amount, total, last_viewed_at, view_count, sent_at, next_action_on, project_id";

async function openMessages(client: Client, quoteIds: string[]) {
  if (quoteIds.length === 0) return [];
  const { data, error } = await client
    .from("quote_messages")
    .select("quote_id, kind, body, phone, created_at")
    .in("quote_id", quoteIds)
    .is("handled_at", null)
    .order("created_at", { ascending: false })
    .limit(500);
  fail("des messages des clients", error);
  return data ?? [];
}

async function quotesById(client: Client, ids: string[]) {
  if (ids.length === 0) return [];
  const { data, error } = await client.from("quotes").select(QUOTE_COLUMNS).in("id", ids);
  fail("des devis", error);
  return data ?? [];
}

/** Devis prêts à envoyer, avec leurs postes (postes sans prix). */
async function readyQuotesById(client: Client, ids: string[]) {
  if (ids.length === 0) return [];
  const { data, error } = await client.from("quotes").select(`${QUOTE_COLUMNS}, positions`).in("id", ids);
  fail("des devis prêts", error);
  return data ?? [];
}

/** Offres gardées au Tri : la décision, le projet (titre, délai) et ses brouillons encore ouverts. */
async function keptById(client: Client, projectIds: string[]): Promise<PlanKept[]> {
  if (projectIds.length === 0) return [];
  const [decisions, drafts] = await Promise.all([
    client
      .from("project_triage")
      .select("project_id, company_ids, decided_at, projects(title, description, nature, commune, offer_deadline, project_analyses(summary))")
      .in("project_id", projectIds),
    client.from("offer_drafts").select("id, project_id, company_id, status").in("project_id", projectIds).in("status", ["brouillon", "pret"]),
  ]);
  fail("des offres gardées", decisions.error ?? drafts.error);
  return (decisions.data ?? []).flatMap((t) =>
    t.projects
      ? [
          {
            project_id: t.project_id,
            company_ids: t.company_ids,
            decided_at: t.decided_at,
            project: t.projects,
            drafts: (drafts.data ?? []).filter((d) => d.project_id === t.project_id),
          },
        ]
      : [],
  );
}

/**
 * Relances de devis « à valider » de la portée de day_counts (règle « relance » : un devis compte pour son entreprise), pour
 * les retirer de « Relisez N relances » (lettres et offres) : elles se disent avec le suivi du devis. Une erreur lève.
 */
async function relancesDeDevisAValider(client: Client, entreprise: string | null): Promise<number> {
  let q = client.from("follow_ups").select("id, quotes!inner(company_id)", { count: "exact", head: true }).eq("status", "a_valider").not("quote_id", "is", null);
  if (entreprise) q = q.eq("quotes.company_id", entreprise);
  const { count, error } = await q;
  fail("des relances de devis", error);
  return count ?? 0;
}

async function envoisById(client: Client, ids: string[]) {
  if (ids.length === 0) return [];
  const { data, error } = await client
    .from("offer_drafts")
    .select("id, kind, project_id, company_id, projects(title, description, nature, project_analyses(summary))")
    .in("id", ids);
  fail("des envois", error);
  return (data ?? []).map((d) => ({ id: d.id, kind: d.kind, project_id: d.project_id, company_id: d.company_id, title: projectHeading(d.projects, "Projet") }));
}

/**
 * Messages communs prêts (ou au courrier) sans trou dans les textes de leur canal (messageSansTrou, la règle de
 * day_counts.contacts_ready_clean), avec la fin de la fenêtre de leur chantier (délai d'offre ou fin d'enquête) : un message
 * troué, qui ne partira pas, ne rend pas la ligne urgente.
 */
async function readyMessages(client: Client, entreprise: string | null): Promise<PlanReady[]> {
  const query = client
    .from("project_contacts")
    .select("status, channel, content, projects(kind, inquiry_end, offer_deadline)")
    .in("status", ["pret", "a_imprimer"]);
  // Avec une entreprise : les messages communs écrits en son nom (règle « concerne », comme contacts_ready_clean).
  const { data, error } = await (entreprise ? query.contains("company_ids", [entreprise]) : query).limit(200);
  fail("des messages prêts", error);
  return (data ?? []).filter((c) => messageSansTrou(c.channel, c.content)).map((c) => {
    const p = c.projects;
    const window =
      p?.kind === "appel_offres" && p.offer_deadline
        ? { date: zurichDate(p.offer_deadline), label: "Délai d'offre" as const }
        : p?.kind === "enquete" && p.inquiry_end
          ? { date: p.inquiry_end, label: "Fin d'enquête" as const }
          : null;
    return { status: c.status, window };
  });
}

async function expiring(client: Client, today: string, entreprise: string | null): Promise<PlanDocument[]> {
  // Une erreur de lecture des documents ne bloque pas le plan : la ligne « Renouvelez » disparaît.
  const documents = await expiringDocuments(client, 30).catch(() => []);
  return documents
    .filter((d) => !entreprise || d.company_id === entreprise)
    .map((d) => ({ company_id: d.company_id, expired: d.expires_on < today }));
}


// Envois gagnés lus avec une entreprise : les plus récents, dont on garde le premier qui la concerne.
const WON_ENVOIS_READ = 20;

/**
 * Dernière affaire gagnée depuis 14 jours (devis signé ou noté gagné, envoi d'offre gagné), la plus récente des trois.
 * entreprise : ses devis, et les envois qui la concernent (le sien, ou celui d'un message commun écrit en son nom).
 */
async function lastWin(client: Client, now: Date, entreprise: string | null): Promise<LastWin | null> {
  const since = new Date(now.getTime() - LAST_WIN_DAYS * 86_400_000).toISOString();
  // Comme day_stakes : un devis signé compte à sa signature, pas au dernier changement de résultat noté dans le Suivi.
  const wonQuotes = (signed: boolean) => {
    const query = client
      .from("quotes")
      .select(
        "id, title, accepted_title, client_name, outcome_amount, total, accepted_gross, accepted_net, accepted_at, accepted_version, version, sent_version, positions, outcome_updated_at, site_lat, site_lon, site_label, show_site, projects(lat, lon, address, commune, canton), companies(name, cfc_codes), quote_acceptances(quote_version, chosen_options)",
      )
      .eq("outcome", "gagne");
    const scoped = entreprise ? query.eq("company_id", entreprise) : query;
    return (
      signed
        ? scoped.gte("accepted_at", since).order("accepted_at", { ascending: false })
        : scoped.is("accepted_at", null).gte("outcome_updated_at", since).order("outcome_updated_at", { ascending: false })
    ).limit(1);
  };
  const [signed, noted, envois] = await Promise.all([
    wonQuotes(true),
    wonQuotes(false),
    client
      .from("offer_drafts")
      .select(
        "id, company_id, outcome_amount, outcome_updated_at, projects(title, description, nature, lat, lon, commune, canton, project_analyses(summary)), companies(name, cfc_codes), project_contacts(company_ids)",
      )
      .eq("status", "envoye")
      .eq("group_member", false)
      .eq("outcome", "gagne")
      .gte("outcome_updated_at", since)
      .order("outcome_updated_at", { ascending: false })
      .limit(entreprise ? WON_ENVOIS_READ : 1),
  ]);
  fail("des devis gagnés", signed.error ?? noted.error);
  fail("des envois gagnés", envois.error);
  // Règle « envoi » de day_stakes : les entreprises du message commun qu'il porte, sinon la sienne.
  const envoi = (envois.data ?? []).find((d) => !entreprise || (d.project_contacts?.company_ids ?? [d.company_id]).includes(entreprise));

  const wins: LastWin[] = [];
  for (const q of [...(signed.data ?? []), ...(noted.data ?? [])]) {
    const site = pickQuoteSite({ project: q.projects, quote: q });
    const material = materialFor(q.companies?.cfc_codes);
    // Sans lieu : la coupe du devis, à partir de 2 couches comptées, seulement si elle dessine le HT gagné (même règle que
    // Chantier signé) : la version signée et ses options choisies, ou des postes dont la somme vaut le HT noté.
    let coupe: LastWin["coupe"] = null;
    if (!site && (!q.accepted_at || isAcceptedVersion(q))) {
      const proof = q.accepted_at ? q.quote_acceptances.find((a) => a.quote_version === q.accepted_version) : undefined;
      const chosen = (proof && parseChosenOptions(proof.chosen_options, Array.isArray(q.positions) ? (q.positions as { option?: boolean }[]) : [])) || new Set<number>();
      const layers = coupeLayers({ positions: displayPositions(q, chosen), chosen, fallbackMaterial: material, maxLayers: 4 });
      const sum = round2(layers.reduce((total, layer) => total + (layer.state === "compte" ? (layer.amount ?? 0) : 0), 0));
      const net = wonNet(q);
      coupe = hasCoupe(layers) && (q.accepted_at || (net != null && round2(net) === sum)) ? layers : null;
    }
    wins.push({
      kind: "devis",
      id: q.id,
      title: q.accepted_title ?? q.title,
      client: q.client_name?.trim() || null,
      // HT partout dans l'application interne (décision 7g) : le HT accepté d'un devis signé, sinon celui du suivi.
      amount: { value: wonNet(q) ?? q.outcome_amount ?? q.total ?? 0, tax: "HT" },
      signed: Boolean(q.accepted_at),
      at: q.accepted_at ?? q.outcome_updated_at!,
      company: { name: q.companies?.name ?? "Entreprise", material },
      lat: site?.lat ?? null,
      lon: site?.lon ?? null,
      place: site?.label || null,
      coupe,
    });
  }
  for (const d of envoi ? [envoi] : []) {
    const p = d.projects;
    wins.push({
      kind: "envoi",
      id: d.id,
      title: projectHeading(p, "Projet"),
      client: null,
      amount: { value: d.outcome_amount ?? 0, tax: "HT" },
      signed: false,
      at: d.outcome_updated_at!,
      company: { name: d.companies?.name ?? "Entreprise", material: materialFor(d.companies?.cfc_codes) },
      lat: p?.lat ?? null,
      lon: p?.lon ?? null,
      place: [p?.commune?.trim(), p?.canton].filter(Boolean).join(", ") || null,
      coupe: null,
    });
  }
  return wins.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] ?? null;
}

/**
 * Toutes les entreprises (actives ou non), par nom, avec ce que le plan du jour en lit : choses à faire, mise en route, sceaux.
 * L'accueil passe la même lecture au calendrier de la semaine (src/today/request.ts) : une seule lecture de la table.
 */
export async function readPlanCompanies(client: Client) {
  const { data, error } = await client
    .from("companies")
    .select("id, name, cfc_codes, is_active, signatory_name, phone, email, base_locality, mark_letters")
    .order("name");
  fail("des entreprises", error);
  return data ?? [];
}

export type PlanCompanyRow = Awaited<ReturnType<typeof readPlanCompanies>>[number];

/** Sortes de rappels que l'écran Aujourd'hui montre dans « Aussi à faire » : celles que le rail des chantiers ne porte pas. */
export const SORTES_RAPPELS = ["signe", "relu", "sans_suite", "part_non_envoyee", "mise_en_route", "documents"] as const;

/**
 * Les rappels de « Aussi à faire » (écran Aujourd'hui), et seulement eux : une lecture des choses à faire une par une
 * (day_gestures), puis le détail des devis et envois qu'elles visent, et les documents qui expirent quand il y en a. Ni enjeux,
 * ni décisions du Tri, ni collecte, ni dernier chantier gagné, ni messages : l'écran ne les montre pas (ou les lit dans le rail).
 * counts et companies : déjà lancés par la mise en page dans la même requête.
 */
export async function computeRappels(
  client: Client,
  now: Date,
  counts: Promise<DayCounts>,
  companies: Promise<PlanCompanyRow[]>,
  entreprise: string | null,
): Promise<Geste[]> {
  const today = todayZurich(now);
  const sortes = new Set<string>(SORTES_RAPPELS);
  const [dayCounts, gestures, companyRows] = await Promise.all([
    counts,
    client.rpc("day_gestures", { p_today: today, p_company: entreprise ?? undefined }),
    companies,
  ]);
  fail("des choses à faire", gestures.error);
  const rows = (gestures.data ?? [])
    .map((r) => ({ ...r, company_id: (r.company_id as string | null) ?? null }))
    .filter((r) => sortes.has(r.kind));
  const ids = (ref: string) => rows.filter((r) => r.ref === ref).map((r) => r.id);
  const [quotes, envois, documents] = await Promise.all([
    quotesById(client, ids("devis")),
    envoisById(client, ids("envoi")),
    dayCounts.documents_expiring > 0 ? expiring(client, today, entreprise) : Promise.resolve([]),
  ]);
  const marks = companyMarksFrom(companyRows);
  return buildGestures({
    today,
    counts: dayCounts,
    rows,
    companies: companyRows,
    letters: new Map([...marks].map(([id, mark]) => [id, mark.letters])),
    quotes,
    envois,
    kept: [],
    messages: [],
    ready: [],
    documents,
    tri: triFromCounts(dayCounts, today, []),
    entreprise,
  }).filter((g) => sortes.has(g.kind));
}

/**
 * Plan du jour complet : choses à faire classées, enjeux, progression du Tri, dernier chantier gagné, état de la collecte.
 * counts : décomptes déjà demandés dans la même requête (mise en page), pour ne pas relancer day_counts ; companies : la
 * lecture des entreprises déjà lancée (readPlanCompanies), partagée avec « Cette semaine ». entreprise : le choix de
 * l'appareil (null : toutes, comme l'alerte du matin) ; counts doit être de la même portée. Deux vagues dans les deux cas.
 */
export async function computeDayPlan(
  client: Client,
  now = new Date(),
  counts?: Promise<DayCounts>,
  companies?: Promise<PlanCompanyRow[]>,
  entreprise: string | null = null,
): Promise<DayPlan> {
  const today = todayZurich(now);
  const p_company = entreprise ?? undefined;

  // Vague 1 : décomptes, choses à faire une par une, enjeux, entreprises, décisions du tri d'aujourd'hui (le Mètre : une par
  // geste, sans les mises de côté en bloc ; avec une entreprise, les gestes qui ont décidé pour elle), collecte.
  const [dayCounts, gestures, stakes, companyRows, decisions, health] = await Promise.all([
    counts ?? computeDayCounts(client, now, entreprise),
    client.rpc("day_gestures", { p_today: today, p_company }),
    client.rpc("day_stakes", { p_today: today, p_company }),
    companies ?? readPlanCompanies(client),
    lireGestesDuJour(client, today, entreprise),
    collectionHealth(client, now.getTime()),
  ]);
  fail("des choses à faire", gestures.error);
  fail("des enjeux", stakes.error);

  // company_id est nul pour une offre gardée sans entreprise (le type généré l'annonce toujours présent).
  const rows = (gestures.data ?? []).map((r) => ({ ...r, company_id: (r.company_id as string | null) ?? null }));
  const idsOf = (ref: string, kind?: string) => rows.filter((r) => r.ref === ref && (!kind || r.kind === kind)).map((r) => r.id);
  const readyIds = new Set(idsOf("devis", "devis_pret"));

  // Les gestes du jour, déjà de cette entreprise (gestes-du-jour.ts) : aucun filtre de plus.
  const decided = decisions.gestes;

  // Vague 2 : le détail de ce qui est à faire, seulement ce qui sert ; avec une entreprise, les chantiers décidés qui la
  // concernent (le Mètre ne sert qu'après cette vague).
  const [messages, quotes, readyQuotes, envois, kept, ready, documents, win, relancesDeDevis] = await Promise.all([
    openMessages(client, idsOf("devis", "client")),
    quotesById(
      client,
      idsOf("devis").filter((id) => !readyIds.has(id)),
    ),
    readyQuotesById(client, [...readyIds]),
    envoisById(client, idsOf("envoi")),
    keptById(client, idsOf("projet", "offre_gardee")),
    dayCounts.contacts_ready_clean > 0 ? readyMessages(client, entreprise) : [],
    dayCounts.documents_expiring > 0 ? expiring(client, today, entreprise) : [],
    lastWin(client, now, entreprise),
    dayCounts.followups_to_validate > 0 ? relancesDeDevisAValider(client, entreprise) : 0,
  ]);

  // Mètre : les 20 premières décisions du jour, une par geste (de cette entreprise, avec une entreprise).
  const segments = decided
    .slice(0, TRI_BATCH)
    .map((d) => d.decision as TriDecision);
  const tri = triFromCounts(dayCounts, today, segments);
  const marks = companyMarksFrom(companyRows);

  return {
    today,
    gestures: buildGestures({
      today,
      counts: dayCounts,
      rows,
      companies: companyRows,
      letters: new Map([...marks].map(([id, mark]) => [id, mark.letters])),
      quotes: [...quotes, ...readyQuotes],
      envois,
      kept,
      messages,
      ready,
      documents,
      tri,
      entreprise,
      relancesDeDevis,
    }),
    counts: dayCounts,
    stakes: readStakes(stakes.data, today),
    tri,
    lastWin: win,
    // Toutes les entreprises, quel que soit le choix : « Ajoutez vos entreprises » ne dépend pas du filtre.
    companiesCount: companyRows.length,
    marks,
    collection: { stale: health.stale, lastSuccessAt: health.lastSuccessAt },
    entreprise,
    ailleurs: dayCounts.toutes ? ailleursDe(dayCounts.toutes, dayCounts) : null,
  };
}
