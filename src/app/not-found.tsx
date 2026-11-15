import { SearchX } from "lucide-react";
import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { NOM_APPLICATION } from "@/brand/marque";

// Seul not-found dont Next garantit le titre (doc not-found.md, section Metadata) : jamais le seul nom de l'application dans l'onglet.
export const metadata: Metadata = { title: { absolute: `Page introuvable — ${NOM_APPLICATION}` } };

/**
 * Adresse inconnue, hors de l'application (aucun menu) : une carte centrée. Sans marque, car un client qui recopie mal
 * le lien de son devis peut aussi arriver ici.
 */
export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-5 py-12">
      <div className="w-full max-w-[400px] min-w-0 rounded-panel border border-line bg-surface">
        <EmptyState
          icon={<SearchX aria-hidden />}
          title={
            <span role="heading" aria-level={1}>
              Cette page n&apos;existe pas
            </span>
          }
          action={
            <ButtonLink href="/" variant="primary">
              Revenir à l&apos;accueil
            </ButtonLink>
          }
        >
          Le lien est peut-être ancien, ou l&apos;élément a été supprimé.
        </EmptyState>
      </div>
    </main>
  );
}
