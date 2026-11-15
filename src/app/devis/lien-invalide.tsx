import { Link2Off } from "lucide-react";
import { ACCEPT_LINK_INVALID } from "@/quotes/accept";

/**
 * Lien inconnu, ou adresse mal recopiée sous /devis : aucune donnée à montrer, aucune entreprise ni couleur, aucune marque,
 * aucun lien vers la connexion de l'équipe. Même page dans tous les cas : elle ne dit jamais si un devis existe.
 */
export function LienInvalide() {
  return (
    <main className="vitrine flex flex-1 flex-col items-center justify-center px-5 py-12">
      <div className="w-full max-w-[480px] min-w-0 rounded-panel border border-line bg-surface p-6 sm:p-8">
        <Link2Off aria-hidden className="size-6 text-muted" />
        <h1 className="mt-3 font-display text-page-sm text-fg">Ce lien n&apos;est plus valable</h1>
        <p className="mt-1 text-body text-muted">{ACCEPT_LINK_INVALID}</p>
      </div>
    </main>
  );
}
