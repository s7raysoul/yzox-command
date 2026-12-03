import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchCheckedText } from "@/collectors/http";
import type { Database } from "@/lib/database.types";
import { IA_PAS_BRANCHEE, RECHERCHE_WEB_PAS_ACTIVEE } from "@/lib/ia";
import { RECHERCHE_WEB_USD, coutEstime, tarifDu } from "@/lib/tarifs-ia";
import { isEmail } from "@/lib/validation";
import { RECHERCHE_NE_PLUS_CONTACTER } from "./ne-plus-contacter";
import { fillDraftRecipients } from "./recipients";
import { isSafePublicUrl, isSafeToFetch } from "./safe-url";
import { estUnMobile, pageMontreLeTelephone, telephoneEnregistre } from "./telephone";

// La recherche des coordonnées d'une fiche d'architecte (bureau ou personne) : l'e-mail ET le téléphone qui lui manquent, en
// une seule recherche (un appel, une facture), avec la recherche web du service d'IA. Demande du patron (4.12.2026).
//
// Règles :
//   - rien n'est deviné : une coordonnée n'est gardée que si elle figure en toutes lettres sur la page indiquée, que
//     l'application relit elle-même ; confiance « faible » ou page « autre » : rien ;
//   - jamais local.ch, search.ch ni architectes.ch (leurs conditions interdisent les robots : docs/sources.md) : exclus de la
//     recherche web, et refusés ici comme page source ;
//   - seulement ce qui manque, jamais par-dessus une coordonnée connue (saisie à la main ou trouvée avant) ;
//   - une personne : des coordonnées professionnelles seulement ; un doute, rien ;
//   - jamais pour une fiche marquée « ne plus contacter », ni pour une collectivité (« Commune de … ») ;
//   - chaque recherche lancée laisse une ligne au registre (architectes_recherches), échec compris, avec son coût estimé.

/** Modèle de la recherche : Claude Sonnet 5.5 par défaut ; ARCHITECT_FINDER_MODEL permet d'en choisir un autre. */
export const MODELE = process.env.ARCHITECT_FINDER_MODEL || "claude-sonnet-5-5";

/** Une recherche par fiche tous les 90 jours au plus, même quand rien n'a été trouvé (pas de double facturation). */
export const RECHECK_DAYS = 90;

/** Après une recherche en échec (refus, réponse coupée, erreur du service), nouvel essai automatique 7 jours plus tard. */
export const RETRY_FAILED_DAYS = 7;

/** Au plus trois tours de conversation et trois recherches web par fiche. */
export const TOURS_MAX = 3;
export const RECHERCHES_WEB_MAX = 3;
/** Réponse du modèle, par tour. */
export const SORTIE_MAX_PAR_TOUR = 4000;
/**
 * Jetons d'entrée comptés au pire pour un tour : la consigne et la fiche (quelques milliers de jetons), plus les résultats de
 * trois recherches web (filtrés par le service). Une estimation prudente : c'est elle qui fixe le coût au pire d'une recherche,
 * donc ce qui est réservé sur le plafond avant de la lancer. Entre deux tours, le coût déjà connu est vérifié (voir plus bas).
 */
export const ENTREE_AU_PIRE_PAR_TOUR = 60_000;

/** Sites dont les conditions interdisent les robots (docs/sources.md) : jamais cherchés, jamais acceptés comme source. */
export const SITES_INTERDITS = ["local.ch", "search.ch", "architectes.ch"] as const;

/** Recherche web non activée pour l'organisation : aucune fiche ne peut être cherchée, le passage s'arrête. */
export class SearchUnavailableError extends Error {}

/** Le registre n'a pas pu être écrit : le coût de cette recherche ne compterait pas dans le plafond, tout s'arrête. */
export class RegistreError extends Error {}

/** Une recherche partie puis en échec : ce qu'elle a déjà consommé (pour le registre). */
export class RechercheEchouee extends Error {
  constructor(
    message: string,
    readonly consomme: Consommation,
  ) {
    super(message);
  }
}

export type Consommation = { entree: number; cacheEcrit: number; cacheLu: number; sortie: number; recherchesWeb: number; modele: string };

export type TypeDeSource = "site_du_bureau" | "annuaire_professionnel" | "autre";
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

/** Ce que rend le service : le rapport, et ce que la recherche a consommé. */
export type Reponse = { rapport: Rapport; consomme: Consommation };

/** Le service d'IA et la lecture des pages, remplaçables dans les essais (aucun appel réel). */
export type Dependances = {
  demander?: (consigne: string, systeme: string) => Promise<Reponse>;
  lirePage?: (url: string) => Promise<string>;
};

export type Declencheur = "matin" | "bouton" | "essai";

/** Le coût d'un tour au pire, au tarif du modèle (jetons seulement). */
function coutTourAuPire(modele: string, entree = ENTREE_AU_PIRE_PAR_TOUR) {
  return coutEstime(modele, { entree, sortie: SORTIE_MAX_PAR_TOUR }) ?? Number.POSITIVE_INFINITY;
}

/**
 * Le coût au pire d'une recherche : trois tours pleins (entrée au pire, sortie au plus) et trois recherches web. Infini pour un
 * modèle sans tarif connu (src/lib/tarifs-ia.ts) : alors rien ne part, faute de pouvoir tenir le plafond.
 */
export function coutAuPire(modele = MODELE): number {
  if (!tarifDu(modele)) return Number.POSITIVE_INFINITY;
  return TOURS_MAX * coutTourAuPire(modele) + RECHERCHES_WEB_MAX * RECHERCHE_WEB_USD;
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
- N'utilise jamais local.ch, search.ch ni architectes.ch, et ne les donne jamais comme source.
- Ne retiens qu'un e-mail ou un numéro publié en toutes lettres sur une page. Ne devine jamais une coordonnée et n'en construis aucune (pas de info@ supposé à partir du nom de domaine, pas de numéro complété) : si tu ne l'as pas lue sur une page, mets null.
- email_source_url et telephone_source_url : l'adresse exacte de la page où la coordonnée figure.
- Pour un bureau, préfère l'adresse générale (info@, contact@, bureau@) et le numéro du bureau.
- Pour une personne, n'accepte que des coordonnées professionnelles (celles de son bureau ou de sa page professionnelle). Une adresse ou un numéro qui semblent privés (page personnelle sans activité, petite annonce, réseau social privé) : mets null et coordonnees_privees = true. En cas de doute, null.
- Si le nom désigne une personne privée sans activité professionnelle, réponds null partout.
- Si plusieurs bureaux ou personnes portent un nom proche, retiens celui dont l'adresse, la localité ou le canton correspond ; en cas de doute, confidence = faible.
- source_type : site_du_bureau (site officiel du bureau ou de la personne), annuaire_professionnel (SIA, REG, association professionnelle), autre (tout le reste).
- confidence : haute si la coordonnée figure sur le site du bureau, moyenne si elle vient d'un annuaire professionnel, faible en cas de doute ou pour une autre page.
- Termine toujours par un appel à report_contact, même si tu n'as rien trouvé.`;

/** L'hôte d'une adresse est-il (ou est-il sous) un site interdit ? Une adresse illisible compte comme interdite. */
export function sourceInterdite(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const hote = new URL(url).hostname.toLowerCase().replace(/\.$/, "");
    return SITES_INTERDITS.some((s) => hote === s || hote.endsWith(`.${s}`));
  } catch {
    return true;
  }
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

/** Texte d'une page ramené à une forme simple pour y retrouver un e-mail (entités, « [at] », protection Cloudflare). */
function normaliserPage(html: string) {
  const decode = html.replace(/data-cfemail="([0-9a-f]+)"/gi, (_, hex: string) => ` ${decoderCfEmail(hex)} `);
  return decode
    .toLowerCase()
    .replace(/&#0*64;|&#x0*40;|&commat;|%40/g, "@")
    .replace(/&#0*46;|&#x0*2e;|&period;/g, ".")
    .replace(/\s*[[(]\s*at\s*[\])]\s*/g, "@")
    .replace(/\s*[[(]\s*(?:dot|point)\s*[\])]\s*/g, ".")
    .replace(/\s*@\s*/g, "@");
}

function decoderCfEmail(hex: string) {
  const cle = parseInt(hex.slice(0, 2), 16);
  let email = "";
  for (let i = 2; i + 1 < hex.length; i += 2) email += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ cle);
  return email;
}

/** La page, lue par l'application (jamais une adresse privée, jamais un site interdit, même après une redirection). */
async function lirePageParDefaut(url: string) {
  return fetchCheckedText(url, async (u) => !sourceInterdite(u.href) && (await isSafeToFetch(u)));
}

/** Les pages lues pendant une recherche, une seule fois chacune. */
function lecteur(lire: (url: string) => Promise<string>) {
  const lues = new Map<string, Promise<string | null>>();
  return (url: string) => {
    if (!lues.has(url)) lues.set(url, lire(url).catch(() => null));
    return lues.get(url)!;
  };
}

/** L'e-mail figure-t-il sur la page ? */
export function pageMontreLEmail(html: string, email: string) {
  return normaliserPage(html).includes(email.toLowerCase());
}

function erreurDuService(e: unknown): never {
  if (e instanceof Anthropic.APIError) {
    if (e.status === 400 && /web.?search/i.test(e.message)) throw new SearchUnavailableError(RECHERCHE_WEB_PAS_ACTIVEE);
    throw new Error(`Erreur du service d'IA (${e.status ?? "réseau"}) : réessayez.`);
  }
  throw e;
}

/**
 * Demande au modèle, avec la recherche web, les coordonnées officielles. Trois recherches web au plus EN TOUT (pas par tour) ;
 * avant chaque tour suivant, le coût déjà connu plus un tour au pire doit tenir dans le coût au pire réservé, sinon la
 * recherche s'arrête (échec, payé jusque-là et noté au registre).
 */
async function demanderAuService(consigne: string, systeme: string): Promise<Reponse> {
  const client = new Anthropic({ maxRetries: 3 });
  // Repli côté serveur en cas de refus (non disponible pour Haiku).
  const repli = MODELE.startsWith("claude-haiku")
    ? {}
    : { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const };
  const reserve = coutAuPire(MODELE);
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: consigne }];
  const consomme: Consommation = { entree: 0, cacheEcrit: 0, cacheLu: 0, sortie: 0, recherchesWeb: 0, modele: MODELE };
  let relance = false;
  let entreeDernierTour = 0;
  let sortieDernierTour = 0;
  for (let tour = 0; tour < TOURS_MAX; tour++) {
    const restantes = RECHERCHES_WEB_MAX - consomme.recherchesWeb;
    if (tour > 0) {
      // Le prochain tour relit toute la conversation : au moins l'entrée et la sortie du tour d'avant, plus de nouveaux résultats.
      // Trois recherches web faites sans résultat rendu : pas de tour de plus (il pourrait en lancer une quatrième).
      if (restantes <= 0) throw new RechercheEchouee("Le modèle n'a pas rendu de résultat après trois recherches web.", consomme);
      const deja = coutEstime(MODELE, consomme) ?? Number.POSITIVE_INFINITY;
      const prochain = coutTourAuPire(MODELE, entreeDernierTour + sortieDernierTour + ENTREE_AU_PIRE_PAR_TOUR) + restantes * RECHERCHE_WEB_USD;
      if (deja + prochain > reserve) throw new RechercheEchouee("Recherche trop longue : arrêtée pour tenir le plafond.", consomme);
    }
    const outils: Anthropic.Beta.BetaToolUnion[] = [
      {
        type: "web_search_20260209",
        name: "web_search",
        max_uses: restantes,
        blocked_domains: [...SITES_INTERDITS],
        user_location: { type: "approximate", country: "CH" },
      },
      OUTIL_RAPPORT,
    ];
    let message: Anthropic.Beta.BetaMessage;
    try {
      // Pas de format JSON imposé (incompatible avec les citations de la recherche web) : outil strict report_contact.
      // Choix d'outil « auto » : Sonnet 5.5 refuse un appel d'outil forcé.
      message = await client.beta.messages
        .create({
          model: MODELE,
          max_tokens: SORTIE_MAX_PAR_TOUR,
          system: systeme,
          messages,
          tools: outils,
          output_config: { effort: "low" },
          ...repli,
        })
        .catch(erreurDuService);
    } catch (e) {
      if (e instanceof SearchUnavailableError) throw e;
      throw new RechercheEchouee((e as Error).message, consomme);
    }
    const u = message.usage;
    consomme.recherchesWeb += u.server_tool_use?.web_search_requests ?? 0;
    consomme.entree += u.input_tokens;
    consomme.cacheEcrit += u.cache_creation_input_tokens ?? 0;
    consomme.cacheLu += u.cache_read_input_tokens ?? 0;
    consomme.sortie += u.output_tokens;
    consomme.modele = message.model || MODELE;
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

type Fiche = {
  id: string;
  name: string;
  nature: string | null;
  bureau_id: string | null;
  address: string | null;
  canton: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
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
    `Adresse ou localité : ${f.address ?? "inconnue"}`,
    f.canton ? `Canton : ${f.canton}` : "",
    extras.cantonsDesChantiers?.length ? `Projets dans le canton de : ${extras.cantonsDesChantiers.join(", ")}` : "",
    f.website ? `Site connu : ${f.website}` : "",
    "Pays : Suisse",
    `Trouvez ${quoi}${f.website ? "" : ", et le site web officiel"}${personne ? " de cette personne (coordonnées professionnelles seulement)" : " de ce bureau"}.`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Ce qu'une réservation sur le plafond rend : la libérer, ou la raison du refus. */
export type Reservation = { liberer: () => void } | { refus: string };

export type ResultatRecherche = {
  /** Rien n'a été lancé (fiche marquée, collectivité, déjà cherchée, rien ne manque, plafond, IA pas branchée). */
  skipped?: string;
  /** Rien n'est parti à cause du plafond. */
  plafond?: boolean;
  found: boolean;
  foundPhone: boolean;
  email?: string | null;
  phone?: string | null;
  resultat?: "trouve" | "partiel" | "rien" | "echec";
  searches: number;
  filled: number;
  coutUsd: number;
  note?: string;
  model?: string;
  /** Pour l'essai : le type de page de chaque coordonnée gardée, et sa confiance. */
  sources?: { email?: { type: TypeDeSource; confiance: string }; telephone?: { type: TypeDeSource; confiance: string } };
};

const RIEN: Omit<ResultatRecherche, "skipped"> = { found: false, foundPhone: false, searches: 0, filled: 0, coutUsd: 0 };

/**
 * Cherche les coordonnées qui manquent à une fiche et enregistre celles qui sont vérifiées, avec leur page source.
 *   force : le bouton de la fiche (ne regarde pas la date de la dernière recherche).
 *   reserver : réserve le coût au pire sur le plafond juste avant de lancer (src/architects/plafond.ts) ; sans réservation,
 *   rien ne part (chaque appel passe par le plafond).
 * Lève SearchUnavailableError (recherche web non activée), RegistreError (le registre n'a pas pu être écrit) ; toute autre
 * erreur de la recherche est notée (registre, date d'échec) puis relevée.
 */
export async function chercherCoordonnees(
  admin: SupabaseClient<Database>,
  architectId: string,
  {
    force = false,
    declencheePar,
    reserver,
    deps = {},
  }: { force?: boolean; declencheePar: Declencheur; reserver: () => Promise<Reservation>; deps?: Dependances },
): Promise<ResultatRecherche> {
  const { data: fiche, error } = await admin
    .from("architects")
    .select("id, name, nature, bureau_id, address, canton, email, phone, website, email_checked_at, ne_plus_contacter")
    .eq("id", architectId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!fiche) throw new Error("Architecte introuvable.");
  const f = fiche as Fiche;

  if (f.ne_plus_contacter) return { ...RIEN, skipped: RECHERCHE_NE_PLUS_CONTACTER };
  if (nomDeCollectivite(f.name)) return { ...RIEN, skipped: "Une collectivité (commune, ville, canton) : ses coordonnées ne sont pas cherchées." };
  const recente = f.email_checked_at && Date.now() - new Date(f.email_checked_at).getTime() < RECHECK_DAYS * 86_400_000;
  if (recente && !force) return { ...RIEN, skipped: "Recherche déjà faite il y a moins de 90 jours." };
  const manque: ("email" | "telephone")[] = [];
  if (!f.email) manque.push("email");
  if (!f.phone) manque.push("telephone");
  if (manque.length === 0) return { ...RIEN, skipped: "L'e-mail et le téléphone sont déjà connus : rien à chercher." };
  if (!deps.demander && !process.env.ANTHROPIC_API_KEY) return { ...RIEN, skipped: IA_PAS_BRANCHEE };

  const [bureau, chantiers] = await Promise.all([
    f.nature === "personne" && f.bureau_id ? admin.from("architects").select("name").eq("id", f.bureau_id).maybeSingle() : Promise.resolve({ data: null }),
    admin.from("projects").select("canton").eq("architect_id", architectId).limit(20),
  ]);
  const consigne = consignePour(f, manque, {
    bureau: (bureau.data as { name?: string } | null)?.name ?? null,
    cantonsDesChantiers: [...new Set((chantiers.data ?? []).map((p) => p.canton).filter(Boolean) as string[])],
  });
  const demande = [...manque, ...(f.website ? [] : ["site" as const])];

  const reservation = await reserver();
  if ("refus" in reservation) return { ...RIEN, skipped: reservation.refus, plafond: true };

  let libere = false;
  const liberer = () => {
    if (!libere) reservation.liberer();
    libere = true;
  };
  const noter = async (ligne: Omit<Database["public"]["Tables"]["architectes_recherches"]["Insert"], "architect_id" | "declenchee_par" | "demande">) => {
    const { error: e } = await admin.from("architectes_recherches").insert({ architect_id: architectId, declenchee_par: declencheePar, demande, ...ligne });
    // Le coût n'est pas compté dans le plafond : la réservation reste prise (rien de plus ne part sur ce passage).
    if (e) throw new RegistreError("Le registre des recherches n'a pas pu être écrit : la recherche s'arrête pour tenir le plafond.");
    liberer();
  };
  const cout = (c: Consommation) => Math.min(100, Math.round((coutEstime(c.modele, c) ?? coutAuPire(c.modele)) * 1e6) / 1e6);

  let reponse: Reponse;
  try {
    reponse = await (deps.demander ?? demanderAuService)(consigne, CONSIGNE_SYSTEME);
  } catch (e) {
    const consomme = e instanceof RechercheEchouee ? e.consomme : { entree: 0, cacheEcrit: 0, cacheLu: 0, sortie: 0, recherchesWeb: 0, modele: MODELE };
    const message = (e as Error).message || "Erreur inconnue.";
    await noter({
      resultat: "echec",
      erreur: message.slice(0, 1000),
      recherches_web: Math.min(100, consomme.recherchesWeb),
      jetons_entree: consomme.entree + consomme.cacheEcrit + consomme.cacheLu,
      jetons_sortie: consomme.sortie,
      cout_usd: cout(consomme),
      modele: consomme.modele.slice(0, 100),
    });
    // Échec noté sur la fiche : le passage du matin ne relance pas chaque jour une recherche payante vouée à l'échec.
    if (!(e instanceof SearchUnavailableError)) {
      await admin.from("architects").update({ email_search_failed_at: new Date().toISOString() }).eq("id", architectId);
    }
    throw e;
  }

  const { rapport, consomme } = reponse;
  const lire = lecteur(deps.lirePage ?? lirePageParDefaut);
  const personne = f.nature === "personne";
  const sourceAcceptable = (url: string | null, type: TypeDeSource | null, conf: Confiance) =>
    isSafePublicUrl(url) && !sourceInterdite(url) && conf !== "faible" && (type === "site_du_bureau" || type === "annuaire_professionnel");

  // L'e-mail : seulement s'il manquait, lu sur sa page, jamais pour une personne quand il pourrait être privé.
  const candidatEmail = rapport.email?.trim().toLowerCase() || null;
  let email: string | null = null;
  if (manque.includes("email") && candidatEmail && isEmail(candidatEmail) && !(personne && rapport.coordonnees_privees)) {
    if (sourceAcceptable(rapport.email_source_url, rapport.email_source_type, rapport.email_confidence)) {
      const page = await lire(rapport.email_source_url!);
      if (page && pageMontreLEmail(page, candidatEmail)) email = candidatEmail;
    }
  }

  // Le téléphone : même règle ; chez une personne, un mobile n'est gardé que s'il est sur le site de son bureau.
  const candidatTel = telephoneEnregistre(rapport.telephone);
  let phone: string | null = null;
  if (manque.includes("telephone") && candidatTel && !(personne && rapport.coordonnees_privees)) {
    const mobilePersonnel = personne && estUnMobile(candidatTel) && rapport.telephone_source_type !== "site_du_bureau";
    if (!mobilePersonnel && sourceAcceptable(rapport.telephone_source_url, rapport.telephone_source_type, rapport.telephone_confidence)) {
      const page = await lire(rapport.telephone_source_url!);
      if (page && pageMontreLeTelephone(page, candidatTel)) phone = candidatTel;
    }
  }

  const website = !f.website && isSafePublicUrl(rapport.website) && !sourceInterdite(rapport.website) ? rapport.website : null;
  const resultat = manque.every((m) => (m === "email" ? email : phone)) ? "trouve" : email || phone ? "partiel" : "rien";

  // Le registre d'abord : le coût compte dans le plafond même si la fiche ne peut pas être écrite.
  await noter({
    resultat,
    email_trouve: email !== null,
    telephone_trouve: phone !== null,
    site_trouve: website !== null,
    recherches_web: Math.min(100, consomme.recherchesWeb),
    jetons_entree: consomme.entree + consomme.cacheEcrit + consomme.cacheLu,
    jetons_sortie: consomme.sortie,
    cout_usd: cout(consomme),
    modele: consomme.modele.slice(0, 100),
  });

  const maintenant = new Date().toISOString();
  const { error: e1 } = await admin
    .from("architects")
    .update({ email_checked_at: maintenant, email_search_failed_at: null, ...(website ? { website } : {}) })
    .eq("id", architectId);
  if (e1) throw new Error("Enregistrement de la recherche impossible.");
  // Chaque coordonnée seulement si la fiche n'en a toujours pas (une saisie à la main pendant la recherche reste).
  let emailEcrit = false;
  if (email) {
    const { data } = await admin
      .from("architects")
      .update({ email, email_source_url: rapport.email_source_url, email_confidence: rapport.email_confidence })
      .eq("id", architectId)
      .is("email", null)
      .eq("ne_plus_contacter", false)
      .select("id");
    emailEcrit = (data ?? []).length > 0;
  }
  let telEcrit = false;
  if (phone) {
    const { data } = await admin
      .from("architects")
      .update({ phone, phone_source_url: rapport.telephone_source_url, phone_confidence: rapport.telephone_confidence })
      .eq("id", architectId)
      .is("phone", null)
      .select("id");
    telEcrit = (data ?? []).length > 0;
  }

  // Jamais une lettre au destinataire corrigé à la main, jamais pour une fiche marquée (recipients.ts le vérifie aussi).
  const filled = emailEcrit ? await fillDraftRecipients(admin, architectId) : 0;
  return {
    found: emailEcrit,
    foundPhone: telEcrit,
    email: emailEcrit ? email : null,
    phone: telEcrit ? phone : null,
    resultat,
    searches: consomme.recherchesWeb,
    filled,
    coutUsd: cout(consomme),
    note: rapport.note.slice(0, 300),
    model: consomme.modele,
    sources: {
      ...(emailEcrit ? { email: { type: rapport.email_source_type!, confiance: rapport.email_confidence } } : {}),
      ...(telEcrit ? { telephone: { type: rapport.telephone_source_type!, confiance: rapport.telephone_confidence } } : {}),
    },
  };
}
