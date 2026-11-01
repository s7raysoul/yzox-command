/**
 * Squelette du Suivi, affiché dès le toucher de l'onglet : titre, filtres par entreprise et par étape, puis les envois.
 * Blocs statiques, sans pulsation (design § 8).
 */
export default function Loading() {
  return (
    <div role="status" aria-busy="true" className="space-y-8 lg:space-y-10">
      <span className="sr-only">Chargement…</span>
      <div className="space-y-5">
        <div className="space-y-2">
          <div className="h-8 w-32 max-w-full rounded-row bg-surface-2" />
          <div className="h-5 w-[32rem] max-w-full rounded-row bg-surface-2" />
        </div>
        <div className="h-10 w-80 max-w-full rounded-row bg-surface-2" />
      </div>
      <div className="space-y-4">
        <div className="h-10 w-96 max-w-full rounded-row bg-surface-2" />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="h-36 rounded-row bg-surface-2" />
          ))}
        </div>
      </div>
    </div>
  );
}
