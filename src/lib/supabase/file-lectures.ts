// La file des lectures lourdes (18.11.2026). La base de production est le plus petit serveur : une lecture lourde (une fonction
// SQL appelée par /rest/v1/rpc/…) y prend à peu près une seconde seule, mais deux ou trois lancées ensemble s'y effondrent et
// dépassent le délai de 8 secondes du rôle de l'utilisateur (réponse 500, code 57014, écran vide). Les pages lancent pourtant
// leurs lectures toutes ensemble (Promise.all). Ici, les appels de fonctions du client de l'utilisateur passent un par un, dans
// l'ordre où ils sont demandés ; les lectures de tables, légères, ne passent pas par la file.
//
// La file ne se bloque jamais : la place est rendue quand la réponse arrive, quand l'appel échoue ou lève, quand il est annulé
// (pendant l'attente comme pendant l'appel), et d'office après PLACE_MAX_MS si la réponse ne vient pas.

/** Lectures lourdes (appels de fonctions de la base) lancées en même temps par un serveur : une seule. */
export const LECTURES_LOURDES_A_LA_FOIS = 1;

/**
 * Temps au bout duquel une place est rendue d'office (la base coupe à 8 secondes : au-delà, c'est le réseau qui ne répond
 * pas). L'appel en retard continue, sans retenir les suivants.
 */
export const PLACE_MAX_MS = 20_000;

export type FileDeLectures = {
  /** Lance la tâche dès qu'une place est libre, dans l'ordre des demandes ; rend ce qu'elle rend, lève ce qu'elle lève. */
  passer<T>(tache: () => Promise<T>, signal?: AbortSignal | null): Promise<T>;
  /** Tâches en cours et tâches qui attendent (tests, diagnostic). */
  etat(): { enCours: number; enAttente: number };
};

/** Une file : `aLaFois` tâches au plus en même temps, les autres attendent leur tour (premier arrivé, premier servi). */
export function creerFile({ aLaFois = LECTURES_LOURDES_A_LA_FOIS, placeMaxMs = PLACE_MAX_MS }: { aLaFois?: number; placeMaxMs?: number } = {}): FileDeLectures {
  const places = Math.max(1, Math.floor(aLaFois));
  let enCours = 0;
  const attente: Array<() => void> = [];

  const suivante = () => {
    while (enCours < places && attente.length > 0) attente.shift()!();
  };

  function lancer<T>(tache: () => Promise<T>): Promise<T> {
    enCours += 1;
    let rendue = false;
    const rendre = () => {
      if (rendue) return;
      rendue = true;
      clearTimeout(minuteur);
      enCours -= 1;
      suivante();
    };
    const minuteur = setTimeout(rendre, placeMaxMs);
    // Le minuteur ne retient pas le serveur en vie (fin d'une fonction, fin d'un test).
    (minuteur as { unref?: () => void }).unref?.();
    let promesse: Promise<T>;
    try {
      promesse = Promise.resolve(tache());
    } catch (erreur) {
      promesse = Promise.reject(erreur);
    }
    return promesse.finally(rendre);
  }

  function passer<T>(tache: () => Promise<T>, signal?: AbortSignal | null): Promise<T> {
    // Déjà annulée : elle ne prend pas de place.
    if (signal?.aborted) return Promise.reject(signal.reason);
    if (enCours < places) return lancer(tache);
    return new Promise<T>((resolve, reject) => {
      const tour = () => {
        signal?.removeEventListener("abort", annuler);
        lancer(tache).then(resolve, reject);
      };
      // Annulée pendant l'attente : elle quitte la file sans jamais partir.
      const annuler = () => {
        const i = attente.indexOf(tour);
        if (i >= 0) attente.splice(i, 1);
        reject(signal!.reason);
      };
      signal?.addEventListener("abort", annuler, { once: true });
      attente.push(tour);
    });
  }

  return { passer, etat: () => ({ enCours, enAttente: attente.length }) };
}

/** Un appel de fonction de la base (/rest/v1/rpc/…) ; les lectures de tables, la connexion et les fichiers n'en sont pas. */
export function estUnAppelDeFonction(input: RequestInfo | URL): boolean {
  const adresse = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  return adresse.includes("/rest/v1/rpc/");
}

type Fetch = typeof fetch;

/** Un fetch qui fait passer les appels de fonctions de la base par la file, et laisse passer tout le reste tel quel. */
export function fetchParLaFile(file: FileDeLectures, base: Fetch = (input, init) => fetch(input, init)): Fetch {
  return (input, init) => {
    if (!estUnAppelDeFonction(input)) return base(input, init);
    const signal = init?.signal ?? (typeof input === "object" && "signal" in input ? input.signal : null);
    return file.passer(() => base(input, init), signal);
  };
}

const CLE = Symbol.for("file-des-lectures-lourdes");

/**
 * La file du serveur : une seule par processus, même si ce module est chargé plusieurs fois (pages et actions sont empaquetées
 * à part, le développement recharge les modules).
 */
export function fileDuServeur(): FileDeLectures {
  const monde = globalThis as { [CLE]?: FileDeLectures };
  return (monde[CLE] ??= creerFile());
}
