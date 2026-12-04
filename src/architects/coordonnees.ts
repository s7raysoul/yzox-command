import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchCheckedText } from "@/collectors/http";
import type { Database } from "@/lib/database.types";
import { IA_PAS_BRANCHEE, RECHERCHE_WEB_PAS_ACTIVEE } from "@/lib/ia";
import { MODELE_LE_PLUS_CHER, RECHERCHE_WEB_USD, coutBorne, tarifDu } from "@/lib/tarifs-ia";
import { isEmail } from "@/lib/validation";
import { RECHERCHE_NE_PLUS_CONTACTER } from "./ne-plus-contacter";
import { code, motifsAEcrire, type Motif } from "./motifs";
import { localityOf } from "./normalize";
import { adresseDuDomaineDuBureau, domaineDUnAutreMetier, estLeSiteDuBureau, examinerLaPage, formesDeLocalite, localiteSurLaPage, nomSurLaPage, texteDeLaPage, type OptionsSite } from "./page";
import { fillDraftRecipients } from "./recipients";
import { isSafePublicUrl, isSafeToFetch } from "./safe-url";
import { estUnMobile, telephoneEnregistre } from "./telephone";

// La recherche des coordonnées d'une fiche d'architecte (bureau ou personne) : l'e-mail ET le téléphone qui lui manquent, en
// une seule recherche (un appel, une facture), avec la recherche web du service d'IA. Demande du patron (4.12.2026).
//
// Règles :
//   - rien n'est deviné : une coordonnée n'est gardée que si elle figure en toutes lettres sur la page indiquée, relue par
//     l'application, à côté du nom de la fiche (src/architects/page.ts) ; confiance « faible » ou page « autre » : rien ;
//   - jamais local.ch, search.ch ni architectes.ch, ni un relais vers eux (traducteur, cache) : exclus de la recherche web
//     et refusés ici comme page source ;
//   - seulement ce qui manque, jamais par-dessus une coordonnée connue (saisie à la main ou trouvée avant) ;
//   - une fiche qui n'est pas un bureau (personne, ou nature inconnue) : des coordonnées professionnelles seulement ;
//   - jamais pour une fiche marquée « ne plus contacter », ni pour une collectivité (« Commune de … ») ;
//   - le plafond est tenu par la base (20261209100000) : coordonnees_reserver avant d'appeler le service (coût au pire,
//     sous verrou, tous processus confondus), coordonnees_solder après, DANS TOUS LES CAS (bloc finally).

/** Modèle de la recherche : Claude Sonnet 5.5 par défaut ; ARCHITECT_FINDER_MODEL permet d'en choisir un autre. */
export const MODELE = process.env.ARCHITECT_FINDER_MODEL || "claude-sonnet-5-5";

/** Une recherche par fiche tous les 90 jours au plus, même quand rien n'a été trouvé (pas de double facturation). */
export const RECHECK_DAYS = 90;

/** Après une recherche en échec (refus, réponse coupée, erreur du service), nouvel essai automatique 7 jours plus tard. */
export const RETRY_FAILED_DAYS = 7;

// ——— Les bornes d'une recherche et son coût au pire ———
//
// Garanties par le code ou par le service (documentation de l'outil de recherche web,
// https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool, lue le 4.12.2026) :
//   - TOURS_MAX appels au service au plus (la boucle ci-dessous) ;
//   - RECHERCHES_WEB_MAX recherches web en tout : max_uses « limits the number of searches in a single turn », et un tour
//     continué après pause_turn compte les recherches des requêtes d'avant ; la boucle passe en plus max_uses = ce qui reste
//     et ne relance pas de tour quand il ne reste rien ;
//   - SORTIE_MAX_PAR_TOUR jetons de sortie par appel (max_tokens, réflexion comprise) ;
//   - aucune réponse de repli : le paramètre fallbacks n'est pas envoyé (la page du repli,
//     https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback, ne publie pas le modèle servi pour Sonnet
//     5.5 et facture chaque essai « at the rates of the model that ran it » : un modèle plus cher n'est pas exclu).
// PAS garantie : la taille de ce que rend la recherche web. La même page ne donne aucun paramètre pour la borner
// (« Each web search counts as one use, regardless of the number of results returned ») ; les résultats comptent comme des
// jetons d'entrée et sont relus tant que le modèle continue. ENTREE_AU_PIRE_PAR_TOUR est donc une MARGE, pas une borne :
// 100 000 jetons par appel (la consigne et la fiche, quelques milliers ; trois recherches filtrées relues plusieurs fois).
// Mesuré à l'essai payant du 4.12.2026 (28 fiches) : 61 176 jetons d'entrée au plus pour TOUTE une recherche ; la marge par
// appel reste donc large, et le contrôle entre deux appels arrête une recherche qui s'emballerait.
// Un coût réel au-dessus du coût au pire est soldé tel quel (c'est la vérité) et journalisé.

export const TOURS_MAX = 3;
export const RECHERCHES_WEB_MAX = 3;
export const SORTIE_MAX_PAR_TOUR = 4000;
export const ENTREE_AU_PIRE_PAR_TOUR = 100_000;

// ——— Les bornes de temps ———
/** Délai d'un appel au service avant de l'abandonner. */
export const DELAI_APPEL_MS = 90_000;
/** Une seule reprise automatique par le SDK (réseau, 5xx, 429). */
export const REPRISES_SDK = 1;
/** Tout le service pour une fiche (tous les tours, reprises comprises) : au-delà, l'appel en cours est coupé. */
export const DELAI_SERVICE_MS = 4 * 60_000;
/** Lecture d'une page source (redirections comprises). Deux pages au plus par fiche. */
export const DELAI_PAGE_MS = 25_000;
/**
 * Durée au plus d'une recherche, de la réservation au solde : le service (4 min), deux pages (50 s), la base (réserver,
 * écrire, solder) et une marge. La tâche ne lance plus de recherche quand il reste moins que cela avant sa coupure.
 */
export const DUREE_MAX_RECHERCHE_MS = 6 * 60_000;

/** Sites dont les conditions interdisent les robots (docs/sources.md) : jamais cherchés, jamais acceptés comme source. */
export const SITES_INTERDITS = ["local.ch", "search.ch", "architectes.ch"] as const;

/** Recherche web non activée pour l'organisation : aucune fiche ne peut être cherchée, le passage s'arrête. */
export class SearchUnavailableError extends Error {}

/** Une réservation n'a pas pu être soldée : elle reste comptée à son coût au pire ; le passage s'arrête. */
export class SoldeError extends Error {}

/** Ce qu'une recherche a consommé. appelsSansUsage : appels partis dont la consommation n'est pas connue (réseau coupé…). */
export type Consommation = {
  entree: number;
  cacheEcrit: number;
  cacheLu: number;
  sortie: number;
  recherchesWeb: number;
  modele: string;
  appelsSansUsage?: number;
  /** Le service a répondu avec un autre modèle que celui demandé. */
  autreModele?: boolean;
};

/** Une recherche partie puis en échec : ce qu'elle a déjà consommé (pour le solde). */
export class RechercheEchouee extends Error {
  constructor(
    message: string,
    readonly consomme: Consommation,
  ) {
    super(message);
  }
}

export type TypeDeSource = "site_du_bureau" | "annuaire_professionnel" | "autre";
/** Le type de la page d'une coordonnée gardée, décidé par l'application : son site confirmé, son site non confirmé, un annuaire, autre. */
export type TypeDePageGardee = TypeDeSource | "site_non_confirme";
type Confiance = "haute" | "moyenne" | "faible";

export type Rapport = {
  email: string | null;
  email_source_url: string | null;
  email_source_type: TypeDeSource | null;
  email_confidence: Confiance;
  telephone: string | null;
  telephone_source_url: string | null;
  telephone_source_type: TypeDeSource | null;
  telephone_confidence: Confiance;
  website: string | null;
  /** Une coordonnée trouvée semble privée (adresse ou numéro personnel) : rien n'est gardé de ce côté. */
  coordonnees_privees: boolean;
  note: string;
};

export type Reponse = { rapport: Rapport; consomme: Consommation };

/** Le service d'IA et la lecture des pages, remplaçables dans les essais (aucun appel réel). */
export type Dependances = {
  demander?: (consigne: string, systeme: string, signal?: AbortSignal) => Promise<Reponse>;
  lirePage?: (url: string) => Promise<string>;
  /** La pause entre deux essais du solde (les essais la remplacent : aucune attente). */
  attendre?: (ms: number) => Promise<void>;
  /** Les localités suisses (formes à plat) ; sans elles, lues une fois par processus dans npa_localites. */
  localites?: ReadonlySet<string>;
};

/** Les pauses avant le 2e et le 3e essai du solde (base occupée, réseau). */
export const PAUSES_SOLDE_MS = [1_000, 3_000];

let localitesLues: Promise<ReadonlySet<string>> | null = null;

/**
 * Les localités suisses (npa_localites, 20261204100000), à plat, pour reconnaître un nom de commune dans un nom de domaine :
 * lues UNE fois par processus (quatre lectures de table de 1 000 lignes, hors de la file des lectures lourdes), puis gardées.
 * Une lecture impossible : un ensemble vide (la courte liste de secours de page.ts et la localité de la fiche jouent encore),
 * et un nouvel essai au passage suivant.
 */
export function localitesSuisses(admin: SupabaseClient<Database>): Promise<ReadonlySet<string>> {
  localitesLues ??= (async () => {
    const formes = new Set<string>();
    for (let de = 0; de < 20_000; de += 1000) {
      const { data, error } = await admin.from("npa_localites").select("localite").order("npa").order("localite").range(de, de + 999);
      if (error) throw new Error(error.message);
      for (const l of data ?? []) for (const f of formesDeLocalite(l.localite)) formes.add(f);
      if (!data || data.length < 1000) break;
    }
    return formes;
  })().catch((e) => {
    console.warn("Recherche des coordonnées : les localités n'ont pas pu être lues", { erreur: (e as Error).message });
    localitesLues = null;
    return new Set<string>();
  });
  return localitesLues;
}

export type Declencheur = "matin" | "bouton" | "essai";

export const consommationVide = (modele = MODELE): Consommation => ({ entree: 0, cacheEcrit: 0, cacheLu: 0, sortie: 0, recherchesWeb: 0, modele });

/** Le coût d'un appel au pire, au tarif du modèle (jetons seulement) ; modèle inconnu : au tarif le plus cher. */
export function coutTourAuPire(modele = MODELE, entree = ENTREE_AU_PIRE_PAR_TOUR) {
  return coutBorne(modele, { entree, sortie: SORTIE_MAX_PAR_TOUR }).usd;
}

/** Le coût au pire d'une recherche : TOURS_MAX appels pleins et RECHERCHES_WEB_MAX recherches web (0,75 $ pour Sonnet 5.5). */
export function coutAuPire(modele = MODELE): number {
  return TOURS_MAX * coutTourAuPire(modele) + RECHERCHES_WEB_MAX * RECHERCHE_WEB_USD;
}

/**
 * Le coût d'une consommation : au tarif du modèle servi (inconnu : au plus cher de la table, journalisé), plus le coût au
 * pire d'un appel pour chaque appel parti dont la consommation n'est pas connue.
 */
export function coutDe(c: Consommation): number {
  const { usd, inconnu } = coutBorne(c.modele, c);
  if (inconnu) console.warn("Recherche des coordonnées : modèle sans tarif connu, compté au tarif le plus cher", { modele: c.modele, tarif: MODELE_LE_PLUS_CHER });
  const total = usd + (c.appelsSansUsage ?? 0) * coutTourAuPire(c.modele);
  return Math.round(total * 1e6) / 1e6;
}

const texteOuNull = { anyOf: [{ type: "string" }, { type: "null" }] };
const typeSource = { anyOf: [{ type: "string", enum: ["site_du_bureau", "annuaire_professionnel", "autre"] }, { type: "null" }] };
const confiance = { type: "string", enum: ["haute", "moyenne", "faible"] };

const OUTIL_RAPPORT = {
  name: "report_contact",
  description: "Rapporte le résultat de la recherche. À appeler une seule fois, à la fin, même quand rien n'a été trouvé.",
  strict: true,
  input_schema: {
    type: "object" as const,
    additionalProperties: false,
    required: [
      "email",
      "email_source_url",
      "email_source_type",
      "email_confidence",
      "telephone",
      "telephone_source_url",
      "telephone_source_type",
      "telephone_confidence",
      "website",
      "coordonnees_privees",
      "note",
    ],
    properties: {
      email: { ...texteOuNull, description: "E-mail professionnel lu tel quel sur une page, sinon null." },
      email_source_url: { ...texteOuNull, description: "Adresse exacte de la page où l'e-mail figure en toutes lettres, sinon null." },
      email_source_type: { ...typeSource, description: "site_du_bureau, annuaire_professionnel ou autre ; null sans e-mail." },
      email_confidence: confiance,
      telephone: { ...texteOuNull, description: "Numéro de téléphone professionnel lu tel quel sur une page, sinon null." },
      telephone_source_url: { ...texteOuNull, description: "Adresse exacte de la page où le numéro figure, sinon null." },
      telephone_source_type: { ...typeSource, description: "site_du_bureau, annuaire_professionnel ou autre ; null sans numéro." },
      telephone_confidence: confiance,
      website: { ...texteOuNull, description: "Page d'accueil officielle du bureau (ou de la personne), sinon null." },
      coordonnees_privees: { type: "boolean", description: "Vrai si une coordonnée trouvée semble privée plutôt que professionnelle." },
      note: { type: "string", description: "Une phrase : où les coordonnées ont été trouvées, ou pourquoi il n'y en a pas." },
    },
  },
};

export const CONSIGNE_SYSTEME = `Tu cherches les coordonnées professionnelles officielles d'un bureau d'architecture, d'un architecte ou d'un mandataire (auteur des plans d'un projet de construction) en Suisse. Une entreprise de construction souhaite le contacter au sujet d'un projet.

Règles :
- Fais au plus trois recherches web.
- Où chercher : d'abord le site officiel du bureau ; ensuite les annuaires professionnels (SIA, REG, associations cantonales d'architectes) et les pages publiques professionnelles.
- N'utilise jamais local.ch, search.ch ni architectes.ch, ni une copie ou une traduction de leurs pages, et ne les donne jamais comme source.
- Ne retiens qu'un e-mail ou un numéro publié en toutes lettres sur une page, à côté du nom de ce bureau ou de cette personne. Ne devine jamais une coordonnée et n'en construis aucune (pas de info@ supposé à partir du nom de domaine, pas de numéro complété) : si tu ne l'as pas lue sur une page, mets null.
- email_source_url et telephone_source_url : l'adresse exacte de la page où la coordonnée figure.
- Pour un bureau, préfère l'adresse générale (info@, contact@, bureau@) et le numéro du bureau.
- Pour une personne, n'accepte que des coordonnées professionnelles (celles de son bureau ou de sa page professionnelle). Une adresse ou un numéro qui semblent privés (page personnelle sans activité, petite annonce, réseau social privé) : mets null et coordonnees_privees = true. En cas de doute, null.
- Si le nom désigne une personne privée sans activité professionnelle, réponds null partout.
- Si plusieurs bureaux ou personnes portent un nom proche, retiens celui dont l'adresse, la localité ou le canton correspond ; en cas de doute, confidence = faible.
- source_type : site_du_bureau (site officiel du bureau ou de la personne), annuaire_professionnel (SIA, REG, association professionnelle), autre (tout le reste).
- confidence : haute si la coordonnée figure sur le site du bureau, moyenne si elle vient d'un annuaire professionnel, faible en cas de doute ou pour une autre page.
- Termine toujours par un appel à report_contact, même si tu n'as rien trouvé.`;

/** Un nom d'hôte interdit : un site interdit lui-même, ou un de ses sous-domaines (« www.architectes.ch », « fr.local.ch »). */
function hoteInterdit(hote: string): boolean {
  const h = hote.toLowerCase().replace(/\.$/, "");
  return SITES_INTERDITS.some((s) => h === s || h.endsWith(`.${s}`));
}

/**
 * Une étiquette de nom d'hôte écrite à la manière d'un relais (traducteur « www-local-ch.translate.goog ») : les points
 * deviennent des tirets, les tirets d'origine sont doublés. Décodée : « www.local.ch ».
 */
function etiquetteDeRelais(etiquette: string): string {
  return etiquette.replace(/--/g, "\u0000").replace(/-/g, ".").replace(/\u0000/g, "-");
}

/** Un nom d'hôte qui est un site interdit, ou qui en porte un sous la forme d'un relais (une de ses étiquettes). */
function hoteOuRelaisInterdit(hote: string): boolean {
  if (hoteInterdit(hote)) return true;
  return hote.split(".").some((e) => e.includes("-") && hoteInterdit(etiquetteDeRelais(e)));
}

/** Les paramètres de suivi d'une adresse (provenance d'une visite, jamais une page relayée). */
const PARAMETRES_DE_SUIVI = /^(?:utm_[a-z_]+|ref|referrer|referer|source|src|fbclid|gclid|msclkid|mc_cid|mc_eid)$/i;

/** Les noms d'hôte écrits dans un texte (chemin, paramètres d'une adresse). */
const NOM_D_HOTE = /[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+/g;

/**
 * Une page source refusée (20261212100000, correction du défaut de la v4.9) :
 *   - un site interdit lui-même ou un de ses sous-domaines (« local.ch », « www.architectes.ch », « tel.search.ch ») ;
 *   - un relais qui y mène : un traducteur (« local-ch.translate.goog », « www-architectes-ch.translate.goog »), ou une adresse
 *     interdite écrite dans le chemin ou les paramètres (cache, « ?u=https://www.local.ch/… », « /https://local.ch/… ») ;
 *   - une adresse illisible.
 * Le propre site d'un bureau dont le NOM contient un de ces mots n'est pas interdit : « atelier-architectes.ch »,
 * « architectes-associes.ch », « monsearch.ch », « glocal.ch ». Jusqu'à la v4.11, tout caractère autre qu'une lettre ou un
 * chiffre devant le nom interdit suffisait, tiret compris : « pero-architectes.ch » était refusé, comme source et comme page
 * à lire, dans la recherche payante aussi.
 */
export function sourceInterdite(url: string | null | undefined): boolean {
  if (!url) return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return true;
  }
  if (hoteOuRelaisInterdit(u.hostname)) return true;
  // Les paramètres de suivi (« ?utm_source=local.ch », « ?ref=search.ch ») ne sont pas un relais : retirés avant de juger,
  // sauf s'ils portent une adresse complète (« ?ref=https://www.local.ch/… » est jugé comme un relais).
  for (const cle of [...u.searchParams.keys()]) {
    if (!PARAMETRES_DE_SUIVI.test(cle)) continue;
    if (u.searchParams.getAll(cle).some((v) => /:\/\/|%3a%2f%2f/i.test(v))) continue;
    u.searchParams.delete(cle);
  }
  // Le chemin, les paramètres et l'ancre, décodés (trois fois au plus : une adresse encodée deux fois dans un relais).
  let reste = `${u.pathname}${u.search}${u.hash}`.toLowerCase();
  for (let i = 0; i < 3; i++) {
    let d: string;
    try {
      d = decodeURIComponent(reste);
    } catch {
      break;
    }
    if (d === reste) break;
    reste = d.toLowerCase();
  }
  return [...reste.matchAll(NOM_D_HOTE)].some((m) => hoteOuRelaisInterdit(m[0]));
}

/** Les fiches qui ne sont ni un bureau ni une personne du métier : « Commune de … », « Ville de … », « État de … », « Canton de … ». */
export function nomDeCollectivite(nom: string | null | undefined): boolean {
  const n = (nom ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .trim();
  return /^(commune|ville|etat|canton)\s+(de\s|d'|du\s|des\s)/.test(n);
}

/** La page, lue par l'application (jamais une adresse privée, jamais un site interdit, même après une redirection). */
export async function lirePageParDefaut(url: string) {
  return fetchCheckedText(url, async (u) => !sourceInterdite(u.href) && (await isSafeToFetch(u)));
}

/** Les pages lues pendant une recherche, une seule fois chacune, DELAI_PAGE_MS au plus. */
function lecteur(lire: (url: string) => Promise<string>) {
  const lues = new Map<string, Promise<string | null>>();
  return (url: string) => {
    if (!lues.has(url)) {
      let minuterie: ReturnType<typeof setTimeout> | undefined;
      const delai = new Promise<null>((r) => (minuterie = setTimeout(() => r(null), DELAI_PAGE_MS)));
      lues.set(
        url,
        Promise.race([lire(url).catch(() => null), delai]).finally(() => clearTimeout(minuterie)),
      );
    }
    return lues.get(url)!;
  };
}

/** Un appel au service parti mais sans réponse lisible : peut-être facturé (réseau coupé, délai, 5xx, coupure). */
function peutEtreFacture(e: unknown) {
  if (e instanceof Anthropic.APIUserAbortError || e instanceof Anthropic.APIConnectionError) return true;
  if (e instanceof Anthropic.APIError) return e.status === undefined || e.status >= 500;
  return (e as { name?: string })?.name === "AbortError";
}

/**
 * Demande au modèle, avec la recherche web, les coordonnées officielles. Trois recherches web au plus EN TOUT ; avant chaque
 * appel suivant, le coût déjà connu plus un appel au pire doit tenir dans le coût au pire réservé, sinon la recherche
 * s'arrête (échec, payé jusque-là). signal : la coupure de toute la recherche (DELAI_SERVICE_MS).
 */
export type Appeler = (params: Anthropic.MessageCreateParamsNonStreaming, options: { signal?: AbortSignal }) => Promise<Anthropic.Message>;

/** Le vrai service : une reprise automatique au plus, DELAI_APPEL_MS par appel. */
function appelerLeService(): Appeler {
  const client = new Anthropic({ maxRetries: REPRISES_SDK, timeout: DELAI_APPEL_MS });
  return (params, options) => client.messages.create(params, options);
}

export async function demanderAuService(consigne: string, systeme: string, signal?: AbortSignal, appeler: Appeler = appelerLeService()): Promise<Reponse> {
  const reserve = coutAuPire(MODELE);
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: consigne }];
  const consomme = consommationVide();
  let relance = false;
  let entreeDernierTour = 0;
  let sortieDernierTour = 0;
  for (let tour = 0; tour < TOURS_MAX; tour++) {
    const restantes = RECHERCHES_WEB_MAX - consomme.recherchesWeb;
    if (tour > 0) {
      // Trois recherches web faites sans résultat rendu : pas d'appel de plus (il pourrait en lancer une quatrième).
      if (restantes <= 0) throw new RechercheEchouee("Le modèle n'a pas rendu de résultat après trois recherches web.", consomme);
      // Le prochain appel relit toute la conversation : au moins l'entrée et la sortie du tour d'avant, plus de nouveaux résultats.
      const deja = coutDe(consomme);
      const prochain = coutTourAuPire(MODELE, entreeDernierTour + sortieDernierTour + ENTREE_AU_PIRE_PAR_TOUR) + restantes * RECHERCHE_WEB_USD;
      if (deja + prochain > reserve) throw new RechercheEchouee("Recherche trop longue : arrêtée pour tenir le plafond.", consomme);
    }
    let message: Anthropic.Message;
    try {
      // Pas de format JSON imposé (incompatible avec les citations de la recherche web) : outil strict report_contact.
      // Choix d'outil « auto » : Sonnet 5.5 refuse un appel d'outil forcé. Pas de repli (voir les bornes plus haut).
      message = await appeler(
        {
          model: MODELE,
          max_tokens: SORTIE_MAX_PAR_TOUR,
          system: systeme,
          messages,
          tools: [
            {
              type: "web_search_20260209",
              name: "web_search",
              max_uses: restantes,
              blocked_domains: [...SITES_INTERDITS],
              user_location: { type: "approximate", country: "CH" },
            },
            OUTIL_RAPPORT,
          ],
          output_config: { effort: "low" },
        },
        { signal },
      );
    } catch (e) {
      if (e instanceof Anthropic.APIError && e.status === 400 && /web.?search/i.test(e.message)) throw new SearchUnavailableError(RECHERCHE_WEB_PAS_ACTIVEE);
      // Parti sans réponse lisible : peut-être facturé, et le SDK a pu le reprendre une fois (REPRISES_SDK) : compté au pire.
      if (peutEtreFacture(e)) consomme.appelsSansUsage = (consomme.appelsSansUsage ?? 0) + 1 + REPRISES_SDK;
      const quoi =
        e instanceof Anthropic.APIUserAbortError || (e as { name?: string })?.name === "AbortError"
          ? "Recherche coupée : trop longue."
          : e instanceof Anthropic.APIError
            ? `Erreur du service d'IA (${e.status ?? "réseau"}) : réessayez.`
            : (e as Error).message || "Erreur inconnue.";
      throw new RechercheEchouee(quoi, consomme);
    }
    const u = message.usage;
    consomme.recherchesWeb += u.server_tool_use?.web_search_requests ?? 0;
    consomme.entree += u.input_tokens;
    consomme.cacheEcrit += u.cache_creation_input_tokens ?? 0;
    consomme.cacheLu += u.cache_read_input_tokens ?? 0;
    consomme.sortie += u.output_tokens;
    if (message.model && message.model !== MODELE) {
      // Un autre modèle que celui demandé (aucun repli n'est demandé : c'est inattendu) : compté à son tarif, ou au plus cher.
      consomme.autreModele = true;
      consomme.modele = message.model;
      console.warn("Recherche des coordonnées : réponse servie par un autre modèle", { demande: MODELE, servi: message.model, connu: tarifDu(message.model) !== null });
    }
    entreeDernierTour = u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
    sortieDernierTour = u.output_tokens;

    if (message.stop_reason === "refusal") throw new RechercheEchouee("Recherche refusée par le modèle.", consomme);
    // Un appel coupé par max_tokens peut sembler complet : on ne s'y fie pas.
    if (message.stop_reason === "max_tokens") throw new RechercheEchouee("Réponse coupée : recherche trop longue.", consomme);
    const appel = message.content.find((b) => b.type === "tool_use" && b.name === "report_contact");
    if (appel && appel.type === "tool_use") return { rapport: appel.input as Rapport, consomme };

    messages.push({ role: "assistant", content: message.content });
    // Recherche interrompue côté serveur : la conversation est renvoyée telle quelle pour qu'elle reprenne.
    if (message.stop_reason === "pause_turn") continue;
    if (relance) break;
    relance = true;
    messages.push({ role: "user", content: "Sans nouvelle recherche, appelez report_contact avec votre résultat." });
  }
  throw new RechercheEchouee("Le modèle n'a pas rendu de résultat.", consomme);
}

export type Fiche = {
  id: string;
  name: string;
  nature: string | null;
  bureau_id: string | null;
  address: string | null;
  canton: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  website_provenance: string | null;
  email_checked_at: string | null;
  ne_plus_contacter: boolean;
};

/** La consigne pour une fiche : ce qu'on sait d'elle et ce qu'il faut trouver (seulement ce qui manque). */
export function consignePour(
  f: Pick<Fiche, "name" | "nature" | "address" | "canton" | "website">,
  manque: ("email" | "telephone")[],
  extras: { bureau?: string | null; cantonsDesChantiers?: string[] } = {},
) {
  const personne = f.nature === "personne";
  const quoi = manque.map((m) => (m === "email" ? "l'adresse e-mail professionnelle" : "le numéro de téléphone professionnel")).join(" et ");
  return [
    `${personne ? "Personne (architecte)" : f.nature === "bureau" ? "Bureau" : "Bureau ou personne"} : ${f.name}`,
    personne && extras.bureau ? `Travaille au bureau : ${extras.bureau}` : "",
    personne && extras.bureau
      ? "Pour l'e-mail de cette personne, seulement son adresse à elle : jamais l'adresse générale de son bureau (elle est déjà sur la fiche du bureau)."
      : "",
    `Adresse ou localité : ${f.address ?? "inconnue"}`,
    f.canton ? `Canton : ${f.canton}` : "",
    extras.cantonsDesChantiers?.length ? `Projets dans le canton de : ${extras.cantonsDesChantiers.join(", ")}` : "",
    f.website ? `Site connu : ${f.website}` : "",
    "Pays : Suisse",
    `Trouvez ${quoi}${f.website ? "" : ", et le site web officiel"}${f.nature === "bureau" ? " de ce bureau" : " (coordonnées professionnelles seulement)"}.`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Pour l'essai : d'où vient une coordonnée gardée (sans nom : le type de page, la confiance, le domaine de la page). */
export type SourceGardee = { type: TypeDePageGardee; confiance: string; domaine: string | null };

/** Le domaine d'une adresse (« www.sia.ch » → « sia.ch ») ; null si illisible. */
function domaineDe(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

export type RaisonRefus = "ne_plus_contacter" | "deja_en_cours" | "plafond_a_zero" | "plafond_atteint";

export type ResultatRecherche = {
  /** Rien n'a été lancé (fiche marquée, collectivité, déjà cherchée, rien ne manque, plafond, déjà en cours, IA pas branchée). */
  skipped?: string;
  /** Rien n'est parti parce que la base a refusé la réservation : la raison. */
  refus?: RaisonRefus;
  found: boolean;
  foundPhone: boolean;
  email?: string | null;
  phone?: string | null;
  resultat?: "trouve" | "partiel" | "rien" | "echec";
  searches: number;
  filled: number;
  coutUsd: number;
  /** Jetons d'entrée (cache compris) de la recherche. */
  jetonsEntree?: number;
  /** Servie par un autre modèle que celui demandé. */
  autreModele?: boolean;
  /** Le reste du plafond rendu par la base à la réservation (après elle si accordée, avant si refusée). */
  resteUsd?: number;
  note?: string;
  model?: string;
  /** Pour l'essai : le type de page de chaque coordonnée gardée, et sa confiance. */
  sources?: { email?: SourceGardee; telephone?: SourceGardee };
};

export const RIEN: Omit<ResultatRecherche, "skipped"> = { found: false, foundPhone: false, searches: 0, filled: 0, coutUsd: 0 };

/** Une recherche partie puis en échec : ce qu'elle a coûté, pour le bilan du passage (l'erreur relevée le porte). */
export class EchecPaye extends Error {
  constructor(
    message: string,
    readonly coutUsd: number,
    readonly cause: unknown,
  ) {
    super(message);
  }
}

export type Admin = SupabaseClient<Database>;

export type Solde = {
  resultat: "trouve" | "partiel" | "rien" | "echec";
  /** Une recherche « session » (rapport de la session de travail) : coût 0, aucun jeton, le modèle de la réservation gardé. */
  sansCout?: true;
  consomme: Consommation;
  erreur?: string;
  email?: boolean;
  telephone?: boolean;
  site?: boolean;
  /** Les codes de ce qui a été refusé ou manqué (src/architects/motifs.ts). */
  motifs?: string[];
};

/** Le solde d'une réservation (coordonnees_solder) ; une erreur : SoldeError, journalisée (la ligne reste comptée au pire). */
export async function solder(admin: Admin, rechercheId: string, coutReserve: number, s: Solde, attendre: (ms: number) => Promise<void>): Promise<number> {
  const cout = s.sansCout ? 0 : coutDe(s.consomme);
  if (cout > coutReserve) {
    console.warn("Recherche des coordonnées : coût réel au-dessus du coût au pire réservé", { rechercheId, coutUsd: cout, reserveUsd: coutReserve });
  }
  const parametres = {
    p_recherche: rechercheId,
    p_resultat: s.resultat,
    p_cout_usd: Math.min(100, cout),
    p_jetons_entree: s.sansCout ? 0 : s.consomme.entree + s.consomme.cacheEcrit + s.consomme.cacheLu,
    p_jetons_sortie: s.sansCout ? 0 : s.consomme.sortie,
    p_recherches_web: Math.min(100, s.consomme.recherchesWeb),
    ...(s.sansCout ? {} : { p_modele: s.consomme.modele.slice(0, 100) }),
    ...(s.resultat === "echec" ? { p_erreur: (s.erreur || "Erreur inconnue.").slice(0, 1000) } : {}),
    p_email_trouve: s.email ?? false,
    p_telephone_trouve: s.telephone ?? false,
    p_site_trouve: s.site ?? false,
    p_motifs: motifsAEcrire(s.motifs ?? []),
  };
  // Trois essais espacés (base occupée, réseau) ; « déjà soldée » (55000) est un succès : la base a pu la solder d'office.
  let erreur: { code?: string | null } | null = null;
  for (let essai = 0; essai <= PAUSES_SOLDE_MS.length; essai++) {
    if (essai > 0) await attendre(PAUSES_SOLDE_MS[essai - 1]);
    let r: { error: { code?: string | null } | null };
    try {
      r = await admin.rpc("coordonnees_solder", parametres);
    } catch (e) {
      r = { error: { code: (e as { code?: string })?.code ?? "reseau" } };
    }
    if (!r.error || r.error.code === "55000") {
      if (r.error) console.warn("Recherche des coordonnées : la réservation était déjà soldée (d'office par la base)", { rechercheId });
      return cout;
    }
    erreur = r.error;
    // Une erreur qui ne passera pas en réessayant (paramètre refusé, ligne introuvable) : pas d'autre essai.
    if (erreur.code === "22023" || erreur.code === "P0002" || erreur.code === "42501") break;
  }
  console.error("Recherche des coordonnées : la réservation n'a pas pu être soldée ; elle reste comptée à son coût au pire", {
    rechercheId,
    code: erreur?.code ?? null,
  });
  throw new SoldeError("Le coût d'une recherche n'a pas pu être enregistré : le passage s'arrête (la recherche reste comptée au pire).");
}

/**
 * Cherche les coordonnées qui manquent à une fiche et enregistre celles qui sont vérifiées, avec leur page source.
 *   force : le bouton de la fiche (ne regarde pas la date de la dernière recherche).
 * Chemin : réserver (la base refuse : rien n'est appelé, la raison est rendue) → appeler le service → vérifier et écrire la
 * fiche → solder. Le solde se fait dans tous les cas (bloc finally) : réussite, rien, échec, exception, coupure.
 * Lève SearchUnavailableError (recherche web non activée), SoldeError (solde impossible), EchecPaye (la recherche est
 * partie puis a échoué : son coût et sa cause).
 */
/** Une coordonnée qui a passé la vérification : sa valeur, sa page, le type de page et la confiance décidés ici. */
export type CoordonneeGardee = { valeur: string; url: string; type: TypeDePageGardee; confiance: string };

/** Ce que la vérification d'un rapport décide, avant toute écriture. */
export type Verification = {
  email: CoordonneeGardee | null;
  phone: CoordonneeGardee | null;
  /** Le site à écrire sur la fiche (vérifié, et la fiche n'en a pas). */
  website: string | null;
  /** Le site de la fiche, ou celui du rapport, vérifié dans cette recherche (ou cru : « manuel », « verifie »). */
  siteVerifie: string | null;
  /** Les codes de ce qui a été refusé ou manqué (src/architects/motifs.ts). */
  motifs: string[];
};

/** Une fiche prête à être cherchée : ce qui lui manque, l'e-mail de son bureau (personne), les localités suisses. */
export type FichePrete = {
  f: Fiche;
  manque: ("email" | "telephone")[];
  demande: ("email" | "telephone" | "site")[];
  emailDuBureau: string | null;
  localites: ReadonlySet<string>;
  /** La consigne pour le service d'IA (seulement si demandée). */
  consigne: string | null;
};

/**
 * Lit la fiche et dit si elle peut être cherchée (règles communes à la recherche payante et à la session) : marquée « ne plus
 * contacter », collectivité, recherche de moins de 90 jours (sauf force), rien ne manque. Aucune écriture.
 */
export async function preparerLaFiche(
  admin: Admin,
  architectId: string,
  { force = false, avecConsigne = true, deps = {} }: { force?: boolean; avecConsigne?: boolean; deps?: Dependances },
): Promise<FichePrete | { skipped: string }> {
  const { data: fiche, error } = await admin
    .from("architects")
    .select("id, name, nature, bureau_id, address, canton, email, phone, website, website_provenance, email_checked_at, ne_plus_contacter")
    .eq("id", architectId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!fiche) throw new Error("Architecte introuvable.");
  const f = fiche as Fiche;

  if (f.ne_plus_contacter) return { skipped: RECHERCHE_NE_PLUS_CONTACTER };
  if (nomDeCollectivite(f.name)) return { skipped: "Une collectivité (commune, ville, canton) : ses coordonnées ne sont pas cherchées." };
  const recente = f.email_checked_at && Date.now() - new Date(f.email_checked_at).getTime() < RECHECK_DAYS * 86_400_000;
  if (recente && !force) return { skipped: "Recherche déjà faite il y a moins de 90 jours." };
  const manque: ("email" | "telephone")[] = [];
  if (!f.email) manque.push("email");
  if (!f.phone) manque.push("telephone");
  if (manque.length === 0) return { skipped: "L'e-mail et le téléphone sont déjà connus : rien à chercher." };

  const [bureau, chantiers, localites] = await Promise.all([
    f.nature === "personne" && f.bureau_id ? admin.from("architects").select("name, email").eq("id", f.bureau_id).maybeSingle() : Promise.resolve({ data: null }),
    avecConsigne ? admin.from("projects").select("canton").eq("architect_id", architectId).limit(20) : Promise.resolve({ data: [] as { canton: string | null }[] }),
    deps.localites ? Promise.resolve(deps.localites) : localitesSuisses(admin),
  ]);
  const emailDuBureau = ((bureau.data as { email?: string | null } | null)?.email ?? "").trim().toLowerCase() || null;
  const consigne = avecConsigne
    ? consignePour(f, manque, {
        bureau: (bureau.data as { name?: string } | null)?.name ?? null,
        cantonsDesChantiers: [...new Set((chantiers.data ?? []).map((p) => p.canton).filter(Boolean) as string[])],
      })
    : null;
  return { f, manque, demande: [...manque, ...(f.website ? [] : ["site" as const])], emailDuBureau, localites, consigne };
}

/**
 * La vérification d'un rapport (celui du service d'IA, ou celui de la session de travail) : rien n'y est cru, chaque
 * coordonnée est relue sur sa page (src/architects/page.ts), le site est vérifié sur sa page d'accueil. Lit des pages, n'écrit
 * rien. lirePage : la lecture d'une page (par défaut : le lecteur prudent, jamais un site interdit ni une adresse privée).
 */
export async function verifierLeRapport(p: FichePrete, rapport: Rapport, lirePage: (url: string) => Promise<string> = lirePageParDefaut): Promise<Verification> {
  const { f, manque, emailDuBureau, localites } = p;
  const motifs: string[] = [];
  const lire = lecteur(lirePage);
  // Les règles de vie privée valent pour toute fiche qui n'est pas un bureau (personne, ou nature inconnue : les fiches
  // venues des avis n'ont souvent pas de nature, et beaucoup sont des noms de personnes).
  const pasUnBureau = f.nature !== "bureau";

  /** La coordonnée, vérifiée sur sa page ; la confiance « haute » seulement sur le site du bureau (décidé ici, pas par le modèle). */
  const optionsSite: OptionsSite = { bureau: f.nature === "bureau", localites, localiteDeLaFiche: localityOf(f.address), adresse: f.address };

  /**
   * Le site du bureau. Un site « manuel » (saisi par un membre) ou « verifie » (vérifié par une recherche d'avant) est cru,
   * pour toute fiche (website_provenance, 20261211100000). Un site sans provenance, ou rendu par le modèle, n'est cru que
   * VÉRIFIÉ dans cette recherche : sa page d'accueil, relue ici, porte le nom de la fiche et sa localité, et son domaine passe
   * la règle du site du bureau (une fiche qui n'est pas un bureau : jamais).
   */
  const verifierSite = async (adresseDuSite: string | null | undefined): Promise<string | null> => {
    if (!isSafePublicUrl(adresseDuSite) || sourceInterdite(adresseDuSite)) return null;
    if (!estLeSiteDuBureau(adresseDuSite, f.name, null, optionsSite)) return null;
    let accueil: string;
    try {
      accueil = new URL(adresseDuSite).origin + "/";
    } catch {
      return null;
    }
    const page = await lire(accueil);
    if (!page) return null;
    const texte = texteDeLaPage(page);
    return nomSurLaPage(texte, f.name, f.nature === "bureau") && localiteSurLaPage(texte, f.address) ? accueil : null;
  };
  const siteCru = f.website && (f.website_provenance === "manuel" || f.website_provenance === "verifie") ? f.website : null;
  const siteDeLaFiche = siteCru ?? (await verifierSite(f.website));
  const siteTrouve = siteDeLaFiche ? null : await verifierSite(rapport.website);
  const siteVerifie = siteDeLaFiche ?? siteTrouve;
  if (!f.website && rapport.website && !siteTrouve) motifs.push(code("site", "non_verifie"));

  /**
   * La coordonnée, vérifiée sur sa page ; la confiance et le type de page sont décidés ici (examinerLaPage), jamais par le
   * modèle. Refusée : le motif.
   */
  const verifier = async (
    sorte: "email" | "telephone",
    valeur: string,
    url: string | null,
    type: TypeDeSource | null,
    conf: Confiance,
  ): Promise<{ url: string; type: TypeDePageGardee; confiance: "haute" | "moyenne" } | { motif: Motif }> => {
    if (!isSafePublicUrl(url)) return { motif: "url_invalide" };
    if (sourceInterdite(url)) return { motif: "site_interdit" };
    if (conf === "faible") return { motif: "confiance_faible" };
    if (type !== "site_du_bureau" && type !== "annuaire_professionnel") return { motif: "type_autre" };
    // Le site d'une autre entreprise (promotion, artisan) : jamais une source pour l'architecte.
    if (domaineDUnAutreMetier(url, f.name)) return { motif: "autre_metier" };
    const site = estLeSiteDuBureau(url, f.name, siteVerifie, optionsSite);
    const page = await lire(url);
    if (!page) return { motif: "page_illisible" };
    const r = examinerLaPage({
      html: page,
      nom: f.name,
      sorte,
      valeur,
      siteDuBureau: site,
      adresse: f.address,
      adresseDuDomaineDuBureau: sorte === "email" && adresseDuDomaineDuBureau(valeur, f.name, optionsSite),
      bureau: f.nature === "bureau",
    });
    if ("refus" in r) return { motif: r.refus };
    // Le type de page dit la vérité : le site du bureau confirmé (« haute »), son site non confirmé (localité absente,
    // plusieurs numéros…), un annuaire professionnel (d'après le modèle), ou autre.
    const typeVrai: TypeDePageGardee = r.confiance === "haute" ? "site_du_bureau" : site ? "site_non_confirme" : type === "annuaire_professionnel" ? "annuaire_professionnel" : "autre";
    return { url, type: typeVrai, confiance: r.confiance };
  };

  const candidatEmail = rapport.email?.trim().toLowerCase() || null;
  let email: CoordonneeGardee | null = null;
  // Une personne rattachée à un bureau : jamais l'adresse de son bureau comme la sienne (la marquer « ne plus contacter »
  // bloquerait alors toute lettre au bureau ; l'adresse est déjà sur la fiche du bureau).
  const adresseDuBureau = candidatEmail !== null && candidatEmail === emailDuBureau;
  if (manque.includes("email")) {
    if (!candidatEmail) motifs.push(code("email", "modele_rien_rendu"));
    else if (!isEmail(candidatEmail)) motifs.push(code("email", "invalide"));
    else if (adresseDuBureau) motifs.push(code("email", "adresse_du_bureau"));
    else if (pasUnBureau && rapport.coordonnees_privees) motifs.push(code("email", "privee"));
    else {
      const v = await verifier("email", candidatEmail, rapport.email_source_url, rapport.email_source_type, rapport.email_confidence);
      if ("motif" in v) motifs.push(code("email", v.motif));
      else email = { valeur: candidatEmail, ...v };
    }
  }

  const candidatTel = telephoneEnregistre(rapport.telephone);
  let phone: CoordonneeGardee | null = null;
  if (manque.includes("telephone")) {
    if (!rapport.telephone?.trim()) motifs.push(code("telephone", "modele_rien_rendu"));
    else if (!candidatTel) motifs.push(code("telephone", "invalide"));
    else if (pasUnBureau && rapport.coordonnees_privees) motifs.push(code("telephone", "privee"));
    else {
      const v = await verifier("telephone", candidatTel, rapport.telephone_source_url, rapport.telephone_source_type, rapport.telephone_confidence);
      if ("motif" in v) motifs.push(code("telephone", v.motif));
      // Hors d'un bureau, un mobile n'est gardé que sur le site de son bureau (sinon il peut être privé).
      else if (pasUnBureau && estUnMobile(candidatTel) && v.type !== "site_du_bureau") motifs.push(code("telephone", "mobile_hors_site"));
      else phone = { valeur: candidatTel, ...v };
    }
  }

  // Le site n'est écrit que vérifié (page d'accueil relue : nom, localité, domaine du bureau), et jamais par-dessus un site.
  const website = !f.website && siteTrouve ? siteTrouve : null;
  return { email, phone, website, siteVerifie, motifs };
}

/** Ce qui a vraiment été écrit sur la fiche (rempli au fur et à mesure : juste même si une erreur arrive après). */
export type Ecrit = { site: boolean; email: boolean; telephone: boolean };

/**
 * Écrit sur la fiche ce que la vérification a gardé : la date de la recherche (email_checked_at, pour que le passage du matin
 * ne la recherche pas avant RECHECK_DAYS), puis chaque coordonnée seulement si elle est toujours vraie (pas de coordonnée
 * saisie entre-temps, pas marquée). Ajoute « ecrite_entre_temps » aux motifs d'une coordonnée qui n'a pas pu l'être.
 */
export async function ecrireSurLaFiche(admin: Admin, architectId: string, v: Verification, ecrit: Ecrit): Promise<void> {
  const maintenant = new Date().toISOString();
  const { error: e1 } = await admin.from("architects").update({ email_checked_at: maintenant, email_search_failed_at: null }).eq("id", architectId);
  if (e1) throw new Error("Enregistrement de la recherche impossible.");
  if (v.website) {
    const { data } = await admin.from("architects").update({ website: v.website, website_provenance: "verifie" }).eq("id", architectId).is("website", null).select("id");
    ecrit.site = (data ?? []).length > 0;
  }
  if (v.email) {
    const { data } = await admin
      .from("architects")
      .update({ email: v.email.valeur, email_source_url: v.email.url, email_confidence: v.email.confiance })
      .eq("id", architectId)
      .is("email", null)
      .eq("ne_plus_contacter", false)
      .select("id");
    ecrit.email = (data ?? []).length > 0;
    if (!ecrit.email) v.motifs.push(code("email", "ecrite_entre_temps"));
  }
  if (v.phone) {
    const { data } = await admin
      .from("architects")
      .update({ phone: v.phone.valeur, phone_source_url: v.phone.url, phone_confidence: v.phone.confiance })
      .eq("id", architectId)
      .is("phone", null)
      .eq("ne_plus_contacter", false)
      .select("id");
    ecrit.telephone = (data ?? []).length > 0;
    if (!ecrit.telephone) v.motifs.push(code("telephone", "ecrite_entre_temps"));
  }
}

/** Le résultat d'une recherche d'après ce qui manquait et ce qui a été gardé (écrit, ou qui le serait à blanc). */
export function resultatDe(manque: readonly ("email" | "telephone")[], email: boolean, telephone: boolean): "trouve" | "partiel" | "rien" {
  return manque.every((m) => (m === "email" ? email : telephone)) ? "trouve" : email || telephone ? "partiel" : "rien";
}

/** Reporte un e-mail tout juste écrit dans les lettres qui attendent un destinataire ; une erreur : 0 (refait au matin). */
export async function completerLesLettres(admin: Admin, architectId: string): Promise<number> {
  // Jamais une lettre au destinataire corrigé à la main, jamais pour une fiche marquée (recipients.ts le vérifie aussi).
  return fillDraftRecipients(admin, architectId).catch((e) => {
    // L'e-mail est enregistré ; le report dans les lettres sera refait au passage du matin.
    console.error("Recherche des coordonnées : le report de l'e-mail dans les lettres a échoué", { architectId, classe: (e as Error)?.name ?? null });
    return 0;
  });
}

/** Pour l'essai : d'où viennent les coordonnées écrites. */
export function sourcesEcrites(v: Verification, ecrit: Ecrit): NonNullable<ResultatRecherche["sources"]> {
  return {
    ...(ecrit.email && v.email ? { email: { type: v.email.type, confiance: v.email.confiance, domaine: domaineDe(v.email.url) } } : {}),
    ...(ecrit.telephone && v.phone ? { telephone: { type: v.phone.type, confiance: v.phone.confiance, domaine: domaineDe(v.phone.url) } } : {}),
  };
}

/** La pause par défaut entre deux essais du solde. */
export const attendreParDefaut = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Cherche les coordonnées qui manquent à une fiche et enregistre celles qui sont vérifiées, avec leur page source.
 *   force : le bouton de la fiche (ne regarde pas la date de la dernière recherche).
 * Chemin : réserver (la base refuse : rien n'est appelé, la raison est rendue) → appeler le service → vérifier et écrire la
 * fiche → solder. Le solde se fait dans tous les cas (bloc finally) : réussite, rien, échec, exception, coupure.
 * Lève SearchUnavailableError (recherche web non activée), SoldeError (solde impossible), EchecPaye (la recherche est
 * partie puis a échoué : son coût et sa cause).
 * Toujours PAYANTE : la réservation passe par coordonnees_reserver (plafond), avec un déclencheur payant. Le chemin sans coût
 * des rapports rendus par la session de travail est à part (src/architects/session.ts) et n'appelle jamais le service.
 */
export async function chercherCoordonnees(
  admin: Admin,
  architectId: string,
  { force = false, declencheePar, deps = {} }: { force?: boolean; declencheePar: Declencheur; deps?: Dependances },
): Promise<ResultatRecherche> {
  const p = await preparerLaFiche(admin, architectId, { force, deps });
  if ("skipped" in p) return { ...RIEN, skipped: p.skipped };
  if (!deps.demander && !process.env.ANTHROPIC_API_KEY) return { ...RIEN, skipped: IA_PAS_BRANCHEE };
  const { manque, demande } = p;

  // La réservation : la base est le seul juge (plafond du mois, réservations en cours, double appui, « ne plus contacter »).
  const coutReserve = Math.round(coutAuPire() * 1e6) / 1e6;
  const { data: reservee, error: erreurReserve } = await admin.rpc("coordonnees_reserver", {
    p_fiche: architectId,
    p_cout_au_pire: coutReserve,
    p_declenchee_par: declencheePar,
    p_modele: MODELE,
    p_demande: demande,
  });
  if (erreurReserve) throw new Error("La réservation sur le plafond a échoué : aucune recherche n'est partie.");
  const r = (reservee ?? {}) as { accorde?: boolean; raison?: RaisonRefus; message?: string; recherche_id?: string; reste_usd?: number | string };
  const resteUsd = Number(r.reste_usd ?? NaN);
  if (!r.accorde || !r.recherche_id) {
    return { ...RIEN, skipped: r.message || "La recherche n'a pas été accordée.", refus: r.raison ?? "plafond_atteint", ...(Number.isFinite(resteUsd) ? { resteUsd } : {}) };
  }
  const rechercheId = r.recherche_id;

  let solde: Solde | null = null;
  // Ce qui a été refusé ou manqué, pour l'e-mail, le téléphone et le site (écrit au registre avec le solde).
  let motifs: string[] = [];
  let consomme: Consommation | null = null;
  // Ce qui a vraiment été écrit sur la fiche, même si une erreur arrive après : le solde le dit.
  const ecrit: Ecrit = { site: false, email: false, telephone: false };
  let resultatFinal: ResultatRecherche | null = null;
  let echec: unknown = null;
  try {
    const signal = AbortSignal.timeout(DELAI_SERVICE_MS);
    const reponse = await (deps.demander ?? demanderAuService)(p.consigne ?? "", CONSIGNE_SYSTEME, signal);
    consomme = reponse.consomme;
    const { rapport } = reponse;
    const v = await verifierLeRapport(p, rapport, deps.lirePage);
    motifs = v.motifs;
    await ecrireSurLaFiche(admin, architectId, v, ecrit);

    const resultat = resultatDe(manque, ecrit.email, ecrit.telephone);
    solde = { resultat, consomme, email: ecrit.email, telephone: ecrit.telephone, site: ecrit.site, motifs };
    const filled = ecrit.email ? await completerLesLettres(admin, architectId) : 0;
    resultatFinal = {
      found: ecrit.email,
      foundPhone: ecrit.telephone,
      email: ecrit.email ? v.email!.valeur : null,
      phone: ecrit.telephone ? v.phone!.valeur : null,
      resultat,
      searches: consomme.recherchesWeb,
      filled,
      coutUsd: coutDe(consomme),
      jetonsEntree: consomme.entree + consomme.cacheEcrit + consomme.cacheLu,
      autreModele: consomme.autreModele === true,
      ...(Number.isFinite(resteUsd) ? { resteUsd } : {}),
      note: rapport.note.slice(0, 300),
      model: consomme.modele,
      sources: sourcesEcrites(v, ecrit),
    };
  } catch (e) {
    echec = e;
    // La consommation : celle de l'échec (ce qui a été facturé jusque-là), sinon celle d'une réponse déjà reçue ; sinon le
    // service a été appelé sans réponse connue : un appel au pire.
    const c = e instanceof RechercheEchouee ? e.consomme : (consomme ?? { ...consommationVide(), appelsSansUsage: e instanceof SearchUnavailableError ? 0 : 1 });
    solde = { resultat: "echec", consomme: c, erreur: (e as Error)?.message || "Erreur inconnue.", email: ecrit.email, telephone: ecrit.telephone, site: ecrit.site, motifs: [...motifs, code("service", "echec")] };
    // Échec noté sur la fiche : le passage du matin ne relance pas chaque jour une recherche payante vouée à l'échec.
    if (!(e instanceof SearchUnavailableError)) {
      await admin.from("architects").update({ email_search_failed_at: new Date().toISOString() }).eq("id", architectId);
    }
  } finally {
    // Dans tous les cas, une seule fois : le coût réel (ou au pire quand il n'est pas connu) remplace la réservation.
    const s = solde ?? { resultat: "echec" as const, consomme: { ...consommationVide(), appelsSansUsage: 1 }, erreur: "Recherche interrompue." };
    const cout = await solder(admin, rechercheId, coutReserve, s, deps.attendre ?? attendreParDefaut);
    if (echec) {
      if (echec instanceof SearchUnavailableError) throw echec;
      throw new EchecPaye((echec as Error)?.message || "Erreur inconnue.", cout, echec);
    }
  }
  return resultatFinal!;
}
