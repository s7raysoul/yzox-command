import type { Metadata } from "next";
import { getProfile, requireUser } from "@/lib/auth";
import { displayName } from "@/team/rules";
import { getDayCounts } from "@/today/request";
import { AppBadge } from "./shell/app-badge";
import { PaletteProvider } from "./shell/command-palette";
import type { NavCounts } from "./shell/nav";
import { Sidebar } from "./shell/sidebar";
import { TabBar } from "./shell/tab-bar";
import { TopBar } from "./shell/top-bar";

// Un titre d'onglet par page (« Tri des chantiers — Yzox ») ; l'accueil, du même segment que cette mise en page, pose le sien
// en entier (le modèle ne s'applique qu'aux segments enfants).
export const metadata: Metadata = { title: { template: "%s — Yzox", default: "Yzox" } };

/** Décomptes du jour (day_counts, un aller-retour) ; en cas d'échec, les pastilles disparaissent sans bloquer la page. */
async function dayCounts() {
  try {
    const counts = await getDayCounts();
    return { nav: { toTriage: counts.toTriage, toValidate: counts.toValidate } satisfies NavCounts, gestures: counts.gestures };
  } catch (e) {
    console.error("Décomptes du jour impossibles :", e);
    return { nav: { toTriage: 0, toValidate: 0 } satisfies NavCounts, gestures: 0 };
  }
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user } = await requireUser();
  // Les décomptes sont faits ici, à chaque page, pour que les pastilles suivent les décisions ; la page qui les lit aussi
  // (accueil, Tri) partage le même calcul (cache de React).
  const [counts, profile] = await Promise.all([dayCounts(), getProfile(supabase, user.id)]);
  const name = displayName(profile?.full_name, user.email);
  const email = user.email ?? "";

  return (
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
          {/* Téléphone : rien ne passe sous la barre d'onglets ni sous l'encoche en paysage (zones de sécurité). */}
          <main
            id="contenu"
            className="mx-auto w-full max-w-[1280px] min-w-0 flex-1 pt-6 pr-[max(1.25rem,env(safe-area-inset-right))] pb-[calc(6rem+env(safe-area-inset-bottom))] pl-[max(1.25rem,env(safe-area-inset-left))] lg:px-10 lg:pt-8 lg:pb-16"
          >
            {children}
          </main>
        </div>
      </div>
      <TabBar counts={counts.nav} name={name} email={email} />
      <AppBadge count={counts.gestures} />
    </PaletteProvider>
  );
}
