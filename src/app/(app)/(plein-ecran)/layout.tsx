import { estAdministrateur } from "../_devis-a-comparer-ecrans/administrateur";
import { ZoneMessages } from "@/kit/message";
import { MenuLateral } from "../_coque/menu-lateral";
import { EntrepriseErreur } from "../shell/entreprise-choix";

// Pages en plein écran (maquette D : la page d'un chantier, la lettre avec retour et crayon) : au téléphone, ni en-tête ni
// onglets, chaque page pose sa propre barre du haut (EnTeteSousPage) et, au besoin, sa barre d'actions en bas (BarreActions).
// Sur ordinateur, le menu de gauche reste (la maquette D ne dessine ces pages qu'au téléphone) : on ne perd pas le reste de
// l'application en ouvrant un chantier ; la colonne de lecture garde 760 px, centrée à droite du menu. Les fournisseurs
// viennent de (app)/layout.tsx.
export default async function PleinEcranLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh">
      {/* Le fond du menu descend jusqu'en bas d'une page longue (le menu, lui, reste collé en haut pendant le défilement). */}
      <div className="hidden shrink-0 bg-barre shadow-[inset_-1px_0_0_var(--color-filet)] lg:block">
        <MenuLateral administrateur={await estAdministrateur()} />
      </div>
      <div className="relative isolate flex min-w-0 flex-1 flex-col">
        <main
          id="contenu"
          className="relative isolate mx-auto flex min-h-dvh w-full max-w-[760px] min-w-0 flex-col pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[calc(1.5rem+var(--bas-reserve)+var(--zone-bas)+var(--message-reserve,0px))] pl-[env(safe-area-inset-left)] transition-opacity in-data-[entreprise-en-cours]:opacity-60 motion-reduce:transition-none lg:pt-4"
        >
          <EntrepriseErreur />
          {children}
          <ZoneMessages />
        </main>
      </div>
    </div>
  );
}
