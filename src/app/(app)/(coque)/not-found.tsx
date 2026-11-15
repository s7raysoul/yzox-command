import { SearchX } from "lucide-react";
import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

// Titre d'onglet « Page introuvable — Erigo » (modèle de la mise en page). Next ne l'applique pas à un not-found imbriqué
// (vérifié ; doc not-found.md) : les pages [id] le posent aussi par generateMetadata quand l'objet manque.
export const metadata: Metadata = { title: "Page introuvable" };

/** Élément introuvable dans l'application (notFound()) : la page garde le menu et propose de revenir à l'accueil. */
export default function NotFound() {
  return (
    <div className="rounded-panel border border-line bg-surface">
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
  );
}
