import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { signOut } from "../login/actions";
import { NavLink } from "./nav-link";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requireUser();

  return (
    <>
      <header className="bg-slate-900">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link href="/" className="text-lg font-semibold tracking-tight text-white">
            Yzox <span className="text-amber-400">Command</span>
          </Link>
          <nav className="order-last -mx-1 flex basis-full gap-1 overflow-x-auto px-1 sm:order-none sm:flex-1 sm:basis-auto">
            <NavLink href="/">Tableau de bord</NavLink>
            <NavLink href="/projets">Projets</NavLink>
            <NavLink href="/a-valider">À valider</NavLink>
            <NavLink href="/entreprises">Entreprises</NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="hidden text-slate-400 sm:inline">{user.email}</span>
            <form action={signOut}>
              <button type="submit" className="rounded-md px-2 py-1 text-slate-300 hover:bg-white/10 hover:text-white">
                Déconnexion
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
    </>
  );
}
