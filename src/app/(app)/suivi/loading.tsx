import { SqueletteSortie } from "@/components/ui/revele";

/** Ligne d'affaire du squelette : titre, rangée de cases de l'avancement, informations, bouton. */
function RowSkeleton() {
  return (
    <div className="space-y-2.5 px-5 py-4 lg:px-6">
      <div className="h-5 w-3/4 max-w-[28rem] rounded-row bg-surface-2" />
      <div className="h-2 w-[148px] rounded-[2px] bg-surface-2" />
      <div className="h-4 w-1/2 max-w-[18rem] rounded-row bg-surface-2" />
      <div className="h-8 w-32 rounded-row bg-surface-2" />
    </div>
  );
}

/** Groupe d'une étape : son titre et ses lignes. */
function GroupSkeleton({ rows }: { rows: number }) {
  return (
    <div className="rounded-panel border border-line bg-surface">
      <div className="flex items-center justify-between gap-4 px-5 pt-5 pb-3 lg:px-6">
        <div className="h-6 w-36 rounded-row bg-surface-2" />
        <div className="h-6 w-28 rounded-row bg-surface-2" />
      </div>
      <div className="divide-y divide-line">
        {Array.from({ length: rows }, (_, index) => (
          <RowSkeleton key={index} />
        ))}
      </div>
    </div>
  );
}

/**
 * Squelette du Suivi, affiché dès le toucher de l'onglet : titre, cartouche, filtre par entreprise, puis la liste groupée (un
 * titre, deux lignes, un titre, une ligne). Blocs statiques, sans pulsation (design § 8) ; il sort en fondu quand la page entre.
 */
export default function Loading() {
  return (
    <SqueletteSortie>
      <div role="status" aria-busy="true" className="space-y-6 lg:space-y-8">
        <span className="sr-only">Chargement…</span>
        <div className="space-y-5">
          <div className="space-y-4">
            <div className="h-9 w-32 max-w-full rounded-row bg-surface-2" />
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-line-strong bg-line sm:grid-cols-3">
              {Array.from({ length: 3 }, (_, index) => (
                <div key={index} className="h-[5.5rem] bg-surface max-sm:last:col-span-2" />
              ))}
            </div>
          </div>
          <div className="h-10 w-80 max-w-full rounded-row bg-surface-2" />
        </div>
        <div className="space-y-4">
          <GroupSkeleton rows={2} />
          <GroupSkeleton rows={1} />
        </div>
      </div>
    </SqueletteSortie>
  );
}
