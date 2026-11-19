import { MapPinOff, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { LIEN_TOUTES, entrepriseAffichee, entrepriseDuLien } from "@/companies/choix";
import { getChoix, getEntreprisesActives } from "@/companies/choix-serveur";
import { addDays } from "@/documents/status";
import { formatCount } from "@/estimates/numbers";
import { requireUser } from "@/lib/auth";
import { erreurDeLecture } from "@/lib/supabase/base-occupee";
import { todayZurich } from "@/lib/format";
import { CANTON_CODES, CANTONS } from "@/lib/referentiels";
import { lv95ToWgs84 } from "@/lib/swiss-coords";
import { UUID_RE } from "@/lib/validation";
import { topCommunes, type AreaMark } from "@/map/territory";
import { ETAPES } from "@/chantiers/rail";
import { BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { EtatVide } from "@/kit/etat-vide";
import { EntrepriseLien } from "@/app/(app)/shell/entreprise-choix";
import { CarteEtCommunes } from "./carte-et-communes";
import { FiltresCarte } from "./filtres";
import { phraseCarte, phraseFiltres, phraseSansPosition } from "./phrases";
import { entreprisesCarte, lirePoint, marquesCantons, marquesCommunes, NOTES_CARTE, versTuple } from "./points";
import type { MapBase, MapFocus } from "./types";

export const metadata: Metadata = { title: "Carte" };

// Carte (lot 7a). On y vient voir où sont les chantiers : la carte d'abord, les communes qui en ont le plus à côté (un appui y
// amène la carte), les filtres en pilules (ordinateur) ou dans un panneau (téléphone). Chaque nombre vient des points de la
// carte (map_points), jamais d'une autre lecture. Les appels d'offres simap n'ont pas de position : la page le dit.

const KINDS = [
  { code: "enquete", label: "Mises à l'enquête" },
  { code: "appel_offres", label: "Appels d'offres" },
] as const;

const PERIODS = [7, 30, 90] as const;
const DEFAULT_PERIOD = 30;
const LONGEST_PERIOD = PERIODS[PERIODS.length - 1];
// Plafond de map_points : la page reste légère (tuples de quelques centaines de Ko au plus). PostgREST rend 1000 lignes
// au plus par requête (max_rows) : les points sont lus par pages de 1000, dans l'ordre stable de la fonction.
const MAX_POINTS = 3000;
const PAGE = 1000;

type SearchParams = Record<string, string | string[] | undefined>;
type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];
/**
 * Arguments de la nouvelle map_points (20261117300000) : p_companies toujours envoyé, null pour toutes (un appel sans lui irait à
 * l'ancienne fonction, celle du score de 1 à 3).
 */
type PointArgs = { p_since: string; p_companies: string[]; p_canton?: string; p_kind?: string; p_note_min?: number; p_liste?: string };
/** lien : l'entreprise de l'adresse (« toutes » ou une active), gardée dans les liens ; sans lien, le choix de l'appareil. */
type Filters = { lien?: string; type?: string; canton?: string; periode?: string; note?: string; etape?: string };


function first(value: string | string[] | undefined) {
  return (Array.isArray(value) ? value[0] : value)?.trim() || undefined;
}

function filterHref(current: Filters, change: Filters) {
  const params = new URLSearchParams();
  const next = { ...current, ...change };
  if (next.lien) params.set("entreprise", next.lien);
  for (const key of ["type", "canton", "etape", "note", "periode"] as const) {
    if (next[key]) params.set(key, next[key]);
  }
  const query = params.toString();
  return query ? `/carte?${query}` : "/carte";
}

/** Tous les points de map_points, page après page (une page pleine en appelle une autre), jusqu'à MAX_POINTS. */
async function loadPoints(supabase: Supabase, args: PointArgs) {
  const rows = [];
  for (let from = 0; from < MAX_POINTS; from += PAGE) {
    const { data, error } = await supabase.rpc("map_points", args).range(from, from + PAGE - 1);
    if (error) return { data: null, error };
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return { data: rows, error: null };
}

const round = (value: number) => Math.round(value * 1e5) / 1e5;
const roundMark = (mark: AreaMark): AreaMark => ({ ...mark, lat: round(mark.lat), lon: round(mark.lon) });

export default async function MapPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const { supabase } = await requireUser();
  const today = todayZurich();

  const rawAround = first(params.autour);
  const aroundId = rawAround && UUID_RE.test(rawAround) ? rawAround : undefined;
  // Autour d'un projet : la période passe à 30 jours (« Autour, ce mois-ci » de la fiche du lieu).
  const days = aroundId ? DEFAULT_PERIOD : (PERIODS.find((p) => String(p) === first(params.periode)) ?? DEFAULT_PERIOD);
  const since = addDays(today, -days);
  const rawCanton = first(params.canton);
  const canton = rawCanton && CANTON_CODES.includes(rawCanton) ? rawCanton : undefined;
  const rawKind = first(params.type);
  const kind = KINDS.some((k) => k.code === rawKind) ? rawKind : undefined;
  const rawNote = first(params.note);
  const note = NOTES_CARTE.find((n) => n.code === rawNote)?.code;
  const rawEtape = first(params.etape);
  const etape = ETAPES.find((e) => e.code === rawEtape)?.code;
  // Entreprise montrée : celle du lien (?entreprise=), sinon celle de l'appareil, validées par la lecture des entreprises (une
  // inconnue n'arrive pas jusqu'à map_points) ; autour d'un chantier, toujours toutes, comme « Autour, ce mois-ci » de la fiche.
  const [actives, choix, basesResult, aroundResult] = await Promise.all([
    getEntreprisesActives(),
    getChoix(),
    // Base et rayon de l'entreprise montrée : colonnes que le choix ne lit pas.
    supabase.from("companies").select("id, base_locality, base_label, base_east, base_north, radius_km").eq("is_active", true),
    aroundId ? supabase.from("projects").select("id, lat, lon").eq("id", aroundId).maybeSingle() : Promise.resolve(null),
  ]);
  if (basesResult.error) throw new Error(`Lecture des entreprises impossible : ${basesResult.error.message}`);
  const lien = entrepriseDuLien(params.entreprise, actives);
  const sansAutour = entrepriseAffichee(lien, choix?.id ?? null);
  const entrepriseId = aroundId ? null : sansAutour;
  const choisie = entrepriseId ? actives.find((c) => c.id === entrepriseId) : undefined;
  const sansBase = { base_locality: null, base_label: null, base_east: null, base_north: null, radius_km: null };
  const company = choisie ? { ...choisie, ...(basesResult.data?.find((c) => c.id === choisie.id) ?? sansBase) } : undefined;

  // Avis sans position (appels d'offres simap) publiés sur la période, de ce canton et de cette sorte : ils ne peuvent pas être
  // sur la carte. Comptés pour toutes les entreprises (la base ne range pas par entreprise un avis qu'elle ne place pas).
  let missingQuery = supabase.from("projects").select("id", { count: "exact", head: true }).gte("published_on", since).is("lat", null);
  if (canton) missingQuery = missingQuery.eq("canton", canton);
  if (kind) missingQuery = missingQuery.eq("kind", kind);
  const pointArgs: PointArgs = {
    p_since: since,
    // Toutes : null envoyé de force (formes-recherche.md) ; jamais omis.
    p_companies: entreprisesCarte(company?.id) as unknown as string[],
    p_canton: canton,
    p_kind: kind,
    p_note_min: note ? Number(note) : undefined,
    p_liste: etape,
  };
  const [pointsResult, missing] = await Promise.all([loadPoints(supabase, pointArgs), missingQuery]);
  // Refusée par la file commune de la base : l'écran d'erreur dit « La base est occupée » (erreurDeLecture, error.tsx).
  if (pointsResult.error) throw erreurDeLecture("Lecture de la carte impossible", pointsResult.error);

  const points = (pointsResult.data ?? []).map(lirePoint);
  const shown = points.length;
  const withoutPosition = missing.count ?? 0;
  const truncated = shown >= MAX_POINTS;
  const communes = marquesCommunes(points, today).map(roundMark);
  const cantons = marquesCantons(points, today).map(roundMark);
  const active = topCommunes(communes);

  const around = aroundResult?.data;
  const focus: MapFocus | null = around?.lat != null && around.lon != null ? { lat: around.lat, lon: around.lon } : null;

  const filters: Filters = { lien: lien ?? undefined, type: kind, canton, periode: days === DEFAULT_PERIOD ? undefined : String(days), note, etape };
  const position = company?.base_east != null && company.base_north != null ? lv95ToWgs84(company.base_east, company.base_north) : null;
  const base: MapBase | null =
    company && position
      ? { ...position, label: company.base_label ?? company.base_locality ?? company.name, radiusKm: company.radius_km }
      : null;
  const kindLabel = KINDS.find((k) => k.code === kind)?.label;
  const cantonLabel = CANTONS.find((c) => c.code === canton)?.label;
  // L'entreprise n'est pas un filtre de la page (choix de l'appareil ou lien) : elle ne compte pas.
  const activeFilters = [kind, canton, etape, note, days !== DEFAULT_PERIOD ? days : null].filter(Boolean).length;
  const groupes = [
    {
      label: "Type d'avis",
      choix: [
        { href: filterHref(filters, { type: undefined }), texte: "Toutes", pris: !kind },
        ...KINDS.map((k) => ({ href: filterHref(filters, { type: k.code }), texte: k.label, pris: kind === k.code })),
      ],
    },
    {
      label: "Canton",
      choix: [
        { href: filterHref(filters, { canton: undefined }), texte: "Tous", pris: !canton },
        ...CANTONS.map((c) => ({ href: filterHref(filters, { canton: c.code }), texte: c.label, pris: canton === c.code })),
      ],
    },
    {
      label: "Étape",
      choix: [
        { href: filterHref(filters, { etape: undefined }), texte: "Toutes", pris: !etape },
        ...ETAPES.map((e) => ({ href: filterHref(filters, { etape: e.code }), texte: e.pluriel, pris: etape === e.code })),
      ],
    },
    {
      label: "Nouveaux mal notés",
      choix: [
        { href: filterHref(filters, { note: undefined }), texte: "Tout montrer", pris: !note },
        ...NOTES_CARTE.map((n) => ({ href: filterHref(filters, { note: n.code }), texte: n.texte, pris: note === n.code })),
      ],
    },
    {
      label: "Publiés depuis",
      choix: PERIODS.map((p) => ({ href: filterHref(filters, { periode: p === DEFAULT_PERIOD ? undefined : String(p) }), texte: `${p} jours`, pris: p === days })),
    },
  ];

  return (
    <div className="space-y-3.5 lg:space-y-5">
      <header className="px-1 pt-1 lg:pt-0">
        <h1 className="text-titre">Carte</h1>
        <p className="mt-0.5 text-courant text-encre-2">
          {company ? (
            <>
              {"Pour "}
              <b className="font-bold text-encre">{company.name}</b>
            </>
          ) : (
            "Toutes les entreprises"
          )}
          {aroundId && sansAutour ? " (autour de ce chantier : toutes les entreprises)" : ""}
        </p>
        <p className="mt-2 text-courant font-semibold text-encre">{phraseCarte(shown, days)}</p>
      </header>
      {!aroundId && lien && <EntrepriseLien lien={lien} sansLien={filterHref(filters, { lien: undefined })} />}

      <FiltresCarte groupes={groupes} actifs={activeFilters} phrase={phraseFiltres(kindLabel, cantonLabel, days, ETAPES.find((e) => e.code === etape)?.pluriel, note)} />

      {company && !base && company.radius_km ? (
        <p className="flex items-start gap-2 rounded-tuile bg-presse-fond px-4 py-3 text-courant text-presse">
          <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
          <span>
            Le rayon de {company.radius_km} km n&apos;est pas tracé : la localité de base de l&apos;entreprise manque.{" "}
            <Link href={`/entreprises/${company.id}`} className="font-bold underline">
              Compléter la fiche
            </Link>
          </span>
        </p>
      ) : null}

      {aroundId && !focus && (
        <p className="flex items-start gap-2 rounded-tuile bg-carte-2 px-4 py-3 text-courant text-encre-2">
          <MapPinOff aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
          Ce chantier n&apos;a pas de position publiée.
        </p>
      )}

      {shown === 0 ? (
        <Carte className="lg:max-w-[640px]">
          <EtatVide
            icone={MapPinOff}
            titre="Aucun chantier à placer avec ces filtres"
            action={
              <div className="flex flex-col items-center gap-2">
                {kind === "appel_offres" && (
                  <BoutonLien href="/chantiers" variante="secondaire" taille="compacte">
                    Voir vos chantiers
                  </BoutonLien>
                )}
                {kind !== "appel_offres" && days < LONGEST_PERIOD && (
                  <BoutonLien href={filterHref(filters, { periode: String(LONGEST_PERIOD) })} variante="secondaire" taille="compacte">
                    Voir les {LONGEST_PERIOD} derniers jours
                  </BoutonLien>
                )}
                {canton && (
                  <BoutonLien href={filterHref(filters, { canton: undefined })} variante="secondaire" taille="compacte">
                    Voir tous les cantons
                  </BoutonLien>
                )}
                {(note || etape) && (
                  <BoutonLien href={filterHref(filters, { note: undefined, etape: undefined })} variante="secondaire" taille="compacte">
                    Toutes les notes et toutes les étapes
                  </BoutonLien>
                )}
                {company && (
                  // Même carte pour toutes les entreprises, par le lien : le choix de l'appareil ne change pas.
                  <BoutonLien href={filterHref(filters, { lien: LIEN_TOUTES })} variante="discret" taille="compacte">
                    Voir toutes les entreprises
                  </BoutonLien>
                )}
              </div>
            }
          >
            {kind === "appel_offres"
              ? "Les appels d'offres de simap (le site des marchés publics) n'ont pas de position : ils sont dans vos chantiers."
              : "Aucun chantier de cette sélection n'a de position sur la période : élargissez la période ou retirez un filtre."}
          </EtatVide>
        </Carte>
      ) : (
        <CarteEtCommunes data={{ points: points.map(versTuple), communes, cantons }} base={base} focus={focus} today={today} days={days} communes={active} entreprise={lien ?? null} toutes={!company} />
      )}

      <div className="space-y-1 px-1 text-second text-encre-2">
        {phraseSansPosition(withoutPosition, Boolean(etape || note)) && <p>{phraseSansPosition(withoutPosition, Boolean(etape || note))}</p>}
        {truncated && <p>Seuls les {formatCount(MAX_POINTS)} plus récents sont sur la carte : réduisez la période ou ajoutez un filtre.</p>}
        <p>Fond de carte : © swisstopo. Positions des localités : geo.admin.ch (swisstopo).</p>
      </div>
    </div>
  );
}
