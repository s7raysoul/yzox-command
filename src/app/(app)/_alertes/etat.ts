// Alertes de cet appareil (notifications) : décisions pures, sans navigateur ni serveur. Lues par les Réglages (le réglage
// complet) et par l'accueil (la carte « Recevoir les alertes », téléphone seulement, tant qu'elles ne sont pas actives).

export type Permission = "default" | "granted" | "denied";

/** État des alertes de cet appareil, tel que les Réglages le montrent. */
export type StatutAppareil = "loading" | "unsupported" | "denied" | "off" | "on";

/**
 * L'état lu dans le navigateur. connus : les abonnements enregistrés pour le compte (Réglages) ; un abonnement que le serveur
 * ne connaît plus compte comme désactivé. Sans eux (accueil, aucune lecture de la base), l'abonnement du navigateur fait foi,
 * avec l'autorisation accordée. abonnement : null aussi quand il a été créé avec une autre clé que la clé actuelle.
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

/** Clé publique VAPID (base64 URL) en octets, la forme qu'attend le navigateur. */
export function keyBytes(base64Url: string) {
  const base64 = (base64Url + "=".repeat((4 - (base64Url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** Même clé, octet pour octet ; une clé absente n'est pas la même (l'activation refait alors l'abonnement). */
export function sameKey(current: ArrayBuffer | null, expected: Uint8Array) {
  if (!current || current.byteLength !== expected.length) return false;
  const bytes = new Uint8Array(current);
  return bytes.every((b, i) => b === expected[i]);
}

/**
 * Un abonnement trouvé dans le navigateur compte-t-il ? Créé avec une autre clé que la clé actuelle : non (le serveur ne peut
 * plus rien lui envoyer). Clé que le navigateur ne dit pas : on ne peut pas savoir, il compte.
 */
export function abonnementCompte(current: ArrayBuffer | null, expected: Uint8Array) {
  return current === null || sameKey(current, expected);
}

/**
 * Ce que l'accueil montre. attente : l'état n'est pas encore lu ; rien : rien à proposer (alertes impossibles sur ce
 * navigateur sans marche à suivre, ou carte rangée) ; actives : rien à montrer non plus ; installer : iPhone ou iPad dans le
 * navigateur, application pas installée ; activer : un appui suffit ; bloquees et bloquees-ios : autorisation refusée, dire
 * où la rendre (dans les Réglages de l'iPhone pour l'application installée, sinon dans le navigateur).
 */
export type BlocAccueil = "attente" | "rien" | "actives" | "installer" | "activer" | "bloquees" | "bloquees-ios";

/** Les formes de la carte, chacune avec sa hauteur. */
export type Forme = Extract<BlocAccueil, "activer" | "installer" | "bloquees" | "bloquees-ios">;
const FORMES: readonly Forme[] = ["activer", "installer", "bloquees", "bloquees-ios"];
export function estForme(valeur: unknown): valeur is Forme {
  return (FORMES as readonly unknown[]).includes(valeur);
}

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
  if (statut === "denied") return iOS && installee ? "bloquees-ios" : "bloquees";
  return "activer";
}

/**
 * Mémoire de cet appareil pour la carte de l'accueil (cookie posé par le serveur, jamais la base) : lue au rendu, elle dit
 * s'il faut garder la place de la carte, et de quelle hauteur, avant que le navigateur ait lu l'état. Ainsi la carte
 * n'apparaît ni ne disparaît sous les yeux. Une forme : la carte montrée la dernière fois ; actives : alertes en marche ici ;
 * impossible : ce navigateur n'en a pas et rien n'est à expliquer ; range : « Pas sur cet appareil ».
 */
export const COOKIE_ALERTES_ACCUEIL = "alertes-accueil";
export type MemoireAccueil = "actives" | "impossible" | "range" | Forme;
const MEMOIRES: readonly MemoireAccueil[] = ["actives", "impossible", "range", ...FORMES];

/** Valeur du cookie ; inconnue, abîmée ou absente : aucune mémoire (la place de la carte « Activer » est gardée). */
export function lireMemoireAccueil(valeur: unknown): MemoireAccueil | null {
  return MEMOIRES.find((m) => m === valeur) ?? null;
}

/**
 * La place de la carte sur cette visite, et sa forme. premier : l'état à la première lecture (null avant) ; memoire : celle du
 * premier rendu de la visite, jamais celle d'une relecture de la page (une activation y renverrait « actives » et ferait
 * disparaître la confirmation). Avant la lecture : la forme retenue, « Activer » sans mémoire. Après : la forme lue, si la
 * place était gardée ; sinon rien, et l'état changé ne se montre qu'à la visite suivante. null : pas de place.
 */
export function placeDuBloc(premier: BlocAccueil | null, memoire: MemoireAccueil | null): Forme | null {
  if (memoire === "range") return null;
  const gardee = memoire === null || estForme(memoire);
  if (!gardee) return null;
  if (premier === null || premier === "attente") return estForme(memoire) ? memoire : "activer";
  return estForme(premier) ? premier : null;
}

/** Ce que la mémoire doit devenir une fois l'état lu ; undefined : n'y rien changer. */
export function memoireApres(premier: BlocAccueil | null, memoire: MemoireAccueil | null): MemoireAccueil | null | undefined {
  if (premier === null || premier === "attente" || memoire === "range") return undefined;
  const voulue: MemoireAccueil = premier === "actives" ? "actives" : premier === "rien" ? "impossible" : premier;
  return voulue === memoire ? undefined : voulue;
}

/** iPhone, iPod ou iPad (un iPad récent se dit « Macintosh », mais il a un écran tactile). */
export function estIOS(userAgent: string, pointsTactiles: number) {
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && pointsTactiles > 1);
}
