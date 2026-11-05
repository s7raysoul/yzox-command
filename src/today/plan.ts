import type { SupabaseClient } from "@supabase/supabase-js";
import { zurichDate, zurichToUtc } from "@/agenda/time";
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
import { triageAViser } from "@/triage/liasses";
import { buildGestures, gestureCount, messageSansTrou, triProgress, type PlanDocument, type PlanKept, type PlanReady } from "./rules";
import { DAY_COUNT_KEYS, type DayCountKey, type DayCounts, type DayPlan, type LastWin, type Stakes, type TriDecision, type TriProgress } from "./types";

// Calcul du plan du jour, sans Next ni React : la mise en page et l'accueil (client de l'utilisateur, sous RLS) et l'alerte
// du matin (client admin). Deux vagues de requêtes au plus.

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

/**
 * Décomptes du jour en un aller-retour (fonction SQL day_counts), plus les pastilles : décisions du Tri (triageAViser, le
 * seul calcul du compteur), « À valider » (lettres prêtes, questions prêtes, relances, messages communs sans trou) et le
 * nombre de choses à faire.
 */
export async function computeDayCounts(client: Client, now = new Date()): Promise<DayCounts> {
  const today = todayZurich(now);
  const { data, error } = await client.rpc("day_counts", { p_today: today });
  fail("des décomptes", error);
  const counts = readCounts(data);
  return {
    ...counts,
    toTriage: triageAViser(counts).total,
    toValidate: counts.drafts_letters_ready + counts.drafts_questions_ready + counts.followups_to_validate + counts.contacts_ready_clean,
    gestures: gestureCount(counts),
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

async function envoisById(client: Client, ids: string[]) {
  if (ids.length === 0) return [];
  const { data, error } = await client
    .from("offer_drafts")
    .select("id, project_id, company_id, projects(title, description, nature, project_analyses(summary))")
    .in("id", ids);
  fail("des envois", error);
  return (data ?? []).map((d) => ({ id: d.id, project_id: d.project_id, company_id: d.company_id, title: projectHeading(d.projects, "Projet") }));
}

/**
 * Messages communs prêts (ou au courrier) sans trou dans les textes de leur canal (messageSansTrou, la règle de
 * day_counts.contacts_ready_clean), avec la fin de la fenêtre de leur chantier (délai d'offre ou fin d'enquête) : un message
 * troué, qui ne partira pas, ne rend pas la ligne urgente.
 */
async function readyMessages(client: Client): Promise<PlanReady[]> {
  const { data, error } = await client
    .from("project_contacts")
    .select("status, channel, content, projects(kind, inquiry_end, offer_deadline)")
    .in("status", ["pret", "a_imprimer"])
    .limit(200);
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

async function expiring(client: Client, today: string): Promise<PlanDocument[]> {
  // Une erreur de lecture des documents ne bloque pas le plan : la ligne « Renouvelez » disparaît.
  const documents = await expiringDocuments(client, 30).catch(() => []);
  return documents.map((d) => ({ company_id: d.company_id, expired: d.expires_on < today }));
}

/** Dernière affaire gagnée depuis 14 jours (devis signé ou noté gagné, envoi d'offre gagné), la plus récente des trois. */
async function lastWin(client: Client, now: Date): Promise<LastWin | null> {
  const since = new Date(now.getTime() - LAST_WIN_DAYS * 86_400_000).toISOString();
  // Comme day_stakes : un devis signé compte à sa signature, pas au dernier changement de résultat noté dans le Suivi.
  const wonQuotes = (signed: boolean) => {
    const query = client
      .from("quotes")
      .select(
        "id, title, accepted_title, client_name, outcome_amount, total, accepted_gross, accepted_net, accepted_at, accepted_version, version, sent_version, positions, outcome_updated_at, site_lat, site_lon, site_label, show_site, projects(lat, lon, address, commune, canton), companies(name, cfc_codes), quote_acceptances(quote_version, chosen_options)",
      )
      .eq("outcome", "gagne");
    return (
      signed
        ? query.gte("accepted_at", since).order("accepted_at", { ascending: false })
        : query.is("accepted_at", null).gte("outcome_updated_at", since).order("outcome_updated_at", { ascending: false })
    ).limit(1);
  };
  const [signed, noted, envois] = await Promise.all([
    wonQuotes(true),
    wonQuotes(false),
    client
      .from("offer_drafts")
      .select("id, outcome_amount, outcome_updated_at, projects(title, description, nature, lat, lon, commune, canton, project_analyses(summary)), companies(name, cfc_codes)")
      .eq("status", "envoye")
      .eq("group_member", false)
      .eq("outcome", "gagne")
      .gte("outcome_updated_at", since)
      .order("outcome_updated_at", { ascending: false })
      .limit(1),
  ]);
  fail("des devis gagnés", signed.error ?? noted.error);
  fail("des envois gagnés", envois.error);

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
  for (const d of envois.data ?? []) {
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

/**
 * Plan du jour complet : choses à faire classées, enjeux, progression du Tri, dernier chantier gagné, état de la collecte.
 * counts : décomptes déjà demandés dans la même requête (mise en page), pour ne pas relancer day_counts ; companies : la
 * lecture des entreprises déjà lancée (readPlanCompanies), partagée avec « Cette semaine ».
 */
export async function computeDayPlan(
  client: Client,
  now = new Date(),
  counts?: Promise<DayCounts>,
  companies?: Promise<PlanCompanyRow[]>,
): Promise<DayPlan> {
  const today = todayZurich(now);

  // Vague 1 : décomptes, choses à faire une par une, enjeux, entreprises, décisions du tri d'aujourd'hui prises carte par
  // carte (le Mètre : un visa de liasse n'y entre pas), collecte.
  const [dayCounts, gestures, stakes, companyRows, decisions, health] = await Promise.all([
    counts ?? computeDayCounts(client, now),
    client.rpc("day_gestures", { p_today: today }),
    client.rpc("day_stakes", { p_today: today }),
    companies ?? readPlanCompanies(client),
    client.from("project_triage").select("decision").gte("decided_at", zurichToUtc(today, "00:00")).is("liasse", null).order("decided_at").limit(20),
    collectionHealth(client, now.getTime()),
  ]);
  fail("des choses à faire", gestures.error);
  fail("des enjeux", stakes.error);
  fail("du tri", decisions.error);

  // company_id est nul pour une offre gardée sans entreprise (le type généré l'annonce toujours présent).
  const rows = (gestures.data ?? []).map((r) => ({ ...r, company_id: (r.company_id as string | null) ?? null }));
  const idsOf = (ref: string, kind?: string) => rows.filter((r) => r.ref === ref && (!kind || r.kind === kind)).map((r) => r.id);
  const readyIds = new Set(idsOf("devis", "devis_pret"));

  // Vague 2 : le détail de ce qui est à faire, seulement ce qui sert.
  const [messages, quotes, readyQuotes, envois, kept, ready, documents, win] = await Promise.all([
    openMessages(client, idsOf("devis", "client")),
    quotesById(
      client,
      idsOf("devis").filter((id) => !readyIds.has(id)),
    ),
    readyQuotesById(client, [...readyIds]),
    envoisById(client, idsOf("envoi")),
    keptById(client, idsOf("projet", "offre_gardee")),
    dayCounts.contacts_ready_clean > 0 ? readyMessages(client) : [],
    dayCounts.documents_expiring > 0 ? expiring(client, today) : [],
    lastWin(client, now),
  ]);

  const segments = (decisions.data ?? []).map((d) => d.decision as TriDecision);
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
    }),
    counts: dayCounts,
    stakes: readStakes(stakes.data, today),
    tri,
    lastWin: win,
    companiesCount: companyRows.length,
    marks,
    collection: { stale: health.stale, lastSuccessAt: health.lastSuccessAt },
  };
}
