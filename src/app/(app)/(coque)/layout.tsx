import { estAdministrateur } from "../_devis-a-comparer-ecrans/administrateur";
import { EnTeteOrdinateur, EnTeteTelephone } from "../_coque/en-tete";
import { MenuLateral } from "../_coque/menu-lateral";
import { Onglets } from "../_coque/onglets";
import { ZoneMessages } from "@/kit/message";
import { EntrepriseErreur } from "../shell/entreprise-choix";

// Pages avec la coque v4 : menu de gauche (ordinateur), en-tête et trois onglets (téléphone). Les fournisseurs (thème, police,
// entreprise, recherche, messages) sont posés plus haut, par (app)/layout.tsx.
export default async function CoqueLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="flex min-h-dvh">
        <MenuLateral administrateur={await estAdministrateur()} />
        {/* isolate : la lueur d'un écran (src/kit/lueur.tsx) se pose derrière l'en-tête, jamais devant. */}
        <div className="relative isolate flex min-w-0 flex-1 flex-col">
          <div className="mx-auto flex w-full max-w-[1280px] min-w-0 flex-1 flex-col">
            <EnTeteTelephone />
            <EnTeteOrdinateur />
            {/* Téléphone : rien ne passe sous la barre d'onglets, sous une barre d'actions fixée en bas (--bas-reserve) ni sous
              l'encoche en paysage (zones de sécurité). Pendant un changement d'entreprise, le contenu pâlit jusqu'à l'arrivée de
              la page redessinée ; les pastilles, elles, changent dès l'appui. */}
            <main
              id="contenu"
              className="w-full min-w-0 flex-1 pt-4 pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(var(--onglets-reserve)+1.5rem+var(--bas-reserve)+var(--zone-bas)+var(--message-reserve,0px))] pl-[max(1rem,env(safe-area-inset-left))] transition-opacity in-data-[entreprise-en-cours]:opacity-60 motion-reduce:transition-none lg:px-7 lg:pt-6 lg:pb-[calc(4rem+var(--bas-reserve))]"
            >
              <EntrepriseErreur />
              {children}
            </main>
          </div>
        </div>
      </div>
      {/* Avant les onglets : au clavier, « Annuler » d'un message vient juste après la page. */}
      <ZoneMessages />
      <Onglets />
    </>
  );
}
