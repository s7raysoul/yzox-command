import { ChevronRight, CircleAlert, ExternalLink, FilePlus2, Hourglass, Newspaper, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import type { Analysis } from "@/analysis/prompt";
import { companyMarksFrom } from "@/brand/company-marks";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Cote } from "@/components/ui/cote";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Notice } from "@/components/ui/notice";
import { PageCartouche } from "@/components/ui/page-cartouche";
import { Panel, listClass, rowClass } from "@/components/ui/panel";
import { SCORE_LABELS } from "@/components/ui/score";
import { Tag } from "@/components/ui/tag";
import type { FileReport } from "@/dossiers/files";
import type { DossierExtraction } from "@/dossiers/schema";
import type { EstimatePosition } from "@/estimates/positions";
import { dateDuChiffrageReussi, texteDuDernierEchec } from "@/estimates/reservation";
import { clePoste } from "@/estimates/saisie";
import { requireUser } from "@/lib/auth";
import { longDateTime, relativeDateTime, shortDate, todayZurich } from "@/lib/format";
import { originHref, originParam } from "@/lib/origins";
import { officialReference, vaudFaoNumber } from "@/lib/references";
import { CFC_LABELS, SOURCE_LABELS } from "@/lib/referentiels";
import { displayHeading } from "@/lib/sentence-case";
import { UUID_RE } from "@/lib/validation";
import { buildingSummary } from "@/places/regbl-codes";
import { placeIsStale, readPlace, schedulePlaceRefresh } from "@/places/store";
import { QUOTE_STALE_MS } from "@/quotes/limits";
import { shortCompanyName } from "@/lib/libelles";
import { DossierFiche } from "@/app/(app)/_offre/dossier-fiche";
import { DossierUpload } from "@/app/(app)/_offre/dossier-upload";
import { EstimateTable, type EstimateRow } from "@/app/(app)/_bordereau/estimate-table";
import { EstimateUpload } from "@/app/(app)/_bordereau/estimate-upload";
import { LieuAutour, readNearby } from "@/app/(app)/_lieu/lieu-autour";
import { LieuBatiment } from "./lieu-batiment";
import { LieuEntete } from "@/app/(app)/_lieu/lieu-entete";
import { LieuEntreprises, type LieuCompany } from "./lieu-entreprises";
import { LieuRefresh } from "@/app/(app)/_lieu/lieu-refresh";
import { ProjectNotes } from "./notes";
import { decisionPastille } from "@/triage/liasses";
import { decisionPour, type LigneTri } from "@/triage/decisions-lues";
import { texteSuppressionsParEntreprise } from "@/app/(app)/_decisions/reprise";
import { bilanDeLAnnulation } from "@/app/(app)/_decisions/reprise-serveur";
import { RAISONS_ECART } from "@/chantiers/chantiers";
import { TriageDecisionProvider, type DecisionEntreprise } from "./triage-decision";
import { lienDuDevis } from "@/quotes/lien-du-devis";

// Une confiance est une lecture de l'IA, pas un fait passé : jamais le vert et la coche d'« Envoyé ».
const CONFIDENCE_LABELS: Record<string, { label: string; tone: BadgeTone }> = {
  haute: { label: "Confiance haute", tone: "neutral" },
  moyenne: { label: "Confiance moyenne", tone: "neutral" },
  faible: { label: "Confiance faible", tone: "neutral" },
};

const PROCESS_TYPES: Record<string, string> = {
  open: "Procédure ouverte",
  selective: "Procédure sélective",
  invitation: "Procédure sur invitation",
  direct: "Gré à gré",
};
const YES_NO: Record<string, string> = { yes: "Oui", no: "Non" };

// Un message commun réunit 5 entreprises au plus (comme le tri).
const MAX_MESSAGE_COMPANIES = 5;

// Titre long : plus de trois lignes en 28/36 au téléphone (environ 26 caractères par ligne à 375 px).
const LONG_HEADING = 80;

/** Statut d'un devis sur plans dans la liste de la fiche : une lecture « en cours » depuis trop longtemps a été interrompue. */
function quoteStatus(q: { status: string; updated_at: string; sent_at: string | null; accepted_at: string | null }) {
  const stale = q.status === "processing" && Date.now() - Date.parse(q.updated_at) > QUOTE_STALE_MS;
  if (q.status === "error" || stale) return { label: "Échec", tone: "danger" as const };
  if (q.status === "processing") return { label: "Lecture en cours", tone: "neutral" as const, dot: true };
  if (q.accepted_at) return { label: "Accepté", tone: "success" as const };
  if (q.sent_at) return { label: "Envoyé", tone: "success" as const };
  return { label: "Prêt", tone: "neutral" as const };
}

type Raw = Record<string, unknown>;

/** Lit un champ imbriqué de l'annonce simap ; les textes multilingues sont pris en français. */
function rawValue(raw: unknown, path: string): string | null {
  let value: unknown = raw;
  for (const key of path.split(".")) {
    if (value == null || typeof value !== "object") return null;
    value = (value as Raw)[key];
  }
  if (value && typeof value === "object" && "fr" in (value as Raw)) {
    const m = value as Record<string, string | null>;
    value = m.fr ?? m.de ?? m.it ?? m.en;
  }
  if (typeof value === "string") return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() || null;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return null;
}

function clip(text: string | null, max: number) {
  return text && text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Positions du chiffrage pour le navigateur : textes raccourcis, champs utiles seulement. */
function estimateRows(positions: EstimatePosition[]): EstimateRow[] {
  return positions.map((p) => ({
    cle: clePoste(p),
    row: p.row,
    position: clip(p.position, 20),
    designation: clip(p.designation, 300) ?? "",
    context: clip(p.context, 120),
    quantity: p.quantity,
    unit: p.unit,
    itemLabel: clip(p.item_label, 120),
    unitPrice: p.unit_price,
    total: p.total,
    confidence: p.confidence,
    note: clip(p.note, 160),
    edited: p.edited === true,
  }));
}

/** Le projet, lu une fois pour la page et son titre d'onglet (cache de React). */
const loadProject = cache(async (id: string) => {
  const { supabase } = await requireUser();
  const { data } = await supabase.from("projects").select("*, project_analyses(*)").eq("id", id).maybeSingle();
  return data;
});

/**
 * Préchargement par le navigateur (Sec-Purpose ou Purpose « prefetch ») : rien n'est lu pour une page que personne ne regarde
 * encore. Le préchargement d'un lien par le routeur de Next ne rend jamais cette page (il s'arrête au squelette de
 * (app)/loading.tsx), et Next 16 cache son en-tête Next-Router-Prefetch à headers().
 */
function isPrefetch(requestHeaders: Headers) {
  return /prefetch/i.test(requestHeaders.get("sec-purpose") ?? requestHeaders.get("purpose") ?? "");
}

/** « CAMAC 230457 », « FRIAC 2026-1-1234 » ; un n° de dossier genevois seul, comme le cartouche de la carte du Tri. */
function cartoucheReference(reference: { label: string; value: string } | null) {
  if (!reference) return null;
  return reference.label === "N° de dossier" ? reference.value : `${reference.label.replace(/^N°\s*/, "")} ${reference.value}`;
}

/** Valeur absente d'une case « objet » : en gris, comme le cartouche de la carte du Tri. */
function missing(text: string) {
  return <span className="text-muted">{text}</span>;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const project = UUID_RE.test(id) ? await loadProject(id) : null;
  if (!project) return { title: "Page introuvable" };
  return { title: [displayHeading(project, { max: 60 }), project.commune?.trim()].filter(Boolean).join(", ") };
}

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ chiffrage?: string | string[]; depuis?: string | string[]; liste?: string | string[] }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!UUID_RE.test(id)) notFound();
  const chiffrage = typeof query.chiffrage === "string" ? query.chiffrage : undefined;
  const { supabase, user } = await requireUser();
  const zurichToday = todayZurich();

  const [
    project,
    { data: matches },
    { data: dossier },
    { data: companies },
    { data: drafts },
    { data: estimates },
    { data: notes },
    { data: quotes },
    { data: triage },
    { data: contact },
    place,
    { data: nearbyRow },
  ] = await Promise.all([
    loadProject(id),
    supabase.from("project_matches").select("company_id, score, reason").eq("project_id", id).order("score", { ascending: false }),
    supabase.from("tender_dossiers").select("*").eq("project_id", id).maybeSingle(),
    supabase.from("companies").select("id, name, is_active, mark_letters, cfc_codes").order("name"),
    supabase.from("offer_drafts").select("company_id, kind, status, channel, sent_at, sent_via, updated_at, contact_id").eq("project_id", id),
    supabase.from("estimates").select("id, company_id, updated_at").eq("project_id", id).order("updated_at", { ascending: false }),
    supabase
      .from("project_notes")
      .select("id, body, created_at, author_id, profiles(full_name)")
      .eq("project_id", id)
      .order("created_at", { ascending: false })
      .limit(100),
    // Devis sur plans ouverts depuis cette fiche (bouton « Devis sur plans »), copies comprises.
    supabase
      .from("quotes")
      .select("id, company_id, number, title, status, created_at, updated_at, sent_at, accepted_at, companies(name)")
      .eq("project_id", id)
      .order("created_at", { ascending: false })
      .limit(50),
    // Décision du tri (partagée par l'équipe) et message commun du chantier.
    // Décisions du Tri, une par entreprise (ou pour tout le chantier : ancien Tri).
    supabase
      .from("project_company_triage")
      .select("project_id, company_id, decision, cochees, reason, note, snooze_until, snooze_until_permit, decided_at")
      .eq("project_id", id),
    supabase.from("project_contacts").select("id, status, sent_at, company_ids").eq("project_id", id).maybeSingle(),
    // Faits publics du lieu (cache, jamais un service extérieur) et dossiers voisins (base locale).
    readPlace(supabase, id),
    supabase.rpc("place_nearby", { p_project: id, p_today: zurichToday }),
  ]);
  if (!project) notFound();

  // Origine de la fiche (`?depuis=`, et la liste de Projets restituée) : le retour y mène, les pages ouvertes d'ici la gardent.
  const depuis = typeof query.depuis === "string" ? query.depuis : null;
  const origin = originHref(depuis, typeof query.liste === "string" ? query.liste : null);
  const back = origin ? { href: origin.href, label: origin.label } : { href: "/projets", label: "Chantiers" };
  // originParam garde l'identifiant (architecte:<uuid>) : la page suivante revient à la même fiche d'architecte.
  const originQuery = origin ? new URLSearchParams({ depuis: originParam(depuis) ?? origin.origin }) : null;
  if (originQuery && origin?.origin === "projets" && origin.href.includes("?")) originQuery.set("liste", origin.href.slice(origin.href.indexOf("?") + 1));
  const contactHref = `/projets/${id}/contact${originQuery ? `?${originQuery}` : ""}`;
  // Un brouillon ouvert depuis l'accueil ou À valider y revient lui-même ; ouvert d'ici, il revient à cette fiche.
  const draftQuery = originQuery && origin?.origin !== "accueil" && origin?.origin !== "a-valider" ? `?${originQuery}` : "";

  // Lieu : coordonnées publiées en Suisse (lat et lon ne sont calculées que là), sinon ni image, ni lecture, ni voisins.
  const geo = project.lat != null && project.lon != null ? { lat: project.lat, lon: project.lon } : null;
  const point = geo && project.lv95_east != null && project.lv95_north != null ? { east: project.lv95_east, north: project.lv95_north } : null;
  // Cache lu à d'autres coordonnées (collecte corrigée) : ses faits ne sont pas ceux de ce point, il est relu. Lecture en
  // « erreur » : rien n'est montré, même ce que l'autre service a donné (échec silencieux, relue au plus tôt le lendemain).
  const placeFacts =
    place && point && place.status !== "erreur" && Math.abs(place.point.east - point.east) <= 0.05 && Math.abs(place.point.north - point.north) <= 0.05
      ? place
      : null;
  // Lecture après la réponse (after), jamais pendant le rendu ; une par rendu, aucune pour un préchargement.
  const stale = point !== null && placeIsStale(place, point);
  const prefetch = stale && isPrefetch(await headers());
  const scheduled = point !== null && stale && !prefetch && schedulePlaceRefresh(id, point, { prefetch });
  // Cache à relire : les deux cadres restent réservés, aussi quand la lecture d'un rendu précédent est encore en cours (le
  // nouveau rendu de 3 s la trouve alors dans l'ensemble en mémoire, et rien n'est replanifié).
  const placePending = stale && !prefetch && !placeFacts?.parcel;
  const nearby = point ? readNearby(nearbyRow) : null;

  // Entreprises concernées d'abord (par pertinence), puis les autres entreprises actives.
  const matchScores = new Map((matches ?? []).map((m) => [m.company_id, m.score ?? 0]));
  const matchReasons = new Map((matches ?? []).map((m) => [m.company_id, m.reason]));
  const draftByCompany = new Map((drafts ?? []).map((d) => [d.company_id, d]));
  const offerCompanies = (companies ?? [])
    .filter((c) => c.is_active)
    .sort((a, b) => (matchScores.get(b.id) ?? 0) - (matchScores.get(a.id) ?? 0));
  const marks = companyMarksFrom(companies ?? []);

  const analysis = (Array.isArray(project.project_analyses) ? project.project_analyses[0] : project.project_analyses) ?? null;
  const trades = (analysis?.trades ?? []) as Analysis["trades"];
  const companyNames = new Map((companies ?? []).map((c) => [c.id, c.name]));
  const commune = project.commune?.trim() || null;
  const detail = (project.raw as Raw | null)?.detail;
  const isTender = project.kind === "appel_offres";

  // Pertinence pour des entreprises désactivées : absentes de la liste des offres, rappelées dessous.
  const otherMatches = (matches ?? []).filter((m) => !offerCompanies.some((c) => c.id === m.company_id) && companyNames.has(m.company_id ?? ""));

  // Entreprises d'un message commun déjà créé : les pertinentes, dans l'ordre du tri (score, puis nom).
  const byRelevance = (min: number, unsentOnly = false) =>
    offerCompanies
      .filter((c) => (matchScores.get(c.id) ?? 0) >= min && !(unsentOnly && draftByCompany.get(c.id)?.status === "envoye"))
      .sort((a, b) => (matchScores.get(b.id) ?? 0) - (matchScores.get(a.id) ?? 0) || a.name.localeCompare(b.name, "fr"))
      .slice(0, MAX_MESSAGE_COMPANIES);
  // Le message commun ne reprend pas une entreprise qui a déjà écrit pour ce chantier (« Garder » l'écarte aussi).
  const messageCompanies = byRelevance(2, true);
  // Message commun : proposé dès que deux entreprises pertinentes n'ont pas encore écrit, ou rappelé s'il existe déjà (enquêtes seulement).
  const activeContact = contact && contact.status !== "ignore" ? contact : null;
  // Projet écarté ou reporté : rien à préparer tant que la décision n'est pas annulée (ligne « Décision »).
  // Décisions du Tri, entreprise par entreprise : celle de chaque entreprise concernée (sa ligne, sinon celle de tout le
  // chantier) ; une entreprise qui l'a écarté ou reporté n'est pas proposée pour une lettre.
  const lignesTri = (triage ?? []) as LigneTri[];
  const concerneesTri = [...new Set([...offerCompanies.map((c) => c.id), ...lignesTri.flatMap((l) => (l.company_id ? [l.company_id] : []))])];
  const decisionDe = (companyId: string) => decisionPour(lignesTri, companyId);
  // « Annuler la décision » : le même bilan que « Remettre à trier », pour tout le groupe (ce qu'il supprime, ou son refus).
  const annulation = await bilanDeLAnnulation(supabase, project.id, lignesTri.length > 0);
  const decisionsEntreprises: DecisionEntreprise[] = concerneesTri.flatMap((companyId) => {
    const d = decisionDe(companyId);
    // La ligne pour tout le chantier ne vaut que pour les entreprises pertinentes (score 2 ou plus), comme le rail.
    if (!d || d.decision === "non_retenue" || (d.ligne.company_id === null && (matchScores.get(companyId) ?? 0) < 2)) return [];
    const l = d.ligne;
    return [
      {
        nom: companyNames.get(companyId) ?? "Une entreprise",
        texte: decisionPastille(
          { decision: l.decision, snoozeUntil: l.snooze_until ?? null, snoozePermit: l.snooze_until_permit === true, decidedAt: l.decided_at ?? null },
          zurichToday,
          l.reason && RAISONS_ECART[l.reason] ? RAISONS_ECART[l.reason].toLowerCase() : null,
        ),
        note: l.decision === "ecarter" ? (l.note ?? null) : null,
      },
    ];
  });
  const setAsideFor = (companyId: string) => ["ecarter", "plus_tard"].includes(decisionDe(companyId)?.decision ?? "");
  // Une lettre par entreprise (décision du patron, 15.11.2026) : seul un message commun déjà créé est encore montré.
  const commonMessage = !isTender && activeContact !== null;
  // Bouton principal : le message commun s'il est proposé, sinon l'entreprise la plus concernée sans brouillon.
  // Une lettre ou une offre ne naît que d'un chantier gardé pour l'entreprise (décision du patron, 15.11.2026).
  const gardeFor = (companyId: string) => decisionDe(companyId)?.decision === "garder";
  const primaryCompanyId =
    commonMessage
      ? undefined
      : offerCompanies.find((c) => !draftByCompany.has(c.id) && !setAsideFor(c.id) && gardeFor(c.id) && (matchScores.get(c.id) ?? 0) >= 2)?.id;
  // Entreprises concernées (pertinence ou brouillon) ; les autres passent sous « Autres entreprises ».
  const isListed = (c: { id: string }) => (matchScores.get(c.id) ?? 0) > 0 || draftByCompany.has(c.id);
  const toLine = (c: { id: string; name: string }): LieuCompany => {
    const mark = marks.get(c.id);
    return {
      id: c.id,
      name: c.name,
      short: mark?.short ?? shortCompanyName(c.name),
      letters: mark?.letters ?? "?",
      material: mark?.material ?? "generique",
      score: matchScores.get(c.id) ?? null,
      reason: matchReasons.get(c.id) ?? null,
      draft: draftByCompany.get(c.id) ?? null,
      draftHref: `/projets/${id}/offre/${c.id}${draftQuery}`,
      garde: gardeFor(c.id),
    };
  };
  const listedCompanies = offerCompanies.filter(isListed).map(toLine);
  const hiddenCompanies = offerCompanies.filter((c) => !isListed(c)).map(toLine);
  const primaryCompany = offerCompanies.find((c) => c.id === primaryCompanyId);

  // Aide au chiffrage (appels d'offres) : entreprise choisie dans l'adresse, sinon celle du dernier chiffrage, sinon la plus concernée.
  const estimateCompanyId = isTender
    ? (offerCompanies.find((c) => c.id === chiffrage) ?? offerCompanies.find((c) => c.id === estimates?.[0]?.company_id) ?? offerCompanies[0])?.id
    : undefined;
  const sameSpotIds = nearby?.sameSpot.map((s) => s.id) ?? [];
  const [[priceCounts, estimate], sameSpot] = await Promise.all([
    estimateCompanyId
      ? Promise.all([
          Promise.all(
            offerCompanies.map(async (c) => {
              const { count } = await supabase.from("price_items").select("id", { count: "exact", head: true }).eq("company_id", c.id);
              return count ?? 0;
            }),
          ),
          supabase
            .from("estimates")
            .select("id, status, file_name, positions, total, truncated, error, updated_at, lue_le:lecture->>lue_le")
            .eq("project_id", project.id)
            .eq("company_id", estimateCompanyId)
            .maybeSingle()
            .then(({ data }) => data),
        ])
      : Promise.resolve([[] as number[], null] as const),
    // Titres des dossiers déjà déposés au même point (« Autour, ce mois-ci »).
    sameSpotIds.length > 0
      ? supabase
          .from("projects")
          .select("id, title, description, nature, commune, project_analyses(summary)")
          .in("id", sameSpotIds)
          .then(({ data }) => data ?? [])
      : Promise.resolve([]),
  ]);
  // S-1 : un chiffrage resté « terminé » après un échec le dit en tête, avec le fichier et la date du tableau montré.
  const dernierEchec = estimate ? texteDuDernierEchec(estimate) : null;
  const sameSpotHeadings = new Map(sameSpot.map((p) => [p.id, displayHeading(p)]));

  const reference = officialReference(project);
  const noticeFacts: [string, React.ReactNode][] = isTender
    ? [
        [reference?.label ?? "N° simap", reference?.value ?? null],
        ["Adjudicateur", project.contracting_authority],
        ["Adresse", [rawValue(detail, "project-info.procOfficeAddress.street"), rawValue(detail, "project-info.procOfficeAddress.city")].filter(Boolean).join(", ") || null],
        ["Téléphone", rawValue(detail, "project-info.procOfficeAddress.phone")],
        ["E-mail", project.contact_email],
        ["Procédure", PROCESS_TYPES[rawValue(detail, "procurement.processType") ?? ""] ?? null],
        ["Code CPV", project.nature],
        ["Délai de remise des offres", longDateTime(project.offer_deadline)],
        ["Sous-traitance", YES_NO[rawValue(detail, "terms.subContractorAllowed") ?? ""] ?? null],
        ["Remarque sous-traitance", rawValue(detail, "terms.subContractorNote")],
        ["Consortium", YES_NO[rawValue(detail, "terms.consortiumAllowed") ?? ""] ?? null],
        ["Variantes", YES_NO[rawValue(detail, "procurement.variants") ?? ""] ?? null],
        ["Offres partielles", YES_NO[rawValue(detail, "procurement.partialOffers") ?? ""] ?? null],
        ["Remise de l'offre", rawValue(detail, "project-info.offerSpecificNote")],
        ["Voies de recours", rawValue(detail, "terms.remediesNotice")],
      ]
    : [
        [reference?.label ?? "N° de dossier", reference?.value ?? null],
        ["N° FAO (dossier communal)", project.source === "vd_camac" ? vaudFaoNumber(project.raw) : null],
        ["Commune", commune],
        ["Adresse", project.address],
        ["Parcelle", project.parcel],
        ["Nature", project.nature],
        ["Requérant", project.applicant],
        ["Propriétaire", project.owner],
        [
          "Architecte / auteur des plans",
          project.architect && project.architect_id ? (
            <Link href={`/architectes/${project.architect_id}`} className="font-medium text-accent hover:underline">
              {project.architect}
            </Link>
          ) : (
            project.architect
          ),
        ],
        ["Adresse de l'architecte", project.architect_contact],
        [
          "Enquête publique",
          project.inquiry_start ? `du ${shortDate(project.inquiry_start, zurichToday)} au ${shortDate(project.inquiry_end, zurichToday) ?? "?"}` : null,
        ],
      ];

  const parcelNumber = placeFacts?.parcel?.number ?? project.parcel?.trim().replace(/^parcelle\s+/i, "") ?? null;
  const summary = placeFacts?.building ? buildingSummary(placeFacts.building) : null;
  const cartoucheRef = cartoucheReference(reference);
  const heading = displayHeading(project);

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageCartouche
        back={back}
        media={
          point && geo ? (
            <LieuEntete geo={geo} point={point} commune={commune} parcel={placeFacts?.parcel ?? null} pending={placePending} layout="desktop" />
          ) : undefined
        }
        title={
          // Titre entier ; au téléphone, un titre long passe en 24/30, pour que « Pour vos entreprises » reste dans le premier écran.
          <span className={cn("block", heading.length > LONG_HEADING && "max-lg:text-page-sm")}>{heading}</span>
        }
        meta={
          <Meta>
            <Tag kind={project.kind} />
            <MetaItem icon={<Newspaper aria-hidden />} title="Source de la publication">
              {SOURCE_LABELS[project.source]}
            </MetaItem>
            {project.official_url && (
              <a
                href={project.official_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-(--control-h) items-center gap-1.5 font-medium text-accent hover:underline pointer-fine:min-h-0 [&_.lucide]:size-[15px]"
              >
                <ExternalLink aria-hidden />
                Source officielle
                <span className="sr-only">(nouvel onglet)</span>
              </a>
            )}
          </Meta>
        }
        actions={
          // Ancre #plans : « Plan publié » de la carte du Tri (Neuchâtel) mène ici, au devis sur les plans publiés.
          <ButtonLink id="plans" href={`/devis/nouveau?projet=${project.id}`} icon={<FilePlus2 aria-hidden />} className="scroll-mt-24">
            Devis sur plans
          </ButtonLink>
        }
        cells={[
          { label: "Commune", kind: "objet", value: [commune, project.canton].filter(Boolean).join(", ") || missing("Non publiée") },
          { label: "Dossier", kind: "objet", value: cartoucheRef ?? missing("Non publié") },
          { label: "Parcelle", kind: "objet", value: parcelNumber || missing("Non publiée") },
        ]}
        below={
          <>
            <Cote
              start={project.published_on}
              end={isTender ? project.offer_deadline : project.inquiry_end}
              endTime={isTender ? project.offer_deadline : null}
              endLabel={isTender ? "Délai d'offre" : "Fin d'enquête"}
              startLabel={project.canton === "GE" && !isTender ? "Déposé le" : undefined}
              today={zurichToday}
            />
            {/* Au téléphone, « Ce qui existe sur la parcelle » passe sous toute la colonne principale : sa version courte arrive ici, avant les entreprises. */}
            {summary && <p className="text-small text-fg-2 xl:hidden">{summary}</p>}
          </>
        }
        label="Le lieu en bref"
      />
      {scheduled && <LieuRefresh />}

      {/* Deux colonnes dès 1280 px : en dessous, la colonne principale serait trop étroite à côté du menu. */}
      <div className="grid items-start gap-6 xl:grid-cols-12 xl:gap-8">
        <div className="min-w-0 space-y-6 xl:col-span-8 xl:space-y-8">
          {/* Décision du tri : la ligne « Décision » du panneau et la barre du pouce, dernier enfant de cette colonne, partagent son état. */}
          <TriageDecisionProvider
            projectId={project.id}
            decisions={decisionsEntreprises}
            suppression={texteSuppressionsParEntreprise(annulation.suppressions ?? [], (companyId) => companyNames.get(companyId) ?? "une entreprise")}
            reprise={annulation.reprise}
            refus={annulation.refus}
          >
            <LieuEntreprises
              projectId={project.id}
              tender={isTender}
              dossierDone={dossier?.status === "done"}
              today={zurichToday}
              common={commonMessage ? { contact: activeContact, companyIds: messageCompanies.map((c) => c.id), href: contactHref } : null}
              primary={primaryCompany ? toLine(primaryCompany) : null}
              listed={listedCompanies}
              hidden={hiddenCompanies}
              garderEnBarre={false}
              disabledNote={
                otherMatches.length > 0
                  ? `Aussi pertinent pour des entreprises désactivées : ${otherMatches
                      .map((m) => `${companyNames.get(m.company_id ?? "")} (${SCORE_LABELS[m.score ?? 1]?.toLowerCase()})`)
                      .join(", ")}.`
                  : null
              }
            />

            {/* Au téléphone, les images viennent après l'action de la fiche ; dès 1024 px, elles sont dans l'en-tête. */}
            {point && geo && (
              <LieuEntete geo={geo} point={point} commune={commune} parcel={placeFacts?.parcel ?? null} pending={placePending} layout="phone" />
            )}

            {quotes && quotes.length > 0 && (
              <Panel title="Devis sur plans" description="Devis établis depuis ce projet." flush>
                <ul className={cn(listClass, "border-t border-line")}>
                  {quotes.map((q) => {
                    const status = quoteStatus(q);
                    return (
                      <li key={q.id}>
                        <Link href={lienDuDevis(q.id)} className={rowClass}>
                          <div className="min-w-0 flex-1">
                            <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                              <p className="min-w-0 font-medium break-words text-fg">{q.companies?.name ?? companyNames.get(q.company_id)}</p>
                              <Badge tone={status.tone} dot={status.dot}>
                                {status.label}
                              </Badge>
                            </div>
                            <Meta className="mt-1">
                              <MetaItem kind="reference">N° {q.number}</MetaItem>
                              <MetaItem kind="date">Créé le {shortDate(q.created_at, zurichToday)}</MetaItem>
                            </Meta>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </Panel>
            )}

            <Panel title={isTender ? "Annonce publique" : "Avis d'enquête"}>
              <div className="space-y-5">
                {project.description && <p className="max-w-[72ch] whitespace-pre-line text-fg-2">{project.description}</p>}
                <dl className="grid gap-x-6 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)] sm:gap-y-3">
                  {noticeFacts
                    .filter(([, value]) => value)
                    .map(([label, value]) => (
                      <div key={label} className="contents">
                        <dt className="text-small text-muted sm:text-body">{label}</dt>
                        <dd className="mb-3 min-w-0 break-words text-fg tabular-nums sm:mb-0">{value}</dd>
                      </div>
                    ))}
                </dl>
              </div>
            </Panel>
          </TriageDecisionProvider>
        </div>

        <aside className="min-w-0 space-y-6 xl:col-span-4 xl:space-y-8">
          <LieuBatiment place={placeFacts} />
          {nearby && <LieuAutour projectId={project.id} nearby={nearby} headings={sameSpotHeadings} today={zurichToday} />}
          <Panel title="Analyse IA">
            <div className="space-y-4">
              {analysis?.summary ? <p className="text-fg-2">{analysis.summary}</p> : <p className="text-muted">Pas encore analysé.</p>}
              {trades.length > 0 && (
                <details className="group">
                  <summary className="inline-flex min-h-(--control-h) cursor-pointer list-none items-center gap-1.5 text-small font-medium text-fg-2 hover:text-fg pointer-fine:min-h-8 [&::-webkit-details-marker]:hidden">
                    <ChevronRight className="size-4 text-muted transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden />
                    Tous les métiers lus par l&apos;IA ({trades.length})
                  </summary>
                  <ul className="mt-2 divide-y divide-line">
                    {trades.map((t) => {
                      const confidence = CONFIDENCE_LABELS[t.confidence] ?? { label: `Confiance ${t.confidence}`, tone: "neutral" as const };
                      return (
                        <li key={t.cfc} className="py-2.5 first:pt-0 last:pb-0">
                          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                            <span className="font-medium text-fg">{CFC_LABELS[t.cfc] ?? `CFC ${t.cfc}`}</span>
                            <Badge tone={confidence.tone}>{confidence.label}</Badge>
                          </div>
                          {t.reason && <p className="mt-0.5 text-small text-muted">{t.reason}</p>}
                        </li>
                      );
                    })}
                  </ul>
                </details>
              )}
            </div>
          </Panel>
        </aside>
      </div>

      {isTender && (
        <Panel
          id="dossier"
          title="Dossier d'appel d'offres"
          description={
            dossier?.status === "done"
              ? `Fiche établie par l'IA ${relativeDateTime(dossier.updated_at, zurichToday)}. Vérifiez les points décisifs dans les documents.`
              : "L'IA lit le dossier complet et en fait une fiche : dates, critères, pièces à fournir, points d'attention."
          }
        >
          {dossier?.status === "done" && dossier.extraction ? (
            <div className="space-y-6">
              <DossierFiche
                fiche={dossier.extraction as unknown as DossierExtraction}
                files={(dossier.files ?? []) as unknown as FileReport[]}
                today={zurichToday}
              />
              <div className="border-t border-line pt-5">
                <DossierUpload projectId={project.id} replace />
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {dossier?.status === "processing" && (
                <Notice icon={<Hourglass aria-hidden />}>
                  Lecture du dossier en cours, commencée {relativeDateTime(dossier.updated_at, zurichToday)}. Rechargez la page dans un moment.
                </Notice>
              )}
              {dossier?.status === "error" && (
                <Notice tone="danger" icon={<CircleAlert aria-hidden />}>
                  Échec de la lecture : {dossier.error}
                </Notice>
              )}
              <ol className="space-y-3">
                <Step number={1}>
                  Ouvrez l&apos;appel d&apos;offres sur{" "}
                  {project.official_url ? (
                    <a href={project.official_url} target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
                      simap.ch
                    </a>
                  ) : (
                    "simap.ch"
                  )}
                  , connecté à votre compte, et téléchargez le dossier.
                </Step>
                <Step number={2}>Déposez le fichier ZIP (ou les PDF) ci-dessous : l&apos;IA lit tout et remplit la fiche.</Step>
              </ol>
              <DossierUpload projectId={project.id} />
            </div>
          )}
        </Panel>
      )}

      {isTender && estimateCompanyId && (
        <Panel
          id="chiffrage"
          title="Aide au chiffrage"
          description="Déposez la série de prix de l'appel d'offres : l'IA retrouve chaque position dans la bibliothèque de prix de l'entreprise. Elle n'invente aucun prix : une position sans équivalent reste à chiffrer."
        >
          <div className="space-y-6">
            <EstimateUpload
              projectId={project.id}
              companies={offerCompanies.map((c, i) => ({ id: c.id, name: c.name, priceCount: priceCounts[i] ?? 0 }))}
              selectedId={estimateCompanyId}
            />
            {estimate && (
              <div className="space-y-4 border-t border-line pt-5">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-small text-muted">
                  <MetaItem kind="reference">{estimate.file_name}</MetaItem>
                  <MetaItem kind="date">
                    {/* Chiffré : la date du chiffrage réussi (sa lecture), jamais celle d'une tentative ratée. */}
                    {estimate.status === "done" ? "Chiffré" : "Déposé"}{" "}
                    {relativeDateTime(estimate.status === "done" ? (dateDuChiffrageReussi(estimate) ?? estimate.updated_at) : estimate.updated_at, zurichToday)}
                  </MetaItem>
                </div>
                {dernierEchec && (
                  <Notice tone="danger" icon={<CircleAlert aria-hidden />}>
                    {dernierEchec}
                  </Notice>
                )}
                {estimate.truncated && (
                  <Notice tone="warning" icon={<TriangleAlert aria-hidden />}>
                    Fichier tronqué : une partie des positions n&apos;a pas été rapprochée.
                  </Notice>
                )}
                {estimate.status === "done" && (
                  <Notice tone="warning" icon={<TriangleAlert aria-hidden />}>
                    Prix indicatifs tirés de votre bibliothèque : à valider par l&apos;entreprise avant toute offre.
                  </Notice>
                )}
                {estimate.status === "processing" && (
                  <Notice icon={<Hourglass aria-hidden />}>Rapprochement en cours. Rechargez la page dans un moment.</Notice>
                )}
                {estimate.status === "error" && (
                  <Notice tone="danger" icon={<CircleAlert aria-hidden />}>
                    Échec du chiffrage : {estimate.error}
                  </Notice>
                )}
                {estimate.status === "done" && (
                  <EstimateTable
                    estimateId={estimate.id}
                    updatedAt={estimate.updated_at}
                    total={estimate.total}
                    rows={estimateRows((estimate.positions ?? []) as unknown as EstimatePosition[])}
                  />
                )}
              </div>
            )}
          </div>
        </Panel>
      )}

      <ProjectNotes projectId={project.id} notes={notes ?? []} userId={user.id} />
    </div>
  );
}

/** Étape numérotée (mode d'emploi court). */
function Step({ number, children }: { number: number; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3 text-fg-2">
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 text-micro font-semibold text-fg-2 tabular-nums ring-1 ring-line ring-inset">
        {number}
      </span>
      <span className="min-w-0 pt-px">{children}</span>
    </li>
  );
}
