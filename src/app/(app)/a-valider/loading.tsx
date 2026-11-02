import { SqueletteSortie } from "@/components/ui/revele";

/**
 * Squelette de « À valider », affiché dès le toucher de l'onglet : titre, cartouche de trois cases, puis la pile de lettres.
 * Blocs statiques, sans pulsation (design § 8) ; il sort en fondu pendant que la page entre (SqueletteSortie).
 */
export default function Loading() {
  return (
    <SqueletteSortie>
      <div role="status" aria-busy="true" className="space-y-8 lg:space-y-10">
        <span className="sr-only">Chargement…</span>
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="h-9 w-40 max-w-full rounded-row bg-surface-2" />
            <div className="h-(--control-h) w-48 max-w-[45%] rounded-control bg-surface-2 pointer-fine:lg:h-8" />
          </div>
          <div className="h-5 w-56 max-w-full rounded-row bg-surface-2" />
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-line-strong bg-line min-[360px]:grid-cols-3">
            {Array.from({ length: 3 }, (_, index) => (
              <div key={index} className="h-[86px] bg-surface max-[359px]:last:col-span-2" />
            ))}
          </div>
        </div>
        <div className="space-y-4">
          <div className="h-6 w-36 rounded-row bg-surface-2" />
          <div className="space-y-3">
            {Array.from({ length: 3 }, (_, index) => (
              <div key={index} className="h-48 rounded-panel border border-line bg-surface md:h-40" />
            ))}
          </div>
        </div>
      </div>
    </SqueletteSortie>
  );
}
