import { randomUUID } from "node:crypto";

/**
 * Une clé neuve à chaque rendu de la mise en page par le serveur, pour la pastille de l'icône (layout.tsx). Au premier
 * chargement, rien ne change. Après une action qui redessine la page (refresh, revalidatePath) ou un router.refresh(), la
 * pastille est un Suspense nouveau : React affiche son attente (AppBadge sans nombre, qui ne montre rien et laisse le nombre
 * d'avant sur l'icône) et pose la page dès qu'elle est prête, au lieu de garder l'écran d'avant jusqu'à la fin des lectures de
 * la pastille (22.11.2026 : jusqu'à environ 1,4 seconde de plus en local aux conditions de la production, plus en ligne).
 */
export function cleDuRendu(): string {
  return randomUUID();
}
