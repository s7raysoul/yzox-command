"use client";

import { Ellipsis, FolderOpen, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Menu, menuItemClass } from "@/components/ui/menu";
import { startDraft } from "../../jobs-actions";
import { useJob } from "../../use-job";

// Largeur des retours sous un bouton d'en-tête de panneau, dont le conteneur ne passe pas à la ligne : la place du panneau au
// téléphone (la page et le panneau ôtent 2 × 41 px), 18rem au plus ailleurs.
const headerActionClass = "max-w-[min(18rem,calc(100vw-5.5rem))]";

type DraftJobs = { busy: ReadonlySet<string>; mark: (companyId: string, running: boolean) => void };

// Rédactions en cours dans « Pour vos entreprises », par entreprise : le bouton d'en-tête et le menu de la ligne d'une même
// entreprise lisent le même état, et un second toucher ne lance pas une seconde rédaction du même brouillon.
const DraftJobsContext = createContext<DraftJobs | null>(null);

/** Enveloppe « Pour vos entreprises » : une seule rédaction par l'IA à la fois pour une entreprise, quel que soit le bouton. */
export function DraftJobsProvider({ children }: { children: React.ReactNode }) {
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const mark = useCallback((companyId: string, running: boolean) => {
    setBusy((current) => {
      if (current.has(companyId) === running) return current;
      const next = new Set(current);
      if (running) next.add(companyId);
      else next.delete(companyId);
      return next;
    });
  }, []);
  const value = useMemo(() => ({ busy, mark }), [busy, mark]);
  return <DraftJobsContext.Provider value={value}>{children}</DraftJobsContext.Provider>;
}

/**
 * Rédaction d'un brouillon par l'IA (tâche de fond), puis ouverture du brouillon (draftHref garde l'origine de la fiche).
 * running : lancée par ce bouton ; busy : lancée ici ou par l'autre commande de la même entreprise.
 */
function useDraftJob(projectId: string, companyId: string, draftHref: string) {
  const router = useRouter();
  const shared = useContext(DraftJobsContext);
  const { run, running, error } = useJob(() => router.push(draftHref));
  const mark = shared?.mark;
  useEffect(() => {
    if (!mark || !running) return;
    mark(companyId, true);
    return () => mark(companyId, false);
  }, [mark, companyId, running]);
  const busy = running || (shared?.busy.has(companyId) ?? false);
  return {
    running,
    busy,
    error,
    start() {
      if (!busy) run(() => startDraft(projectId, companyId));
    },
  };
}

/**
 * Menu d'une entreprise dans « Pour vos entreprises » : « Ouvrir le brouillon » s'il existe, sinon « Préparer avec l'IA ».
 * Pendant la rédaction (lancée ici ou par le bouton d'en-tête), l'élément dit qu'elle est en cours et la ligne d'état passe
 * sous la ligne de l'entreprise (basis-full dans sa rangée flex-wrap).
 */
export function CompanyActions({
  projectId,
  companyId,
  shortName,
  draftHref,
  hasDraft,
  garde,
}: {
  projectId: string;
  companyId: string;
  shortName: string;
  draftHref: string;
  hasDraft: boolean;
  /** Le chantier est gardé pour elle ; sinon, pas de « Préparer avec l'IA » : la garder d'abord, sur la page du chantier. */
  garde: boolean;
}) {
  const { start, running, busy, error } = useDraftJob(projectId, companyId, draftHref);
  return (
    <>
      <Menu
        label={`Actions pour ${shortName}`}
        trigger={<Ellipsis aria-hidden />}
        triggerClassName="grid size-(--control-h) place-items-center rounded-control text-muted transition-colors hover:bg-surface-2 hover:text-fg pointer-fine:lg:size-8"
        className="-my-2 -mr-2 shrink-0"
      >
        {hasDraft ? (
          <Link href={draftHref} role="menuitem" className={menuItemClass}>
            <FolderOpen aria-hidden />
            Ouvrir le brouillon
          </Link>
        ) : !garde ? (
          // Une lettre ne naît que d'un chantier gardé pour l'entreprise : on la garde d'abord, sur la page du chantier.
          <Link href={`/chantiers/${projectId}`} role="menuitem" className={menuItemClass}>
            <Sparkles aria-hidden />
            Gardez d&apos;abord ce chantier pour cette entreprise
          </Link>
        ) : busy ? (
          // Rédaction déjà lancée : l'élément le dit au lieu d'en offrir une seconde.
          <span role="menuitem" aria-disabled="true" tabIndex={-1} className={cn(menuItemClass, "cursor-default hover:bg-transparent hover:text-fg-2")}>
            <Sparkles aria-hidden />
            Rédaction par l&apos;IA en cours
          </span>
        ) : (
          <button type="button" role="menuitem" className={menuItemClass} onClick={start}>
            <Sparkles aria-hidden />
            Préparer avec l&apos;IA
          </button>
        )}
      </Menu>
      {busy && !hasDraft && (
        // Annoncée seulement par la commande qui a lancé la rédaction (le bouton d'en-tête a sa propre ligne d'état).
        <p role={running ? "status" : undefined} className="basis-full pl-8 text-small text-muted">
          Rédaction par l&apos;IA… Environ une minute.
        </p>
      )}
      {error && (
        <p role="alert" className="basis-full pl-8 text-small text-danger">
          {error}
        </p>
      )}
    </>
  );
}

/** Bouton principal de « Pour vos entreprises » : préparer le brouillon de l'entreprise la plus concernée qui n'en a pas. */
export function PrepareDraftButton({ projectId, companyId, draftHref, label }: { projectId: string; companyId: string; draftHref: string; label: string }) {
  const { start, running, busy, error } = useDraftJob(projectId, companyId, draftHref);
  return (
    <div className={cn("flex min-w-0 flex-col items-start gap-1.5 sm:items-end sm:text-right", headerActionClass)}>
      <Button variant="primary" size="sm" icon={<Sparkles aria-hidden />} loading={busy} onClick={start}>
        {busy ? "Rédaction par l'IA…" : label}
      </Button>
      {running && (
        <p role="status" className="text-small text-muted">
          Environ une minute.
        </p>
      )}
      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
