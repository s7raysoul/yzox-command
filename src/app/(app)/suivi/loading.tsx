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

// Hauteurs des cases du cartouche de la page : py-3, libellé et sous-ligne d'une ligne de petit texte, valeur de 30 px ; au
// téléphone, « Gagné en … » seule sur sa rangée, avec « Rien encore ce mois-ci » (texte courant, 15 px × 1,55) et sans
// sous-ligne. Une rangée qui porte un montant gagné est plus haute : le seul écart possible, au téléphone.
const CASE = "h-[calc(54px+2*var(--interligne-petite))]";
const CASE_SEULE = "max-sm:col-span-2 max-sm:h-[calc(24px+var(--interligne-petite)+23.25px)]";

/**
 * Squelette du Suivi, affiché dès le toucher de l'onglet : titre et « Comment ça marche », cartouche, puis la liste groupée
 * (un titre, deux lignes, un titre, une ligne), aux hauteurs de la page : le premier groupe ne saute pas. Blocs statiques,
 * sans pulsation (design § 8) ; il sort en fondu quand la page entre.
 */
export default function Loading() {
  return (
    <SqueletteSortie>
      <div role="status" aria-busy="true" className="space-y-6 lg:space-y-8">
        <span className="sr-only">Chargement…</span>
        <div className="space-y-4">
          <div>
            <div className="h-9 w-32 max-w-full rounded-row bg-surface-2" />
            {/* « Comment ça marche » : cible de 44 px au doigt, une ligne de petit texte à la souris. */}
            <div className="mt-1.5 flex h-(--control-h) items-center pointer-fine:h-(--interligne-petite)">
              <div className="h-3.5 w-36 rounded-row bg-surface-2" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-line-strong bg-line sm:grid-cols-3">
            <div className={`${CASE} bg-surface`} />
            <div className={`${CASE} bg-surface`} />
            {/* Dès 640 px, la rangée est celle des deux autres cases (étirée). */}
            <div className={`${CASE_SEULE} bg-surface`} />
          </div>
        </div>
        <div className="space-y-4">
          <GroupSkeleton rows={2} />
          <GroupSkeleton rows={1} />
        </div>
      </div>
    </SqueletteSortie>
  );
}
