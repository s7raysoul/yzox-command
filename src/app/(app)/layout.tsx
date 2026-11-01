import { getProfile, requireUser } from "@/lib/auth";
import { displayName } from "@/team/rules";
import { PaletteProvider } from "./shell/command-palette";
import type { NavCounts } from "./shell/nav";
import { Sidebar } from "./shell/sidebar";
import { TabBar } from "./shell/tab-bar";
import { TopBar } from "./shell/top-bar";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user } = await requireUser();
  // Le décompte de la file du jour reste rapide (environ 50 ms sur 1'500 projets, mesuré à la création de la vue) :
  // il est fait ici, à chaque page, pour que la pastille du Tri suive les décisions.
  const [{ count: drafts }, { count: followUps }, { count: contacts }, { count: toTriage }, profile] = await Promise.all([
    // Seuls les brouillons qui ont un destinataire peuvent partir d'un clic : les autres attendent leur e-mail.
    supabase
      .from("offer_drafts")
      .select("id", { count: "exact", head: true })
      .in("status", ["brouillon", "pret"])
      .not("recipient_email", "is", null),
    supabase.from("follow_ups").select("id", { count: "exact", head: true }).eq("status", "a_valider"),
    supabase.from("project_contacts").select("id", { count: "exact", head: true }).in("status", ["pret", "a_imprimer"]),
    supabase.from("triage_candidates").select("project_id", { count: "exact", head: true }).eq("due_today", true),
    getProfile(supabase, user.id),
  ]);
  const counts: NavCounts = { toValidate: (drafts ?? 0) + (followUps ?? 0) + (contacts ?? 0), toTriage: toTriage ?? 0 };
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
        <Sidebar counts={counts} name={name} email={email} />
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
      <TabBar counts={counts} name={name} email={email} />
    </PaletteProvider>
  );
}
