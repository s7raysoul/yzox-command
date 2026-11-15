import { MarqueEnGrand } from "@/brand/marque";
import { CarteRomande } from "./carte-romande";

/**
 * Cadre des pages hors menu (connexion, arrivée par invitation, mot de passe, page introuvable générale), dans l'allure v4 :
 * fond et carte v4. police : la classe de Figtree, que chaque page de connexion charge elle-même (PoliceFigtree) ; ce fichier
 * ne la charge pas, car la page introuvable générale qui l'utilise est glissée par Next dans toutes les pages, y compris
 * celles du client, qui ne téléchargent jamais Figtree (elle garde la police de base). En haut, le signe Erigo en
 * grand et le nom dessous ; puis la carte du formulaire. Dès 1024 px, deux colonnes : la carte grise de la Suisse romande à
 * gauche, la marque et le formulaire à droite. Le thème suit l'appareil (jetons v4, bloc 2 de globals.css).
 */
export function AuthCard({
  title,
  description,
  footer,
  children,
  police = "",
}: {
  police?: string;
  title: string;
  description?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className={`${police} flex flex-1 flex-col bg-fond text-encre lg:grid lg:min-h-dvh lg:grid-cols-2`}>
      <CarteRomande className="max-lg:hidden" />
      <div className="flex flex-1 flex-col items-center px-4 pt-[max(2.5rem,calc(env(safe-area-inset-top)+1.5rem))] pb-12 lg:justify-center lg:py-12">
        {/* Repère « bannière » : un lecteur d'écran qui parcourt la page par repères y trouve la marque. */}
        <header className="mb-8 flex justify-center">
          <MarqueEnGrand />
        </header>
        <main className="w-full max-w-[400px] min-w-0">
          <div className="rounded-carte bg-carte p-6 shadow-carte sm:p-8">
            <h1 className="text-titre-panneau font-bold text-encre">{title}</h1>
            {description && <p className="mt-1.5 text-courant break-words text-encre-2">{description}</p>}
            <div className="mt-6">{children}</div>
          </div>
          {footer && <div className="mt-6 text-center">{footer}</div>}
        </main>
      </div>
    </div>
  );
}
