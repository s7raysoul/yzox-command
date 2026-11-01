"use client";

import { CornerDownLeft, FileText, LayoutList, LoaderCircle, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Tag } from "@/components/ui/tag";
import { shortDate } from "@/lib/format";
import { ALL_PAGES, PASSWORD_ITEM, QUICK_ACTIONS, type NavItem } from "./nav";
import { searchProjects, type ProjectHit } from "./search-actions";

const DEBOUNCE_MS = 200;

type PaletteApi = { openPalette: () => void };

const PaletteContext = createContext<PaletteApi>({ openPalette: () => {} });

/** Ouvre la palette de commandes (bouton de recherche de la barre du haut). */
export function usePalette() {
  return useContext(PaletteContext);
}

/** Palette de commandes partagée par toute la zone connectée ; s'ouvre aussi avec ⌘K / Ctrl+K. */
export function PaletteProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  // Nouvelle session à chaque ouverture : la recherche repart de zéro.
  const [session, setSession] = useState(0);

  const openPalette = useCallback(() => {
    setSession((value) => value + 1);
    setOpen(true);
  }, []);

  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (openRef.current) setOpen(false);
        else openPalette();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openPalette]);

  const api = useMemo(() => ({ openPalette }), [openPalette]);

  return (
    <PaletteContext.Provider value={api}>
      {children}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Rechercher"
        hideTitle
        className="max-lg:m-0 max-lg:h-dvh max-lg:max-h-none max-lg:w-full max-lg:max-w-none max-lg:rounded-none max-lg:border-0 max-lg:pt-[env(safe-area-inset-top)] max-lg:pr-[env(safe-area-inset-right)] max-lg:pb-[env(safe-area-inset-bottom)] max-lg:pl-[env(safe-area-inset-left)]"
      >
        <PaletteBody key={session} onDone={() => setOpen(false)} />
      </Dialog>
    </PaletteContext.Provider>
  );
}

type Option =
  | { id: string; href: string; kind: "action" | "page"; page: NavItem }
  | { id: string; href: string; kind: "project"; project: ProjectHit }
  | { id: string; href: string; kind: "all-projects" };

const ALL_PROJECTS_HREF = "/projets";

/** Texte comparable : minuscules, sans accents. */
function fold(text: string) {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function PaletteBody({ onDone }: { onDone: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [projects, setProjects] = useState<ProjectHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  // Rien de présélectionné avant la saisie : les flèches choisissent.
  const [active, setActive] = useState(-1);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const request = useRef(0);
  const listId = useId();
  const baseId = useId();

  useEffect(() => () => clearTimeout(timer.current), []);

  const [actions, pages] = useMemo(() => {
    const q = fold(query.trim());
    const match = (p: NavItem) => !q || fold(`${p.label} ${p.keywords ?? ""}`).includes(q);
    return [QUICK_ACTIONS.filter(match), [...ALL_PAGES, PASSWORD_ITEM].filter(match)];
  }, [query]);

  const term = query.trim();
  // Aucun projet trouvé : proposer la liste complète plutôt qu'une impasse.
  const showAllProjects = term.length >= 2 && !searching && projects.length === 0;
  const options: Option[] = [
    ...actions.map((page) => ({ id: `${baseId}-a-${page.href}`, href: page.href, kind: "action" as const, page })),
    ...pages.map((page) => ({ id: `${baseId}-p-${page.href}`, href: page.href, kind: "page" as const, page })),
    ...projects.map((project) => ({ id: `${baseId}-r-${project.id}`, href: `/projets/${project.id}`, kind: "project" as const, project })),
    ...(showAllProjects ? [{ id: `${baseId}-all`, href: ALL_PROJECTS_HREF, kind: "all-projects" as const }] : []),
  ];
  const current = active < 0 ? -1 : Math.min(active, options.length - 1);

  function onChange(value: string) {
    setQuery(value);
    setActive(value.trim() ? 0 : -1);
    clearTimeout(timer.current);
    const term = value.trim();
    const id = ++request.current;
    if (term.length < 2) {
      setProjects([]);
      setSearching(false);
      setFailed(false);
      return;
    }
    setSearching(true);
    timer.current = setTimeout(async () => {
      try {
        const hits = await searchProjects(term);
        if (id !== request.current) return;
        setProjects(hits);
        setFailed(false);
      } catch {
        if (id !== request.current) return;
        setProjects([]);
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
      router.push(option.href);
    }
  }

  const actionOptions = options.filter((o) => o.kind === "action");
  const pageOptions = options.filter((o) => o.kind === "page");
  const projectOptions = options.filter((o) => o.kind === "project");
  const allProjectsOption = options.find((o) => o.kind === "all-projects");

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
          aria-label="Rechercher une page ou un projet"
          placeholder="Projet, commune ou n° de dossier"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          className="h-14 min-w-0 flex-1 bg-transparent text-base text-fg placeholder:text-muted focus:outline-none focus-visible:outline-none lg:text-[15px]"
        />
        {searching && <LoaderCircle className="animate-spin text-muted motion-reduce:animate-none" aria-hidden />}
        <button type="button" onClick={onDone} className="-mr-2 h-10 shrink-0 rounded-control px-2 text-small font-medium text-accent hover:bg-accent-soft">
          Fermer
        </button>
      </div>

      {/* tabIndex -1 : la liste défile mais ne prend pas le focus ; les flèches restent dans le champ. */}
      <div id={listId} role="listbox" aria-label="Résultats" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 lg:max-h-[min(60vh,520px)]">
        {actionOptions.length > 0 && <Group label="Actions">{pageRows(actionOptions)}</Group>}
        {pageOptions.length > 0 && <Group label="Aller à">{pageRows(pageOptions)}</Group>}

        {term.length >= 2 && (
          <Group label="Projets">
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
                      <MetaItem kind="place">{[p.commune, p.canton].filter(Boolean).join(", ")}</MetaItem>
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
                {searching ? "Recherche en cours…" : failed ? "La recherche n'a pas abouti. Réessayez dans un instant." : `Aucun projet ne correspond à « ${term} ».`}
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
                <span className="min-w-0 flex-1 truncate">Ouvrir la liste des projets et ses filtres</span>
              </OptionRow>
            )}
          </Group>
        )}

        {pageOptions.length === 0 && actionOptions.length === 0 && term.length < 2 && <p className="px-3 py-3 text-small text-muted">Aucune page ne correspond.</p>}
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

function OptionRow({
  option,
  selected,
  onHover,
  onPick,
  children,
}: {
  option: Option;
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
      className={`flex min-h-11 items-center gap-3 rounded-[10px] px-3 py-2 text-[15px] ${selected ? "bg-accent-soft text-fg shadow-[inset_2px_0_0_var(--accent)] [&_.lucide]:text-accent" : "text-fg-2 hover:bg-surface-2"}`}
    >
      {children}
    </Link>
  );
}
