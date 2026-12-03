import { abonnementCompte, keyBytes, sameKey, statutAppareil, type MemoireAccueil, type Permission, type StatutAppareil } from "./etat";

// Les gestes des alertes de cet appareil (lire, activer, désactiver, tester), sans React ni actions serveur : le navigateur et
// les actions leur sont donnés. Une seule logique pour les Réglages et l'accueil, essayée avec un faux navigateur.

export type Retour = { error?: string; message?: string };

/** Ce que les gestes utilisent d'un abonnement du navigateur. */
export type Abonnement = {
  endpoint: string;
  options: { applicationServerKey: ArrayBuffer | null };
  unsubscribe(): Promise<boolean>;
  toJSON(): PushSubscriptionJSON;
};
export type Abonnements = {
  getSubscription(): Promise<Abonnement | null>;
  subscribe(options: { userVisibleOnly: boolean; applicationServerKey: Uint8Array<ArrayBuffer> }): Promise<Abonnement>;
};

/** Le navigateur, tel que les gestes le voient. */
export type Navigateur = {
  pushPossible: boolean;
  permission(): Permission | null;
  demanderPermission(): Promise<Permission>;
  /** Les abonnements du service worker déjà inscrit, s'il y en a un. */
  inscrits(): Promise<Abonnements | null>;
  /** Inscrit le service worker (s'il ne l'est pas) et rend ses abonnements une fois prêt. */
  inscrire(): Promise<Abonnements>;
};

/**
 * Un geste rend ce qui a changé. memoire : ce que doit devenir la mémoire de la carte de l'accueil ; undefined : rien à
 * changer, null : l'effacer (la carte revient tant que les alertes ne sont pas actives).
 */
export type Resultat = { statut?: Exclude<StatutAppareil, "loading">; endpoint?: string | null; retour: Retour | null; memoire?: MemoireAccueil | null };

/** L'état de cet appareil. connus : les abonnements du compte (Réglages) ; sans eux, le navigateur seul (accueil). */
export async function lireAppareil(nav: Navigateur, publicKey: string, connus?: readonly string[]) {
  const permission = nav.pushPossible ? nav.permission() : null;
  let abonnement: string | null = null;
  if (nav.pushPossible && permission !== "denied") {
    const trouve = await nav
      .inscrits()
      .then((a) => a?.getSubscription() ?? null)
      .catch(() => null);
    if (trouve) {
      // Une clé publique abîmée ou un navigateur qui ne dit pas la clé de l'abonnement : l'abonnement compte, comme avant ce
      // contrôle (sans cela, l'état resterait sur « Vérification de cet appareil… »).
      let compte = true;
      try {
        compte = abonnementCompte(trouve.options.applicationServerKey, keyBytes(publicKey));
      } catch {
        compte = true;
      }
      if (compte) abonnement = trouve.endpoint;
    }
  }
  const statut = statutAppareil({ pushPossible: nav.pushPossible, permission, abonnement, connus });
  return { statut, endpoint: statut === "denied" || statut === "unsupported" ? null : abonnement };
}

/**
 * Activer : l'autorisation d'abord (pendant le geste : Safari la refuse autrement), puis l'abonnement, puis son
 * enregistrement. Un abonnement créé par ce geste que le serveur n'a pas enregistré est défait : sinon le téléphone se
 * croirait abonné, et l'accueil rangerait la carte sans qu'aucune alerte n'arrive.
 */
export async function activerAppareil(
  nav: Navigateur,
  publicKey: string,
  enregistrer: (abonnement: PushSubscriptionJSON) => Promise<Retour>,
): Promise<Resultat> {
  let cree: Abonnement | null = null;
  const defaire = async () => {
    await cree?.unsubscribe().catch(() => false);
  };
  try {
    const permission = await nav.demanderPermission();
    if (permission !== "granted") {
      return permission === "denied" ? { statut: "denied", retour: null } : { statut: "off", retour: { error: "Les alertes n'ont pas été autorisées." } };
    }
    const abonnements = await nav.inscrire();
    const key = keyBytes(publicKey);
    let abonnement = await abonnements.getSubscription();
    // Abonnement créé avec d'anciennes clés : le navigateur refuse d'en créer un autre tant qu'il existe.
    if (abonnement && !sameKey(abonnement.options.applicationServerKey, key)) {
      await abonnement.unsubscribe();
      abonnement = null;
    }
    if (!abonnement) {
      abonnement = await abonnements.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      cree = abonnement;
    }
    const retour = await enregistrer(abonnement.toJSON());
    if (retour.error) {
      await defaire();
      return { retour };
    }
    return { statut: "on", endpoint: abonnement.endpoint, retour, memoire: "actives" };
  } catch {
    await defaire();
    return { retour: { error: "Activation impossible sur ce navigateur. Réessayez." } };
  }
}

/** Désactiver : la carte de l'accueil revient (mémoire effacée) ; « Pas sur cet appareil » suffit pour la ranger. */
export async function desactiverAppareil(nav: Navigateur, endpoint: string | null, supprimer: (endpoint: string) => Promise<Retour>): Promise<Resultat> {
  try {
    const abonnement = await nav.inscrits().then((a) => a?.getSubscription() ?? null);
    const target = abonnement?.endpoint ?? endpoint;
    await abonnement?.unsubscribe();
    const retour = target ? await supprimer(target) : { message: "Alertes désactivées sur cet appareil." };
    return { statut: "off", endpoint: null, retour, memoire: null };
  } catch {
    return { retour: { error: "Désactivation impossible. Réessayez." } };
  }
}

/**
 * Alerte de test ; un abonnement expiré compte comme désactivé (la carte de l'accueil revient). Le navigateur garde encore
 * cet abonnement mort : il est défait ici, sinon l'accueil, qui ne regarde que le navigateur, croirait les alertes actives,
 * et « Activer » réenregistrerait le même abonnement mort.
 */
export async function testerAppareil(nav: Navigateur, endpoint: string, envoyer: (endpoint: string) => Promise<Retour>): Promise<Resultat> {
  try {
    const retour = await envoyer(endpoint);
    if (retour.error && /expiré|plus abonné/.test(retour.error)) {
      const reste = await nav
        .inscrits()
        .then((a) => a?.getSubscription() ?? null)
        .catch(() => null);
      if (reste?.endpoint === endpoint) await reste.unsubscribe().catch(() => false);
      return { statut: "off", endpoint: null, retour, memoire: null };
    }
    return { retour };
  } catch {
    return { retour: { error: "Envoi impossible. Réessayez." } };
  }
}
