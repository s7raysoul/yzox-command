import { MarqueEnGrand } from "@/brand/marque";
import { figtree } from "@/kit/police";
import { CarteRomande } from "./carte-romande";

/**
 * Cadre des pages hors menu (connexion, arrivée par invitation, mot de passe), dans l'allure v4 : fond et carte v4, police
 * Figtree (chargée ici, jamais par la mise en page racine : l'espace client ne la télécharge pas). En haut, le signe Erigo en
 * grand et le nom dessous ; puis la carte du formulaire. Dès 1024 px, deux colonnes : la carte grise de la Suisse romande à
 * gauche, la marque et le formulaire à droite. Le thème suit l'appareil (jetons v4, bloc 2 de globals.css).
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
    <div className={`${figtree.variable} flex flex-1 flex-col bg-fond font-app text-encre lg:grid lg:min-h-dvh lg:grid-cols-2`}>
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
