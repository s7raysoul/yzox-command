/**
 * Squelette affiché dès le toucher d'un onglet, pendant que la page se prépare : une ligne de titre, une carte, une liste.
 * Blocs statiques, sans pulsation (design § 8).
 */
export default function Loading() {
  return (
    <div role="status" aria-busy="true" className="space-y-8 lg:space-y-10">
      <span className="sr-only">Chargement…</span>
      <div className="h-8 w-64 max-w-full rounded-row bg-surface-2" />
      <div className="h-[220px] rounded-row bg-surface-2" />
      <div className="space-y-2">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="h-14 rounded-row bg-surface-2" />
        ))}
      </div>
    </div>
  );
}
