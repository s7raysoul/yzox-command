import Link from "next/link";
import type { NouveauDUneEntreprise } from "@/chantiers/lecture";
import { cn } from "@/kit/cn";

// « Toutes » : Nouveau entreprise par entreprise (ergonome, 16.11.2026 : en « Toutes », la liste triée par meilleure note est
// surtout celle du chauffage ; les 8 avis notés 5 de Carrelage y sont noyés). Une case par entreprise, avec ses avis notés 5
// et 4 ; un appui ouvre sa liste (lien ?entreprise=, sans changer le choix de l'appareil). Au téléphone, une seule rangée qui
// défile sur le côté (comme les pastilles d'entreprise en haut) : la liste ne descend que d'une ligne ; en grille plus large.

export type EntrepriseNommee = { id: string; court: string; nom: string };

/** « 8 notés 5, 291 notés 4 » (les mots de la liste) ; sans avis notés 4 ou 5 : « aucun noté 4 ou 5 ». */
export function texteParEntreprise(e: Pick<NouveauDUneEntreprise, "cinq" | "quatre">): string {
  if (e.cinq === 0 && e.quatre === 0) return "aucun noté 4 ou 5";
  const notes = (n: number, k: number) => `${n} noté${n > 1 ? "s" : ""} ${k}`;
  return [e.cinq > 0 ? notes(e.cinq, 5) : null, e.quatre > 0 ? notes(e.quatre, 4) : null].filter(Boolean).join(", ");
}

export function NouveauParEntreprise({
  lignes,
  entreprises,
  href,
  className,
}: {
  lignes: readonly NouveauDUneEntreprise[];
  entreprises: readonly EntrepriseNommee[];
  href: (id: string) => string;
  className?: string;
}) {
  if (lignes.length < 2) return null;
  return (
    // Au téléphone, rien (contrôle d'ensemble, G3) : les pastilles d'entreprise du haut de l'écran font déjà ce travail, et la
    // rangée repoussait le premier chantier sous le pli.
    <nav aria-label="Nouveau par entreprise" className={cn("hidden flex-col gap-1.5 sm:flex", className)}>
      <p className="hidden px-1 text-second font-semibold text-encre-2 sm:block">Par entreprise</p>
      {/* Au téléphone : la rangée déborde jusqu'au bord de l'écran (marges négatives), la case suivante dépasse et dit qu'il y en a d'autres. */}
      <ul className="-mx-4 flex snap-x scroll-px-4 gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 xl:grid-cols-5 [&::-webkit-scrollbar]:hidden">
        {lignes.map((l) => {
          const e = entreprises.find((x) => x.id === l.id);
          if (!e) return null;
          return (
            <li key={l.id} className="shrink-0 snap-start sm:min-w-0">
              <Link
                href={href(l.id)}
                prefetch={false}
                aria-label={`${e.nom} : ${texteParEntreprise(l)}, ${l.total} avis dans Nouveau`}
                className="flex min-h-12 flex-col justify-center rounded-tuile bg-carte px-3 py-1.5 shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte-2 active:bg-filet"
              >
                <span className="truncate text-courant leading-tight font-bold text-encre">{`${e.court} ›`}</span>
                <span className="truncate text-second leading-tight text-encre-2">{texteParEntreprise(l)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
