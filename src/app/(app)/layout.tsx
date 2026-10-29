import Link from "next/link";
import { getProfile, requireUser } from "@/lib/auth";
import { displayName } from "@/team/rules";
import { signOut } from "../login/actions";
import { NavLink } from "./nav-link";

function Logo() {
  return (
    <Link href="/" className="flex shrink-0 items-center gap-2.5">
      <span className="grid size-8 place-items-center rounded-lg bg-gradient-to-br from-[#5b8cff] to-[#2a4fd6] text-sm font-bold text-white shadow-[0_0_20px_rgba(91,140,255,0.35)]">
        Y
      </span>
      <span className="text-[15px] font-semibold tracking-tight text-sidebar-fg">
        Yzox <span className="font-normal text-sidebar-muted">Command</span>
      </span>
    </Link>
  );
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user } = await requireUser();
  const [{ count: drafts }, { count: followUps }, profile] = await Promise.all([
    supabase.from("offer_drafts").select("id", { count: "exact", head: true }).in("status", ["brouillon", "pret"]),
    supabase.from("follow_ups").select("id", { count: "exact", head: true }).eq("status", "a_valider"),
    getProfile(supabase, user.id),
  ]);
  const toValidate = (drafts ?? 0) + (followUps ?? 0);
  const name = displayName(profile?.full_name, user.email);

  const nav = (
    <>
      <NavLink href="/" icon="home">
        Tableau de bord
      </NavLink>
      <NavLink href="/projets" icon="projects">
        Projets
      </NavLink>
      <NavLink href="/carte" icon="map">
        Carte
      </NavLink>
      <NavLink href="/a-valider" icon="inbox" badge={toValidate}>
        À valider
      </NavLink>
      <NavLink href="/suivi" icon="pipeline">
        Suivi
      </NavLink>
      <NavLink href="/agenda" icon="calendar">
        Agenda
      </NavLink>
      <NavLink href="/architectes" icon="architect">
        Architectes
      </NavLink>
      <NavLink href="/entreprises" icon="companies">
        Entreprises
      </NavLink>
      <NavLink href="/statistiques" icon="chart">
        Statistiques
      </NavLink>
      <NavLink href="/equipe" icon="team">
        Équipe
      </NavLink>
    </>
  );

  const settingsLink = (
    <NavLink href="/parametres" icon="settings">
      Paramètres
    </NavLink>
  );

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      {/* Menu latéral (ordinateur) */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-sidebar-line bg-sidebar px-4 py-5 lg:flex">
        <div className="px-2">
          <Logo />
        </div>
        {/* Liens défilants sur un écran peu haut : le compte et la déconnexion restent visibles en bas. */}
        <div className="mt-8 flex min-h-0 flex-1 flex-col overflow-y-auto">
          <nav className="flex flex-col gap-1">{nav}</nav>
          <nav className="mt-auto flex flex-col gap-1 pt-1 pb-3">{settingsLink}</nav>
        </div>
        <div className="space-y-2 border-t border-sidebar-line px-2 pt-4">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-sidebar-fg">{name}</p>
            <p className="truncate text-xs text-sidebar-muted">{user.email}</p>
          </div>
          <Link href="/mot-de-passe" className="block text-xs font-medium text-sidebar-muted hover:text-sidebar-fg">
            Changer mon mot de passe
          </Link>
          <form action={signOut}>
            <button type="submit" className="text-xs font-medium text-sidebar-muted hover:text-sidebar-fg">
              Se déconnecter
            </button>
          </form>
        </div>
      </aside>

      {/* Barre du haut (téléphone et tablette) */}
      <header className="sticky top-0 z-10 border-b border-sidebar-line bg-sidebar/95 backdrop-blur lg:hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <Logo />
          <div className="flex min-w-0 items-center gap-3">
            <span className="truncate text-xs text-sidebar-muted">{name}</span>
            <form action={signOut} className="shrink-0">
              <button type="submit" className="text-xs font-medium text-sidebar-muted hover:text-sidebar-fg">
                Déconnexion
              </button>
            </form>
          </div>
        </div>
        {/* Fondu à droite : la rangée défile ; le lien de la page ouverte y est ramené (NavLink). */}
        <nav className="flex gap-1 overflow-x-auto pr-8 pb-2 pl-3 [mask-image:linear-gradient(to_right,#000_calc(100%_-_2rem),transparent)]">
          {nav}
          {settingsLink}
        </nav>
      </header>

      <main className="mx-auto w-full min-w-0 max-w-6xl flex-1 px-4 py-8 lg:px-10 lg:py-10">{children}</main>
    </div>
  );
}
