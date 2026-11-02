import { SqueletteSortie } from "@/components/ui/revele";

/**
 * Squelette du Tri, affiché dès le toucher de l'onglet : en-tête et mètre, puis la carte (vue aérienne et texte).
 * Blocs statiques, sans pulsation (design § 8) ; il sort en fondu pendant que la page entre (Revele).
 */
export default function Loading() {
  return (
    <SqueletteSortie>
      <div role="status" aria-busy="true" className="space-y-6 lg:space-y-8">
        <span className="sr-only">Chargement…</span>
        <div className="space-y-3">
          <div className="h-8 w-56 max-w-full rounded-row bg-surface-2" />
          <div className="h-3 rounded-row bg-surface-2" />
          <div className="h-5 w-72 max-w-full rounded-row bg-surface-2" />
        </div>
        <div className="grid gap-8 lg:grid-cols-12 lg:items-start">
          <div className="overflow-hidden rounded-panel border border-line-strong bg-surface lg:col-span-7">
            <div className="h-36 bg-surface-2 lg:h-52" />
            <div className="space-y-3 border-t border-line p-5">
              <div className="h-5 w-40 rounded-row bg-surface-2" />
              <div className="h-6 w-4/5 rounded-row bg-surface-2" />
              <div className="h-4 w-3/5 rounded-row bg-surface-2" />
              <div className="h-10 rounded-row bg-surface-2" />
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
