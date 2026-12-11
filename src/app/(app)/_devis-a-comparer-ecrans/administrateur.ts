import { getProfile, requireUser } from "@/lib/auth";

/**
 * Ce membre est-il administrateur ? Pour montrer ou non les entrées de « Devis à comparer » (menu, Chercher, accueil, fiches).
 * Une lecture de table légère (le profil), gardée pour toute la requête (getProfile) ; en cas d'échec : non (rien n'apparaît).
 * Ce n'est qu'une question d'affichage : les actions et la base refusent d'elles-mêmes un membre qui n'est pas administrateur.
 */
export async function estAdministrateur(): Promise<boolean> {
  try {
    const { supabase, user } = await requireUser();
    return (await getProfile(supabase, user.id))?.role === "admin";
  } catch (e) {
    // requireUser redirige vers la connexion en levant : on laisse passer ce saut-là.
    if (e && typeof e === "object" && "digest" in e) throw e;
    return false;
  }
}
