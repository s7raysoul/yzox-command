import { SqueletteSortie } from "@/components/ui/revele";

/**
 * Squelette de « Chantier signé », statique (sans pulsation) : retour, image, titre, cartouche, montant, bouton ; il sort en
 * fondu. Le retour est à la place de celui de la page : en tête au téléphone, au-dessus du titre à l'ordinateur.
 */
export default function Loading() {
  return (
    <SqueletteSortie>
      <div role="status" aria-busy="true" className="lg:grid lg:grid-cols-12 lg:items-start lg:gap-x-8">
        <span className="sr-only">Chargement…</span>
        <div className="mb-2 flex h-(--control-h) items-center lg:hidden">
          <div className="h-4 w-24 rounded-row bg-surface-2" />
        </div>
        <div className="-mx-5 h-[42vh] max-h-[360px] bg-surface-2 lg:col-span-7 lg:mx-0 lg:h-[360px] lg:max-h-none lg:rounded-panel" />
        <div className="mt-5 space-y-5 lg:col-span-5 lg:mt-0">
          <div className="space-y-2">
            <div className="flex h-(--control-h) items-center max-lg:hidden pointer-fine:lg:h-8">
              <div className="h-4 w-24 rounded-row bg-surface-2" />
            </div>
            <div className="h-8 w-48 rounded-row bg-surface-2" />
            <div className="h-5 w-3/4 rounded-row bg-surface-2" />
          </div>
          <div className="h-32 rounded-panel bg-surface-2" />
          <div className="h-12 w-60 rounded-row bg-surface-2" />
          <div className="h-12 rounded-row bg-surface-2 sm:w-64" />
        </div>
      </div>
    </SqueletteSortie>
  );
}
