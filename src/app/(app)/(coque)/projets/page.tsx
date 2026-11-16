import { Search, SearchX } from "lucide-react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { LIEN_TOUTES, entrepriseAffichee, entrepriseDuLien } from "@/companies/choix";
import { getChoix, getEntrepriseAppareil, getEntreprisesActives } from "@/companies/choix-serveur";
import { Button, ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { inputClass } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { PageCartouche, type CartoucheCell } from "@/components/ui/page-cartouche";
import { Panel, listClass } from "@/components/ui/panel";
import { formatCount } from "@/estimates/numbers";
import { requireUser } from "@/lib/auth";
import { analysisSummary, clockLabel, todayZurich, zurichNowTime } from "@/lib/format";
import { projectLinkFromList } from "@/lib/origins";
import { CANTON_CODES, CANTONS } from "@/lib/referentiels";
import { displayHeading } from "@/lib/sentence-case";
import { UUID_RE } from "@/lib/validation";
import { communeKey } from "@/map/territory";
import { EntrepriseLien } from "@/app/(app)/shell/entreprise-choix";
import { ofName } from "@/app/(app)/tri/labels";
import { MoreRowsFocus, ProjectFilters } from "./project-filters";
import { ProjectRows, type ConcernedCompany, type Etat, type ProjectRowItem } from "./project-rows";
import { lireVisas, panneauxDuRegistre, visaDuChantier } from "@/triage/registre";
import { Registre, type VisaDuJour } from "./registre";

export const metadata: Metadata = { title: "Chantiers" };

const VIEWS = [
  { code: "pertinents", label: "Pertinents" },
  { code: "ferment", label: "Ferment d'ici 7 jours" },
  { code: "nouveaux", label: "Collectés aujourd'hui" },
  { code: "tous", label: "Tous" },
] as const;
type View = (typeof VIEWS)[number]["code"];
const DEFAULT_VIEW: View = "pertinents";

const KINDS = [
  { code: "enquete", label: "Mises à l'enquête" },
  { code: "appel_offres", label: "Appels d'offres" },
] as const;

// Registre (?etat=) : les 5 états de project_overview, dans l'ordre fixe des pastilles. « Dans la file » et non « À trier » :
// la pastille du Tri compte des décisions (22), le registre la file entière (885).
const ETATS: readonly { code: Etat; label: string; vide: string }[] = [
  { code: "a_trier", label: "Dans la file", vide: "Aucun chantier dans la file." },
  { code: "fermes_sans_decision", label: "Fermés sans décision", vide: "Aucun chantier fermé sans décision ces 7 derniers jours." },
  { code: "ecartes", label: "Écartés", vide: "Aucun chantier écarté." },
  { code: "plus_tard", label: "Plus tard", vide: "Aucun chantier pour plus tard." },
  { code: "gardes", label: "Gardés", vide: "Aucun chantier gardé." },
];
// Onglets où les visas du jour de cette règle s'affichent en tête de liste.
const VISA_REGLE: Partial<Record<Etat, "autre_metier" | "sans_contact">> = { ecartes: "autre_metier", plus_tard: "sans_contact" };

// Même bornes que src/lib/origins.ts (retour de la fiche vers la liste) et que project_overview (300 lignes au plus).
const PAGE = 30;
const MAX_ROWS = 300;
const MAX_TEXT = 80;
// Identifiants par requête : 100 UUID tiennent largement dans l'adresse d'une requête PostgREST.
const CHUNK = 100;

const PROJECT_FIELDS = "id, kind, canton, commune, title, nature, description, published_on, inquiry_end, offer_deadline, project_analyses(summary)";

type SearchParams = Record<string, string | string[] | undefined>;
/**
 * État de la liste lu dans l'adresse, valeurs contrôlées (§ 3.11 : la fonction reçoit des valeurs sûres). lien : l'entreprise
 * de l'adresse (« toutes » ou l'identifiant d'une active), gardée dans les liens de la liste ; sans lien, le choix de
 * l'appareil donne l'entreprise et aucun lien ne l'écrit.
 */
type ListState = { vue?: View; etat?: Etat; lien?: string; type?: string; canton?: string; commune?: string; q?: string; n?: number };
type Overview = {
  counts: Record<View, number>;
  counts_etat: Record<Etat, number> | null;
  /** concernes : chantiers encore sous le visa qui concernent l'entreprise montrée ; null sans entreprise. */
  visas_du_jour: { liasse: string; regle: string; n: number; restants: number; concernes: number | null; decided_at: string; decided_by: string | null }[];
  total: number;
  items: {
    id: string;
    best_score: number | null;
    window_end: string | null;
    decision: string | null;
    reason: string | null;
    snooze_until: string | null;
    snooze_until_permit: boolean | null;
    decided_at: string | null;
    liasse: string | null;
    liasse_regle: string | null;
  }[];
};

function first(value: string | string[] | undefined) {
  return (Array.isArray(value) ? value[0] : value)?.trim() || undefined;
}

/** n : 30, 60, 90… jusqu'à 300 ; toute autre valeur revient à 30 (comme cleanListQuery de src/lib/origins.ts). */
function pageSize(value: string | undefined) {
  const n = value && /^\d{1,3}$/.test(value) ? Number(value) : NaN;
  return n >= PAGE && n <= MAX_ROWS && n % PAGE === 0 ? n : PAGE;
}

/** Adresse de la liste : les filtres gardés, la vue par défaut et 30 lignes omises (une adresse courte se partage mieux). */
function listQuery(state: ListState) {
  const params = new URLSearchParams();
  if (state.vue && state.vue !== DEFAULT_VIEW) params.set("vue", state.vue);
  if (state.etat) params.set("etat", state.etat);
  if (state.lien) params.set("entreprise", state.lien);
  for (const key of ["type", "canton", "commune", "q"] as const) {
    const value = state[key];
    if (value) params.set(key, value);
  }
  if (state.n && state.n > PAGE) params.set("n", String(state.n));
  return params;
}

/** Lien vers la liste avec un changement ; un nouveau filtre repart des 30 premières lignes. */
function listHref(state: ListState, change: Partial<ListState>) {
  const query = listQuery({ ...state, n: undefined, ...change }).toString();
  return query ? `/projets?${query}` : "/projets";
}

function chunks<T>(items: T[], size: number) {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const { supabase } = await requireUser();
  const today = todayZurich();

  const rawView = first(params.vue);
  const view: View = VIEWS.some((v) => v.code === rawView) ? (rawView as View) : DEFAULT_VIEW;
  const rawCanton = first(params.canton);
  const canton = rawCanton && CANTON_CODES.includes(rawCanton) ? rawCanton : undefined;
  const rawKind = first(params.type);
  const kind = KINDS.some((k) => k.code === rawKind) ? rawKind : undefined;
  const commune = first(params.commune)?.slice(0, MAX_TEXT);
  const q = first(params.q)?.slice(0, MAX_TEXT);
  const n = pageSize(first(params.n));
  const rawEtat = first(params.etat);
  const etat = ETATS.find((e) => e.code === rawEtat)?.code;

  // p_registre : les pastilles d'état et les visas du jour sont lus à chaque affichage de la liste (la palette ⌘K ne les lit pas).
  const overviewArgs = {
    p_today: today,
    p_view: view,
    p_canton: canton,
    p_kind: kind,
    p_commune: commune,
    p_q: q,
    p_limit: n,
    p_etat: etat,
    p_registre: true,
  };
  // Entreprise montrée : celle du lien (?entreprise=), sinon celle de l'appareil. La liste part sur le lien et le cookie bruts,
  // en même temps que la lecture des entreprises qui les valide, puis se relit avec l'entreprise validée si elles diffèrent
  // (lien ou cookie d'une entreprise inconnue ou inactive, rare) : aucune lecture en série de plus dans le cas courant.
  const rawLink = Array.isArray(params.entreprise) ? params.entreprise[0] : params.entreprise;
  const guessLink = rawLink === LIEN_TOUTES ? LIEN_TOUTES : rawLink && UUID_RE.test(rawLink) ? rawLink.toLowerCase() : null;
  const guess = entrepriseAffichee(guessLink, await getEntrepriseAppareil());
  const [overviewGuess, actives, choix, communesResult] = await Promise.all([
    supabase.rpc("project_overview", { ...overviewArgs, p_company: guess ?? undefined }),
    getEntreprisesActives(),
    getChoix(),
    // Communes prioritaires (« … d'abord » sous le cartouche) : seule colonne que le choix ne lit pas.
    supabase.from("companies").select("id, communes").eq("is_active", true),
  ]);
  const lien = entrepriseDuLien(params.entreprise, actives);
  const entrepriseId = entrepriseAffichee(lien, choix?.id ?? null);
  const company = entrepriseId ? actives.find((c) => c.id === entrepriseId) : undefined;
  const overviewResult =
    entrepriseId === guess ? overviewGuess : await supabase.rpc("project_overview", { ...overviewArgs, p_company: entrepriseId ?? undefined });
  if (overviewResult.error) throw new Error(`Lecture des projets impossible : ${overviewResult.error.message}`);
  const overview = overviewResult.data as unknown as Overview;

  const ids = overview.items.map((item) => item.id);
  const [projectResults, matchResults] = await Promise.all([
    Promise.all(chunks(ids, CHUNK).map((chunk) => supabase.from("projects").select(PROJECT_FIELDS).in("id", chunk))),
    Promise.all(
      chunks(ids, CHUNK).map((chunk) => supabase.from("project_matches").select("project_id, company_id, score").in("project_id", chunk).gte("score", 1)),
    ),
  ]);
  const failed = [...projectResults, ...matchResults].find((r) => r.error)?.error;
  if (failed) throw new Error(`Lecture des projets impossible : ${failed.message}`);

  // Sceaux des entreprises actives, seules connues de project_matches (lettres calculées avec les inactives pour voisines).
  const marks = new Map(actives.map((c) => [c.id, c]));
  const communes = company ? ((communesResult.data ?? []).find((c) => c.id === company.id)?.communes ?? []) : [];
  const rowsById = new Map(projectResults.flatMap((r) => r.data ?? []).map((p) => [p.id, p]));
  const concerned = new Map<string, ConcernedCompany[]>();
  for (const m of matchResults.flatMap((r) => r.data ?? [])) {
    const mark = m.project_id && m.company_id ? marks.get(m.company_id) : undefined;
    if (!mark || m.score == null) continue;
    const entry = { id: mark.id, short: mark.short, letters: mark.letters, material: mark.material, score: m.score };
    concerned.set(m.project_id!, [...(concerned.get(m.project_id!) ?? []), entry]);
  }

  const state: ListState = { vue: view, etat, lien: lien ?? undefined, type: kind, canton, commune, q, n };
  const fromList = listQuery(state);
  const items = overview.items.flatMap((item) => {
    const project = rowsById.get(item.id);
    return project ? [{ project, windowEnd: item.window_end, item }] : [];
  });
  // Une ligne ne reçoit que ce qu'elle affiche : titre et résumé calculés ici, sans le texte de l'avis.
  const rows: ProjectRowItem[] = items.map(({ project: p, windowEnd, item }, index) => ({
    id: p.id,
    rank: index + 1,
    href: projectLinkFromList(p.id, fromList),
    heading: displayHeading(p),
    summary: p.title ? analysisSummary(p.project_analyses) : null,
    kind: p.kind,
    canton: p.canton,
    place: [p.commune?.trim(), p.canton].filter(Boolean).join(", "),
    published_on: p.published_on,
    inquiry_end: p.inquiry_end,
    offer_deadline: p.offer_deadline,
    window_end: windowEnd,
    companies: concerned.get(p.id) ?? [],
    decision: item.decision
      ? {
          decision: item.decision,
          reason: item.reason,
          snoozeUntil: item.snooze_until,
          snoozePermit: item.snooze_until_permit === true,
          decidedAt: item.decided_at,
          liasse: item.liasse,
          liasseRegle: item.liasse_regle,
        }
      : null,
  }));

  // Visas du jour de la règle de l'onglet, avec leurs chantiers de la liste courante ; les autres lignes suivent. Un visa qui
  // ne couvre plus aucun chantier (tous retriés ou annulés un par un) n'a plus rien à annuler : pas de panneau. Il reste en
  // base, et reparaît si « Annuler » d'un retri lui rend un chantier.
  const visaRegle = etat ? VISA_REGLE[etat] : undefined;
  // Les visas du jour, lus par tri_visas_du_jour : restants, exactement ce que « Annuler la liasse » défait (même après un
  // retrait) ; leurs chantiers ; avec une entreprise, ceux qui la concernent. Avec une entreprise, un visa dont aucun chantier
  // restant ne la concerne n'a pas de panneau (« Annuler la liasse » annulerait ceux des autres sans qu'on les voie).
  const { data: visasBruts, error: visasError } = visaRegle
    ? await supabase.rpc("tri_visas_du_jour", { p_jour: today, ...(company ? { p_company: company.id } : {}) })
    : { data: [], error: null };
  // Une lecture manquée est dite : le registre ne paraît jamais vide à tort (« Annuler la liasse » existe peut-être).
  if (visasError) console.error("Registre : visas du jour illisibles :", visasError.message);
  const visasDuJour = visaRegle ? panneauxDuRegistre(lireVisas(visasBruts), visaRegle, Boolean(company)) : [];
  const deciders = [...new Set(visasDuJour.flatMap((v) => (v.decided_by ? [v.decided_by] : [])))];
  const { data: profiles } = deciders.length ? await supabase.from("profiles").select("id, full_name").in("id", deciders) : { data: [] };
  const nameById = new Map((profiles ?? []).map((pr) => [pr.id, pr.full_name?.trim() || null]));
  // Avec une entreprise, le panneau d'un visa ne prend que ses chantiers à score de 2 ou plus pour elle, ceux que compte sa
  // phrase (concernes) : ses « possibles » de la vue « Tous » restent dans la liste ordinaire, sous leur pastille de décision.
  const pertinents = new Set(overview.items.flatMap((item) => ((item.best_score ?? 0) >= 2 ? [item.id] : [])));
  const visaDe = (r: ProjectRowItem) => (!company || pertinents.has(r.id) ? visaDuChantier(visasDuJour, r.id) : null);
  const visas: VisaDuJour[] = visasDuJour.map((v) => ({
    liasse: v.liasse,
    regle: visaRegle!,
    n: v.n,
    restants: v.restants,
    concernes: v.concernes ?? null,
    heure: clockLabel(zurichNowTime(new Date(v.decided_at))),
    par: v.decided_by ? (nameById.get(v.decided_by) ?? null) : null,
    lignes: rows.filter((r) => visaDe(r) === v.liasse),
    enBloc: v.nouveau_chemin,
  }));
  const listRows = rows.filter((r) => visaDe(r) === null);
  const countsEtat = overview.counts_etat;
  const etatInfo = ETATS.find((e) => e.code === etat);
  // Combinaison vide : l'état choisi et d'autres filtres (vue, type, canton, commune, recherche), comptés pour le texte ;
  // l'entreprise n'est plus un filtre de la page (choix de l'appareil ou lien), elle se dit à part.
  const otherFilters = [view !== DEFAULT_VIEW, kind, canton, commune, q].filter(Boolean).length;
  // Toutes les lignes affichées sont dans les panneaux des visas, sans « Afficher 30 de plus » : pas de panneau vide.
  const listPanel = rows.length === 0 || listRows.length > 0 || overview.total > n;
  const cells: CartoucheCell[] = VIEWS.map((v) => ({
    label: v.label,
    value: formatCount(overview.counts[v.code] ?? 0),
    // La case active rend la liste sans vue (« Pertinents ») ; les autres filtres restent.
    href: listHref(state, { vue: v.code === view ? undefined : v.code }),
    active: v.code === view,
  }));
  const kindLabel = KINDS.find((k) => k.code === kind)?.label;
  const cantonLabel = CANTONS.find((c) => c.code === canton)?.label;
  const viewLabel = VIEWS.find((v) => v.code === view)!.label;
  // Téléphone : les filtres actifs en une phrase à côté du bouton « Filtres ».
  const filterSentence = [viewLabel, company?.name ?? "toutes les entreprises", kindLabel?.toLowerCase() ?? "tous les types", cantonLabel ?? "tous les cantons"].join(
    ", ",
  );
  const activeFilters = [kind, canton].filter(Boolean).length;
  // Graphie de la commune telle qu'enregistrée (« Lancy » pour ?commune=lancy), sinon telle que saisie.
  const communeLabel = commune
    ? (items.map((i) => i.project.commune?.trim()).find((name) => name && communeKey(name) === communeKey(commune)) ?? commune)
    : null;
  const shown = rows.length;
  const more = Math.min(PAGE, overview.total - n);
  // Entreprise montrée : les états vides le disent et mènent à la même liste pour toutes les entreprises (lien, sans changer
  // le choix de l'appareil) ; l'aide sur les métiers et les cantons ne vaut que pour une entreprise venue d'un lien.
  const dansLaListe = company ? `Dans la liste ${ofName(company.short)}.` : null;
  const fromLink = company != null && lien === company.id;
  const toutesHref = listHref(state, { lien: LIEN_TOUTES });
  const voirToutes = company ? (
    <ButtonLink href={toutesHref} size="sm" variant="ghost">
      Voir toutes les entreprises
    </ButtonLink>
  ) : null;
  const sansLienQuery = listQuery({ ...state, lien: undefined }).toString();

  return (
    <div className="space-y-6 lg:space-y-8">
      <PageCartouche
        title="Chantiers"
        label="Chantiers en chiffres"
        cells={cells}
        below={
          lien || (company && communes.length > 0) ? (
            <>
              {lien && <EntrepriseLien lien={lien} sansLien={sansLienQuery ? `/projets?${sansLienQuery}` : "/projets"} />}
              {company && communes.length > 0 && <p className="text-small text-muted">Communes prioritaires de {company.short} d&apos;abord.</p>}
            </>
          ) : undefined
        }
      />

      <div className="space-y-3">
        {countsEtat && (
          <div className="space-y-2">
            {/* Pastilles à la ligne (jamais de défilement) : « Fermés sans décision » se voit sans défiler au téléphone. */}
            <nav aria-label="Filtrer par état" className="flex flex-wrap gap-1.5">
              <EtatPastille href={listHref(state, { etat: undefined })} label="Tous" active={!etat} />
              {ETATS.map((e) => (
                <EtatPastille
                  key={e.code}
                  href={listHref(state, { etat: e.code })}
                  label={e.label}
                  count={countsEtat[e.code] ?? 0}
                  active={e.code === etat}
                />
              ))}
            </nav>
            {etat === "fermes_sans_decision" && (
              <p className="text-small text-muted">Chantiers pertinents dont la fenêtre a fermé ces 7 derniers jours sans aucune décision.</p>
            )}
          </div>
        )}

        <Form action="/projets" role="search" className="flex min-w-0 gap-2">
          {/* La recherche garde la vue et les filtres posés, et repart des 30 premières lignes. */}
          {[...listQuery({ ...state, q: undefined, n: undefined })].map(([key, value]) => (
            <input key={key} type="hidden" name={key} value={value} />
          ))}
          <label htmlFor="projets-recherche" className="sr-only">
            Rechercher un projet, une commune, un n° de dossier
          </label>
          <input
            key={q ?? ""}
            id="projets-recherche"
            type="search"
            name="q"
            defaultValue={q ?? ""}
            maxLength={MAX_TEXT}
            // Texte d'invite court : il tient en entier à 375 px, à côté de la loupe ; le libellé complet reste lu.
            placeholder="Projet, commune, n° de dossier"
            autoComplete="off"
            className={cn(inputClass, "min-w-0 flex-1")}
          />
          <Button type="submit" icon={<Search aria-hidden />} className="max-sm:px-3">
            <span className="max-sm:sr-only">Rechercher</span>
          </Button>
        </Form>

        {communeLabel && (
          <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-small">
            <span className="inline-flex h-7 min-w-0 items-center rounded-full bg-surface-2 px-3 text-fg-2">
              <span className="truncate">
                Commune{" "}: <span className="font-medium text-fg">{communeLabel}</span>
              </span>
            </span>
            <Link
              href={listHref(state, { commune: undefined })}
              className="inline-flex h-(--control-h) items-center rounded-control px-1 font-medium text-accent hover:underline pointer-fine:h-8"
            >
              Retirer<span className="sr-only"> le filtre de commune</span>
            </Link>
          </p>
        )}

        {/* Téléphone et tablette : un bouton « Filtres » et une phrase ; la liste reste près du haut. */}
        <div className="flex min-w-0 items-center gap-3 lg:hidden">
          <ProjectFilters
            values={{ type: kind ?? "", canton: canton ?? "" }}
            kept={[...listQuery({ vue: state.vue, etat, lien: state.lien, commune, q })]}
            activeCount={activeFilters}
            kinds={KINDS.map((k) => ({ value: k.code, label: k.label }))}
            cantons={CANTONS.map((c) => ({ value: c.code, label: c.label }))}
          />
          <p className="min-w-0 text-small text-muted">{filterSentence}.</p>
        </div>

        <div className="max-lg:hidden">
          <div className="grid gap-3 xl:grid-cols-2 xl:gap-8">
            <FilterTabs
              label="Filtrer par type"
              tabs={[
                { href: listHref(state, { type: undefined }), label: "Tous les types", active: !kind },
                ...KINDS.map((k) => ({ href: listHref(state, { type: k.code }), label: k.label, active: kind === k.code })),
              ]}
            />
            <FilterTabs
              label="Filtrer par canton"
              tabs={[
                { href: listHref(state, { canton: undefined }), label: "Tous les cantons", active: !canton },
                ...CANTONS.map((c) => ({ href: listHref(state, { canton: c.code }), label: c.label, active: canton === c.code })),
              ]}
            />
          </div>
        </div>
      </div>

      {visaRegle && visasError && (
        <Notice tone="warning">Les mises de côté en bloc du jour n&apos;ont pas pu être lues : rechargez la page pour les voir et les annuler.</Notice>
      )}
      {visaRegle && !visasError && <Registre key={etat} visas={visas} today={today} entreprise={company?.short ?? null} entrepriseId={company?.id ?? null} />}
      <MoreRowsFocus n={n} />

      {/* overflow-hidden : la bande des lignes extrêmes suit l'arrondi du panneau. */}
      {listPanel && (
        <Panel flush className="overflow-hidden">
          {shown > 0 ? (
            <>
              {listRows.length > 0 && (
                <ul className={listClass}>
                  <ProjectRows rows={listRows} today={today} etat={etat ?? null} />
                </ul>
              )}
              {overview.total > n && (
                <div className="flex flex-col items-center gap-3 border-t border-line px-5 pt-4 pb-2 sm:flex-row sm:justify-between lg:px-6">
                  <p className="text-small text-muted tabular-nums">
                    {formatCount(shown)} sur {formatCount(overview.total)}
                  </p>
                  {n < MAX_ROWS ? (
                    // Pas de défilement : la ligne suivante prend la place du bouton, et reçoit le focus (MoreRowsFocus).
                    <ButtonLink href={`${listHref(state, { n: n + PAGE })}#projet-${n + 1}`} scroll={false} className="max-sm:w-full">
                      Afficher {more} de plus
                    </ButtonLink>
                  ) : (
                    <p className="text-small text-muted">Affinez la recherche pour voir les autres projets.</p>
                  )}
                </div>
              )}
              {q && company && (
                // La recherche de la page cherche dans la liste montrée ; la palette ⌘K, elle, cherche partout.
                <p className="flex flex-wrap items-center gap-x-2 border-t border-line px-5 py-1 text-small text-muted lg:px-6">
                  Recherche dans la liste {ofName(company.short)}.
                  <Link
                    href={toutesHref}
                    className="inline-flex h-(--control-h) items-center font-medium text-accent hover:underline pointer-fine:h-8"
                  >
                    Chercher dans toutes les entreprises
                  </Link>
                </p>
              )}
            </>
          ) : etatInfo ? (
            <EmptyState
              icon={<SearchX aria-hidden />}
              title={etatInfo.vide}
              action={
                otherFilters > 0 || voirToutes ? (
                  <>
                    {otherFilters > 0 && (
                      <ButtonLink href={listHref(state, { etat: undefined })} size="sm">
                        Voir tous les états
                      </ButtonLink>
                    )}
                    {voirToutes}
                  </>
                ) : undefined
              }
            >
              {[
                otherFilters === 1
                  ? "Aucun chantier pour ces deux filtres."
                  : otherFilters > 1
                    ? "Aucun chantier pour cette combinaison de filtres."
                    : null,
                dansLaListe,
              ]
                .filter(Boolean)
                .join(" ") || undefined}
            </EmptyState>
          ) : view === "nouveaux" && !q && !commune && !kind && !canton ? (
            <EmptyState
              icon={<SearchX aria-hidden />}
              title="Rien de collecté aujourd'hui."
              action={
                <>
                  <ButtonLink href={listHref(state, { vue: undefined })} size="sm">
                    Voir les projets pertinents
                  </ButtonLink>
                  {voirToutes}
                </>
              }
            >
              {dansLaListe ?? undefined}
            </EmptyState>
          ) : (
            <EmptyState
              icon={<SearchX aria-hidden />}
              title="Aucun projet pour ces critères"
              action={
                q || fromLink || kind || canton || commune || voirToutes ? (
                  <>
                    {q ? (
                      <ButtonLink href={listHref(state, { q: undefined })} size="sm">
                        Effacer la recherche
                      </ButtonLink>
                    ) : fromLink ? (
                      <ButtonLink href={`/entreprises/${company.id}`} size="sm">
                        Vérifier {company.name}
                      </ButtonLink>
                    ) : kind || canton || commune ? (
                      <ButtonLink href={listHref({ vue: view, etat, lien: state.lien }, {})} size="sm">
                        Effacer les filtres
                      </ButtonLink>
                    ) : null}
                    {voirToutes}
                  </>
                ) : undefined
              }
            >
              {fromLink ? (
                `Les projets apparaissent ici une fois analysés par l'IA. Vérifiez aussi les métiers et les cantons de l'entreprise. ${dansLaListe}`
              ) : dansLaListe ? (
                dansLaListe
              ) : (
                <>
                  Modifiez les filtres, ou lancez une collecte depuis les{" "}
                  <Link href="/parametres#collecte" className="font-medium text-accent hover:underline">
                    Réglages
                  </Link>
                  .
                </>
              )}
            </EmptyState>
          )}
        </Panel>
      )}

      <footer className="space-y-1 text-small text-muted">
        <p>Sources : simap.ch — Ceci n&apos;est pas une publication officielle ; les données de simap.ch font foi.</p>
        <p>Vaud : données CAMAC, État de Vaud. Genève : Données SITG. Communes : geo.admin.ch (swisstopo).</p>
        <p>Résumés et pertinence proposés par l&apos;IA : à vérifier sur la source officielle.</p>
      </footer>
    </div>
  );
}

/**
 * Pastille d'état du registre (lien, cible de 44 px) : le nombre après une espace insécable ; à 0, elle reste visible en
 * discret. La pastille active porte le lavis de sélection et un contour d'encre ; « Tous » retire le filtre d'état.
 */
function EtatPastille({ href, label, count, active }: { href: string; label: string; count?: number; active: boolean }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "page" : undefined}
      className={cn(
        "inline-flex min-h-11 items-center rounded-full px-2.5 text-small font-medium font-stretch-[88%] whitespace-nowrap transition-colors",
        active
          ? "border-[length:var(--trait-champ)] border-ink bg-accent-soft text-fg"
          : cn("border border-line-strong bg-surface hover:bg-surface-2", count === 0 ? "text-muted" : "text-fg-2"),
      )}
    >
      {label}
      {count != null && <span className="tabular-nums">{"\u00a0"}{formatCount(count)}</span>}
    </Link>
  );
}
