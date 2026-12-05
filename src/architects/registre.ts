// Le registre du commerce ouvert (Zefix, Office fédéral du registre du commerce), lu en direct quand on cherche un architecte
// par son nom (lot « recherche-par-nom », 4.12.2026). Service : LINDAS, point d'entrée SPARQL public, graphe
// https://lindas.admin.ch/foj/zefix (les entreprises ACTIVES : raison sociale, forme, n° IDE, adresse, canton ; ni
// téléphone, ni e-mail, ni site). Conditions lues le 4.12.2026 (docs/sources.md, « Registre du commerce : recherche par
// nom ») : « Utilisation libre. Obligation d'indiquer la source », usage commercial permis ; aucune limite chiffrée publiée.
//
// Usage sobre : une requête par affichage de la page avec un nom cherché (jamais à chaque lettre), trois lettres au moins, 20 entreprises au plus,
// un délai court ; rien ne lève : un registre muet ou une réponse illisible est une valeur (« muet ») que l'écran dit.
//
// Le nom tapé ne va JAMAIS tel quel dans la requête : il est réduit à des mots de lettres sans accents et de chiffres
// (searchKey), chaque lettre devient une classe fixe ([eéèêë]…), et le motif entier est revérifié contre une liste blanche de
// caractères avant d'entrer entre guillemets. Les cantons viennent de la liste fixe des 26 sigles. L'adresse du service est
// fixe. Aucun import de Next : la fonction est appelée par une page et par une action serveur, et se teste seule.

import { USER_AGENT } from "@/collectors/http";
import { CANTONS, CANTONS_DE_L_APPLICATION, estUnCanton, type SigleCanton } from "./cantons";
import { architectNameKey, plain, searchKey } from "./normalize";

export const REGISTRE_URL = "https://lindas.admin.ch/query";
export const REGISTRE_GRAPHE = "https://lindas.admin.ch/foj/zefix";
export const REGISTRE_SOURCE_NOM = "zefix";
/** La mention exigée par la licence (auteur, titre) ; le lien va vers la fiche du jeu de données. */
export const REGISTRE_MENTION = "Source : Zefix – Index central des raisons de commerce, Office fédéral du registre du commerce.";
export const REGISTRE_LIEN = "https://opendata.swiss/fr/dataset/zefix-zentraler-firmenindex";

/** Entreprises montrées au plus ; une de plus est demandée pour savoir s'il y en a d'autres. */
export const REGISTRE_MAX = 20;
/**
 * Délai d'une recherche. Mesuré le 4.12.2026 (docs/sources.md) : un canton 0,4 à 1,1 s, les quatre cantons de l'application
 * 2,5 s au plus (nom absent du registre : tout est parcouru), le reste de la Suisse 8,7 s au plus.
 */
export const DELAI_ROMANDIE_MS = 6_000;
export const DELAI_RESTE_MS = 12_000;

/** Où chercher : un canton choisi, les quatre cantons de l'application, ou les 22 autres (sur demande). */
export type Portee = { canton: SigleCanton } | { romandie: true } | { reste: true };

export type EntrepriseRegistre = {
  /** Le numéro IDE, sans tirets ni points (CHE123456789). */
  uid: string;
  /** L'identifiant de l'entreprise dans le registre ouvert (adresse https://register.ld.admin.ch/zefix/company/…). */
  iri: string;
  nom: string;
  forme: string | null;
  rue: string | null;
  codePostal: string | null;
  localite: string | null;
  canton: SigleCanton | null;
  /** « … en liquidation » (ou « in Liquidation ») dans la raison sociale. */
  enLiquidation: boolean;
  /** « …, succursale de … » (ou « Zweigniederlassung », « filiale ») dans la raison sociale. */
  succursale: boolean;
  /** Le nom ou le but de l'entreprise dit « archit… » (architecte, architecture, Architektur…). */
  architecture: boolean;
};

/** La forme juridique d'une raison individuelle (souvent le nom et le domicile d'une personne). */
export const FORME_INDIVIDUELLE = "Entreprise individuelle";

// Les mentions que le registre ajoute à la raison sociale et qui ne font pas partie du nom (à retirer avant la clé). Elles ne
// sont reconnues qu'à la fin du nom, après une virgule, un point-virgule ou un tiret entouré d'espaces, ou entre parenthèses :
// « Experts en liquidation SA » et « La Succursale Sàrl » gardent leur nom.
const LIQ = String.raw`(?:en\s+liquidation|en\s+liq\.?|in\s+liquidation|in\s+liquidazione)`;
const SUC = String.raw`(?:succursale|zweigniederlassung|niederlassung|filiale)`;
const LIQUIDATION_ENTRE_PARENTHESES = new RegExp(String.raw`\s*\(\s*${LIQ}\s*\)`, "i");
const LIQUIDATION_EN_FIN = new RegExp(String.raw`(?:\s*[,;]\s*|\s+[-–—]\s+|\s+)${LIQ}\s*$`, "i");
const SUCCURSALE_APRES = new RegExp(String.raw`\s*(?:[,;]|\s[-–—]\s|\()\s*${SUC}\b.*$`, "i");
const SUCCURSALE_EN_FIN = new RegExp(String.raw`\s+${SUC}\s*$`, "i");

/** Le nom sans ses mentions, et lesquelles il portait. Le nom n'est jamais vidé : sans reste, il est gardé tel quel. */
export function mentionsDuNom(nom: string): { net: string; liquidation: boolean; succursale: boolean } {
  const brut = nom.replace(/\s+/g, " ").trim();
  let net = brut;
  const sansSuccursale = net.replace(SUCCURSALE_APRES, "").replace(SUCCURSALE_EN_FIN, "");
  const succursale = sansSuccursale !== net && /[\p{L}\d]/u.test(sansSuccursale);
  if (succursale) net = sansSuccursale.trim();
  const sansLiquidation = net.replace(LIQUIDATION_ENTRE_PARENTHESES, "").replace(LIQUIDATION_EN_FIN, "").replace(/[\s,;]+$/, "");
  const liquidation = sansLiquidation !== net && /[\p{L}\d]/u.test(sansLiquidation);
  if (liquidation) net = sansLiquidation.trim();
  return { net: net || brut, liquidation, succursale };
}

/**
 * Le nom sans « en liquidation » ni « succursale de … » : celui qui sert à rapprocher l'entreprise d'une fiche du carnet
 * (« Atelier Essai SA en liquidation » et « Atelier Essai SA, succursale de Genève » → « Atelier Essai SA »).
 */
export function nomSansMention(nom: string): string {
  return mentionsDuNom(nom).net;
}

export type ReponseRegistre =
  | { etat: "ok"; entreprises: EntrepriseRegistre[]; plus: boolean }
  | { etat: "trop-court" }
  | { etat: "muet"; raison: "delai" | "reseau" | "reponse" };

// Mots qui ne disent rien du nom (articles, liaisons) : ils ne filtrent pas. « et » vient aussi de « & » (searchKey).
const MOTS_VIDES = new Set(["de", "du", "des", "la", "le", "les", "l", "d", "et", "und", "the", "di", "da", "a"]);

/**
 * Les mots cherchés : le nom réduit comme le carnet le compare (minuscules, sans accents, sans « SA » ni « Sàrl »), sans les
 * mots vides, cinq au plus. null quand il ne reste pas un mot d'au moins trois caractères (« trop court »).
 */
export function motsDuNom(texte: string): string[] | null {
  const mots = searchKey(String(texte ?? "").slice(0, 100))
    .split(" ")
    .filter((m) => m.length >= 2 && !MOTS_VIDES.has(m));
  const uniques = [...new Set(mots)].slice(0, 5);
  return uniques.some((m) => m.length >= 3) ? uniques : null;
}

// Chaque lettre sans accent cherche aussi ses formes accentuées (le registre écrit « Müller », « Bérard », « Façade »).
const VARIANTES: Record<string, string> = {
  a: "aàâäáãå",
  c: "cç",
  e: "eéèêë",
  i: "iîïíì",
  n: "nñ",
  o: "oôöóòõø",
  u: "uùûüú",
  y: "yÿý",
};

/** Ce que peut contenir un motif : des lettres, des chiffres, les crochets des classes. Rien d'autre (ni guillemet, ni « \ »). */
const MOTIF_SUR = /^[a-z0-9àâäáãåçéèêëîïíìñôöóòõøùûüúÿý[\]]+$/;

/** Le motif d'un mot pour REGEX (insensible à la casse) : « muller » → « m[uùûüú]ll[eéèêë]r ». */
export function motifDuMot(mot: string): string {
  if (!/^[a-z0-9]+$/.test(mot)) throw new Error("Mot refusé pour le registre.");
  const motif = [...mot].map((c) => (VARIANTES[c] ? `[${VARIANTES[c]}]` : c)).join("");
  if (!MOTIF_SUR.test(motif)) throw new Error("Motif refusé pour le registre.");
  return motif;
}

const ORDRE_ROMANDIE: readonly SigleCanton[] = CANTONS_DE_L_APPLICATION;
const RESTE: SigleCanton[] = CANTONS.map((c) => c.sigle).filter((s) => !ORDRE_ROMANDIE.includes(s));

/** Les cantons d'une portée (toujours des sigles de la liste fixe). */
export function cantonsDeLaPortee(p: Portee): SigleCanton[] {
  if ("canton" in p) {
    if (!estUnCanton(p.canton)) throw new Error("Canton refusé pour le registre.");
    return [p.canton];
  }
  return "romandie" in p ? [...ORDRE_ROMANDIE] : RESTE;
}

/**
 * Le but de l'entreprise dit-il « archit… » ? Calculé par le service (seul un vrai ou faux revient, pas le texte du but) :
 * mesuré le 4.12.2026, sans effet sensible sur la durée (±0,1 s).
 */
const BUT_ARCHITECTURE = `OPTIONAL { ?e schema:description ?but }
  BIND(COALESCE(REGEX(?but, "archit", "i"), false) AS ?archit)`;

/**
 * La requête SPARQL : les entreprises dont la raison sociale contient chaque mot (dans n'importe quel ordre), dans les cantons
 * de la portée. Le canton est lu d'abord (l'index du service le permet : un canton se parcourt en une seconde), puis le nom.
 * Ni tri ni regroupement côté service (ils l'obligent à tout lire) : les doublons de lignes sont retirés ici.
 */
export function requeteRegistre(mots: string[], portee: Portee): string {
  if (mots.length === 0) throw new Error("Aucun mot pour le registre.");
  const filtres = mots.map((m) => `REGEX(?nom, "${motifDuMot(m)}", "i")`).join(" && ");
  const cantons = cantonsDeLaPortee(portee)
    .map((s) => `"${s}"`)
    .join(" ");
  return `PREFIX schema: <http://schema.org/>
PREFIX admin: <https://schema.ld.admin.ch/>
SELECT ?e ?nom ?canton ?localite ?cp ?rue ?uid ?forme ?archit WHERE { GRAPH <${REGISTRE_GRAPHE}> {
  VALUES ?canton { ${cantons} }
  ?a schema:addressRegion ?canton .
  ?e schema:address ?a ; schema:name ?nom .
  FILTER(${filtres})
  ?e a admin:ZefixOrganisation .
  ${BUT_ARCHITECTURE}
  OPTIONAL { ?a schema:addressLocality ?localite }
  OPTIONAL { ?a schema:postalCode ?cp }
  OPTIONAL { ?a schema:streetAddress ?rue }
  OPTIONAL { ?e schema:identifier ?idn . ?idn schema:name "CompanyUID" ; schema:value ?uid }
  OPTIONAL { ?e schema:additionalType ?t . GRAPH ?g { ?t schema:name ?forme } FILTER(LANG(?forme) = "fr") }
} } LIMIT ${(REGISTRE_MAX + 1) * 2}`;
}

const UID_RE = /^CHE\d{9}$/;

/** La requête d'une seule entreprise, par son numéro IDE (relue au moment de l'ajouter : rien ne vient du navigateur). */
export function requeteParUid(uid: string): string {
  if (!UID_RE.test(uid)) throw new Error("Numéro IDE refusé pour le registre.");
  return `PREFIX schema: <http://schema.org/>
PREFIX admin: <https://schema.ld.admin.ch/>
SELECT ?e ?nom ?canton ?localite ?cp ?rue ?uid ?forme ?archit WHERE { GRAPH <${REGISTRE_GRAPHE}> {
  ?idn schema:value "${uid}" ; schema:name "CompanyUID" .
  ?e schema:identifier ?idn ; schema:name ?nom ; a admin:ZefixOrganisation .
  ${BUT_ARCHITECTURE}
  BIND("${uid}" AS ?uid)
  OPTIONAL {
    ?e schema:address ?a .
    OPTIONAL { ?a schema:addressRegion ?canton }
    OPTIONAL { ?a schema:addressLocality ?localite }
    OPTIONAL { ?a schema:postalCode ?cp }
    OPTIONAL { ?a schema:streetAddress ?rue }
  }
  OPTIONAL { ?e schema:additionalType ?t . GRAPH ?g { ?t schema:name ?forme } FILTER(LANG(?forme) = "fr") }
} } LIMIT 4`;
}

type Valeur = { value?: unknown } | undefined;
const texte = (v: Valeur, max = 300): string | null => {
  const s = typeof v?.value === "string" ? v.value.replace(/\s+/g, " ").trim() : "";
  return s ? s.slice(0, max) : null;
};

/** Les lignes de la réponse en entreprises (une par numéro IDE ; une ligne sans IDE, sans nom ou sans adresse sûre est écartée). */
export function lireReponseRegistre(json: unknown): EntrepriseRegistre[] | null {
  const lignes = (json as { results?: { bindings?: unknown } } | null)?.results?.bindings;
  if (!Array.isArray(lignes)) return null;
  const parUid = new Map<string, EntrepriseRegistre>();
  for (const l of lignes as Record<string, Valeur>[]) {
    const uid = texte(l.uid, 20);
    const nom = texte(l.nom, 200);
    const iri = texte(l.e, 300);
    if (!uid || !UID_RE.test(uid) || !nom || !iri || !/^https:\/\/register\.ld\.admin\.ch\/zefix\/company\/\d+$/.test(iri)) continue;
    if (parUid.has(uid)) continue;
    const canton = texte(l.canton, 2);
    // Une rue écrite sur plusieurs lignes (« c/o … », puis la rue) : une virgule entre elles.
    const rue = typeof l.rue?.value === "string" ? l.rue.value.split(/\s*\n\s*/).map((x) => x.trim()).filter(Boolean).join(", ").slice(0, 200) || null : null;
    parUid.set(uid, {
      uid,
      iri,
      nom,
      forme: texte(l.forme, 100),
      rue,
      codePostal: texte(l.cp, 10),
      localite: texte(l.localite, 100),
      canton: estUnCanton(canton) ? canton : null,
      enLiquidation: mentionsDuNom(nom).liquidation,
      succursale: mentionsDuNom(nom).succursale,
      architecture: l.archit?.value === "true" || /archit/i.test(nom),
    });
  }
  return [...parUid.values()];
}

/** « CHE106457290 » → « CHE-106.457.290 » (la forme officielle du numéro IDE). */
export function uidLisible(uid: string): string {
  const m = uid.match(/^CHE(\d{3})(\d{3})(\d{3})$/);
  return m ? `CHE-${m[1]}.${m[2]}.${m[3]}` : uid;
}

/** L'adresse comme le carnet l'écrit (« Rue du Château 17, 2034 Peseux ») ; localityOf en tire la localité. */
export function adresseDeLEntreprise(e: Pick<EntrepriseRegistre, "rue" | "codePostal" | "localite">): string | null {
  const lieu = [e.codePostal, e.localite].filter(Boolean).join(" ");
  const a = [e.rue, lieu].filter(Boolean).join(", ");
  return a ? a.slice(0, 300) : null;
}

/** Combien des mots cherchés commencent un mot du nom (« itten » commence « Itten », pas « Schmitten »). */
export function motsEnDebut(nom: string, mots: string[]): number {
  const texte = ` ${plain(nom)} `;
  return mots.filter((m) => texte.includes(` ${m}`)).length;
}

/** L'adresse réduite au code postal et à la localité (une raison individuelle : la rue est souvent un domicile). */
export function adresseCourte(e: Pick<EntrepriseRegistre, "codePostal" | "localite">): string | null {
  return adresseDeLEntreprise({ rue: null, codePostal: e.codePostal, localite: e.localite });
}

/**
 * L'ordre d'affichage : le nom exact d'abord (même clé que le carnet, sans « en liquidation » ni « succursale »), puis les
 * entreprises dont le nom ou le but dit « archit… », puis celles où les mots tapés commencent un mot du nom (avant celles où
 * ils n'en sont qu'un morceau), puis les actives avant celles en liquidation, puis Vaud, Fribourg, Genève, Neuchâtel, puis
 * les autres cantons, puis de A à Z. Le tri se fait ici, parmi les réponses reçues (un tri par le service le ralentit trop).
 */
export function classerEntreprises(liste: EntrepriseRegistre[], texteCherche: string): EntrepriseRegistre[] {
  const cle = architectNameKey(texteCherche);
  const mots = motsDuNom(texteCherche) ?? [];
  const rangCanton = (c: SigleCanton | null) => {
    const i = c ? ORDRE_ROMANDIE.indexOf(c) : -1;
    return i >= 0 ? i : ORDRE_ROMANDIE.length;
  };
  const exact = (e: EntrepriseRegistre) => Number(cle !== null && architectNameKey(nomSansMention(e.nom)) === cle);
  return [...liste].sort(
    (a, b) =>
      exact(b) - exact(a) ||
      Number(b.architecture) - Number(a.architecture) ||
      motsEnDebut(b.nom, mots) - motsEnDebut(a.nom, mots) ||
      Number(a.enLiquidation) - Number(b.enLiquidation) ||
      rangCanton(a.canton) - rangCanton(b.canton) ||
      a.nom.localeCompare(b.nom, "fr"),
  );
}

export type Dependances = { fetch?: typeof fetch; maintenant?: () => number };

// Une petite mémoire par processus : la même recherche relue dans le MÊME processus ne repart pas au registre pendant dix
// minutes (trente recherches au plus). Sur le Mac, cela couvre le retour sur la page ; chez l'hébergeur, chaque requête a son
// propre processus : il faut y compter une requête au registre par affichage de la page avec un nom cherché.
const MEMOIRE_MS = 10 * 60_000;
const MEMOIRE_MAX = 30;
const memoire = new Map<string, { le: number; reponse: ReponseRegistre }>();

/** Pour les essais : vider la mémoire. */
export function oublierLeRegistre() {
  memoire.clear();
}

export async function interroger(requete: string, delaiMs: number, deps: Dependances): Promise<{ ok: true; json: unknown } | { ok: false; raison: "delai" | "reseau" | "reponse" }> {
  const f = deps.fetch ?? fetch;
  try {
    const res = await f(REGISTRE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/sparql-results+json", "User-Agent": USER_AGENT },
      body: new URLSearchParams({ query: requete }).toString(),
      signal: AbortSignal.timeout(delaiMs),
      cache: "no-store",
    });
    if (!res.ok) return { ok: false, raison: "reponse" };
    const corps = await res.text();
    try {
      return { ok: true, json: JSON.parse(corps) };
    } catch {
      return { ok: false, raison: "reponse" };
    }
  } catch (e) {
    const nom = (e as Error)?.name;
    return { ok: false, raison: nom === "TimeoutError" || nom === "AbortError" ? "delai" : "reseau" };
  }
}

/**
 * Cherche au registre les entreprises dont le nom correspond. Ne lève jamais : « trop-court » (moins de trois lettres),
 * « muet » (pas de réponse à temps, réseau, réponse illisible), ou la liste classée (20 au plus, `plus` s'il y en a d'autres).
 */
export async function chercherAuRegistre(texteCherche: string, portee: Portee, deps: Dependances = {}): Promise<ReponseRegistre> {
  const mots = motsDuNom(texteCherche);
  if (!mots) return { etat: "trop-court" };
  let requete: string;
  try {
    requete = requeteRegistre(mots, portee);
  } catch {
    return { etat: "trop-court" };
  }
  const maintenant = deps.maintenant ?? Date.now;
  const cle = `${cantonsDeLaPortee(portee).join(",")}|${mots.join(" ")}`;
  const deja = memoire.get(cle);
  if (deja && maintenant() - deja.le < MEMOIRE_MS) return deja.reponse;

  const r = await interroger(requete, "reste" in portee ? DELAI_RESTE_MS : DELAI_ROMANDIE_MS, deps);
  if (!r.ok) return { etat: "muet", raison: r.raison };
  const lues = lireReponseRegistre(r.json);
  if (!lues) return { etat: "muet", raison: "reponse" };
  const classees = classerEntreprises(lues, texteCherche);
  const reponse: ReponseRegistre = { etat: "ok", entreprises: classees.slice(0, REGISTRE_MAX), plus: classees.length > REGISTRE_MAX };
  // Seules les réponses complètes sont gardées (un registre muet se réessaie à la recherche suivante).
  if (memoire.size >= MEMOIRE_MAX) memoire.delete(memoire.keys().next().value!);
  memoire.set(cle, { le: maintenant(), reponse });
  return reponse;
}

/** Le mot tel qu'il a été tapé (« Müller ») pour un mot réduit (« muller ») ; sinon le mot réduit. */
function motTape(texte: string, mot: string): string {
  return texte.split(/\s+/).find((t) => searchKey(t) === mot) ?? mot;
}

export type RechercheAvecRepli = { reponse: ReponseRegistre; repli: { mot: string } | null };

/**
 * La recherche, et sa relance UNE fois : plusieurs mots ne donnent rien (« prénom nom ») → le dernier mot seul (trois lettres
 * au moins), qui trouve souvent le bureau. `repli` dit le mot gardé, pour que l'écran l'annonce. Deux requêtes au plus.
 */
export async function chercherAvecRepli(texteCherche: string, portee: Portee, deps: Dependances = {}): Promise<RechercheAvecRepli> {
  const reponse = await chercherAuRegistre(texteCherche, portee, deps);
  const mots = motsDuNom(texteCherche);
  const dernier = mots?.at(-1);
  if (reponse.etat !== "ok" || reponse.entreprises.length > 0 || !mots || mots.length < 2 || !dernier || dernier.length < 3) return { reponse, repli: null };
  const mot = motTape(texteCherche, dernier);
  return { reponse: await chercherAuRegistre(mot, portee, deps), repli: { mot } };
}

/** Relit une entreprise par son numéro IDE (au moment de l'ajouter). null : introuvable, ou registre muet. */
export async function entrepriseParUid(uid: string, deps: Dependances = {}): Promise<EntrepriseRegistre | null | "muet"> {
  if (!UID_RE.test(uid)) return null;
  const r = await interroger(requeteParUid(uid), DELAI_ROMANDIE_MS, deps);
  if (!r.ok) return "muet";
  const lues = lireReponseRegistre(r.json);
  if (!lues) return "muet";
  return lues.find((e) => e.uid === uid) ?? null;
}

/** La phrase d'un registre muet (le carnet, lui, s'affiche toujours). */
export function phraseRegistreMuet(raison: "delai" | "reseau" | "reponse"): string {
  if (raison === "delai") return "Le registre du commerce n'a pas répondu à temps. Réessayez dans un moment.";
  if (raison === "reseau") return "Le registre du commerce ne répond pas pour l'instant. Réessayez dans un moment.";
  return "Le registre du commerce a répondu d'une façon illisible. Réessayez dans un moment.";
}

/**
 * Le but de l'entreprise (schema:description du registre ouvert), par son numéro IDE (v4.13, recherche complète d'un bureau) :
 * lu par le code, gratuitement. Le registre ouvert ne publie ni capital, ni personnes, ni date d'inscription (vérifié le
 * 4.12.2026 : ses seules propriétés sont la raison sociale, la forme, l'adresse, le siège, le but et les identifiants IDE,
 * CH-ID et EHRA-ID). null : pas de but, ou registre muet.
 */
export function requeteButParUid(uid: string): string {
  if (!UID_RE.test(uid)) throw new Error("Numéro IDE refusé pour le registre.");
  return `PREFIX schema: <http://schema.org/>
PREFIX admin: <https://schema.ld.admin.ch/>
SELECT ?but WHERE { GRAPH <${REGISTRE_GRAPHE}> {
  ?idn schema:value "${uid}" ; schema:name "CompanyUID" .
  ?e schema:identifier ?idn ; a admin:ZefixOrganisation ; schema:description ?but .
} } LIMIT 2`;
}

export async function butParUid(uid: string, deps: Dependances = {}): Promise<string | null> {
  if (!UID_RE.test(uid)) return null;
  const r = await interroger(requeteButParUid(uid), DELAI_ROMANDIE_MS, deps);
  if (!r.ok) return null;
  const l = (r.json as { results?: { bindings?: { but?: { value?: unknown } }[] } } | null)?.results?.bindings?.[0];
  return texte(l?.but, 1500);
}
