"use client";

import { TriangleAlert } from "lucide-react";
import { useEffect } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

/** Page qui n'a pas pu s'afficher (erreur du serveur ou du réseau) : le menu reste, « Réessayer » relit la page. */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  // Erreur du serveur : seule sa référence arrive ici (le message reste dans les journaux du serveur).
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;

  return (
    <div className="rounded-panel border border-line bg-surface">
      <EmptyState
        icon={<TriangleAlert aria-hidden />}
        title={
          <span role="heading" aria-level={1}>
            Cette page n&apos;a pas pu s&apos;afficher
          </span>
        }
        action={
          <>
            <Button variant="primary" onClick={() => retry()}>
              Réessayer
            </Button>
            <ButtonLink href="/">Revenir à l&apos;accueil</ButtonLink>
          </>
        }
      >
        Vérifiez votre connexion, puis réessayez.
        {digest && <span className="mt-2 block text-small text-muted tabular-nums">Référence : {digest}</span>}
      </EmptyState>
    </div>
  );
}
