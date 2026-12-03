// Alertes de cet appareil (notifications) : décisions pures, sans navigateur ni serveur. Lues par les Réglages (le réglage
// complet) et par l'accueil (le bloc « Recevoir les alertes », téléphone seulement, tant qu'elles ne sont pas actives).

export type Permission = "default" | "granted" | "denied";

/** État des alertes de cet appareil, tel que les Réglages le montrent. */
export type StatutAppareil = "loading" | "unsupported" | "denied" | "off" | "on";

/**
 * L'état lu dans le navigateur. connus : les abonnements enregistrés pour le compte (Réglages) ; un abonnement que le serveur
 * ne connaît plus compte comme désactivé. Sans eux (accueil, aucune lecture de la base), l'abonnement du navigateur fait foi,
 * avec l'autorisation accordée.
 */
export function statutAppareil({
  pushPossible,
  permission,
  abonnement,
  connus,
}: {
  pushPossible: boolean;
  permission: Permission | null;
  abonnement: string | null;
  connus?: readonly string[];
}): Exclude<StatutAppareil, "loading"> {
  if (!pushPossible) return "unsupported";
  if (permission === "denied") return "denied";
  if (!abonnement) return "off";
  if (connus) return connus.includes(abonnement) ? "on" : "off";
  return permission === "granted" ? "on" : "off";
}

/**
 * Ce que l'accueil montre. attente : l'état n'est pas encore lu ; rien : rien à proposer (bloc rangé, ou alertes
 * impossibles sur ce navigateur sans marche à suivre) ; actives : rien à montrer non plus ; installer : iPhone ou iPad
 * dans le navigateur, application pas installée (les alertes n'y existent qu'une fois l'application sur l'écran d'accueil) ;
 * activer : un appui suffit ; bloquees : autorisation refusée, dire où la rendre.
 */
export type BlocAccueil = "attente" | "rien" | "actives" | "installer" | "activer" | "bloquees";

export function blocAccueil({
  statut,
  iOS,
  installee,
  range,
}: {
  statut: StatutAppareil;
  iOS: boolean;
  installee: boolean;
  range: boolean;
}): BlocAccueil {
  if (range) return "rien";
  if (statut === "loading") return "attente";
  if (statut === "on") return "actives";
  if (statut === "unsupported") return iOS && !installee ? "installer" : "rien";
  if (statut === "denied") return "bloquees";
  return "activer";
}

/**
 * Mémoire de cet appareil pour le bloc de l'accueil (cookie, jamais la base) : lue par le serveur au rendu, elle dit s'il faut
 * garder la place du bloc avant que le navigateur ait lu l'état. Ainsi le bloc n'apparaît ni ne disparaît sous les yeux.
 * actives : alertes en marche ici ; impossible : ce navigateur n'en a pas et rien n'est à expliquer ; range : « Pas sur cet
 * appareil » (pour de bon ici, les Réglages gardent le réglage complet).
 */
export const COOKIE_ALERTES_ACCUEIL = "alertes-accueil";
export type MemoireAccueil = "actives" | "impossible" | "range";
const MEMOIRES: readonly MemoireAccueil[] = ["actives", "impossible", "range"];

/** Valeur du cookie ; inconnue, abîmée ou absente : aucune mémoire (la place du bloc est gardée). */
export function lireMemoireAccueil(valeur: string | undefined): MemoireAccueil | null {
  return MEMOIRES.find((m) => m === valeur) ?? null;
}

/** Ce que la mémoire doit devenir une fois l'état lu ; undefined : n'y rien changer. */
export function memoireApres(bloc: BlocAccueil, avant: MemoireAccueil | null): MemoireAccueil | null | undefined {
  if (bloc === "attente" || avant === "range") return undefined;
  const voulue: MemoireAccueil | null = bloc === "actives" ? "actives" : bloc === "rien" ? "impossible" : null;
  return voulue === avant ? undefined : voulue;
}

/** iPhone, iPod ou iPad (un iPad récent se dit « Macintosh », mais il a un écran tactile). */
export function estIOS(userAgent: string, pointsTactiles: number) {
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && pointsTactiles > 1);
}
