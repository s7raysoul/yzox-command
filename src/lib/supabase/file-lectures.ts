// La file des lectures lourdes (18.11.2026). La base de production est le plus petit serveur : une lecture lourde (une fonction
// SQL appelée par /rest/v1/rpc/…) y prend à peu près une seconde seule, mais deux ou trois lancées ensemble s'y effondrent et
// dépassent le délai de 8 secondes du rôle de l'utilisateur (réponse 500, code 57014, écran vide). Les pages lancent pourtant
// leurs lectures toutes ensemble (Promise.all). Ici, les appels de fonctions du client de l'utilisateur passent un par un, dans
// l'ordre où ils sont demandés ; les lectures de tables, légères, ne passent pas par la file.
//
// Le client à clé de service (admin.ts) passe par la même file depuis le 19.11.2026 (rafale de l'alerte du matin : quatre
// lectures lourdes parties ensemble). La file est celle d'un processus : une tâche de fond de Netlify a la sienne, chaque
// serveur de Next la sienne. Deux processus différents (une tâche de fond et un écran ouvert) peuvent toujours lire en même
// temps ; la file empêche seulement un même processus de lancer plusieurs lectures lourdes à la fois.
//
// Les tâches de fond (executeJob, src/jobs/run.ts) lisent « en dernier » : dans le serveur de Next (en local, où elles y
// tournent), un écran passe devant elles ; dans leur propre processus (Netlify), rien d'autre n'attend et cela ne change que
// le court instant d'ATTENTE_EN_DERNIER_MS (dont le minuteur retient le processus en vie : voir plus bas). Les plafonds restent les mêmes pour la clé de service : PLACE_MAX_MS, parce que
// la base la coupe aussi à 8 secondes (mesuré le 19.11.2026) ; ATTENTE_EN_DERNIER_MAX_MS, parce qu'il ne joue que là où un
// écran partage le processus (en local), et qu'un plafond plus long n'y ferait que ralentir la tâche sans gain en ligne.
//
// La file ne se bloque jamais : la place est rendue quand la réponse arrive, quand l'appel échoue ou lève, quand il est annulé
// (pendant l'attente comme pendant l'appel), et d'office après PLACE_MAX_MS si la réponse ne vient pas.
//
// Trois rangs d'attente : un geste de l'utilisateur (une écriture) passe devant toutes les lectures qui attendent ; les lectures
// de l'écran passent dans l'ordre où elles sont demandées ; les lectures « en dernier » (la pastille de l'icône, « Aussi à
// faire ») passent quand plus rien d'autre n'attend. Une lecture partie n'est jamais coupée.

import { AsyncLocalStorage } from "node:async_hooks";

/** Lectures lourdes (appels de fonctions de la base) lancées en même temps par un serveur : une seule. */
export const LECTURES_LOURDES_A_LA_FOIS = 1;

/**
 * Temps au bout duquel une place est rendue d'office (la base coupe à 8 secondes : au-delà, c'est le réseau qui ne répond
 * pas). L'appel en retard continue, sans retenir les suivants.
 */
export const PLACE_MAX_MS = 20_000;

/**
 * Une lecture « en dernier » arrivée quand rien ne tourne attend ce court instant avant de partir : la pastille de l'icône est
 * demandée par la mise en page, parfois un peu avant la première lecture de la page, qui doit passer devant elle.
 */
export const ATTENTE_EN_DERNIER_MS = 300;

/**
 * Attente la plus longue d'une lecture « en dernier » : au-delà, elle passe à la prochaine place libre, devant les lectures de
 * l'écran (un geste reste devant elle). Sans cette limite, un serveur qui reçoit sans cesse des lectures courtes ne la
 * servirait jamais.
 */
export const ATTENTE_EN_DERNIER_MAX_MS = 10_000;

/** Les rangs d'attente : un geste d'abord, puis les lectures de l'écran, puis les lectures « en dernier ». */
export const RANG = { geste: 0, lecture: 1, enDernier: 2 } as const;
export type Rang = (typeof RANG)[keyof typeof RANG];

export type FileDeLectures = {
  /**
   * Lance la tâche dès qu'une place est libre ; rend ce qu'elle rend, lève ce qu'elle lève. Parmi celles qui attendent : le
   * rang le plus pressé d'abord (RANG), et dans un même rang l'ordre des demandes.
   */
  passer<T>(tache: () => Promise<T>, signal?: AbortSignal | null, rang?: Rang): Promise<T>;
  /** Tâches en cours et tâches qui attendent (tests, diagnostic). */
  etat(): { enCours: number; enAttente: number };
};

/** Une file : `aLaFois` tâches au plus en même temps, les autres attendent leur tour (par rang, puis premier arrivé, premier servi). */
export function creerFile({
  aLaFois = LECTURES_LOURDES_A_LA_FOIS,
  placeMaxMs = PLACE_MAX_MS,
  attenteEnDernierMs = ATTENTE_EN_DERNIER_MS,
  attenteEnDernierMaxMs = ATTENTE_EN_DERNIER_MAX_MS,
}: { aLaFois?: number; placeMaxMs?: number; attenteEnDernierMs?: number; attenteEnDernierMaxMs?: number } = {}): FileDeLectures {
  const places = Math.max(1, Math.floor(aLaFois));
  let enCours = 0;
  const attentes: Array<Array<() => void>> = [[], [], []];

  // « En dernier » : jamais lancée à la seconde où la place se libère. La page qui vient de recevoir sa première lecture
  // demande les suivantes un instant plus tard ; elles doivent passer devant la pastille. Une lecture « en dernier » attend
  // donc un court instant (attenteEnDernierMs) qu'aucune lecture de l'écran n'arrive ; ensuite, elles s'enchaînent sans attendre.
  let reveil: ReturnType<typeof setTimeout> | null = null;
  let apresEnDernier = false;
  // L'heure d'arrivée de chaque lecture « en dernier » qui attend : passé attenteEnDernierMaxMs, elle n'attend plus les autres.
  const arrivees = new Map<() => void, number>();

  const suivante = () => {
    while (enCours < places) {
      const dernieres = attentes[RANG.enDernier];
      // Un geste d'abord ; puis une lecture « en dernier » qui a trop attendu ; puis une lecture de l'écran.
      const enRetard = dernieres.length > 0 && Date.now() - (arrivees.get(dernieres[0]) ?? 0) >= attenteEnDernierMaxMs;
      const pressee = attentes[RANG.geste].shift() ?? (enRetard ? dernieres.shift() : undefined) ?? attentes[RANG.lecture].shift();
      if (pressee) {
        pressee();
        continue;
      }
      if (dernieres.length === 0) {
        // Plus rien n'attend : la prochaine lecture « en dernier » attendra de nouveau son instant (un autre chargement commence).
        apresEnDernier = false;
        return;
      }
      if (!apresEnDernier) {
        if (!reveil) {
          reveil = setTimeout(() => {
            reveil = null;
            apresEnDernier = true;
            suivante();
          }, attenteEnDernierMs);
          // Ce minuteur n'existe que tant qu'une lecture attend : il doit retenir le processus en vie (pas de `unref`). Dans une
          // tâche de fond de Netlify rien d'autre ne le retient, et Node sortirait en laissant la lecture jamais faite.
        }
        return;
      }
      dernieres.shift()!();
    }
  };

  function lancer<T>(tache: () => Promise<T>, rang: Rang): Promise<T> {
    enCours += 1;
    let rendue = false;
    const rendre = () => {
      if (rendue) return;
      rendue = true;
      clearTimeout(minuteur);
      enCours -= 1;
      apresEnDernier = rang === RANG.enDernier;
      // Une lecture de l'écran vient de finir : l'instant d'attente des « en dernier » repart de là.
      if (!apresEnDernier && reveil) {
        clearTimeout(reveil);
        reveil = null;
      }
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

  function passer<T>(tache: () => Promise<T>, signal?: AbortSignal | null, rang: Rang = RANG.lecture): Promise<T> {
    // Déjà annulée : elle ne prend pas de place.
    if (signal?.aborted) return Promise.reject(signal.reason);
    if (enCours < places && rang !== RANG.enDernier) return lancer(tache, rang);
    const attente = attentes[rang] ?? attentes[RANG.lecture];
    const rendu = new Promise<T>((resolve, reject) => {
      const tour = () => {
        signal?.removeEventListener("abort", annuler);
        arrivees.delete(tour);
        lancer(tache, rang).then(resolve, reject);
      };
      // Annulée pendant l'attente : elle quitte la file sans jamais partir.
      const annuler = () => {
        const i = attente.indexOf(tour);
        if (i >= 0) attente.splice(i, 1);
        arrivees.delete(tour);
        reject(signal!.reason);
      };
      signal?.addEventListener("abort", annuler, { once: true });
      if (rang === RANG.enDernier) arrivees.set(tour, Date.now());
      attente.push(tour);
    });
    // « En dernier » avec une place libre : elle part après son instant d'attente (ou tout de suite à la suite d'une autre).
    if (enCours < places) suivante();
    return rendu;
  }

  return { passer, etat: () => ({ enCours, enAttente: attentes.reduce((n, a) => n + a.length, 0) }) };
}

/** Un appel de fonction de la base (/rest/v1/rpc/…) ; les lectures de tables, la connexion et les fichiers n'en sont pas. */
export function estUnAppelDeFonction(input: RequestInfo | URL): boolean {
  const adresse = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  return adresse.includes("/rest/v1/rpc/");
}

/** Le nom de la fonction appelée (« chantiers_page ») ; null si l'adresse n'est pas un appel de fonction. */
export function nomDeLaFonction(input: RequestInfo | URL): string | null {
  const adresse = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  return /\/rest\/v1\/rpc\/([A-Za-z0-9_]+)/.exec(adresse)?.[1] ?? null;
}

/**
 * Les fonctions de la base qui ne font que lire (déclarées STABLE ou IMMUTABLE dans la base : elles ne peuvent rien écrire ;
 * relevé du 18.11.2026 sur les fonctions que l'application appelle). Toute autre fonction est tenue pour un geste (une
 * écriture) et passe devant les lectures qui attendent : une fonction nouvelle n'a pas besoin d'être ajoutée ici pour que les
 * gestes restent vifs ; une lecture oubliée ici passerait seulement plus tôt que les autres, toujours une à la fois.
 */
export const FONCTIONS_QUI_LISENT: ReadonlySet<string> = new Set([
  "accueil",
  // Le carnet des architectes (20261204100000) : STABLE, légère, hors de la file commune.
  "architectes_chercher",
  "attestations_a_renouveler",
  "attestations_de",
  "attestations_demandees",
  "chantiers_chiffres",
  "chantiers_chiffres_par_entreprise",
  "chantiers_ecran",
  "chantiers_page",
  "chiffrage_delai",
  "collecte_du_matin",
  // La recherche des coordonnées des architectes (20261208100000) : STABLE ; la file des fiches (tâche de fond) et le plafond.
  "coordonnees_a_chercher",
  "coordonnees_budget",
  "day_counts",
  "day_gestures",
  "day_stakes",
  // Devis à comparer (20261214100000) : STABLE. Le plafond et les fichiers orphelins sont légers ; « les prix des autres »
  // est lourde et prend elle-même la place de la file commune (verrou 7320, 1 ; YZ503 au-delà de 7 s), sans passer par
  // public.file_commune() : elle n'est donc pas dans FONCTIONS_DE_LA_FILE_COMMUNE.
  "devis_recus_budget",
  "devis_recus_entreprises_comparees",
  "devis_recus_fichiers_orphelins",
  "devis_recus_prix_par_travail",
  "dossier_series_a_nettoyer",
  "dossier_series_orphelins",
  "draft_holes",
  "draft_readiness",
  "lettres_et_offres",
  "lettres_et_offres_comptes",
  "map_points",
  "outcome_stats",
  "outcome_top",
  "pastille",
  "place_nearby",
  // Le matériel des postes (20261129100000) : STABLE, légères, hors de la file commune.
  "poste_materiel_de_article",
  "poste_materiel_de_entreprise",
  "poste_materiel_prix_payes",
  // Prix d'achat fournisseurs (20261128100000) : STABLE, légère, hors de la file commune.
  "prix_achat_articles",
  "project_overview",
  "recherche_generale",
  "relance_postale_trous",
  "search_communes",
  "tour_du_jour",
  "tri_compter_sous_note",
  "tri_decision_de",
  "tri_ecarts_en_bloc",
  "won_wall",
]);

/**
 * Les fonctions que la base fait passer une par une pour tous les serveurs (file commune, public.file_commune(), migration
 * 20261119300000 ; chantiers_ecran ajoutée par 20261122100000, pastille par 20261125100000) : les plus lourdes seulement. Recopiées ici, et comparées à la plus récente migration qui définit la
 * fonction (file-lectures.test.ts) : une fonction ajoutée d'un côté et pas de l'autre fait échouer les essais. Seules ces
 * fonctions peuvent recevoir « la base est occupée » (YZ503, base-occupee.ts).
 *
 * Écarts voulus avec FONCTIONS_QUI_LISENT :
 *   - notes_verifier et notes_verifier_tranche sont dans la file commune (lourdes) mais pas parmi les lectures de l'application :
 *     elles réparent ce qu'elles trouvent (fonctions VOLATILE), donc des gestes pour la file d'un processus ;
 *   - les lectures courtes de l'application (day_stakes, won_wall, outcome_*, attestations_de…) ne sont pas dans la file
 *     commune : quelques millisecondes, elles n'ont pas à attendre derrière une lourde.
 */
export const FONCTIONS_DE_LA_FILE_COMMUNE: ReadonlySet<string> = new Set([
  "accueil",
  "attestations_a_renouveler",
  "chantiers_chiffres",
  "chantiers_chiffres_par_entreprise",
  "chantiers_ecran",
  "chantiers_page",
  "day_counts",
  "day_gestures",
  "draft_holes",
  "draft_readiness",
  "lettres_et_offres",
  "lettres_et_offres_comptes",
  "map_points",
  "notes_verifier",
  "notes_verifier_tranche",
  "pastille",
  "project_overview",
  "recherche_generale",
  "tour_du_jour",
]);

/** Les fonctions de la file commune qui ne sont pas des lectures pour l'application (voir FONCTIONS_DE_LA_FILE_COMMUNE). */
export const FILE_COMMUNE_HORS_LECTURES: ReadonlySet<string> = new Set(["notes_verifier", "notes_verifier_tranche"]);

const CLE_RANG = Symbol.for("file-des-lectures-lourdes.rang");

/** Le rang demandé par le code en cours (enDernier), le même partout dans un processus. */
function rangEnCours(): AsyncLocalStorage<Rang> {
  const monde = globalThis as { [CLE_RANG]?: AsyncLocalStorage<Rang> };
  return (monde[CLE_RANG] ??= new AsyncLocalStorage<Rang>());
}

/**
 * Les lectures lancées par `f` (et par tout ce qu'elle appelle) passent en dernier : quand plus aucune autre lecture n'attend.
 * Pour ce que l'écran peut montrer après le reste : la pastille de l'icône, « Aussi à faire ».
 */
export function enDernier<T>(f: () => T): T {
  return rangEnCours().run(RANG.enDernier, f);
}

/**
 * Les lectures lancées par `f` passent à leur tour, comme toute lecture de l'écran, même si `f` est appelée depuis un code
 * qui a demandé « en dernier » : la lecture de l'accueil est partagée par la page et par la pastille de l'icône (qui est « en
 * dernier ») ; qui que ce soit qui la lance le premier, elle reste une lecture de l'écran.
 */
export function aSonTour<T>(f: () => T): T {
  return rangEnCours().run(RANG.lecture, f);
}

/**
 * Le rang d'un appel : un geste (toute fonction qui peut écrire) d'abord, même demandé au milieu de lectures « en dernier » ;
 * une lecture à son tour, ou en dernier si le code qui la lance l'a demandé (enDernier).
 */
export function rangDeLAppel(nom: string | null): Rang {
  if (nom === null || !FONCTIONS_QUI_LISENT.has(nom)) return RANG.geste;
  return rangEnCours().getStore() ?? RANG.lecture;
}

type Fetch = typeof fetch;

/** Un fetch qui fait passer les appels de fonctions de la base par la file, et laisse passer tout le reste tel quel. */
export function fetchParLaFile(file: FileDeLectures, base: Fetch = (input, init) => fetch(input, init)): Fetch {
  return (input, init) => {
    if (!estUnAppelDeFonction(input)) return base(input, init);
    const signal = init?.signal ?? (typeof input === "object" && "signal" in input ? input.signal : null);
    return file.passer(() => base(input, init), signal, rangDeLAppel(nomDeLaFonction(input)));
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
