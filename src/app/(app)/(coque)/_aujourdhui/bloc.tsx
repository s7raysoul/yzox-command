import { Suspense } from "react";
import { TitreSection, type TonCarte } from "@/kit/carte";
import { cn } from "@/kit/cn";
import { SansErreur } from "../../shell/sans-erreur";

// Un écran qui arrive morceau par morceau (18.11.2026) : chaque bloc n'attend que sa lecture. Pendant ce temps, sa place est
// gardée par des formes grises (celles de l'attente d'une page et du tour : bg-carte-2, sans pulsation, rien ne bouge), pour
// que rien ne saute quand le bloc arrive. La page annonce « Chargement… » une fois (loading.tsx) ; les places grises des
// blocs ne sont ni lues ni touchées.

/**
 * Un bloc qui attend sa lecture : `attente` à sa place (rien par défaut), puis ce que `children` rend de la lecture. La
 * lecture ne lève pas : un échec est une valeur (null) que le bloc dit lui-même. Si la réponse du serveur est coupée avant
 * l'arrivée du bloc, le reste de l'écran reste : le bloc est absent, ou remplacé par `coupe` (son message, avec « Réessayer »).
 */
export function Bloc<T>({
  lecture,
  attente: place = null,
  coupe = null,
  children,
}: {
  lecture: Promise<T>;
  attente?: React.ReactNode;
  coupe?: React.ReactNode;
  children: (lu: T) => React.ReactNode;
}) {
  // Avec la place grise, une marque cachée : le bloc est encore en route (shell/une-seule-navigation.tsx : un deuxième toucher
  // sur l'onglet de la page qui arrive ne relance pas tout au serveur), même quand le bloc n'a pas de place grise.
  const attente = (
    <>
      {place}
      <span hidden data-bloc-en-route="" />
    </>
  );
  return (
    <SansErreur secours={coupe}>
      <Suspense fallback={attente}>
        <Lu lecture={lecture}>{children}</Lu>
      </Suspense>
    </SansErreur>
  );
}

async function Lu<T>({ lecture, children }: { lecture: Promise<T>; children: (lu: T) => React.ReactNode }) {
  return <>{children(await lecture)}</>;
}

/** La place d'un bloc pendant sa lecture. */
export function Attente({ className, style, children }: { className?: string; style?: React.CSSProperties; children?: React.ReactNode }) {
  return (
    <div aria-busy="true" aria-hidden className={className} style={style}>
      {children}
    </div>
  );
}

/**
 * La place exacte d'un bloc dont la forme est déjà connue : son contenu probable (children : la phrase d'un bloc vide, le
 * bouton avec son nombre attendu…), rendu invisible pour ne donner que sa taille, à toutes les largeurs d'écran, sous une
 * forme grise. Rien n'y est lu ni touché. `forme` : la place de la forme grise dans le bloc (tout le bloc par défaut).
 */
export function AttenteComme({ children, className, forme = "inset-0" }: { children: React.ReactNode; className?: string; forme?: string }) {
  return (
    <Attente className={cn("relative", className)}>
      <div className="invisible" inert>
        {children}
      </div>
      <span className={cn("absolute rounded-tuile bg-carte-2", forme)} />
    </Attente>
  );
}

/** Hauteurs mesurées des pièces d'une carte du kit (px) : une ligne simple, le pied (« Voir les 3 autres »), le titre quand il n'est pas donné. */
const LIGNE = 68;
const PIED = 48;
const TITRE = 42;

/**
 * La place d'une carte : son titre (le vrai, invisible : il passe sur une ou deux lignes selon la largeur, comme il le fera),
 * `lignes` lignes (de `hauteurLigne` px, ou de la hauteur que donne `classeLigne` selon la largeur de l'écran), et son pied
 * s'il y en aura un.
 */
export function AttenteCarte({
  titre,
  ton,
  lignes = 1,
  hauteurLigne = LIGNE,
  classeLigne,
  pied = false,
  className,
}: {
  titre?: string;
  ton?: TonCarte;
  lignes?: number;
  hauteurLigne?: number;
  classeLigne?: string;
  pied?: boolean;
  className?: string;
}) {
  return (
    <Attente className={cn("relative rounded-carte bg-carte-2 py-2", className)}>
      <div className="invisible" inert>
        {titre ? <TitreSection ton={ton} compteur={0}>{titre}</TitreSection> : <div style={{ height: TITRE }} />}
      </div>
      {Array.from({ length: Math.max(1, lignes) }, (_, i) => (
        <div key={i} className={classeLigne} style={classeLigne ? undefined : { height: hauteurLigne }} />
      ))}
      {pied && <div style={{ height: PIED }} />}
    </Attente>
  );
}

/**
 * Hauteur moyenne d'une ligne à décider (✕ ✓), mesurée : son texte passe sur une ou deux lignes selon la largeur (120 à 160 px
 * en « Toutes », 140 à 180 px pour une entreprise choisie, qui dit en plus pour qui d'autre l'avis compte).
 */
export const LIGNE_A_DECIDER = { toutes: "h-[134px] xl:h-[121px]", entreprise: "h-[167px] xl:h-[154px]" } as const;

/** La place d'une phrase posée hors carte, quand sa forme n'est pas connue : deux lignes de texte courant. */
export function AttentePhrase({ className }: { className?: string }) {
  return (
    <Attente className={cn("flex flex-col gap-2 px-2 py-0.5", className)}>
      <span className="h-4 w-11/12 rounded-full bg-carte-2" />
      <span className="h-4 w-2/3 rounded-full bg-carte-2" />
    </Attente>
  );
}

/** La place du titre de la page (la phrase du matin), quand sa forme n'est pas connue : deux lignes. */
export function AttenteTitre() {
  return (
    <Attente className="mt-1.5 flex max-w-[38ch] flex-col gap-2 py-1">
      <span className="h-[23px] w-11/12 rounded-full bg-carte-2 lg:h-7" />
      <span className="h-[23px] w-3/5 rounded-full bg-carte-2 lg:h-7" />
    </Attente>
  );
}

/** La place des tuiles d'une colonne (ordinateur large). */
export function AttenteTuiles({ nombre }: { nombre: number }) {
  return (
    <Attente className="flex flex-col gap-2">
      {Array.from({ length: Math.max(1, nombre) }, (_, i) => (
        <span key={i} className="h-[84px] rounded-tuile bg-carte-2" />
      ))}
    </Attente>
  );
}
