/**
 * Attente d'un écran plein écran : la place de la barre du haut, d'un titre et d'une carte, sans pulsation (rien ne bouge
 * pendant l'attente). Lue « Chargement… » par les lecteurs d'écran.
 */
export default function PleinEcranChargement() {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-4 px-4 pt-2">
      <span className="sr-only">Chargement…</span>
      <div className="flex items-center justify-between">
        <span className="size-12 rounded-full bg-carte-2" />
        <span className="h-4 w-32 rounded-full bg-carte-2" />
        <span className="size-12 rounded-full bg-carte-2" />
      </div>
      <span className="mt-2 h-8 w-3/4 rounded-full bg-carte-2" />
      <span className="h-56 rounded-carte bg-carte-2" />
    </div>
  );
}
