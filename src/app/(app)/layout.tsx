import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { getChoix, getCookiePerime, getEntreprisesActives } from "@/companies/choix-serveur";
import { getProfile, requireUser } from "@/lib/auth";
import { displayName } from "@/team/rules";
import { getDayCounts } from "@/today/request";
import { COOKIE_AFFICHAGE, COOKIE_SOLEIL, lireAffichage, lireSoleil, themeColorDe } from "./shell/affichage";
import { AppBadge } from "./shell/app-badge";
import { PaletteProvider } from "./shell/command-palette";
import { Coque } from "./shell/coque";
import { EntrepriseErreur, EntrepriseProvider } from "./shell/entreprise-choix";
import type { NavCounts } from "./shell/nav";
import { Sidebar } from "./shell/sidebar";
import { TabBar } from "./shell/tab-bar";
import { TopBar } from "./shell/top-bar";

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
 * Décomptes du jour (day_counts, un aller-retour) ; en cas d'échec, les pastilles disparaissent sans bloquer la page. Les
 * pastilles suivent le choix de l'appareil (elles mènent à la page filtrée) ; l'icône compte toutes les entreprises, comme
 * l'alerte du matin qui la pose aussi.
 */
async function dayCounts() {
  try {
    const counts = await getDayCounts();
    return {
      nav: { toTriage: counts.toTriage, toValidate: counts.toValidate } satisfies NavCounts,
      badge: counts.toutes?.gestures ?? counts.gestures,
    };
  } catch (e) {
    console.error("Décomptes du jour impossibles :", e);
    return { nav: { toTriage: 0, toValidate: 0 } satisfies NavCounts, badge: 0 };
  }
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [{ supabase, user }, affichage] = await Promise.all([requireUser(), reglage()]);
  // Les décomptes sont faits ici, à chaque page, pour que les pastilles suivent les décisions ; la page qui les lit aussi
  // (accueil, Tri) partage le même calcul (cache de React). Les entreprises du choix se lisent pendant day_counts, qui part
  // sur le cookie brut : aucune lecture de plus en série.
  const [counts, profile, entreprises, choix, perime] = await Promise.all([
    dayCounts(),
    getProfile(supabase, user.id),
    getEntreprisesActives(),
    getChoix(),
    getCookiePerime(),
  ]);
  const name = displayName(profile?.full_name, user.email);
  const email = user.email ?? "";

  // La coque porte le thème (data-theme, data-soleil) rendu dès le serveur : aucun éclair au chargement.
  return (
    <Coque affichage={affichage.affichage} soleil={affichage.soleil}>
      <EntrepriseProvider entreprises={entreprises} choix={choix?.id ?? null} perime={perime}>
        <PaletteProvider>
          <a
            href="#contenu"
            className="sr-only z-50 rounded-control bg-ink px-4 py-2 font-medium text-on-ink focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
          >
            Aller au contenu
          </a>
          <div className="flex min-h-dvh">
            <Sidebar counts={counts.nav} name={name} email={email} />
            <div className="flex min-w-0 flex-1 flex-col">
              <TopBar name={name} email={email} />
              {/* Téléphone : rien ne passe sous la barre d'onglets, sous la barre du pouce fixe d'une page (--barre-pouce-reserve)
                ni sous l'encoche en paysage (zones de sécurité). Pendant un changement d'entreprise, le contenu pâlit jusqu'à
                l'arrivée de la page redessinée ; le sceau de la barre du haut, lui, change dès l'appui. */}
              <main
                id="contenu"
                className="mx-auto w-full max-w-[1280px] min-w-0 flex-1 pt-6 pr-[max(1.25rem,env(safe-area-inset-right))] pb-[calc(6rem+var(--barre-pouce-reserve)+env(safe-area-inset-bottom))] pl-[max(1.25rem,env(safe-area-inset-left))] transition-opacity in-data-[entreprise-en-cours]:opacity-60 motion-reduce:transition-none lg:px-10 lg:pt-8 lg:pb-16"
              >
                <EntrepriseErreur />
                {children}
              </main>
            </div>
          </div>
          <TabBar counts={counts.nav} name={name} email={email} />
          <AppBadge count={counts.badge} />
        </PaletteProvider>
      </EntrepriseProvider>
    </Coque>
  );
}
