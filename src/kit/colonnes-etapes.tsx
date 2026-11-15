import { cn } from "./cn";
import { ETAPES } from "./etapes";

// Les cinq étapes en colonnes, pour l'ordinateur (maquette D, tableau du bas de l'écran Aujourd'hui) : une carte par étape,
// titre au pluriel avec son icône et son nombre, des Tuile dedans, et un état vide qui dit ce qui arrivera dans la colonne.
// Largeurs de la maquette : les colonnes chargées (Nouveaux, Gardés) sont plus larges. Chaque colonne a une largeur minimale
// où tout tient (Nouveaux : une tuile et ses deux ronds de 48 px) ; en dessous (environ 960 px de contenu, donc moins de 1280
// px d'écran avec le menu), le tableau défile à l'horizontale plutôt que de couper un rond.

export type Colonne = {
  nombre?: number | null;
  /** Les tuiles de la colonne, et au besoin un lien « Voir les 14 autres » (LienColonne). */
  contenu?: React.ReactNode;
  /** Quand la colonne est vide : une phrase en gras et ce qui arrivera ici. */
  vide?: { titre: string; texte?: string };
};

export function ColonnesEtapes({ colonnes, className }: { colonnes: readonly [Colonne, Colonne, Colonne, Colonne, Colonne]; className?: string }) {
  return (
    // Région focalisable : au clavier, les flèches font défiler le tableau quand il dépasse.
    <div role="region" aria-label="Chantiers par étape" tabIndex={0} className={cn("-mx-1 overflow-x-auto px-1 pb-2", className)}>
    <div className="grid min-h-0 grid-cols-[minmax(252px,1.55fr)_minmax(180px,1.15fr)_minmax(150px,.75fr)_minmax(170px,1fr)_minmax(150px,.75fr)] gap-3.5">
      {ETAPES.map((etape, i) => {
        const colonne = colonnes[i];
        const Icone = etape.icone;
        return (
          <section key={etape.cle} aria-label={etape.pluriel} className="flex min-w-0 flex-col gap-2 rounded-carte bg-carte px-3 py-3.5 shadow-carte">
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
    </div>
  );
}
