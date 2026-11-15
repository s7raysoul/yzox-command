import { SqueletteSortie } from "@/components/ui/revele";

/**
 * Squelette du Tri, affiché dès le toucher de l'onglet, aux mesures de l'écran : ligne du titre (30 px), Mètre (12 px), ligne
 * des liasses (44 px), puis la carte (bandeau de 36 px, cartouche de 64 px, titre, une ligne, interrupteurs de 52 px, une ligne).
 * Blocs statiques, sans pulsation (design § 8) ; il sort en fondu pendant que la page entre (Revele).
 */
export default function Loading() {
  return (
    <SqueletteSortie>
      <div role="status" aria-busy="true">
        <span className="sr-only">Chargement…</span>
        <div className="flex h-[30px] items-center lg:h-9">
          <div className="h-6 w-56 max-w-full rounded-row bg-surface-2 lg:h-8" />
        </div>
        <div className="mt-2 h-3 rounded-row bg-surface-2" />
        <div className="mt-2 h-11 rounded-row bg-surface-2" />
        <div className="mt-3 lg:mt-8 lg:grid lg:grid-cols-12 lg:items-start lg:gap-8">
          <div className="overflow-hidden rounded-panel border border-line-strong bg-surface lg:col-span-7">
            <div className="flex h-9 items-center border-b border-line px-4">
              <div className="h-6 w-44 rounded-full bg-surface-2" />
            </div>
            <div className="grid grid-cols-[64px_1fr] gap-3 border-b border-line px-4 py-2.5">
              <div className="size-16 rounded-row bg-surface-2" />
              <div className="space-y-2 py-1">
                <div className="h-4 w-32 rounded-row bg-surface-2" />
                <div className="h-4 w-48 max-w-full rounded-row bg-surface-2" />
                <div className="h-3 w-24 rounded-row bg-surface-2" />
              </div>
            </div>
            <div className="space-y-2 p-4">
              <div className="h-12 w-11/12 rounded-row bg-surface-2" />
              <div className="h-5 w-3/5 rounded-row bg-surface-2" />
              <div className="grid grid-cols-3 gap-2">
                {Array.from({ length: 3 }, (_, index) => (
                  <div key={index} className="h-[52px] rounded-control bg-surface-2" />
                ))}
              </div>
              <div className="h-6 w-4/5 rounded-row bg-surface-2" />
            </div>
          </div>
          <div className="space-y-2 max-lg:hidden lg:col-span-5">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="h-16 rounded-row bg-surface-2" />
            ))}
          </div>
        </div>
      </div>
    </SqueletteSortie>
  );
}
