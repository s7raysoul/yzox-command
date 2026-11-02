import { Brand } from "@/components/ui/brand";
import { CarteRomande } from "./carte-romande";

/**
 * Cadre des pages hors menu (connexion, arrivée par invitation, mot de passe). Dès 1024 px, deux colonnes : la carte grise
 * de la Suisse romande à gauche, la marque et la carte du formulaire à droite. Au téléphone, une bande d'encre fixe avec la
 * marque (bg-bande-connexion, foncée dans les deux modes : bg-ink deviendrait clair en sombre), puis le formulaire.
 */
export function AuthCard({
  title,
  description,
  footer,
  children,
}: {
  title: string;
  description?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col lg:grid lg:min-h-dvh lg:grid-cols-2">
      <CarteRomande className="max-lg:hidden" />
      {/* Repère « bannière » : un lecteur d'écran qui parcourt la page par repères y trouve la marque. */}
      <header className="box-content flex h-40 items-center justify-center bg-bande-connexion px-5 pt-[env(safe-area-inset-top)] lg:hidden">
        <Brand href={null} size="lg" tone="on-ink" />
      </header>
      <main className="flex flex-1 flex-col items-center px-5 pt-8 pb-12 lg:justify-center lg:py-12">
        <div className="w-full max-w-[400px] min-w-0">
          <div className="mb-8 flex justify-center max-lg:hidden">
            <Brand href={null} size="lg" />
          </div>
          <div className="rounded-panel border border-line bg-surface p-6 sm:p-8">
            <h1 className="font-display text-page-m text-fg">{title}</h1>
            {description && <p className="mt-1 text-body break-words text-muted">{description}</p>}
            <div className="mt-6">{children}</div>
          </div>
          {footer && <div className="mt-6 text-center">{footer}</div>}
        </div>
      </main>
    </div>
  );
}
