import { cn } from "./cn";
import { ETAPES } from "./etapes";

// Les cinq étapes en colonnes, pour l'ordinateur (maquette D, tableau du bas de l'écran Aujourd'hui) : une carte par étape,
// titre au pluriel avec son icône et son nombre, des Tuile dedans, et un état vide qui dit ce qui arrivera dans la colonne.
// Largeurs de la maquette : les colonnes chargées (Nouveaux, Gardés) sont plus larges.

export type Colonne = {
  nombre?: number | null;
  /** Les tuiles de la colonne, et au besoin un lien « Voir les 14 autres » (LienColonne). */
  contenu?: React.ReactNode;
  /** Quand la colonne est vide : une phrase en gras et ce qui arrivera ici. */
  vide?: { titre: string; texte?: string };
};

export function ColonnesEtapes({ colonnes, className }: { colonnes: readonly [Colonne, Colonne, Colonne, Colonne, Colonne]; className?: string }) {
  return (
    <div className={cn("grid min-h-0 grid-cols-[1.55fr_1.15fr_.75fr_1fr_.75fr] gap-3.5", className)}>
      {ETAPES.map((etape, i) => {
        const colonne = colonnes[i];
        const Icone = etape.icone;
        return (
          <section key={etape.cle} aria-label={etape.pluriel} className="flex min-w-0 flex-col gap-2 overflow-hidden rounded-carte bg-carte px-3 py-3.5 shadow-carte">
            <h3 className="flex items-center gap-2 px-1.5 pt-0.5 pb-1 text-courant font-bold">
              <Icone aria-hidden className="size-[18px] shrink-0 stroke-2 text-encre-2" />
              <span className="min-w-0 truncate">{etape.pluriel}</span>
              {colonne.nombre ? <span className="ml-auto font-bold text-encre-2">{colonne.nombre}</span> : null}
            </h3>
            {colonne.contenu}
            {!colonne.contenu && colonne.vide && (
              <p className="px-1.5 py-1.5 text-second leading-[1.45] text-encre-2">
                <b className="mb-1 block text-[15px] text-encre">{colonne.vide.titre}</b>
                {colonne.vide.texte}
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}
