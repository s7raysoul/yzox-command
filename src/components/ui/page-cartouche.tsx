import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { cn } from "./cn";

export type CartoucheCell = {
  /** « Pertinents ». */
  label: string;
  /** « 1'061 » (formatCount) ou <Montant size="cartouche" />. */
  value: React.ReactNode;
  /** « nombre » (défaut) : valeur en chiffres de cote 24/30 ; « objet » : un texte (commune, client, état), comme le cartouche
   *  de la carte du Tri : text-body font-medium text-fg truncate, titre complet en `title`. */
  kind?: "nombre" | "objet";
  /** Sous-ligne, text-small text-muted. */
  sub?: React.ReactNode;
  /** La case est un filtre : lien. Case active : href de la page sans `vue` (un second toucher montre tout). */
  href?: string;
  /** aria-current="true", filet d'encre de 2 px en haut de la case. */
  active?: boolean;
};

/**
 * Cartouche à filets, comme au bas d'un plan : les filets naissent des espaces d'un pixel de la grille (gap-px sur bg-line),
 * chaque case sur bg-surface. Même dessin pour Stakes et les en-têtes à cartouche.
 */
export const cartoucheClass = "grid min-w-0 gap-px overflow-hidden rounded-panel border border-line-strong bg-line";

/**
 * Actions d'en-tête : au téléphone, deux par rangée à parts égales (une action seule prend toute la largeur, jamais une pile
 * de boutons pleine largeur) ; un libellé trop long pour une demi-largeur prend sa rangée au lieu de déborder de l'écran ; un
 * message (p) prend toujours sa rangée. Dès 640 px une rangée ; dès 1024 px, une rangée à droite du titre, ou sous le titre
 * (toujours à droite) quand le titre n'aurait plus ses 28rem à côté : jamais une boîte plafonnée où elles s'empileraient.
 */
export const headerActionsClass =
  "flex min-w-0 flex-wrap gap-2 max-sm:[&>*]:grow max-sm:[&>*]:basis-[calc(50%-0.25rem)] max-sm:[&>p]:basis-full sm:items-center lg:ml-auto lg:max-w-full lg:shrink-0 lg:justify-end";

/** Colonne du titre d'un en-tête à actions : 28rem au moins à côté des actions dès 1024 px, sinon les actions passent dessous. */
export const headerTitleClass = "min-w-0 lg:flex-[1_1_min(100%,28rem)]";

// Classes écrites en entier : Tailwind ne compose pas sm:grid-cols-${n}.
const COLUMNS: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-2",
  3: "grid-cols-2 sm:grid-cols-3",
  4: "grid-cols-2 sm:grid-cols-4",
};

const backClass =
  "-ml-1.5 inline-flex h-(--control-h) items-center gap-1 rounded-control pr-2 pl-0.5 text-small font-medium text-muted transition-colors hover:text-fg pointer-fine:lg:h-8";

/** Une case à 0 n'est pas un lien : rien à filtrer. */
function isZero(value: React.ReactNode) {
  return value === 0 || value === "0";
}

/** Cases seules (cartouche d'un objet dans une page : fiche du devis). */
export function CartoucheCells({
  cells,
  label,
  columns = "auto",
  className,
}: {
  cells: CartoucheCell[];
  label: string;
  columns?: "auto" | "3";
  className?: string;
}) {
  const three = columns === "3";
  const count = cells.length;
  return (
    <section aria-label={label} className={cn(cartoucheClass, three ? "grid-cols-2 min-[360px]:grid-cols-3" : COLUMNS[Math.min(4, Math.max(1, count))], className)}>
      {cells.map((cell, index) => {
        const objet = cell.kind === "objet";
        // Case seule sur la dernière rangée de deux colonnes : elle prend toute la largeur.
        const alone = count % 2 === 1 && index === count - 1 && count > 1;
        const span = alone && (three ? "col-span-2 min-[360px]:col-span-1" : count === 3 ? "col-span-2 sm:col-span-1" : "col-span-2");
        const title = objet && (typeof cell.value === "string" || typeof cell.value === "number") ? String(cell.value) : undefined;
        const body = (
          <>
            <span className={cn("block text-small text-muted", three ? "truncate" : "")} title={three ? cell.label : undefined}>
              {cell.label}
            </span>
            <span
              title={title}
              className={cn(
                "block min-w-0 text-fg",
                objet ? "truncate text-body font-medium" : three ? "font-cote text-[20px] leading-[26px]" : "font-cote text-[24px] leading-[30px]",
              )}
            >
              {cell.value}
            </span>
            {cell.sub != null && cell.sub !== false && <span className="block text-small text-muted">{cell.sub}</span>}
          </>
        );
        const cellClass = cn("block min-w-0 bg-surface", objet ? "py-2.5" : "py-3", three ? "px-3 sm:px-5" : "px-4 sm:px-5", span);
        if (cell.href && !isZero(cell.value)) {
          return (
            <Link
              key={cell.label}
              href={cell.href}
              aria-current={cell.active ? "true" : undefined}
              className={cn(
                cellClass,
                // Anneau de focus à l'intérieur de la case : le cartouche arrondi (overflow-hidden) le couperait au bord.
                "transition-colors hover:bg-surface-2 focus-visible:outline-offset-[-2px]",
                cell.active && "shadow-[inset_0_2px_0_var(--ink)]",
              )}
            >
              {body}
            </Link>
          );
        }
        return (
          <div key={cell.label} aria-current={cell.active ? "true" : undefined} className={cn(cellClass, cell.active && "shadow-[inset_0_2px_0_var(--ink)]")}>
            {body}
          </div>
        );
      })}
    </section>
  );
}

/**
 * En-tête de page à cartouche : retour, image, titre et actions, puis 2 à 4 cases (chacune un vrai filtre, ou l'objet de la
 * page). Seulement là où chaque case filtre ou porte l'objet : Projets, Suivi, À valider, fiche du lieu, fiche entreprise ;
 * ailleurs, PageHeader.
 */
export function PageCartouche({
  title,
  back,
  media,
  lead,
  meta,
  actions,
  cells,
  view,
  columns = "auto",
  actionsInline = false,
  below,
  help,
  label,
}: {
  /** h1 font-display text-page-m lg:text-page. */
  title: React.ReactNode;
  back?: { href: string; label: string };
  /** Entre la rangée du retour et le h1 (images de la fiche du lieu). */
  media?: React.ReactNode;
  /** Devant le titre (Sceau de 40 de la fiche entreprise). */
  lead?: React.ReactNode;
  /** Ligne sous le titre (Meta, Tag, Deadline). */
  meta?: React.ReactNode;
  /** À droite dès 1024 px ; au téléphone, grille de 2 colonnes (jamais en pile). */
  actions?: React.ReactNode;
  /** 2 à 4. */
  cells: CartoucheCell[];
  /** Filtre posé : ligne « Vue : Bloqués. Tout afficher » sous les cases. */
  view?: { label: string; clearHref: string };
  /** "3" : trois colonnes dès 360 px (À valider), valeurs de 20 px. */
  columns?: "auto" | "3";
  /** Une seule action sm à droite du titre, même au téléphone. */
  actionsInline?: boolean;
  /** Sous les cases, pleine largeur (Cote de la fenêtre). */
  below?: React.ReactNode;
  /** Contenu du <details> « Comment ça marche » (remplace la phrase grise de description), sur la ligne de meta. */
  help?: React.ReactNode;
  /** aria-label de la section des cases (« Projets en chiffres »). */
  label: string;
}) {
  const heading = (
    <div className={cn("flex min-w-0 gap-3", lead ? "items-center" : "items-start")}>
      {lead}
      <h1 className="min-w-0 flex-1 font-display text-page-m text-fg lg:text-page">{title}</h1>
      {actions && actionsInline && <div className="flex shrink-0 items-center gap-2 pt-0.5">{actions}</div>}
    </div>
  );

  return (
    <header className="space-y-4">
      {back && (
        // 8 px sous le retour, comme PageHeader : mb-2 remplace la marge de space-y (spécificité nulle), il ne s'y retranche pas.
        <div className="mb-2">
          <Link href={back.href} className={backClass}>
            <ChevronLeft aria-hidden />
            {back.label}
          </Link>
        </div>
      )}
      {media}
      <div className="flex flex-col gap-4 lg:flex-row lg:flex-wrap lg:items-start lg:justify-between lg:gap-x-8">
        <div className={headerTitleClass}>
          {heading}
          {help ? (
            // « Comment ça marche » sur la ligne de meta (À valider : à côté de « Mes brouillons ») ; ouvert, il prend sa rangée.
            <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
              {meta}
              <details className="group text-small open:basis-full">
                <summary className="inline-flex min-h-(--control-h) cursor-pointer items-center font-medium text-muted transition-colors hover:text-fg pointer-fine:min-h-0">
                  Comment ça marche
                </summary>
                <div className="mt-1 max-w-[68ch] text-muted">{help}</div>
              </details>
            </div>
          ) : (
            meta && <div className="mt-1.5">{meta}</div>
          )}
        </div>
        {actions && !actionsInline && <div className={headerActionsClass}>{actions}</div>}
      </div>
      <CartoucheCells cells={cells} label={label} columns={columns} />
      {view && (
        <p className="text-small text-muted">
          Vue{" "}: {view.label}.{" "}
          <Link href={view.clearHref} className="font-medium text-accent hover:underline">
            Tout afficher
          </Link>
        </p>
      )}
      {below}
    </header>
  );
}
