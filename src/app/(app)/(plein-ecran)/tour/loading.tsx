/**
 * Attente du tour : la forme de l'écran qui vient (« Quitter », la barre d'avancement, la carte, la question), sans pulsation
 * (rien ne bouge pendant l'attente) ; rien ne saute à l'arrivée de la première décision. Lue « Chargement… ».
 */
export default function TourChargement() {
  return (
    <div role="status" aria-busy="true" className="flex flex-col px-4 pt-2 lg:mx-auto lg:w-full lg:max-w-[640px] lg:px-0 lg:pt-8">
      <span className="sr-only">Chargement…</span>
      <span className="h-12 w-28 rounded-full bg-carte-2" />
      <span className="mt-3.5 h-[5px] rounded-full bg-carte-2" />
      <span className="mt-[18px] h-72 rounded-[28px] bg-carte-2 lg:mt-6" />
      <span className="mt-6 h-7 w-2/3 rounded-full bg-carte-2 lg:mt-8" />
    </div>
  );
}
