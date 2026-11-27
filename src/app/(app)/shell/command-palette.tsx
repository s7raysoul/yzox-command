"use client";

import { CornerDownLeft, FileText, LayoutList, ListFilter, LoaderCircle, MapPin, ReceiptSwissFranc, Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Tag } from "@/components/ui/tag";
import { gesteTrouve } from "@/companies/choix";
import { adresseCommune } from "@/chantiers/commune";
import { adresseChercher } from "../(coque)/chercher/resultats";
import { shortDate } from "@/lib/format";
import { communePlace } from "@/map/territory";
import { useEntreprise } from "./entreprise-choix";
import { ALL_PAGES, ENTREPRISE_KEYWORDS, PASSWORD_ITEM, QUICK_ACTIONS, type NavItem } from "./nav";
import { searchEverything, type CommuneHit, type ProjectHit, type QuoteHit, type SearchResults } from "./search-actions";
import { lienDuDevis } from "@/quotes/lien-du-devis";

const DEBOUNCE_MS = 200;

type PaletteApi = { openPalette: () => void };

const PaletteContext = createContext<PaletteApi>({ openPalette: () => {} });

/** Ouvre la palette de commandes (bouton de recherche de la barre du haut). */
export function usePalette() {
  return useContext(PaletteContext);
}

/** Dernier texte cherché, et marque posée par « Retour à la recherche » (kit/rond-retour.tsx) : par onglet (sessionStorage). */
const CLE_TEXTE = "recherche:texte";
export const CLE_RETOUR = "recherche:retour";

/** Palette de commandes partagée par toute la zone connectée ; s'ouvre aussi avec ⌘K / Ctrl+K. */
export function PaletteProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  // Nouvelle session à chaque ouverture : la recherche repart de zéro.
  const [session, setSession] = useState(0);
  // Élément qui avait le focus à l'ouverture : il le retrouve à la fermeture (Échap, voile, choix).
  const ouvreur = useRef<Element | null>(null);

  // Texte de départ de la recherche : vide, sauf au retour d'un résultat (« Retour à la recherche » d'un chantier).
  const [depart, setDepart] = useState("");
  const openPalette = useCallback((texte = "") => {
    ouvreur.current = document.activeElement;
    setDepart(texte);
    setSession((value) => value + 1);
    setOpen(true);
  }, []);

  // Retour d'un chantier ouvert depuis un résultat (kit/rond-retour.tsx pose la marque) : la recherche se rouvre avec le même
  // texte, et ses résultats. Lu à chaque changement de page ; stockage bloqué : rien ne se rouvre.
  const pathname = usePathname();
  useEffect(() => {
    let texte: string | null = null;
    try {
      if (sessionStorage.getItem(CLE_RETOUR) === "1") {
        sessionStorage.removeItem(CLE_RETOUR);
        texte = sessionStorage.getItem(CLE_TEXTE) ?? "";
      }
    } catch {
      texte = null;
    }
    if (texte === null) return;
    // Retour sur l'écran Chercher (lot 7a) : il montre lui-même ses résultats, la palette ne se rouvre pas par-dessus.
    if (pathname === "/chercher") return;
    // Après le rendu de la page retrouvée (jamais pendant l'effet lui-même).
    const t = setTimeout(() => openPalette(texte), 0);
    return () => clearTimeout(t);
  }, [pathname, openPalette]);

  /**
   * Après la fermeture, si le focus est tombé sur <body> (ouverture par ⌘K, ou ouvreur disparu), il revient à l'ouvreur, sinon
   * au champ de recherche visible de la page (en-tête de l'ordinateur, page Chercher).
   */
  const fermer = useCallback(() => {
    setOpen(false);
    // Après la fermeture native (le navigateur rend d'abord le focus à l'élément d'avant, parfois <body>).
    setTimeout(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const visible = (el: Element | null): el is HTMLElement =>
        el instanceof HTMLElement && el !== document.body && el.isConnected && el.getClientRects().length > 0;
      const cible = visible(ouvreur.current) ? ouvreur.current : [...document.querySelectorAll("[data-recherche]")].find(visible);
      if (visible(cible ?? null)) (cible as HTMLElement).focus();
    }, 0);
  }, []);

  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (openRef.current) fermer();
        else openPalette();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openPalette, fermer]);

  const api = useMemo(() => ({ openPalette: () => openPalette() }), [openPalette]);

  return (
    <PaletteContext.Provider value={api}>
      {children}
      <Dialog
        open={open}
        onClose={fermer}
        title="Rechercher"
        hideTitle
        className="max-lg:m-0 max-lg:h-dvh max-lg:max-h-none max-lg:w-full max-lg:max-w-none max-lg:rounded-none max-lg:border-0 max-lg:pt-[env(safe-area-inset-top)] max-lg:pr-[env(safe-area-inset-right)] max-lg:pb-[env(safe-area-inset-bottom)] max-lg:pl-[env(safe-area-inset-left)]"
      >
        <PaletteBody key={session} onDone={fermer} depart={depart} />
      </Dialog>
    </PaletteContext.Provider>
  );
}

type Option =
  | { id: string; href: string; kind: "action" | "page"; page: NavItem }
  | { id: string; href: string; kind: "commune"; commune: CommuneHit }
  | { id: string; href: string; kind: "quote"; quote: QuoteHit }
  | { id: string; href: string; kind: "project"; project: ProjectHit }
  | { id: string; href: string; kind: "all-projects" }
  | { id: string; href: string; kind: "prix-achat" }
  // Geste du choix d'entreprise de l'appareil (pas un lien) : entrepriseId null, « toutes les entreprises ».
  | { id: string; kind: "entreprise"; entrepriseId: string | null; label: string };

// Au-delà de 8 projets trouvés, la liste complète prend le relais (« Voir tous les résultats », écran Chercher).
const PROJECT_LIMIT = 8;
const NO_RESULTS: SearchResults = { projects: [], communes: [], quotes: [] };

/** Tous les résultats de la même recherche : l'écran Chercher (lot 7a), qui remplace l'ancienne liste de Projets. */
function allProjectsHref(term: string) {
  return adresseChercher(term);
}

/**
 * « Lancy, GE » ; « Carouge (GE) » s'écrit « Carouge, GE ». Sans nombre : la commune mène à l'écran Chercher, qui ne montre que
 * les chantiers qu'il trouve (un nombre lu ailleurs le contredirait).
 */
function communeLine(c: CommuneHit) {
  return communePlace(c.commune, c.canton);
}

/**
 * Une commune : la liste de ses chantiers dans Chantiers, avec son canton (Cressier NE n'est pas Cressier FR), et son total
 * (lot 7a, chantiers_page p_commune p_canton).
 */
function communeHref(c: CommuneHit) {
  return adresseCommune(c.commune, c.canton);
}

/** Texte comparable : minuscules, sans accents. */
function fold(text: string) {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function PaletteBody({ onDone, depart = "" }: { onDone: () => void; depart?: string }) {
  const router = useRouter();
  const { entreprises, choix, choisir } = useEntreprise();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResults>(NO_RESULTS);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  // Rien de présélectionné avant la saisie : les flèches choisissent. Après une saisie, « premier » : la première ligne.
  const [active, setActive] = useState<number | "premier">(-1);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const request = useRef(0);
  const listId = useId();
  const baseId = useId();

  useEffect(() => () => clearTimeout(timer.current), []);
  // Rouverte au retour d'un résultat : la même recherche repart.
  useEffect(() => {
    if (depart) onChange(depart);
    // Une seule fois, à l'ouverture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [actions, pages] = useMemo(() => {
    const q = fold(query.trim());
    const match = (p: NavItem) => !q || fold(`${p.label} ${p.keywords ?? ""}`).includes(q);
    return [QUICK_ACTIONS.filter(match), [...ALL_PAGES, PASSWORD_ITEM].filter(match)];
  }, [query]);

  // « Travailler pour … » : seulement avec une saisie qui les trouve par le début d'un mot (libellé, mots du choix) ou les
  // lettres du sceau ; une recherche ordinaire (« charpente ») les montre en dernier, sans les choisir d'office.
  const choixEntreprise = useMemo(() => {
    if (!query.trim() || entreprises.length < 2) return [];
    const gestes = [
      ...entreprises
        .filter((c) => c.id !== choix?.id)
        .map((c) => ({ entrepriseId: c.id as string | null, label: `Travailler pour ${c.name}`, lettres: c.letters as string | undefined })),
      ...(choix ? [{ entrepriseId: null, label: "Travailler pour toutes les entreprises", lettres: undefined }] : []),
    ];
    return gestes.filter((g) => gesteTrouve(query, { libelle: g.label, lettres: g.lettres }, ENTREPRISE_KEYWORDS));
  }, [query, entreprises, choix]);

  const term = query.trim();
  const { projects, communes, quotes } = results;
  // Aucun projet trouvé, ou 8 (il y en a peut-être d'autres) : la liste de Projets sur la même recherche.
  const showAllProjects = term.length >= 2 && !searching && !failed && (projects.length === 0 || projects.length >= PROJECT_LIMIT);
  const options: Option[] = [
    ...actions.map((page) => ({ id: `${baseId}-a-${page.href}`, href: page.href, kind: "action" as const, page })),
    ...pages.map((page) => ({ id: `${baseId}-p-${page.href}`, href: page.href, kind: "page" as const, page })),
    ...communes.map((commune) => ({
      id: `${baseId}-c-${commune.canton}-${commune.commune}`,
      href: communeHref(commune),
      kind: "commune" as const,
      commune,
    })),
    ...quotes.map((quote) => ({ id: `${baseId}-d-${quote.id}`, href: lienDuDevis(quote.id, "recherche"), kind: "quote" as const, quote })),
    ...projects.map((project) => ({ id: `${baseId}-r-${project.id}`, href: `/chantiers/${project.id}?depuis=recherche`, kind: "project" as const, project })),
    ...(showAllProjects ? [{ id: `${baseId}-all`, href: allProjectsHref(term), kind: "all-projects" as const }] : []),
    ...(term.length >= 2 ? [{ id: `${baseId}-prix-achat`, href: `/prix-achat?q=${encodeURIComponent(term)}`, kind: "prix-achat" as const }] : []),
    // En dernier, après les résultats : changer le filtre de tout l'appareil n'est jamais l'effet d'Entrée sur une recherche.
    ...choixEntreprise.map(({ entrepriseId, label }) => ({ id: `${baseId}-e-${entrepriseId ?? "toutes"}`, kind: "entreprise" as const, entrepriseId, label })),
  ];
  // Les gestes « Travailler pour … » occupent la fin de la liste : ni la première ligne d'office, ni la dernière quand la liste
  // raccourcit ; seules une flèche ou la souris les choisissent.
  const fin = options.length - choixEntreprise.length;
  const current = active === "premier" ? Math.min(0, fin - 1) : active >= options.length ? fin - 1 : active;

  function onChange(value: string) {
    setQuery(value);
    try {
      sessionStorage.setItem(CLE_TEXTE, value);
    } catch {
      // Sans stockage, le retour d'un résultat ne rouvre pas la recherche.
    }
    setActive(value.trim() ? "premier" : -1);
    clearTimeout(timer.current);
    const term = value.trim();
    const id = ++request.current;
    if (term.length < 2) {
      setResults(NO_RESULTS);
      setSearching(false);
      setFailed(false);
      return;
    }
    setSearching(true);
    timer.current = setTimeout(async () => {
      try {
        const hits = await searchEverything(term);
        if (id !== request.current) return;
        setResults(hits);
        setFailed(false);
      } catch {
        if (id !== request.current) return;
        setResults(NO_RESULTS);
        setFailed(true);
      } finally {
        if (id === request.current) setSearching(false);
      }
    }, DEBOUNCE_MS);
  }

  function move(next: number) {
    if (options.length === 0) return;
    const index = (next + options.length) % options.length;
    setActive(index);
    document.getElementById(options[index].id)?.scrollIntoView({ block: "nearest" });
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      move(current + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      move(current < 0 ? -1 : current - 1);
    } else if (event.key === "Enter") {
      const option = options[current];
      if (!option) return;
      event.preventDefault();
      onDone();
      if (option.kind === "entreprise") choisir(option.entrepriseId);
      else router.push(option.href);
    }
  }

  const actionOptions = options.filter((o) => o.kind === "action");
  const entrepriseOptions = options.filter((o) => o.kind === "entreprise");
  const pageOptions = options.filter((o) => o.kind === "page");
  const communeOptions = options.filter((o) => o.kind === "commune");
  const quoteOptions = options.filter((o) => o.kind === "quote");
  const projectOptions = options.filter((o) => o.kind === "project");
  const allProjectsOption = options.find((o) => o.kind === "all-projects");
  const prixAchatOption = options.find((o) => o.kind === "prix-achat");

  function pageRows(list: Option[]) {
    return list.map((option) => {
      if (option.kind !== "page" && option.kind !== "action") return null;
      const Icon = option.page.icon;
      const index = options.indexOf(option);
      return (
        <OptionRow key={option.id} option={option} selected={index === current} onHover={() => setActive(index)} onPick={onDone}>
          <Icon className="text-muted" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{option.page.label}</span>
        </OptionRow>
      );
    });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-3 border-b border-line px-4 lg:px-5">
        <Search className="text-muted" aria-hidden />
        <input
          data-autofocus
          type="text"
          role="combobox"
          // La liste est affichée tant que la palette est ouverte : « déplié » seulement si elle propose quelque chose.
          aria-expanded={options.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={options[current]?.id}
          aria-label="Rechercher une page, un chantier, une commune ou un devis"
          placeholder="Projet, commune, n° de dossier ou de devis"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          className="h-14 min-w-0 flex-1 bg-transparent text-base text-fg placeholder:text-muted focus:outline-none focus-visible:outline-none lg:text-[15px]"
        />
        {searching && <LoaderCircle className="animate-spin text-muted motion-reduce:animate-none" aria-hidden />}
        <button type="button" onClick={onDone} className="-mr-2 h-(--control-h) shrink-0 rounded-control px-2 text-small font-medium text-fg-2 hover:bg-surface-2">
          Fermer
        </button>
      </div>

      {/* tabIndex -1 : la liste défile mais ne prend pas le focus ; les flèches restent dans le champ. */}
      <div id={listId} role="listbox" aria-label="Résultats" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 lg:max-h-[min(60vh,520px)]">
        {actionOptions.length > 0 && <Group label="Actions">{pageRows(actionOptions)}</Group>}
        {pageOptions.length > 0 && <Group label="Aller à">{pageRows(pageOptions)}</Group>}

        {communeOptions.length > 0 && (
          <Group label="Communes">
            {communeOptions.map((option) => {
              if (option.kind !== "commune") return null;
              const index = options.indexOf(option);
              return (
                <OptionRow key={option.id} option={option} selected={index === current} onHover={() => setActive(index)} onPick={onDone}>
                  <MapPin className="text-muted" aria-hidden />
                  <span className="min-w-0 flex-1 text-fg">{communeLine(option.commune)}</span>
                </OptionRow>
              );
            })}
          </Group>
        )}

        {quoteOptions.length > 0 && (
          <Group label="Devis">
            {quoteOptions.map((option) => {
              if (option.kind !== "quote") return null;
              const index = options.indexOf(option);
              const q = option.quote;
              return (
                <OptionRow key={option.id} option={option} selected={index === current} onHover={() => setActive(index)} onPick={onDone}>
                  {/* Le sigle dit l'entreprise : pas de sceau à côté (« [MS] MS 2026-002 » la répéterait). */}
                  <FileText className="text-muted" aria-hidden />
                  <span className="min-w-0 flex-1 truncate" title={`Devis n° ${q.number}, ${q.company}`}>
                    <span className="font-medium text-fg tabular-nums">{q.sigle}</span>
                    {q.title && <span className="text-fg-2"> {q.title}</span>}
                  </span>
                </OptionRow>
              );
            })}
          </Group>
        )}

        {term.length >= 2 && (
          <Group label="Chantiers">
            {projectOptions.map((option) => {
              if (option.kind !== "project") return null;
              const index = options.indexOf(option);
              const p = option.project;
              return (
                <OptionRow key={option.id} option={option} selected={index === current} onHover={() => setActive(index)} onPick={onDone}>
                  <FileText className="mt-0.5 self-start text-muted" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-fg">{p.title}</span>
                    <Meta className="mt-1 gap-x-3">
                      <MetaItem kind="place">{p.commune ? communePlace(p.commune, p.canton) : p.canton}</MetaItem>
                      <MetaItem kind="date">{p.publishedOn && `Publié le ${shortDate(p.publishedOn)}`}</MetaItem>
                      <MetaItem kind="reference">{p.reference}</MetaItem>
                      <Tag kind={p.kind} />
                    </Meta>
                  </span>
                </OptionRow>
              );
            })}
            {projectOptions.length === 0 && (
              <p className="px-3 py-3 text-small text-muted" role="status">
                {searching ? "Recherche en cours…" : failed ? "La recherche n'a pas abouti. Réessayez dans un instant." : `Aucun chantier ne correspond à «\u00a0${term}\u00a0».`}
              </p>
            )}
            {allProjectsOption && (
              <OptionRow
                option={allProjectsOption}
                selected={options.indexOf(allProjectsOption) === current}
                onHover={() => setActive(options.indexOf(allProjectsOption))}
                onPick={onDone}
              >
                <LayoutList className="text-muted" aria-hidden />
                <span className="min-w-0 flex-1 truncate">Voir tous les résultats</span>
              </OptionRow>
            )}
            {/* Les prix d'achat ne sont pas cherchés ici (aucune lecture de plus) : la ligne qui mène à leur liste, même texte. */}
            {prixAchatOption && (
              <OptionRow
                option={prixAchatOption}
                selected={options.indexOf(prixAchatOption) === current}
                onHover={() => setActive(options.indexOf(prixAchatOption))}
                onPick={onDone}
              >
                <ReceiptSwissFranc className="text-muted" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{`Chercher « ${term} » dans les prix d'achat`}</span>
              </OptionRow>
            )}
          </Group>
        )}

        {/* En dernier, comme dans l'ordre des flèches : le choix d'entreprise de l'appareil, que la saisie a aussi trouvé. */}
        {entrepriseOptions.length > 0 && (
          <Group label="Je travaille pour">
            {entrepriseOptions.map((option) => {
              if (option.kind !== "entreprise") return null;
              const index = options.indexOf(option);
              return (
                <ChoixRow
                  key={option.id}
                  id={option.id}
                  selected={index === current}
                  onHover={() => setActive(index)}
                  onPick={() => {
                    onDone();
                    choisir(option.entrepriseId);
                  }}
                >
                  <ListFilter className="text-muted" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{option.label}</span>
                </ChoixRow>
              );
            })}
          </Group>
        )}

        {pageOptions.length === 0 && actionOptions.length === 0 && entrepriseOptions.length === 0 && term.length < 2 && (
          <p className="px-3 py-3 text-small text-muted">Aucune page ne correspond.</p>
        )}
      </div>

      <div className="hidden items-center gap-4 border-t border-line px-5 py-2.5 text-micro text-muted lg:flex">
        <span className="inline-flex items-center gap-1.5">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> pour choisir
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Kbd>
            <CornerDownLeft className="size-3" aria-hidden />
          </Kbd>
          pour ouvrir
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Kbd>Échap</Kbd> pour fermer
        </span>
      </div>
    </div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="inline-grid h-5 min-w-5 place-items-center rounded-[5px] border border-line-strong px-1 font-sans text-micro text-fg-2">{children}</kbd>;
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="py-1">
      <p id={id} className="px-3 pt-2 pb-1 text-micro font-medium text-muted">
        {label}
      </p>
      {children}
    </div>
  );
}

/** Ligne de la liste : choisie, en accent avec un filet à gauche. */
function optionClass(selected: boolean) {
  return `flex min-h-11 items-center gap-3 rounded-[10px] px-3 py-2 text-[15px] ${selected ? "bg-accent-soft text-fg shadow-[inset_2px_0_0_var(--accent)] [&_.lucide]:text-accent" : "text-fg-2 hover:bg-surface-2"}`;
}

function OptionRow({
  option,
  selected,
  onHover,
  onPick,
  children,
}: {
  option: Exclude<Option, { kind: "entreprise" }>;
  selected: boolean;
  onHover: () => void;
  onPick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Link
      id={option.id}
      href={option.href}
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      onMouseMove={onHover}
      onClick={onPick}
      className={optionClass(selected)}
    >
      {children}
    </Link>
  );
}

/** Ligne d'un geste qui n'ouvre pas de page (choix d'entreprise) : un bouton, même dessin que les liens. */
function ChoixRow({
  id,
  selected,
  onHover,
  onPick,
  children,
}: {
  id: string;
  selected: boolean;
  onHover: () => void;
  onPick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      id={id}
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      onMouseMove={onHover}
      onClick={onPick}
      className={`w-full text-left ${optionClass(selected)}`}
    >
      {children}
    </button>
  );
}
