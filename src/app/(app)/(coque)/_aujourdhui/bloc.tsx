import { Suspense } from "react";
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
  attente = null,
  coupe = null,
  children,
}: {
  lecture: Promise<T>;
  attente?: React.ReactNode;
  coupe?: React.ReactNode;
  children: (lu: T) => React.ReactNode;
}) {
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

/** Hauteurs d'une carte du kit : son titre et ses marges, une ligne simple, une ligne à décider (✕ ✓), son pied (« Voir les 3 autres »). */
const TITRE = 60;
const LIGNE = 68;
const LIGNE_A_DECIDER = 121;
const PIED = 52;

/** La place d'une carte : son titre, `lignes` lignes (aDecider : des lignes avec ✕ ✓, plus hautes), et son pied s'il y en aura un. */
export function AttenteCarte({ lignes = 1, aDecider = false, pied = false, className }: { lignes?: number; aDecider?: boolean; pied?: boolean; className?: string }) {
  const hauteur = TITRE + Math.max(1, lignes) * (aDecider ? LIGNE_A_DECIDER : LIGNE) + (pied ? PIED : 0);
  return <Attente className={cn("rounded-carte bg-carte-2", className)} style={{ height: hauteur }} />;
}

/** La place d'une phrase posée hors carte (« Aucun devis en cours… ») : deux lignes de texte courant. */
export function AttentePhrase({ className }: { className?: string }) {
  return (
    <Attente className={cn("flex flex-col gap-2 px-2 py-0.5", className)}>
      <span className="h-4 w-11/12 rounded-full bg-carte-2" />
      <span className="h-4 w-2/3 rounded-full bg-carte-2" />
    </Attente>
  );
}

/** La place du titre de la page (la phrase du matin) : deux lignes. */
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
