import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { getChoix, getCookiePerime, getEntreprisesActives } from "@/companies/choix-serveur";
import { MessagesProvider } from "@/kit/message";
import { figtree } from "@/kit/police";
import { requireUser } from "@/lib/auth";
import { getDayCounts } from "@/today/request";
import { EnTeteOrdinateur, EnTeteTelephone } from "./coque/en-tete";
import { MenuLateral } from "./coque/menu-lateral";
import { Onglets } from "./coque/onglets";
import { COOKIE_AFFICHAGE, COOKIE_SOLEIL, lireAffichage, lireSoleil, themeColorDe } from "./shell/affichage";
import { AppBadge } from "./shell/app-badge";
import { PaletteProvider } from "./shell/command-palette";
import { Coque } from "./shell/coque";
import { EntrepriseErreur, EntrepriseProvider } from "./shell/entreprise-choix";

// Un titre d'onglet par page (« Tri des chantiers — Yzox ») ; l'accueil, du même segment que cette mise en page, pose le sien
// en entier (le modèle ne s'applique qu'aux segments enfants).
export const metadata: Metadata = { title: { template: "%s — Yzox", default: "Yzox" } };

/** Réglage d'Affichage de cet appareil (cookies) ; jamais lu par les pages du client, qui n'ont pas de coque. */
async function reglage() {
  const jar = await cookies();
  return { affichage: lireAffichage(jar.get(COOKIE_AFFICHAGE)?.value), soleil: lireSoleil(jar.get(COOKIE_SOLEIL)?.value) };
}

/** Barre d'état du fond de la coque : le viewport n'est pas envoyé en flux, la première image a déjà la bonne couleur. */
export async function generateViewport(): Promise<Viewport> {
  const { affichage, soleil } = await reglage();
  return { themeColor: themeColorDe(affichage, soleil) };
}

/**
 * Décomptes du jour (day_counts, un aller-retour) pour le nombre posé sur l'icône de l'application ; en cas d'échec, zéro,
 * sans bloquer la page. L'icône compte toutes les entreprises, comme l'alerte du matin qui la pose aussi.
 */
async function dayCounts() {
  try {
    const counts = await getDayCounts();
    return { badge: counts.toutes?.gestures ?? counts.gestures };
  } catch (e) {
    console.error("Décomptes du jour impossibles :", e);
    return { badge: 0 };
  }
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [, affichage] = await Promise.all([requireUser(), reglage()]);
  // Les décomptes sont faits ici, à chaque page, pour que l'icône suive les décisions ; les entreprises du choix se lisent
  // pendant day_counts, qui part sur le cookie brut : aucune lecture de plus en série.
  const [counts, entreprises, choix, perime] = await Promise.all([dayCounts(), getEntreprisesActives(), getChoix(), getCookiePerime()]);

  // La coque porte le thème (data-theme, data-soleil) rendu dès le serveur, aucun éclair au chargement, et la police v4.
  return (
    <Coque affichage={affichage.affichage} soleil={affichage.soleil} className={`${figtree.variable} font-app`}>
      <EntrepriseProvider entreprises={entreprises} choix={choix?.id ?? null} perime={perime}>
        <PaletteProvider>
          <MessagesProvider>
            <a
              href="#contenu"
              className="sr-only z-50 rounded-full bg-encre px-5 py-3 font-semibold text-fond focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
            >
              Aller au contenu
            </a>
            <div className="flex min-h-dvh">
              <MenuLateral />
              <div className="flex min-w-0 flex-1 flex-col">
                <EnTeteTelephone />
                <EnTeteOrdinateur />
                {/* Téléphone : rien ne passe sous la barre d'onglets, sous la barre du pouce fixe d'un ancien écran
                  (--barre-pouce-reserve) ni sous l'encoche en paysage (zones de sécurité). Pendant un changement d'entreprise, le
                  contenu pâlit jusqu'à l'arrivée de la page redessinée ; les pastilles, elles, changent dès l'appui. */}
                <main
                  id="contenu"
                  className="w-full max-w-[1280px] min-w-0 flex-1 pt-4 pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(var(--tab-bar-height)+1.5rem+var(--barre-pouce-reserve)+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] transition-opacity in-data-[entreprise-en-cours]:opacity-60 motion-reduce:transition-none lg:px-7 lg:pt-6 lg:pb-16"
                >
                  <EntrepriseErreur />
                  {children}
                </main>
              </div>
            </div>
            <Onglets />
            <AppBadge count={counts.badge} />
          </MessagesProvider>
        </PaletteProvider>
      </EntrepriseProvider>
    </Coque>
  );
}
