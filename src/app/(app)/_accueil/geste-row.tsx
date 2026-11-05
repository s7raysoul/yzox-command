import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { CompanyMark } from "@/brand/company-marks-from";
import { Bande } from "@/components/ui/bande";
import { cn } from "@/components/ui/cn";
import { Deadline } from "@/components/ui/deadline";
import { Montant } from "@/components/ui/montant";
import { listClass } from "@/components/ui/panel";
import { tonBande } from "@/today/rules";
import type { Geste } from "@/today/types";

/** Sceaux des entreprises du plan (lettres avec voisines), lus avec le plan : aucune lecture de plus. */
export type CompanyMarks = ReadonlyMap<string, CompanyMark>;

// Choses à faire visibles sous « Ensuite » ; les suivantes sont repliées.
const SHOWN = 6;

/** Page de la chose à faire : le premier bouton qui reste dans l'application (sinon, la ligne n'est pas un lien). */
function pageHref(geste: Geste) {
  return [geste.primary, geste.secondary].find((action) => action && (action.kind ?? "link") === "link")?.href ?? null;
}

/**
 * Détail sous le titre quand le sigle du devis est écrit en tête : la phrase ne le répète pas (« Question sur le devis,
 * hier… »).
 */
function detailSansRef(detail: string | null, ref: string | null) {
  return detail && ref ? detail.replace(` ${ref}`, "") : detail;
}

/**
 * Ligne de « Ensuite » : une seule cible (toute la ligne mène à la page de la chose à faire), la bande de son ton au bord
 * gauche, le titre (deux lignes au plus), puis le sigle du devis et le détail sur une ligne, avec l'échéance à droite.
 * Le montant (à l'encre) se range à droite de la dernière ligne du titre, ou dessous s'il n'y tient pas : à côté du sigle
 * (88 px) et d'un montant à six chiffres (136 px), le détail n'avait que 53 à 68 px au téléphone et la date se coupait.
 * Ni bouton ni rond : le seul bouton principal de la page est celui de « Maintenant ».
 */
export function GesteRow({ geste, today }: { geste: Geste; today: string }) {
  const href = pageHref(geste);
  const detail = detailSansRef(geste.detail, geste.devisRef);
  const due = !geste.amount && geste.due;
  const content = (
    <>
      {geste.amount ? (
        // Flottant après le texte : il prend la fin de la dernière ligne du titre s'il y a la place, sinon une ligne à lui.
        // Sans line-clamp (un titre rogné cacherait le montant) : TITLE_MAX tient le titre à 70 caractères.
        <span className="flow-root leading-[21px] font-medium text-fg">
          {geste.title}{" "}
          <Montant value={geste.amount.value} tax={geste.amount.tax} size="m" className="float-right ml-3 leading-[21px] text-fg" />
        </span>
      ) : (
        <span className="line-clamp-2 leading-[21px] font-medium text-fg">{geste.title}</span>
      )}
      {(geste.devisRef || detail || due) && (
        <span className="mt-0.5 flex min-w-0 items-baseline gap-3">
          <span className="line-clamp-1 min-w-0 flex-1 text-small text-muted">
            {geste.devisRef && <span className="font-medium text-fg-2">{geste.devisRef}</span>}
            {geste.devisRef && detail ? " " : null}
            {detail}
          </span>
          {due && <Deadline date={due.date} label={due.label} kind={due.kind} passe={due.passe} today={today} />}
        </span>
      )}
    </>
  );
  const box = "flex min-h-16 min-w-0 flex-col justify-center px-5 py-2.5 lg:px-6";
  return (
    <li data-geste={geste.kind} className="relative">
      <Bande ton={tonBande(geste.tone)} />
      {href ? (
        <Link href={href} className={cn(box, "transition-colors hover:bg-surface-2 focus-visible:outline-offset-[-2px]")}>
          {content}
        </Link>
      ) : (
        <div className={box}>{content}</div>
      )}
    </li>
  );
}

/** « Ensuite » : les choses à faire après « Maintenant », six visibles, les autres dans un repli sans JavaScript. */
export function Ensuite({ gestures, today }: { gestures: Geste[]; today: string }) {
  if (gestures.length === 0) return null;
  const shown = gestures.slice(0, SHOWN);
  const folded = gestures.slice(SHOWN);
  return (
    // Le panneau de Panel flush, avec un en-tête plus serré au téléphone (une ligne de plus au-dessus de la barre du pouce) ;
    // overflow-hidden : les bandes des lignes extrêmes suivent l'arrondi du panneau.
    <section aria-labelledby="ensuite-titre" className="min-w-0 overflow-hidden rounded-panel border border-line bg-surface pb-2">
      <h2 id="ensuite-titre" className="px-5 pt-4 pb-2 font-display text-panel text-fg lg:px-6 lg:pt-5 lg:pb-3">
        Ensuite
      </h2>
      <ul className={listClass}>
        {shown.map((geste) => (
          <GesteRow key={geste.key} geste={geste} today={today} />
        ))}
      </ul>
      {folded.length > 0 && (
        <details className="group border-t border-line">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 px-5 text-small font-medium text-fg-2 hover:text-fg lg:px-6 [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 text-muted group-open:rotate-90" aria-hidden />
            Et {folded.length} {folded.length > 1 ? "autres choses" : "autre chose"} à faire
          </summary>
          <ul className={cn(listClass, "border-t border-line")}>
            {folded.map((geste) => (
              <GesteRow key={geste.key} geste={geste} today={today} />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
