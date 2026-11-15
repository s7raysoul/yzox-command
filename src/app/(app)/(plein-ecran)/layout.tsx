import { ZoneMessages } from "@/kit/message";
import { EntrepriseErreur } from "../shell/entreprise-choix";

// Pages en plein écran (maquette D : le tour guidé « Quitter, 4 sur 12 », la lettre avec retour et crayon) : ni menu, ni
// en-tête, ni onglets. Chaque page pose sa propre barre du haut (EnTeteSousPage, BarreTour) et, au besoin, sa barre d'actions
// en bas (BarreActions). Les fournisseurs viennent de (app)/layout.tsx.
export default function PleinEcranLayout({ children }: { children: React.ReactNode }) {
  return (
    <main
      id="contenu"
      className="relative isolate mx-auto flex min-h-dvh w-full max-w-[760px] min-w-0 flex-col pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[calc(1.5rem+var(--bas-reserve)+var(--zone-bas))] pl-[env(safe-area-inset-left)] transition-opacity in-data-[entreprise-en-cours]:opacity-60 motion-reduce:transition-none"
    >
      <EntrepriseErreur />
      {children}
      <ZoneMessages />
    </main>
  );
}
