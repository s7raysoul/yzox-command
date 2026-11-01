/**
 * Squelette de « À valider », affiché dès le toucher de l'onglet : titre, filtres, puis la liste des brouillons.
 * Blocs statiques, sans pulsation (design § 8).
 */
export default function Loading() {
  return (
    <div role="status" aria-busy="true" className="space-y-8 lg:space-y-10">
      <span className="sr-only">Chargement…</span>
      <div className="space-y-5">
        <div className="space-y-2">
          <div className="h-8 w-40 max-w-full rounded-row bg-surface-2" />
          <div className="h-5 w-[28rem] max-w-full rounded-row bg-surface-2" />
        </div>
        <div className="h-10 w-64 max-w-full rounded-row bg-surface-2" />
      </div>
      <div className="space-y-2">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="h-24 rounded-row bg-surface-2" />
        ))}
      </div>
    </div>
  );
}
