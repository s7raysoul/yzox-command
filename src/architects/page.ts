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
import { telephoneSuisse } from "./telephone";

/** Distance au plus, en caractères du texte de la page, entre la fin du nom de la fiche et la coordonnée qui le suit. */
export const FENETRE = 200;

/** Mots trop communs pour désigner un bureau (le nom « Atelier d'architecture SA » ne se reconnaît pas à eux seuls). */
const MOTS_COMMUNS = new Set([
  "architecte", "architectes", "architecture", "architectures", "architekt", "architekten", "architektur", "atelier", "ateliers",
  "bureau", "bureaux", "studio", "associes", "associe", "partenaires", "partner", "partners", "concept", "concepts", "construction",
  "constructions", "ingenieur", "ingenieurs", "ingenieurie", "sia", "fas", "et", "de", "du", "des", "la", "le", "les", "und", "and",
  "the", "en", "pour", "dipl", "epf", "eth", "hes", "hes-so", "group", "groupe",
]);

/** Les mots significatifs d'un nom : trois lettres au moins, hors mots communs et formes juridiques. */
export function motsSignificatifs(nom: string): string[] {
  return searchKey(nom)
    .split(" ")
    .filter((m) => m.length >= 3 && !MOTS_COMMUNS.has(m));
}

const ENTITES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", commat: "@", period: ".", plus: "+" };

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
  if (["li", "tr", "dt", "article", "hr", "header", "nav", "aside"].includes(t)) return ` ${M_ENTREE} `;
  if (t === "address" || /\b(?:class|id)\s*=\s*["'][^"']*(?:contact|coordonn|kontakt|impressum)/i.test(attributs)) return ` ${M_CONTACT} `;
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
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTITES[n.toLowerCase()] ?? m)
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

/**
 * Où le nom de la fiche figure dans le texte : ses mots (sans forme juridique) dans l'ordre, séparés par autre chose que des
 * lettres ; la fin compte la forme juridique écrite juste après (« Atelier Dupont SA, »).
 */
export function mentionsDuNom(texte: string, nom: string): { debut: number; fin: number }[] {
  const trouvees: { debut: number; fin: number }[] = [];
  for (const mots of formesDuNom(nom)) {
    if (mots.length === 0) continue;
    const re = new RegExp(`(?<![a-z0-9])${mots.map(echapper).join("[^a-z0-9]+")}(?:[^a-z0-9]{1,3}${FORME_JURIDIQUE})*(?![a-z0-9])`, "g");
    for (const m of texte.matchAll(re)) if (!trouvees.some((t) => t.debut === m.index)) trouvees.push({ debut: m.index, fin: m.index + m[0].length });
  }
  return trouvees.sort((a, b) => a.debut - b.debut);
}

/** Où le nom de la fiche commence dans le texte. */
export function positionsDuNom(texte: string, nom: string): number[] {
  return mentionsDuNom(texte, nom).map((m) => m.debut);
}

/** Le nom de la fiche est-il sur la page ? Dans l'ordre, ou tous ses mots significatifs (deux au moins) présents. */
export function nomSurLaPage(texte: string, nom: string): boolean {
  if (positionsDuNom(texte, nom).length > 0) return true;
  return [nom, avecTrema(nom)].some((n) => {
    const mots = motsSignificatifs(n);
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
const PRENOMS = new Set([
  "jean", "pierre", "marc", "daniel", "laurent", "michel", "francois", "julien", "pascal", "fabrice", "peter", "michael", "christian",
  "philippe", "nicolas", "olivier", "patrick", "alain", "andre", "eric", "david", "thomas", "stephane", "christophe", "frederic",
  "yves", "luc", "paul", "jacques", "claude", "bernard", "denis", "gerard", "sylvain", "vincent", "sebastien", "alexandre", "antoine",
  "martin", "simon", "lucas", "hans", "urs", "beat", "markus", "stefan", "andreas", "marie", "anne", "sophie", "catherine",
  "isabelle", "nathalie", "sandrine", "valerie", "christine", "claire", "julie", "laura", "sarah", "emilie", "camille", "mathilde",
  "jeanne", "pauline", "chantal", "monique", "francoise", "brigitte", "maria", "anna", "eva", "sandra", "monika",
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
export function estLeSiteDuBureau(url: string | null | undefined, nom: string, siteVerifie: string | null | undefined, o: OptionsSite): boolean {
  const h = hote(url);
  if (!h) return false;
  const etiquettes = h.split(".");
  const suffixe = etiquettes[etiquettes.length - 1] ?? "";
  const principal = etiquettes.length >= 2 ? etiquettes[etiquettes.length - 2] : "";
  const morceaux = principal.split("-").filter(Boolean);
  const estLocalite = (m: string) =>
    (o.localites?.has(m) ?? false) || LOCALITES_DE_SECOURS.includes(m) || (o.localiteDeLaFiche ? formesDeLocalite(o.localiteDeLaFiche).includes(m) : false);
  // 1. Jamais.
  if (JAMAIS_LE_SITE.some((d) => sous(h, d)) || HEBERGEURS.some((d) => sous(h, d))) return false;
  if (sous(h, "admin.ch") || CANTONS.some((c) => sous(h, `${c}.ch`))) return false;
  if (etiquettes.slice(0, -1).flatMap((e) => e.split("-")).some((m) => ["ville", "commune", "gemeinde", "stadt", "etat", "canton"].includes(m))) return false;
  if (principal && (estLocalite(principal) || estLocalite(principal.replace(/-/g, "")))) return false;
  if (!SUFFIXES_NEUTRES.includes(suffixe) && !adresseEtrangere(o.adresse)) return false;
  // 2. Un site vérifié.
  const verifie = hote(siteVerifie);
  if (verifie && sous(h, verifie)) return true;
  // 3. Pas un bureau : seulement le site vérifié.
  if (!o.bureau) return false;
  // 4. Le domaine enregistré, sans mot d'un autre métier, avec un mot distinctif du nom.
  const formes = formesDuNom(nom);
  const tousLesMots = new Set(formes.flat());
  if (morceaux.some((m) => AUTRES_METIERS.has(m) && !tousLesMots.has(m))) return false;
  const distinctif = (m: string) => m.length >= 4 && !NON_DISTINCTIFS.has(m) && !PRENOMS.has(m) && !estLocalite(m);
  for (const mots of formes) {
    if (morceaux.some((m) => distinctif(m) && mots.includes(m))) return true;
    for (let i = 0; i < mots.length; i++) {
      for (let j = i + 1; j < mots.length && j < i + 4; j++) {
        const suite = mots.slice(i, j + 1);
        if (suite.some(distinctif) && morceaux.includes(suite.join(""))) return true;
      }
    }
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

/** Entre la fin du nom et la coordonnée : un autre nom de bureau, ou une autre coordonnée de la même sorte ? */
function quelqueChoseEntre(entre: string, sorte: "email" | "telephone", valeur: string): boolean {
  if (AUTRE_NOM.test(entre)) return true;
  if (sorte === "email") return [...entre.matchAll(EMAIL)].some((m) => m[0].replace(/\.$/, "") !== valeur.toLowerCase());
  const cherche = telephoneSuisse(valeur);
  for (const m of entre.matchAll(SUITE)) {
    const n = telephoneSuisse(m[0]);
    if (n && n !== cherche) return true;
  }
  return false;
}

/** La dernière marque de structure avant la position (null : aucune). */
function marqueAvant(texte: string, position: number): string | null {
  for (let i = position - 1; i >= 0; i--) if (texte[i] >= "\uE000" && texte[i] <= "\uE005") return texte[i];
  return null;
}

/**
 * La règle de coupure : entre la fin du nom et la coordonnée, AUCUNE marque de structure (nouvelle entrée de liste, nouvelle
 * ligne de tableau, fin de liste, nouveau titre, pied de page, section, bloc de contact)… sauf quand le nom est lui-même dans un
 * TITRE (la dernière marque avant lui est un titre) et que les marques entre les deux ne sont que des sections ou des blocs de
 * contact : « <li><h3>Nom</h3><div class="contact">Tél…</div></li> » est une seule entrée.
 */
function coupe(texte: string, debut: number, entre: string): boolean {
  const marques = entre.match(MARQUES) ?? [];
  if (marques.length === 0) return false;
  const sousUnTitre = marqueAvant(texte, debut) === M_TITRE;
  return !(sousUnTitre && marques.every((m) => m === M_CONTACT || m === M_BLOC));
}

/** La coordonnée est-elle dans le pied de page ou un bloc de contact (la dernière marque avant elle) ? */
function dansLeContact(texte: string, p: number): boolean {
  const m = marqueAvant(texte, p);
  return m === M_PIED || m === M_CONTACT;
}

/** Les numéros suisses distincts d'un texte. */
function numerosDistincts(texte: string): Set<string> {
  const n = new Set<string>();
  for (const m of texte.matchAll(SUITE)) {
    const t = telephoneSuisse(m[0]);
    if (t) n.add(t);
  }
  return n;
}

/** La localité ou le numéro postal de la fiche figure-t-il sur la page ? */
export function localiteSurLaPage(texte: string, adresse: string | null | undefined): boolean {
  if (!adresse) return false;
  const npa = /\b(?:CH-)?([1-9]\d{3})\b/.exec(adresse)?.[1];
  if (npa && new RegExp(`(?<![0-9])${npa}(?![0-9])`).test(texte)) return true;
  const localite = localityOf(adresse);
  if (!localite) return false;
  // Les deux formes (« zurich », « zuerich ») : le texte de la page écrit le tréma à l'allemande.
  return [searchKey(localite), searchKey(avecTrema(localite))].some((k) => {
    const mots = k.split(" ").filter((m) => m && !/^\d+$/.test(m));
    return mots.length > 0 && new RegExp(`(?<![a-z0-9])${mots.map(echapper).join("[^a-z0-9]+")}(?![a-z0-9])`).test(texte);
  });
}

/**
 * La coordonnée est-elle vérifiée sur la page, et avec quelle confiance ? null : non.
 *   - Le nom de la fiche doit être sur la page.
 *   - « haute » : la page est le site du bureau ET la localité ou le numéro postal de la fiche y figure ; pour un téléphone,
 *     quand la page porte plus d'un numéro, il doit être dans le pied de page ou le bloc de contact, ou passer la proximité.
 *   - « moyenne » : sinon, la règle de proximité — la coordonnée vient APRÈS une mention du nom, à FENETRE caractères au plus
 *     de sa fin, sans coupure de structure (voir coupe), sans autre nom de bureau ni autre coordonnée de la même sorte entre
 *     les deux, et sans être l'étiquette du nom suivant.
 */
export function confianceSurLaPage({
  html,
  nom,
  sorte,
  valeur,
  siteDuBureau,
  adresse,
}: {
  html: string;
  nom: string;
  sorte: "email" | "telephone";
  valeur: string;
  siteDuBureau: boolean;
  adresse?: string | null;
}): "haute" | "moyenne" | null {
  const texte = texteDeLaPage(html);
  if (!nomSurLaPage(texte, nom)) return null;
  const ici = sorte === "email" ? positionsDeLEmail(texte, valeur) : positionsDuTelephone(texte, valeur);
  if (ici.length === 0) return null;
  const longueur = (p: number) => {
    if (sorte === "email") return valeur.length;
    const suite = /^(?:\+|00)?[\d\s.\-/()]*\d/.exec(texte.slice(p));
    return suite ? suite[0].length : 0;
  };
  const noms = mentionsDuNom(texte, nom);
  const proche = (p: number) =>
    !ETIQUETTE_DU_SUIVANT.test(texte.slice(p + longueur(p), p + longueur(p) + 80)) &&
    noms.some(({ debut, fin }) => p >= fin && p - fin <= FENETRE && !coupe(texte, debut, texte.slice(fin, p)) && !quelqueChoseEntre(texte.slice(fin, p), sorte, valeur));
  if (siteDuBureau && localiteSurLaPage(texte, adresse)) {
    if (sorte === "email") return "haute";
    if (numerosDistincts(texte).size <= 1 || ici.some((p) => dansLeContact(texte, p) || proche(p))) return "haute";
    return null;
  }
  return ici.some(proche) ? "moyenne" : null;
}

/** La coordonnée est-elle vérifiée sur la page (« haute » ou « moyenne ») ? */
export function coordonneeVerifiee(o: Parameters<typeof confianceSurLaPage>[0]): boolean {
  return confianceSurLaPage(o) !== null;
}
