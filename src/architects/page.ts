// La vérification d'une coordonnée sur la page que l'application relit elle-même (module pur). Une coordonnée n'est gardée
// que si elle figure en toutes lettres sur la page ET que la page parle bien de cette fiche :
//   - le nom de la fiche figure sur la page (sa forme normalisée : les mots dans l'ordre, ou tous ses mots significatifs) ;
//   - sur une page qui n'est pas le site du bureau (un annuaire, une liste), la coordonnée doit venir JUSTE APRÈS le nom
//     (FENETRE caractères au plus), sans autre nom de bureau ni autre coordonnée de la même sorte entre les deux : celle d'un
//     voisin de liste, avant ou après, ne passe pas ;
//   - l'e-mail se compare avec ses limites (« info@abc.ch » n'est pas trouvé dans « xinfo@abc.ch.exemple »).
// Le site du bureau (confiance « haute ») : voir estLeSiteDuBureau. Ce n'est jamais le modèle qui en décide ; dans le doute,
// ce n'est pas le site du bureau (la règle de proximité s'applique alors, et la confiance est au plus « moyenne »).

import { localityOf, searchKey } from "./normalize";
import { PRENOMS_COURANTS } from "./prenoms";
import { telephoneSuisse } from "./telephone";

/** Distance au plus, en caractères du texte de la page, entre la fin du nom de la fiche et la coordonnée qui le suit. */
export const FENETRE = 200;

/** Mots trop communs pour désigner un bureau (le nom « Atelier d'architecture SA » ne se reconnaît pas à eux seuls). */
const MOTS_COMMUNS = new Set([
  "architecte", "architectes", "architecture", "architectures", "architekt", "architekten", "architektur", "atelier", "ateliers",
  "bureau", "bureaux", "studio", "associes", "associe", "partenaires", "partner", "partners", "concept", "concepts", "construction",
  "constructions", "ingenieur", "ingenieurs", "ingenieurie", "sia", "fas", "et", "de", "du", "des", "la", "le", "les", "und", "and",
  "the", "en", "pour", "dipl", "epf", "eth", "hes", "hes-so", "group", "groupe",
  // Titres d'école et d'association (sixième relecture) : « Th. Kummer bureau d'architecte EPFL/SIA » n'est que le nom d'une personne.
  "epfl", "epfz", "ethz", "fsu", "swb", "reg", "heig", "hevs", "hepia", "msc", "ing",
]);

/** Les mots significatifs d'un nom : trois lettres au moins, hors mots communs et formes juridiques. */
export function motsSignificatifs(nom: string): string[] {
  return searchKey(nom)
    .split(" ")
    .filter((m) => m.length >= 3 && !MOTS_COMMUNS.has(m));
}

/** Les entités HTML nommées autres que les lettres accentuées (celles-là se composent : voir decoderEntite). */
const ENTITES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ensp: " ", emsp: " ", thinsp: " ", shy: "", zwnj: "", zwj: "",
  commat: "@", period: ".", plus: "+", comma: ",", colon: ":", semi: ";", sol: "/", lpar: "(", rpar: ")", num: "#", excl: "!",
  rsquo: "'", lsquo: "'", sbquo: "'", rdquo: '"', ldquo: '"', bdquo: '"', laquo: '"', raquo: '"', lsaquo: '"', rsaquo: '"',
  ndash: "–", mdash: "—", minus: "-", hyphen: "-", dash: "-", hellip: "…", middot: "·", bull: "•", copy: "©", reg: "®",
  trade: "™", euro: "€", deg: "°", times: "×", szlig: "ss", aelig: "ae", AElig: "AE", oelig: "oe", OElig: "OE", oslash: "o",
  Oslash: "O", eth: "d", thorn: "th", iexcl: "¡", iquest: "¿", sect: "§", para: "¶", brvbar: "|", vert: "|", ast: "*",
};
/** Les accents des entités HTML (« &eacute; », « &uuml; », « &ccedil; »…) : la lettre et son signe, composés. */
const ACCENTS: Record<string, string> = { acute: "\u0301", grave: "\u0300", circ: "\u0302", uml: "\u0308", tilde: "\u0303", cedil: "\u0327", ring: "\u030A", caron: "\u030C" };

/** Une entité HTML nommée, décodée ; inconnue : telle quelle. */
function decoderEntite(entite: string, nom: string): string {
  if (nom in ENTITES) return ENTITES[nom];
  if (nom.toLowerCase() in ENTITES) return ENTITES[nom.toLowerCase()];
  const a = /^([a-zA-Z])(acute|grave|circ|uml|tilde|cedil|ring|caron)$/.exec(nom);
  return a ? (a[1] + ACCENTS[a[2]]).normalize("NFC") : entite;
}

function decoderCfEmail(hex: string) {
  const cle = parseInt(hex.slice(0, 2), 16);
  let email = "";
  for (let i = 2; i + 1 < hex.length; i += 2) email += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ cle);
  return email;
}

// Les marques de structure, gardées dans le texte à plat (des caractères privés : ni lettre, ni chiffre, ni espace).
/** Ouverture d'une entrée : li, tr, dt, article, hr, header, nav, aside. */
export const M_ENTREE = "\uE000";
/** Ouverture d'un titre : h1 à h6. */
export const M_TITRE = "\uE001";
/** Ouverture d'un pied de page : footer. */
export const M_PIED = "\uE002";
/** Ouverture d'un bloc de contact : address, ou un élément dont la classe ou l'identifiant parle de contact. */
export const M_CONTACT = "\uE003";
/** Ouverture d'une section. */
export const M_BLOC = "\uE004";
/** Fermeture d'une entrée ou d'une liste : /li, /tr, /ul, /ol, /table, /article, /dl. */
export const M_FIN = "\uE005";
const MARQUES = /[\uE000-\uE005]/g;

/** La marque d'une balise, ou « » (une espace) pour toute autre. */
function marqueDe(balise: string): string {
  const m = /^<\s*(\/)?\s*([a-z][a-z0-9]*)\b([^>]*)>/i.exec(balise);
  if (!m) return " ";
  const [, fermeture, nomBalise, attributs] = m;
  const t = nomBalise.toLowerCase();
  if (fermeture) return ["li", "tr", "ul", "ol", "table", "article", "dl"].includes(t) ? ` ${M_FIN} ` : " ";
  if (t === "footer") return ` ${M_PIED} `;
  if (/^h[1-6]$/.test(t)) return ` ${M_TITRE} `;
  // Un bloc de contact : address, ou un ÉLÉMENT DE BLOC (div, section, aside, ul, p) dont la classe ou l'identifiant parle de
  // contact. Jamais un lien, un mot (a, span, strong) ni la page entière (body, main, html) : « <a class="contact-phone"> »
  // n'ouvre pas de bloc, « <body class="page-contact"> » ne met pas tout le site « dans le contact ».
  if (t === "address") return ` ${M_CONTACT} `;
  if (["div", "section", "aside", "ul", "p"].includes(t) && /\b(?:class|id)\s*=\s*["'][^"']*(?:contact|coordonn|kontakt|impressum)/i.test(attributs)) return ` ${M_CONTACT} `;
  if (["li", "tr", "dt", "article", "hr", "header", "nav", "aside"].includes(t)) return ` ${M_ENTREE} `;
  // Une liste faite de div : un div dont la classe dit une entrée (item, card, entry, member, result, teaser, col-…).
  if (t === "div" && /\bclass\s*=\s*["'][^"']*\b(?:[a-z0-9_-]*-)?(?:item|card|entry|member|result|teaser|col-[a-z0-9-]+)\b/i.test(attributs)) return ` ${M_ENTREE} `;
  if (t === "section") return ` ${M_BLOC} `;
  return " ";
}

/**
 * Le texte de la page, à plat : balises retirées (les cibles « mailto: » et « tel: » gardées ; les balises de structure
 * laissent une marque, voir M_ENTREE…), entités décodées, adresses protégées remises (Cloudflare, « [at] », « (point) »),
 * minuscules, sans accents, espaces simples.
 */
export function texteDeLaPage(html: string): string {
  return html
    .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/data-cfemail="([0-9a-f]+)"[^>]*>/gi, (_, hex: string) => `> ${decoderCfEmail(hex)} `)
    .replace(/<[^>]*>/g, (balise) => {
      const cible = /href\s*=\s*["']?(?:mailto|tel):([^"'\s>?]+)/i.exec(balise);
      if (!cible) return marqueDe(balise);
      try {
        return `${marqueDe(balise)}${decodeURIComponent(cible[1])} `;
      } catch {
        return `${marqueDe(balise)}${cible[1]} `;
      }
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n: string) => decoderEntite(m, n))
    .replace(/[äÄ]/g, "ae")
    .replace(/[öÖ]/g, "oe")
    .replace(/[üÜ]/g, "ue")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[   ]/g, " ")
    .replace(/\s*[[(]\s*(?:at|arobase)\s*[\])]\s*/g, "@")
    .replace(/\s*[[(]\s*(?:dot|point)\s*[\])]\s*/g, ".")
    .replace(/\s*@\s*/g, "@")
    .replace(/\s+/g, " ");
}

/** Le tréma à l'allemande (« Wälchli » → « waelchli ») : une seconde forme du nom, comme l'écrivent les domaines et des pages. */
function avecTrema(nom: string) {
  return nom.replace(/[äÄ]/g, "ae").replace(/[öÖ]/g, "oe").replace(/[üÜ]/g, "ue");
}

/** Les mots du nom, sous ses deux formes (sans accents ; tréma à l'allemande), sans forme juridique. */
function formesDuNom(nom: string): string[][] {
  const formes = [searchKey(nom), searchKey(avecTrema(nom))].map((k) => k.split(" ").filter(Boolean));
  return formes[0].join(" ") === formes[1].join(" ") ? [formes[0]] : formes;
}

const echapper = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Une forme juridique écrite après un nom (« SA », « S.A. », « Sàrl », « GmbH »…), dans le texte à plat. */
const FORME_JURIDIQUE = String.raw`(?:s\.? ?a\.? ?r\.? ?l\.?|sarl|s\.? ?a\.?|gmbh|ag|sagl|snc|ltd|et cie|cie)`;

/** Les mots de liaison d'un nom (« Schütz & Péclard », « Müller und Partner ») : « et », « & », « + », « und », « and », ou rien. */
const LIAISONS = new Set(["et", "und", "and"]);
/** Entre deux mots du nom : une séparation, avec ou sans mot de liaison (« & » et « + » sont déjà des séparations). */
const ENTRE_DEUX_MOTS = "(?:[^a-z0-9]+(?:et|und|and)(?![a-z0-9]))?[^a-z0-9]+";

/**
 * Où le nom de la fiche figure dans le texte : ses mots (sans forme juridique, sans mot de liaison) dans l'ordre, séparés par
 * autre chose que des lettres, avec ou sans « et », « & », « + », « und », « and » ; la fin compte la forme juridique écrite
 * juste après (« Atelier Dupont SA, »).
 */
export function mentionsDuNom(texte: string, nom: string, bureau = false): { debut: number; fin: number }[] {
  const trouvees: { debut: number; fin: number }[] = [];
  const ajouter = (re: RegExp) => {
    for (const m of texte.matchAll(re)) if (!trouvees.some((t) => t.debut === m.index)) trouvees.push({ debut: m.index, fin: m.index + m[0].length });
  };
  for (const forme of formesDuNom(nom)) {
    const mots = forme.filter((m) => !LIAISONS.has(m));
    if (mots.length === 0) continue;
    ajouter(new RegExp(`(?<![a-z0-9])${mots.map(echapper).join(ENTRE_DEUX_MOTS)}(?:[^a-z0-9]{1,3}${FORME_JURIDIQUE})*(?![a-z0-9])`, "g"));
    // Un bureau, son nom écrit d'un seul tenant (« atelier78 » pour « Atelier 78 ») : voir formeCompacte.
    const compacte = bureau ? formeCompacte(mots) : null;
    if (compacte) ajouter(new RegExp(`(?<![a-z0-9@.])${echapper(compacte)}(?:[^a-z0-9]{1,3}${FORME_JURIDIQUE})*(?![a-z0-9@]|\\.[a-z0-9])`, "g"));
  }
  return trouvees.sort((a, b) => a.debut - b.debut);
}

/** La forme compacte la plus courte acceptée (en dessous, la règle des mots reste seule). */
export const COMPACTE_MIN = 6;

/**
 * La forme compacte d'un nom de bureau (20261212100000) : ses mots collés, sans espaces, tirets, points ni apostrophes
 * (« Atelier 78 » → « atelier78 »), seulement s'il a au moins deux mots, au moins COMPACTE_MIN caractères, et un mot qui
 * n'est pas un mot commun du métier (« Bureau d'architecture » n'en a pas). Dans le texte, elle doit être un mot entier : ni
 * collée à une lettre ou un chiffre (« superatelier78 » n'est pas « atelier78 »), ni la partie d'une adresse e-mail ou d'un
 * nom de domaine. Jamais pour une fiche qui n'est pas un bureau.
 */
export function formeCompacte(mots: readonly string[]): string | null {
  if (mots.length < 2) return null;
  const c = mots.join("");
  if (c.length < COMPACTE_MIN || mots.every((m) => NON_DISTINCTIFS.has(m))) return null;
  return c;
}

/** Où le nom de la fiche commence dans le texte. */
export function positionsDuNom(texte: string, nom: string, bureau = false): number[] {
  return mentionsDuNom(texte, nom, bureau).map((m) => m.debut);
}

/**
 * Le nom de la fiche est-il sur la page ? Dans l'ordre, ou tous ses mots significatifs (deux au moins) présents ; pour un
 * bureau, aussi sa forme compacte (formeCompacte).
 */
export function nomSurLaPage(texte: string, nom: string, bureau = false): boolean {
  if (positionsDuNom(texte, nom, bureau).length > 0) return true;
  return [nom, avecTrema(nom)].some((n) => {
    const mots = motsSignificatifs(n).filter((m) => !LIAISONS.has(m));
    return mots.length >= 2 && mots.every((m) => new RegExp(`(?<![a-z0-9])${echapper(m)}(?![a-z0-9])`).test(texte));
  });
}

/** Où l'e-mail figure, avec ses limites : ni lettre, chiffre, point, tiret ou « _ » collés devant, ni domaine prolongé derrière. */
export function positionsDeLEmail(texte: string, email: string): number[] {
  const re = new RegExp(`(?<![a-z0-9._%+-])${echapper(email.toLowerCase())}(?![a-z0-9_-]|\\.[a-z0-9])`, "g");
  return [...texte.matchAll(re)].map((m) => m.index);
}

/** Les suites qui ressemblent à un numéro (chiffres, espaces, points, tirets, barres, parenthèses). */
const SUITE = /(?:\+|00)?\d[\d\s.\-/()]*\d/g;

/** Où le numéro (ramené à sa forme nationale) figure, sous une écriture ou une autre. */
export function positionsDuTelephone(texte: string, numero: string): number[] {
  const cherche = telephoneSuisse(numero);
  if (!cherche) return [];
  const trouvees: number[] = [];
  for (const m of texte.matchAll(SUITE)) {
    // Une suite peut coller deux numéros (« 021 312 45 67 / 026 000 12 34 ») : chaque enchaînement de groupes voisins est
    // essayé, avec le « + » ou le « (0) » qui le précède.
    const groupes = [...m[0].matchAll(/(\+|00)?\s*(\(\s*0\s*\)\s*)?\d+/g)];
    for (let i = 0; i < groupes.length; i++) {
      let essai = "";
      for (let j = i; j < groupes.length && j < i + 6; j++) {
        essai += ` ${groupes[j][0]}`;
        if (telephoneSuisse(essai.trim()) === cherche) {
          trouvees.push(m.index + groupes[i].index);
          break;
        }
      }
    }
  }
  return trouvees;
}


/** Mots qui ne prouvent rien dans un nom de domaine (métiers, mots de l'immobilier, du pays, de la toile). */
const NON_DISTINCTIFS = new Set([
  ...MOTS_COMMUNS,
  "architects", "architect", "archi", "arch", "archis", "design", "designs", "swiss", "suisse", "schweiz", "svizzera", "helvetia",
  "home", "homes", "habitat", "habitation", "immobilier", "immobiliere", "immo", "immobilien", "projets", "projet", "project",
  "projects", "plan", "plans", "planification", "planung", "bau", "bauen", "bois", "holz", "pierre", "pierres", "naturelles",
  "energie", "energy", "engineering", "conseil", "conseils", "consulting", "services", "service", "management", "gestion",
  "groupe", "paysage", "paysagiste", "amenagement", "interieur", "interieurs", "espace", "espaces", "urbanisme", "renovation",
  "maison", "maisons", "batiment", "batiments", "info", "contact", "web", "online", "site", "mail", "www", "net", "art", "arts",
  "ville", "commune", "communes", "gemeinde", "stadt", "etat", "canton", "cantonal", "office", "administration", "admin",
  "solutions", "technique", "techniques", "atelier", "realisations", "construire", "build", "building", "studio",
]);

/** Prénoms fréquents (relevés dans les noms réels du carnet, et les plus courants de Suisse romande) : jamais distinctifs. */
export const PRENOMS = new Set([
  "jean", "pierre", "marc", "daniel", "laurent", "michel", "francois", "julien", "pascal", "fabrice", "peter", "michael", "christian",
  "philippe", "nicolas", "olivier", "patrick", "alain", "andre", "eric", "david", "thomas", "stephane", "christophe", "frederic",
  "yves", "luc", "paul", "jacques", "claude", "bernard", "denis", "gerard", "sylvain", "vincent", "sebastien", "alexandre", "antoine",
  "martin", "simon", "lucas", "hans", "urs", "beat", "markus", "stefan", "andreas", "marie", "anne", "sophie", "catherine",
  "isabelle", "nathalie", "sandrine", "valerie", "christine", "claire", "julie", "laura", "sarah", "emilie", "camille", "mathilde",
  "jeanne", "pauline", "chantal", "monique", "francoise", "brigitte", "maria", "anna", "eva", "sandra", "monika",
  // Plus les prénoms courants de Suisse et des communautés les plus nombreuses (prenoms.ts, cinquième relecture).
  ...PRENOMS_COURANTS,
]);

/** Une localité suisse connue (forme à plat) : reconnue par la table des localités, ou par cette courte liste de secours. */
const LOCALITES_DE_SECOURS = [
  "lausanne", "geneve", "fribourg", "neuchatel", "sion", "montreux", "nyon", "vevey", "morges", "renens", "yverdon", "bulle",
  "martigny", "monthey", "sierre", "delemont", "porrentruy", "bienne", "biel", "berne", "bern", "zurich", "basel", "bale",
  "payerne", "estavayer", "romont", "gland", "rolle", "pully", "lutry", "prilly", "ecublens", "carouge", "lancy", "meyrin",
  "vernier", "onex", "thonex", "chaux", "fonds", "locle", "boudry", "marly", "villars", "givisiez", "granges", "aigle", "bex",
];

/** Les formes d'une localité utiles pour un nom de domaine : le nom entier collé (« chauxdefonds »), et ses mots de quatre lettres. */
export function formesDeLocalite(localite: string): string[] {
  const mots = searchKey(localite)
    .split(" ")
    .filter((m) => m && !/^\d+$/.test(m) && !/^(vd|fr|ge|ne|vs|ju|be)$/.test(m));
  return [mots.join(""), ...mots.filter((m) => m.length >= 4)].filter(Boolean);
}

/** Les sites qui ne sont jamais « le site du bureau » : annuaires, réseaux, journaux, immobilier, plateformes. */
const JAMAIS_LE_SITE = [
  "sia.ch", "reg.ch", "swiss-architects.com", "espazium.ch", "archdaily.com", "archello.com", "designboom.com", "dezeen.com",
  "divisare.com", "detail.de", "linkedin.com", "facebook.com", "instagram.com", "twitter.com", "x.com", "youtube.com",
  "pinterest.com", "pinterest.ch", "tiktok.com", "xing.com", "moneyhouse.ch", "zefix.ch", "houzz.ch", "houzz.com", "houzz.fr",
  "google.com", "google.ch", "yelp.ch", "yelp.com", "firmenwissen.ch", "easymonitoring.ch", "help.ch", "monetas.ch",
  "homegate.ch", "immobilier.ch", "immoscout24.ch", "comparis.ch", "anibis.ch", "tutti.ch", "ricardo.ch", "swissinfo.ch",
  "rts.ch", "24heures.ch", "tdg.ch", "laliberte.ch", "lematin.ch", "letemps.ch", "arcinfo.ch", "lenouvelliste.ch", "lacote.ch",
  "20min.ch", "blick.ch", "nzz.ch", "watson.ch", "srf.ch", "rtn.ch", "lfm.ch", "wikipedia.org", "simap.ch", "batimag.ch",
  "batiweb.com", "construction.ch", "baublatt.ch", "renovero.ch", "swisscom.ch", "archilovers.com",
];

/**
 * Hébergeurs de sous-domaines (« dupont.wixsite.com », « dupont.blogspot.com ») : un sous-domaine chez eux n'est jamais « le
 * site du bureau » (n'importe qui peut le prendre).
 */
const HEBERGEURS = [
  "wixsite.com", "wix.com", "blogspot.com", "blogspot.ch", "wordpress.com", "jimdo.com", "jimdofree.com", "jimdosite.com",
  "webnode.ch", "webnode.fr", "webnode.com", "weebly.com", "squarespace.com", "github.io", "netlify.app", "vercel.app",
  "business.site", "site123.me", "strikingly.com", "carrd.co", "godaddysites.com", "myportfolio.com", "format.com",
  "cargo.site", "tumblr.com", "over-blog.com", "e-monsite.com", "archilovers.com", "behance.net", "issuu.com", "canva.site",
];

/** Les sites de la Confédération et des cantons (« vd.ch », « fr.ch », « geoportail.vd.ch », « …admin.ch »). */
const CANTONS = ["ag", "ai", "ar", "be", "bl", "bs", "fr", "ge", "gl", "gr", "ju", "lu", "ne", "nw", "ow", "sg", "sh", "so", "sz", "tg", "ti", "ur", "vd", "vs", "zg", "zh"];

/** Les suffixes qui ne disent pas un pays étranger. */
const SUFFIXES_NEUTRES = ["ch", "li", "swiss", "com", "net", "org", "info", "biz", "io", "archi", "design", "studio", "art", "eu"];

/**
 * Mots d'un autre métier ou de l'immobilier : un domaine qui en porte un n'est pas le site d'un bureau d'architecte (une
 * promotion qui cite l'architecte, un menuisier homonyme), sauf si ce mot fait partie du nom de la fiche.
 */
const AUTRES_METIERS = new Set([
  "immobilier", "immobiliere", "immobilien", "immo", "promotion", "promotions", "promoteur", "promo", "residence", "residences",
  "residenz", "lotissement", "quartier", "appartements", "appartement", "logements", "logement", "villas", "location", "gerance",
  "regie", "fiduciaire", "notaire", "notariat", "avocat", "avocats", "menuiserie", "menuisier", "ebenisterie", "charpente",
  "charpentier", "construction", "constructions", "entreprise", "entreprises", "bau", "bauunternehmung", "holzbau", "ingenierie",
  "ingenieur", "ingenieurs", "engineering", "geometre", "geometres", "energie", "energy", "solaire", "solar", "chauffage",
  "sanitaire", "electricite", "electricien", "peinture", "platrerie", "gypserie", "maconnerie", "toiture", "ferblanterie",
  "couverture", "carrelage", "cuisine", "cuisines", "decoration", "deco", "jardin", "jardins", "jardinier", "paysagiste", "paysage",
  "terrassement", "transport", "transports", "garage", "hotel", "restaurant", "metal", "metallerie", "serrurerie", "beton",
  "facades", "fenetres", "stores", "vitrerie", "nettoyage", "demenagement", "expertise", "expertises", "renovation", "renovations",
  "chantier", "materiaux", "bois", "piscine", "piscines",
]);

/** Une forme de société écrite dans un nom (« SA », « AG », « Sàrl », « GmbH », « Sagl », « SNC »). */
export const FORME_DE_SOCIETE = /(?<![\p{L}])(?:SA|AG|S\.A\.|S[àa]rl|S\.?[àa]\.?\s?r\.?l\.?|GmbH|Sagl|SNC)(?![\p{L}])/u;

/**
 * Le nom d'une société dont le seul mot propre (hors métier) est un nom de famille qui est aussi un prénom, avec un mot du
 * métier ET une forme de société (« Kaspar architectes EPFZ SA », « Holzbau Rüedi AG ») : ce mot ; sinon null. Pas avec une
 * initiale (« F. Kaspar SA » reste le nom d'une personne).
 */
export function societeAuPrenom(nom: string): string | null {
  if (!FORME_DE_SOCIETE.test(nom) || /(?:^|\s)\p{L}{1,2}\.(?:\s|-|$)/u.test(nom)) return null;
  const mots = searchKey(nom).split(" ").filter((m) => m && m.length > 2);
  const propres = mots.filter((m) => !motDeMetier(m));
  return propres.length === 1 && PRENOMS.has(propres[0]) && mots.some((m) => motDeMetier(m)) ? propres[0] : null;
}

/** Un mot de métier ou un mot commun d'un nom de bureau (« architecte », « atelier », « bureau », « design »…) ; un prénom n'en est jamais un (« Pierre »). */
export function motDeMetier(m: string): boolean {
  return (NON_DISTINCTIFS.has(m) || AUTRES_METIERS.has(m)) && !PRENOMS.has(m);
}


/** L'hôte d'une adresse, sans « www. » ; null si illisible. */
function hote(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  } catch {
    return null;
  }
}

const sous = (h: string, domaine: string) => h === domaine || h.endsWith(`.${domaine}`);

/** Une adresse à l'étranger (un pays nommé, ou « F-74000 »…). */
function adresseEtrangere(adresse: string | null | undefined): boolean {
  if (!adresse) return false;
  return /\b(?:france|deutschland|allemagne|italie|italia|belgique|belgie|autriche|osterreich|espagne|luxembourg)\b/.test(searchKey(adresse)) || /\b[FDI]-\d{4,5}\b/.test(adresse);
}

export type OptionsSite = {
  /** La fiche est un bureau (une personne ou une fiche sans nature n'a de site que celui déjà vérifié). */
  bureau: boolean;
  /** Les localités suisses, à plat (npa_localites). */
  localites?: ReadonlySet<string>;
  /** La localité de la fiche (tirée de son adresse). */
  localiteDeLaFiche?: string | null;
  /** L'adresse de la fiche (pour un bureau à l'étranger). */
  adresse?: string | null;
};

/**
 * La page est-elle sur le site du bureau ? Règle (troisième relecture, 4.12.2026) :
 *   1. jamais un annuaire, un réseau, un journal, un site immobilier (JAMAIS_LE_SITE), un sous-domaine d'hébergeur
 *      (HEBERGEURS), un site de la Confédération ou d'un canton, une commune (un morceau « ville », « commune »…, ou un domaine
 *      principal qui est une localité), ni un domaine national étranger quand la fiche est en Suisse ;
 *   2. un site déjà VÉRIFIÉ pour la fiche (siteVerifie : vérifié dans la même recherche ; aucune colonne ne garde encore
 *      d'où vient le site d'une fiche) : oui, pour toute fiche ;
 *   3. une fiche qui n'est pas un bureau : rien d'autre ;
 *   4. un bureau : seul le DOMAINE ENREGISTRÉ compte (le nom juste avant le suffixe, coupé aux tirets) ; aucun de ses morceaux
 *      n'est un mot d'un autre métier ou de l'immobilier (AUTRES_METIERS) absent du nom ; et un morceau est égal à un mot
 *      vraiment distinctif du nom (4 lettres au moins, ni mot commun, ni prénom, ni localité), ou à des mots voisins du nom
 *      collés dont un distinctif, ou le domaine entier est le sigle du nom (ses initiales, 2 lettres au moins, ou un mot de 2
 *      ou 3 lettres du nom, comme « lrs ») ; tréma à l'allemande compris (« brauenwaelchli »). Jamais par inclusion.
 * Dans le doute : non. Reconnu, ce n'est encore qu'une condition de la confiance « haute » (voir coordonneeVerifiee : la
 * localité ou le numéro postal de la fiche doit être sur la page).
 */
/** Un nom de domaine qui est une localité (forme à plat), d'après la table, la liste de secours ou la localité de la fiche. */
function localiteDe(o: OptionsSite) {
  return (m: string) =>
    (o.localites?.has(m) ?? false) || LOCALITES_DE_SECOURS.includes(m) || (o.localiteDeLaFiche ? formesDeLocalite(o.localiteDeLaFiche).includes(m) : false);
}

/**
 * La règle 1 de estLeSiteDuBureau : une adresse qui n'est JAMAIS le site d'un bureau (annuaire, réseau, journal, immobilier,
 * sous-domaine d'hébergeur, Confédération ou canton, commune, localité, domaine national étranger pour une fiche en Suisse).
 * Une adresse illisible : vrai.
 */
export function jamaisLeSite(url: string | null | undefined, o: OptionsSite): boolean {
  const h = hote(url);
  if (!h) return true;
  const etiquettes = h.split(".");
  const suffixe = etiquettes[etiquettes.length - 1] ?? "";
  const principal = etiquettes.length >= 2 ? etiquettes[etiquettes.length - 2] : "";
  const estLocalite = localiteDe(o);
  if (JAMAIS_LE_SITE.some((d) => sous(h, d)) || HEBERGEURS.some((d) => sous(h, d))) return true;
  if (sous(h, "admin.ch") || CANTONS.some((c) => sous(h, `${c}.ch`))) return true;
  if (etiquettes.slice(0, -1).flatMap((e) => e.split("-")).some((m) => ["ville", "commune", "gemeinde", "stadt", "etat", "canton"].includes(m))) return true;
  if (principal && (estLocalite(principal) || estLocalite(principal.replace(/-/g, "")))) return true;
  if (!SUFFIXES_NEUTRES.includes(suffixe) && !adresseEtrangere(o.adresse)) return true;
  return false;
}

export function estLeSiteDuBureau(url: string | null | undefined, nom: string, siteVerifie: string | null | undefined, o: OptionsSite): boolean {
  const h = hote(url);
  if (!h) return false;
  const etiquettes = h.split(".");
  const principal = etiquettes.length >= 2 ? etiquettes[etiquettes.length - 2] : "";
  const morceaux = principal.split("-").filter(Boolean);
  const estLocalite = localiteDe(o);
  // 1. Jamais.
  if (jamaisLeSite(url, o)) return false;
  // 2. Un site vérifié.
  const verifie = hote(siteVerifie);
  if (verifie && sous(h, verifie)) return true;
  // 3. Pas un bureau : seulement le site vérifié.
  if (!o.bureau) return false;
  // 4. Le domaine enregistré, sans mot d'un autre métier, avec un mot distinctif du nom.
  const formes = formesDuNom(nom);
  const tousLesMots = new Set(formes.flat());
  if (morceaux.some((m) => AUTRES_METIERS.has(m) && !tousLesMots.has(m))) return false;
  // Un prénom n'est jamais un mot distinctif (un domaine fait d'un prénom n'est pas le site du bureau), sauf dans le nom d'une
  // société dont c'est le seul mot propre, avec un mot du métier et une forme de société (« Kaspar architectes EPFZ SA »).
  // Ce mot n'est accepté qu'avec un mot du métier du nom dans le même domaine (« kaspar-architectes.ch », jamais « kaspar.ch »).
  const prenomDeSociete = societeAuPrenom(nom);
  if (prenomDeSociete) {
    const colle = morceaux.join("");
    const metiers = [...tousLesMots].filter((m) => m.length > 2 && motDeMetier(m));
    if (colle.includes(prenomDeSociete) && metiers.some((m) => colle.includes(m))) return true;
  }
  const distinctif = (m: string) => m.length >= 4 && !NON_DISTINCTIFS.has(m) && !PRENOMS.has(m) && !estLocalite(m);
  for (const mots of formes) {
    if (morceaux.some((m) => distinctif(m) && mots.includes(m))) return true;
    for (let i = 0; i < mots.length; i++) {
      for (let j = i + 1; j < mots.length && j < i + 4; j++) {
        const suite = mots.slice(i, j + 1);
        if (suite.some(distinctif) && morceaux.includes(suite.join(""))) return true;
      }
    }
    // Le domaine coupé de tirets, recollé (« oc-sa » pour « OCSA ») : un mot distinctif du nom, ou le nom entier en forme
    // compacte À CONDITION qu'un de ses mots soit distinctif (20261212100000 ; relecture : « atelier3.ch », « studio12.ch »,
    // « bureauab.ch » seraient sinon le site d'un commerce homonyme). Une égalité, jamais une inclusion.
    const recolle = morceaux.join("");
    if (morceaux.length > 1 && distinctif(recolle) && mots.includes(recolle)) return true;
    const sansLiaisons = mots.filter((m) => !LIAISONS.has(m));
    const compacte = formeCompacte(sansLiaisons);
    if (compacte && recolle === compacte && sansLiaisons.some(distinctif)) return true;
    // Le sigle : le domaine entier (sans tiret) est un mot de 2 ou 3 lettres du nom, ou les initiales de ses mots.
    const sigles = new Set([...mots.filter((m) => m.length >= 2 && m.length <= 3 && !NON_DISTINCTIFS.has(m)), mots.length >= 2 ? mots.map((m) => m[0]).join("") : ""]);
    if (morceaux.length === 1 && sigles.has(principal)) return true;
  }
  return false;
}

/**
 * La page est sur le site d'une autre entreprise : son domaine enregistré porte un mot d'un autre métier ou de l'immobilier
 * absent du nom de la fiche (« residence-horizon.ch », « dupont-menuiserie.ch »). Un numéro écrit près du nom de l'architecte
 * y est le plus souvent celui de cette entreprise (le promoteur, l'artisan) : une telle page n'est jamais une source.
 */
export function domaineDUnAutreMetier(url: string | null | undefined, nom: string): boolean {
  const h = hote(url);
  if (!h) return false;
  const etiquettes = h.split(".");
  const principal = etiquettes.length >= 2 ? etiquettes[etiquettes.length - 2] : "";
  const mots = new Set(formesDuNom(nom).flat());
  return principal.split("-").some((m) => AUTRES_METIERS.has(m) && !mots.has(m));
}

/** Les adresses e-mail d'un texte (pour savoir si une autre se trouve entre le nom et celle qu'on vérifie). */
const EMAIL = /(?<![a-z0-9._%+-])[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/g;

/** Une forme juridique suivie d'une ponctuation (« Bureau Beta SA, ») : la fin d'un AUTRE nom de bureau dans une liste. */
const AUTRE_NOM = new RegExp(`(?<![a-z0-9])${FORME_JURIDIQUE}(?![a-z0-9])\\s*[,;|(]`);

/**
 * Juste après la coordonnée, un tiret puis un autre nom de bureau (« 021 444 44 44 — Bureau Delta SA ») : dans cette liste, la
 * coordonnée est l'étiquette du nom qui la SUIT, pas de celui qui la précède.
 */
const ETIQUETTE_DU_SUIVANT = new RegExp(`^\\s*[—–:-]\\s*[^@,;|0-9\\uE000-\\uE005]{2,60}?(?<![a-z0-9])${FORME_JURIDIQUE}(?![a-z0-9])`);

/** Une étiquette de coordonnée au début d'une entrée (« Tél. : », « Fax », « E-mail », « Courriel »…). */
const ETIQUETTE_DE_COORDONNEE = /^[\s\uE000-\uE005]*(?:t[eé]l[eé]?(?:phone)?|tel|phone|mobile|natel|portable|fax|t[eé]l[eé]copie|e-?mail|mail|courriel|contact)\b/;

/**
 * Le numéro à cette position est-il un fax ? L'étiquette juste avant lui (au plus 30 caractères, sans traverser un autre
 * numéro ni une marque de structure) dit « fax », « téléfax » ou « télécopie », sans dire aussi « tél. » (« Tél./Fax » : le
 * même numéro pour les deux, gardé comme téléphone).
 */
function estUnFax(texte: string, p: number): boolean {
  let debut = Math.max(0, p - 30);
  for (let i = p - 1; i >= debut; i--) {
    if (/\d/.test(texte[i]) || (texte[i] >= "\uE000" && texte[i] <= "\uE005")) {
      debut = i + 1;
      break;
    }
  }
  const etiquette = texte.slice(debut, p);
  if (!/fax|telecopie/.test(etiquette)) return false;
  return !/(?<![a-z])tel(?:ephone)?(?![a-z])/.test(etiquette.replace(/telefax|telecopie/g, ""));
}

/** Entre la fin du nom et la coordonnée : un autre nom de bureau, ou une autre coordonnée de la même sorte (un fax ne compte pas) ? */
function quelqueChoseEntre(texte: string, fin: number, p: number, sorte: "email" | "telephone", valeur: string): boolean {
  const entre = texte.slice(fin, p);
  if (AUTRE_NOM.test(entre)) return true;
  if (sorte === "email") return [...entre.matchAll(EMAIL)].some((m) => m[0].replace(/\.$/, "") !== valeur.toLowerCase());
  const cherche = telephoneSuisse(valeur);
  for (const m of entre.matchAll(SUITE)) {
    const n = telephoneSuisse(m[0]);
    if (n && n !== cherche && !estUnFax(texte, fin + m.index)) return true;
  }
  return false;
}

/** La dernière marque de structure avant la position, et où elle est (−1 : aucune). */
function derniereMarque(texte: string, position: number): { marque: string | null; ou: number } {
  for (let i = position - 1; i >= 0; i--) if (texte[i] >= "\uE000" && texte[i] <= "\uE005") return { marque: texte[i], ou: i };
  return { marque: null, ou: -1 };
}
function marqueAvant(texte: string, position: number): string | null {
  return derniereMarque(texte, position).marque;
}

/** Le bloc qui contient la position : de la dernière marque avant elle à la première marque après elle. */
function blocDe(texte: string, p: number): string {
  const debut = derniereMarque(texte, p).ou + 1;
  let fin = texte.length;
  for (let i = p; i < texte.length; i++) {
    if (texte[i] >= "\uE000" && texte[i] <= "\uE005") {
      fin = i;
      break;
    }
  }
  return texte.slice(debut, fin);
}

/**
 * La règle de coupure : entre la fin du nom et la coordonnée, AUCUNE marque de structure (nouvelle entrée de liste, nouvelle
 * ligne de tableau, fin de liste, nouveau titre, pied de page, section, bloc de contact), sauf :
 *   - le nom est dans un TITRE (la dernière marque avant lui) et aucun autre titre ni pied de page ne vient entre les deux :
 *     les sections et les blocs de contact passent (« <li><h3>Nom</h3><div class="contact">… ») ; une entrée de liste ne
 *     passe que si celle de la coordonnée commence par une étiquette (« <h1>Nom</h1><ul><li>Rue…<li>Tél… ») ;
 *   - une seule ligne ou entrée plus loin, qui COMMENCE par une étiquette de coordonnée (« Tél. : », « E-mail »…) : la ligne
 *     « Tél. » sous la ligne du nom dans un tableau à deux colonnes, l'entrée « Tél. » d'une liste de définitions.
 */
function coupe(texte: string, debut: number, fin: number, p: number): boolean {
  const entre = texte.slice(fin, p);
  const marques: string[] = entre.match(MARQUES) ?? [];
  if (marques.length === 0) return false;
  if (marqueAvant(texte, debut) === M_TITRE && !marques.some((m) => m === M_TITRE || m === M_PIED)) {
    // Sous un titre qui porte le nom, des sections et des blocs de contact peuvent s'intercaler librement. Une entrée de
    // liste ne passe que si celle qui contient la coordonnée COMMENCE par une étiquette (« Tél. », « E-mail »…) : sinon le
    // titre d'une page de résultats donnerait le numéro du premier bureau listé, et le titre du site d'un bureau le mobile
    // d'un collaborateur de la liste de l'équipe (relecture du 4.12.2026).
    if (!marques.includes(M_ENTREE)) return false;
    const o = fin + entre.lastIndexOf(M_ENTREE);
    if (ETIQUETTE_DE_COORDONNEE.test(texte.slice(o + 1, p))) return false;
  }
  const entrees = marques.filter((m) => m === M_ENTREE).length;
  if (entrees === 1 && marques.every((m) => m === M_ENTREE || m === M_FIN)) {
    const ouverture = fin + entre.lastIndexOf(M_ENTREE);
    if (ETIQUETTE_DE_COORDONNEE.test(texte.slice(ouverture + 1, p))) return false;
  }
  return true;
}

/**
 * Le bloc de la coordonnée est-il celui d'une seule succursale, celle de la fiche ? La localité de la fiche y figure (numéro
 * postal suivi de la localité, ou la localité seule de cinq lettres au moins), le bloc ne porte qu'un numéro postal suivi d'un
 * nom de lieu et, pour un téléphone, c'est le premier numéro du bloc.
 */
function blocDUneSuccursale(texte: string, p: number, adresse: string | null | undefined, sorte: "email" | "telephone"): boolean {
  const bloc = blocDe(texte, p);
  if (!localiteDansLeTexte(bloc, adresse)) return false;
  const lieux = new Set([...bloc.matchAll(/(?<![0-9])(?:ch-)?([1-9]\d{3})[^a-z0-9]{1,3}[a-z]{3,}/g)].map((l) => l[1]));
  if (lieux.size !== 1) return false;
  if (sorte === "email") return true;
  // Le téléphone : le PREMIER numéro du bloc, le numéro principal de la succursale (« T 026… F 026… » : le fax écrit « F » n'est
  // pas reconnu comme fax ; un numéro direct listé après le principal ne passe pas par ici).
  const premier = [...bloc.matchAll(SUITE)].map((m) => telephoneSuisse(m[0])).find(Boolean);
  return premier !== undefined && premier === telephoneSuisse(texte.slice(p, p + 30).match(/^(?:\+|00)?[\d\s.\-/()]*\d/)?.[0] ?? "");
}

/** La coordonnée est-elle dans le pied de page ou un bloc de contact (la dernière marque avant elle) ? */
function dansLeContact(texte: string, p: number): boolean {
  const m = marqueAvant(texte, p);
  return m === M_PIED || m === M_CONTACT;
}

/** Les numéros suisses distincts d'un texte (sans les fax). */
function numerosDistincts(texte: string): Set<string> {
  const n = new Set<string>();
  for (const m of texte.matchAll(SUITE)) {
    const t = telephoneSuisse(m[0]);
    if (t && !estUnFax(texte, m.index)) n.add(t);
  }
  return n;
}

/**
 * Les lieux distincts qui portent un téléphone : pour chaque numéro (sans les fax), le numéro postal suivi d'un nom de
 * localité écrit dans le même bloc. Une page à plusieurs succursales en a plusieurs ; la page d'un bureau qui cite les
 * localités de ses projets, non (ces localités n'ont pas de numéro à côté).
 */
function lieuxDistincts(texte: string): number {
  const lieux = new Set<string>();
  for (const m of texte.matchAll(SUITE)) {
    if (!telephoneSuisse(m[0]) || estUnFax(texte, m.index)) continue;
    for (const l of blocDe(texte, m.index).matchAll(/(?<![0-9])(?:ch-)?([1-9]\d{3})[^a-z0-9]{1,3}[a-z]{3,}/g)) lieux.add(l[1]);
  }
  return lieux.size;
}

/** Mots qui disent qu'un nom est cité dans l'entrée d'un AUTRE (« successeur de … », « en collaboration avec … »). */
const CITATION = /(?:successeur|succede|repris(?:e)?|anciennement|ex-|collaboration avec|partenaire de|associe a|avec le bureau|par le bureau|fusion avec|nachfolger|ehemals)[^a-z0-9]{0,3}(?:de|d'|du|par|avec|a|au)?[^a-z0-9]{0,3}$/;

/**
 * Cette mention du nom est-elle une simple citation dans l'entrée d'un voisin ? Elle suit un mot de citation (« successeur
 * de »), ou l'entrée qui la contient a un titre qui n'est pas ce nom (« <li><h3>Voisin SA</h3><p>… Atelier Dupont …</p> »).
 */
function estUneCitation(texte: string, debut: number, nom: string, bureau = false): boolean {
  if (CITATION.test(texte.slice(Math.max(0, debut - 40), debut))) return true;
  const { marque, ou } = derniereMarque(texte, debut);
  if (marque === M_TITRE) return false;
  // Remonte jusqu'à l'ouverture de l'entrée ; un titre rencontré en chemin, s'il ne porte pas ce nom : une citation.
  for (let i = ou; i >= 0 && debut - i < 600; i--) {
    const c = texte[i];
    if (c === M_ENTREE) return false;
    if (c === M_TITRE) {
      let finTitre = texte.length;
      for (let j = i + 1; j < texte.length; j++) {
        if (texte[j] >= "\uE000" && texte[j] <= "\uE005") {
          finTitre = j;
          break;
        }
      }
      return mentionsDuNom(texte.slice(i + 1, finTitre), nom, bureau).length === 0;
    }
  }
  return false;
}

/** Les noms de canton (et de ville-canton) : seuls, ils ne disent pas la localité (« Fribourg » est aussi le canton). */
const NOMS_DE_CANTON = new Set([
  "fribourg", "freiburg", "neuchatel", "geneve", "genf", "vaud", "valais", "wallis", "jura", "berne", "bern", "zurich", "zuerich",
  "bale", "basel", "lucerne", "luzern", "tessin", "ticino", "argovie", "aargau", "soleure", "solothurn", "thurgovie", "grisons",
  "schwyz", "glaris", "glarus", "zoug", "zug", "uri", "obwald", "nidwald", "appenzell", "schaffhouse", "schaffhausen",
]);

/**
 * La localité de la fiche est-elle dans ce texte ? Le numéro postal SUIVI du nom de la localité (ou d'un de ses mots) ; à
 * défaut, le nom de la localité seul, s'il fait au moins cinq lettres et n'est pas un nom de canton. Jamais le numéro postal
 * seul (« © 2024 », « 1752.- ») ni une localité courte (« Rue », « Bex ») seule.
 */
export function localiteDansLeTexte(texte: string, adresse: string | null | undefined): boolean {
  if (!adresse) return false;
  const localite = localityOf(adresse);
  if (!localite) return false;
  const npa = /\b(?:CH-)?([1-9]\d{3})\b/.exec(adresse)?.[1];
  // Les deux formes (« zurich », « zuerich ») : le texte de la page écrit le tréma à l'allemande.
  for (const k of [searchKey(localite), searchKey(avecTrema(localite))]) {
    const mots = k.split(" ").filter((m) => m && !/^\d+$/.test(m));
    if (mots.length === 0) continue;
    const entiere = mots.map(echapper).join("[^a-z0-9]+");
    const unMot = mots.filter((m) => m.length >= 3).map(echapper).join("|") || entiere;
    if (npa && new RegExp(`(?<![0-9])(?:ch-)?${npa}[^a-z0-9]{1,3}(?:${entiere}|${unMot})(?![a-z0-9])`).test(texte)) return true;
    const seule = mots.join("");
    if (seule.length >= 5 && !NOMS_DE_CANTON.has(seule) && new RegExp(`(?<![a-z0-9])${entiere}(?![a-z0-9])`).test(texte)) return true;
  }
  return false;
}

/** La localité de la fiche figure-t-elle sur la page (voir localiteDansLeTexte) ? */
export function localiteSurLaPage(texte: string, adresse: string | null | undefined): boolean {
  return localiteDansLeTexte(texte, adresse);
}

/** Pourquoi une coordonnée n'est pas gardée d'après la page (les codes de src/architects/motifs.ts, sans la sorte). */
export type RefusPage = "nom_absent" | "absente" | "fax" | "trop_loin" | "coupure" | "autre_entre" | "etiquette_suivant" | "citation" | "lieu_absent" | "plusieurs_numeros";

/**
 * La coordonnée est-elle vérifiée sur la page, et avec quelle confiance ? Sinon, pourquoi.
 *   - Le nom de la fiche doit être sur la page ; la coordonnée aussi (un numéro précédé de « Fax » n'est jamais gardé).
 *   - « haute » : la page est le site du bureau ET la localité de la fiche y figure (numéro postal suivi de la localité) ;
 *     quand la page porte plus d'un numéro, ou plusieurs lieux (succursales), le téléphone doit être dans le pied de page ou un
 *     bloc de contact (avec la localité de la fiche dans ce bloc s'il y a plusieurs lieux), ou passer la proximité.
 *   - « moyenne » : sinon, la règle de proximité — la coordonnée vient APRÈS une mention du nom (pas une simple citation dans
 *     l'entrée d'un voisin), à FENETRE caractères au plus, sans coupure de structure (voir coupe), sans autre nom de bureau ni
 *     autre coordonnée de la même sorte entre les deux, sans être l'étiquette du nom suivant ; et quand le nom figure plusieurs
 *     fois ou que la page porte plusieurs lieux, avec la localité de la fiche entre le nom et la coordonnée ou dans son bloc.
 */
export function examinerLaPage({
  html,
  nom,
  sorte,
  valeur,
  siteDuBureau,
  adresse,
  adresseDuDomaineDuBureau = false,
  bureau = false,
}: {
  html: string;
  nom: string;
  sorte: "email" | "telephone";
  valeur: string;
  siteDuBureau: boolean;
  adresse?: string | null;
  /**
   * Un e-mail dont le domaine est celui du bureau (d'après la règle du site du bureau : « info@dupont-archi.ch » pour
   * « Dupont Architectes SA ») : il désigne ce bureau par lui-même ; un nom répété sur la page n'exige alors pas la localité à
   * côté (la proximité et la coupure restent exigées).
   */
  adresseDuDomaineDuBureau?: boolean;
  /** La fiche est un bureau : son nom compte aussi sous sa forme compacte (formeCompacte). */
  bureau?: boolean;
}): { confiance: "haute" | "moyenne" } | { refus: RefusPage } {
  const texte = texteDeLaPage(html);
  if (!nomSurLaPage(texte, nom, bureau)) return { refus: "nom_absent" };
  const trouvees = sorte === "email" ? positionsDeLEmail(texte, valeur) : positionsDuTelephone(texte, valeur);
  if (trouvees.length === 0) return { refus: "absente" };
  const ici = sorte === "telephone" ? trouvees.filter((p) => !estUnFax(texte, p)) : trouvees;
  if (ici.length === 0) return { refus: "fax" };
  const longueur = (p: number) => {
    if (sorte === "email") return valeur.length;
    const suite = /^(?:\+|00)?[\d\s.\-/()]*\d/.exec(texte.slice(p));
    return suite ? suite[0].length : 0;
  };
  const noms = mentionsDuNom(texte, nom, bureau).filter((m) => !estUneCitation(texte, m.debut, nom, bureau));
  // Plusieurs lieux sur la page (succursales, annuaire) : la localité de la fiche doit être près de la coordonnée. Hors du site
  // du bureau, un nom qui figure plusieurs fois l'exige aussi (sur son propre site, le nom revient en tête et en pied de page).
  const plusieursLieux = lieuxDistincts(texte) > 1;
  const exigerLeLieu = plusieursLieux || (mentionsDuNom(texte, nom, bureau).length > 1 && !(sorte === "email" && adresseDuDomaineDuBureau));
  const lieuProche = (fin: number | null, p: number) => (fin !== null && localiteDansLeTexte(texte.slice(fin, p), adresse)) || localiteDansLeTexte(blocDe(texte, p), adresse);

  /** Le motif du refus de proximité pour cette position, ou null si elle passe. */
  const proximite = (p: number, exiger = exigerLeLieu): RefusPage | null => {
    if (ETIQUETTE_DU_SUIVANT.test(texte.slice(p + longueur(p), p + longueur(p) + 80))) return "etiquette_suivant";
    const avant = noms.filter(({ fin }) => p >= fin && p - fin <= FENETRE);
    if (avant.length === 0) return mentionsDuNom(texte, nom, bureau).some(({ fin }) => p >= fin && p - fin <= FENETRE) ? "citation" : "trop_loin";
    let motif: RefusPage = "coupure";
    for (const { debut, fin } of avant) {
      if (coupe(texte, debut, fin, p)) continue;
      if (quelqueChoseEntre(texte, fin, p, sorte, valeur)) {
        motif = "autre_entre";
        continue;
      }
      if (exiger && !lieuProche(fin, p)) {
        motif = "lieu_absent";
        continue;
      }
      return null;
    }
    return motif;
  };

  if (siteDuBureau && localiteSurLaPage(texte, adresse)) {
    const plusieurs = sorte === "telephone" ? numerosDistincts(texte).size > 1 : false;
    // Un mobile, même seul numéro de la page, n'est pas pris d'office pour celui du bureau : dans la liste de l'équipe, ce
    // serait le numéro d'un collaborateur (une donnée personnelle). Il doit être dans le pied de page ou un bloc de contact,
    // ou suivre le nom sans coupure (« <h1>Nom</h1><p>Tél. 079… » : le cas de l'architecte qui travaille seul).
    const mobile = sorte === "telephone" && /^(?:0041|41|0)7[5-9]\d{7}$/.test(valeur.replace(/\D/g, ""));
    if (!plusieurs && !plusieursLieux && !mobile) return { confiance: "haute" };
    if (ici.some((p) => dansLeContact(texte, p) && (!plusieursLieux || lieuProche(null, p)))) return { confiance: "haute" };
    // Un bureau à succursales, sur son propre site (20261212100000) : le bloc de la coordonnée porte la localité de la fiche,
    // un seul lieu et, pour un téléphone, c'est le premier numéro du bloc : c'est la succursale de la fiche. Jamais un mobile.
    if (plusieursLieux && !mobile && ici.some((p) => blocDUneSuccursale(texte, p, adresse, sorte))) return { confiance: "haute" };
    const proches = ici.map((p) => proximite(p, plusieursLieux));
    if (proches.some((m) => m === null)) return { confiance: "haute" };
    return { refus: plusieursLieux ? "lieu_absent" : plusieurs ? "plusieurs_numeros" : (proches[0] ?? "coupure") };
  }
  const motifs = ici.map((p) => proximite(p));
  if (motifs.some((m) => m === null)) return { confiance: "moyenne" };
  return { refus: motifs[0] ?? "trop_loin" };
}

/** La confiance, ou null (voir examinerLaPage). */
export function confianceSurLaPage(o: Parameters<typeof examinerLaPage>[0]): "haute" | "moyenne" | null {
  const r = examinerLaPage(o);
  return "confiance" in r ? r.confiance : null;
}

/** La coordonnée est-elle vérifiée sur la page (« haute » ou « moyenne ») ? */
export function coordonneeVerifiee(o: Parameters<typeof examinerLaPage>[0]): boolean {
  return confianceSurLaPage(o) !== null;
}

/** Le domaine de l'e-mail est-il celui du bureau (la règle du site du bureau appliquée à « https://domaine/ ») ? */
export function adresseDuDomaineDuBureau(email: string, nom: string, o: OptionsSite): boolean {
  const domaine = email.split("@")[1];
  return Boolean(domaine) && o.bureau && estLeSiteDuBureau(`https://${domaine}/`, nom, null, o);
}
