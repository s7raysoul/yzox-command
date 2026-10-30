import { getProfile, requireUser } from "@/lib/auth";
import { displayName } from "@/team/rules";
import { PaletteProvider } from "./shell/command-palette";
import { Sidebar } from "./shell/sidebar";
import { TabBar } from "./shell/tab-bar";
import { TopBar } from "./shell/top-bar";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user } = await requireUser();
  const [{ count: drafts }, { count: followUps }, profile] = await Promise.all([
    supabase.from("offer_drafts").select("id", { count: "exact", head: true }).in("status", ["brouillon", "pret"]),
    supabase.from("follow_ups").select("id", { count: "exact", head: true }).eq("status", "a_valider"),
    getProfile(supabase, user.id),
  ]);
  const toValidate = (drafts ?? 0) + (followUps ?? 0);
  const name = displayName(profile?.full_name, user.email);
  const email = user.email ?? "";

  return (
    <PaletteProvider>
      <a
        href="#contenu"
        className="sr-only z-50 rounded-control bg-accent px-4 py-2 font-medium text-on-solid focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Aller au contenu
      </a>
      <div className="flex min-h-dvh">
        <Sidebar toValidate={toValidate} name={name} email={email} />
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
      <TabBar toValidate={toValidate} name={name} email={email} />
    </PaletteProvider>
  );
}
