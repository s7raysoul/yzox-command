import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { signOut } from "../login/actions";
import { NavLink } from "./nav-link";

function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5">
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
  const [{ count: drafts }, { count: followUps }] = await Promise.all([
    supabase.from("offer_drafts").select("id", { count: "exact", head: true }).in("status", ["brouillon", "pret"]),
    supabase.from("follow_ups").select("id", { count: "exact", head: true }).eq("status", "a_valider"),
  ]);
  const toValidate = (drafts ?? 0) + (followUps ?? 0);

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
        <nav className="mt-8 flex flex-col gap-1">{nav}</nav>
        <nav className="mt-auto flex flex-col gap-1 pb-3">{settingsLink}</nav>
        <div className="space-y-2 border-t border-sidebar-line px-2 pt-4">
          <p className="truncate text-xs text-sidebar-muted">{user.email}</p>
          <form action={signOut}>
            <button type="submit" className="text-xs font-medium text-sidebar-muted hover:text-sidebar-fg">
              Se déconnecter
            </button>
          </form>
        </div>
      </aside>

      {/* Barre du haut (téléphone et tablette) */}
      <header className="sticky top-0 z-10 border-b border-sidebar-line bg-sidebar/95 backdrop-blur lg:hidden">
        <div className="flex items-center justify-between px-4 py-3">
          <Logo />
          <form action={signOut}>
            <button type="submit" className="text-xs font-medium text-sidebar-muted hover:text-sidebar-fg">
              Déconnexion
            </button>
          </form>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-2">
          {nav}
          {settingsLink}
        </nav>
      </header>

      <main className="mx-auto w-full min-w-0 max-w-6xl flex-1 px-4 py-8 lg:px-10 lg:py-10">{children}</main>
    </div>
  );
}
