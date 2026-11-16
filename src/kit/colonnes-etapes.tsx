import { cn } from "./cn";
import { ETAPES } from "./etapes";
import { RetenirDefilement } from "./memoire-liste";

// Les cinq étapes en colonnes, pour l'ordinateur (maquette D, tableau du bas de l'écran Aujourd'hui) : une carte par étape,
// titre au pluriel avec son icône et son nombre, des Tuile dedans, et un état vide qui dit ce qui arrivera dans la colonne.
// Largeurs de la maquette : les colonnes chargées (Nouveaux, Gardés) sont plus larges. Chaque colonne a une largeur minimale
// où tout tient (Nouveaux : une tuile et ses deux ronds de 48 px) ; en dessous (environ 960 px de contenu, donc moins de 1280
// px d'écran avec le menu), le tableau défile à l'horizontale plutôt que de couper un rond.

export type Colonne = {
  /** Le nombre de l'étape : un nombre, ou un élément qui le calcule (rien quand il vaut zéro). */
  nombre?: React.ReactNode;
  /** Les tuiles de la colonne, et au besoin un lien « Voir les 14 autres » (LienColonne). */
  contenu?: React.ReactNode;
  /** Quand la colonne est vide : une phrase en gras et ce qui arrivera ici. */
  vide?: { titre: string; texte?: string };
};

/**
 * defile : chaque colonne a la hauteur de l'écran et défile seule, son titre reste en haut (la page Chantiers, où une colonne
 * peut compter des dizaines de chantiers). choisie : la colonne de l'étape demandée par l'adresse (liseré).
 */
export function ColonnesEtapes({
  colonnes,
  defile = false,
  egales = false,
  choisie,
  sansNouveau = false,
  className,
}: {
  colonnes: readonly [Colonne, Colonne, Colonne, Colonne, Colonne];
  /** Sans la colonne Nouveau (page Chantiers, ordinateur large : Nouveau a sa liste pleine largeur, le tableau ne montre que Gardé à Signé). */
  sansNouveau?: boolean;
  defile?: boolean;
  /** Colonnes de largeurs proches (150 px au moins ; Nouveau et Gardés un peu plus larges ; sans défiler dès 1280 px d'écran) : la page Chantiers, où chaque étape peut être pleine. */
  egales?: boolean;
  choisie?: number;
  className?: string;
}) {
  return (
    // Région focalisable : au clavier, les flèches font défiler le tableau quand il dépasse.
    <div role="region" aria-label="Chantiers par étape" tabIndex={0} className={cn("-mx-1 overflow-x-auto px-1 pb-2", className)}>
    <div className="grid min-h-0 gap-3.5" style={{ gridTemplateColumns: pistes(colonnes, egales, sansNouveau) }}>
      {ETAPES.map((etape, i) => {
        if (sansNouveau && i === 0) return null;
        const colonne = colonnes[i];
        const Icone = etape.icone;
        // Lot 13 : une colonne vide se réduit à son titre et à son nombre ; la place va aux colonnes remplies (Nouveau d'abord).
        const reduite = !colonne.contenu;
        return (
          <section
            key={etape.cle}
            aria-label={etape.pluriel}
            aria-current={choisie === i ? "true" : undefined}
            className={cn(
              "flex min-w-0 flex-col gap-2 rounded-carte bg-carte px-3 py-3.5 shadow-carte",
              defile && !reduite && "max-h-[calc(100dvh-15rem)] min-h-[280px] overflow-y-auto overscroll-contain pt-0",
              choisie === i && "shadow-[inset_0_0_0_2px_var(--encre),var(--shadow-carte)]",
              reduite && "self-start",
            )}
          >
            <h3
              className={cn(
                "flex gap-2 pb-1 text-courant font-bold",
                // Réduite : l'icône au-dessus du titre, pour tenir dans la colonne étroite sans couper le mot.
                reduite ? "flex-col items-start px-1.5 pt-0.5" : "items-center",
                defile && !reduite ? "sticky top-0 z-20 -mx-3 bg-carte px-[18px] pt-3.5" : !reduite && "px-1.5 pt-0.5",
              )}
            >
              <Icone aria-hidden className="size-[18px] shrink-0 stroke-2 text-encre-2" />
              <span className={cn("min-w-0", !reduite && "truncate")}>{etape.pluriel}</span>
              {colonne.nombre ? <span className="ml-auto font-bold text-encre-2">{colonne.nombre}</span> : null}
            </h3>
            {colonne.contenu}
            {/* Colonne qui défile seule : sa position revient au retour par l'historique (kit/memoire-liste.ts). */}
            {defile && <RetenirDefilement nom={etape.cle} />}
            {reduite && colonne.vide && (
              // Réduite : la phrase en gras seulement ; ce qui arrivera ici est dit au survol et lu par les lecteurs d'écran.
              <p className="px-1.5 py-1.5 text-second leading-[1.45] text-encre-2" title={colonne.vide.texte}>
                <b className="block text-encre">{colonne.vide.titre}</b>
                {colonne.vide.texte && <span className="sr-only">{` ${colonne.vide.texte}`}</span>}
              </p>
            )}
          </section>
        );
      })}
    </div>
    </div>
  );
}

/** Largeur d'une colonne vide : son icône, son titre au pluriel dessous, et sa phrase courte sur deux ou trois lignes. */
const REDUITE = "minmax(128px,128px)";

/**
 * Les largeurs des cinq colonnes. Remplies : celles de la maquette (Nouveau et Gardés plus larges ; egales : Nouveau prend la
 * place, les autres ont des largeurs proches, sans défiler dès 1280 px d'écran). Vides : réduites (REDUITE), et la place libérée revient aux colonnes remplies.
 */
export function pistes(colonnes: readonly Colonne[], egales: boolean, sansNouveau = false): string {
  const pleines = egales
    ? ["minmax(246px,2fr)", "minmax(230px,1.2fr)", "minmax(150px,1fr)", "minmax(150px,1fr)", "minmax(150px,1fr)"]
    : ["minmax(252px,1.55fr)", "minmax(180px,1.15fr)", "minmax(150px,.75fr)", "minmax(170px,1fr)", "minmax(150px,.75fr)"];
  return colonnes
    .flatMap((c, i) => (sansNouveau && i === 0 ? [] : [c.contenu ? (sansNouveau ? "minmax(200px,1fr)" : pleines[i]) : REDUITE]))
    .join(" ");
}
