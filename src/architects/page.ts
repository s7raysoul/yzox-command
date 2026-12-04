// La vérification d'une coordonnée sur la page que l'application relit elle-même (module pur). Une coordonnée n'est gardée
// que si elle figure en toutes lettres sur la page ET que la page parle bien de cette fiche :
//   - le nom de la fiche figure sur la page (sa forme normalisée : les mots dans l'ordre, ou tous ses mots significatifs) ;
//   - sur une page qui n'est pas le site du bureau (un annuaire, une liste), la coordonnée doit venir JUSTE APRÈS le nom
//     (FENETRE caractères au plus), sans autre nom de bureau ni autre coordonnée de la même sorte entre les deux : celle d'un
//     voisin de liste, avant ou après, ne passe pas ;
//   - l'e-mail se compare avec ses limites (« info@abc.ch » n'est pas trouvé dans « xinfo@abc.ch.exemple »).
// Le site du bureau (confiance « haute ») : voir estLeSiteDuBureau. Ce n'est jamais le modèle qui en décide ; dans le doute,
// ce n'est pas le site du bureau (la règle de proximité s'applique alors, et la confiance est au plus « moyenne »).

import { searchKey } from "./normalize";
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

/**
 * Le texte de la page, à plat : balises retirées (les cibles « mailto: » et « tel: » gardées), entités décodées, adresses
 * protégées remises (Cloudflare, « [at] », « (point) »), minuscules, sans accents, espaces simples.
 */
export function texteDeLaPage(html: string): string {
  return html
    .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/data-cfemail="([0-9a-f]+)"[^>]*>/gi, (_, hex: string) => `> ${decoderCfEmail(hex)} `)
    .replace(/<[^>]*>/g, (balise) => {
      const cible = /href\s*=\s*["']?(?:mailto|tel):([^"'\s>?]+)/i.exec(balise);
      if (!cible) return " ";
      try {
        return ` ${decodeURIComponent(cible[1])} `;
      } catch {
        return ` ${cible[1]} `;
      }
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTITES[n.toLowerCase()] ?? m)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[   ]/g, " ")
    .replace(/\s*[[(]\s*(?:at|arobase)\s*[\])]\s*/g, "@")
    .replace(/\s*[[(]\s*(?:dot|point)\s*[\])]\s*/g, ".")
    .replace(/\s*@\s*/g, "@")
    .replace(/\s+/g, " ");
}

const echapper = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Une forme juridique écrite après un nom (« SA », « S.A. », « Sàrl », « GmbH »…), dans le texte à plat. */
const FORME_JURIDIQUE = String.raw`(?:s\.? ?a\.? ?r\.? ?l\.?|sarl|s\.? ?a\.?|gmbh|ag|sagl|snc|ltd|et cie|cie)`;

/**
 * Où le nom de la fiche figure dans le texte : ses mots (sans forme juridique) dans l'ordre, séparés par autre chose que des
 * lettres ; la fin compte la forme juridique écrite juste après (« Atelier Dupont SA, »).
 */
export function mentionsDuNom(texte: string, nom: string): { debut: number; fin: number }[] {
  const mots = searchKey(nom).split(" ").filter(Boolean);
  if (mots.length === 0) return [];
  const re = new RegExp(`(?<![a-z0-9])${mots.map(echapper).join("[^a-z0-9]+")}(?:[^a-z0-9]{1,3}${FORME_JURIDIQUE})*(?![a-z0-9])`, "g");
  return [...texte.matchAll(re)].map((m) => ({ debut: m.index, fin: m.index + m[0].length }));
}

/** Où le nom de la fiche commence dans le texte. */
export function positionsDuNom(texte: string, nom: string): number[] {
  return mentionsDuNom(texte, nom).map((m) => m.debut);
}

/** Le nom de la fiche est-il sur la page ? Dans l'ordre, ou tous ses mots significatifs (deux au moins) présents. */
export function nomSurLaPage(texte: string, nom: string): boolean {
  if (positionsDuNom(texte, nom).length > 0) return true;
  const mots = motsSignificatifs(nom);
  return mots.length >= 2 && mots.every((m) => new RegExp(`(?<![a-z0-9])${echapper(m)}(?![a-z0-9])`).test(texte));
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
  "divisare.com", "detail.de", "competitions.espazium.ch", "linkedin.com", "facebook.com", "instagram.com", "twitter.com", "x.com",
  "youtube.com", "pinterest.com", "pinterest.ch", "tiktok.com", "xing.com", "moneyhouse.ch", "zefix.ch", "zefix.admin.ch",
  "houzz.ch", "houzz.com", "houzz.fr", "google.com", "google.ch", "yelp.ch", "yelp.com", "firmenwissen.ch", "easymonitoring.ch",
  "help.ch", "monetas.ch", "homegate.ch", "immobilier.ch", "immoscout24.ch", "comparis.ch", "anibis.ch", "tutti.ch", "ricardo.ch",
  "swissinfo.ch", "rts.ch", "24heures.ch", "tdg.ch", "laliberte.ch", "lematin.ch", "letemps.ch", "arcinfo.ch", "lenouvelliste.ch",
  "lacote.ch", "20min.ch", "blick.ch", "nzz.ch", "watson.ch", "srf.ch", "rtn.ch", "lfm.ch", "wikipedia.org", "simap.ch",
  "batimag.ch", "batiweb.com", "construction.ch", "baublatt.ch", "renovero.ch", "swisscom.ch",
];

/** Les sites de la Confédération et des cantons (« vd.ch », « fr.ch », « geoportail.vd.ch », « …admin.ch »). */
const CANTONS = ["ag", "ai", "ar", "be", "bl", "bs", "fr", "ge", "gl", "gr", "ju", "lu", "ne", "nw", "ow", "sg", "sh", "so", "sz", "tg", "ti", "ur", "vd", "vs", "zg", "zh"];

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

/**
 * La page est-elle sur le site du bureau ? Règle (deuxième relecture, 4.12.2026) :
 *   1. jamais un annuaire, un réseau, un journal, un site immobilier (JAMAIS_LE_SITE), ni un site de la Confédération ou d'un
 *      canton (« admin.ch », « vd.ch » et leurs sous-domaines), ni une commune (un domaine dont un morceau est un nom de
 *      localité, ou « ville », « commune ») ;
 *   2. le site déjà connu de la fiche (saisi ou trouvé avant) : oui, pour toute fiche ;
 *   3. une fiche qui n'est PAS un bureau (personne, ou nature inconnue) : rien d'autre ; jamais d'après le nom de domaine ;
 *   4. un bureau : un morceau ENTIER du domaine (coupé aux points et aux tirets, sans le suffixe « .ch ») égal à un mot
 *      vraiment distinctif du nom (quatre lettres au moins, ni mot commun du métier ou de la toile, ni prénom, ni localité),
 *      ou égal à plusieurs mots voisins du nom collés (« dupontarchitectes ») dont un distinctif. Jamais par simple inclusion.
 * Dans le doute : non.
 */
export function estLeSiteDuBureau(
  url: string | null | undefined,
  nom: string,
  siteConnu: string | null | undefined,
  { bureau, localites, localiteDeLaFiche }: { bureau: boolean; localites?: ReadonlySet<string>; localiteDeLaFiche?: string | null },
): boolean {
  const h = hote(url);
  if (!h) return false;
  const etiquettes = h.split(".");
  const morceaux = etiquettes.slice(0, -1).flatMap((e) => e.split("-")).filter((m) => m && m !== "www");
  const estLocalite = (m: string) =>
    (localites?.has(m) ?? false) || LOCALITES_DE_SECOURS.includes(m) || (localiteDeLaFiche ? formesDeLocalite(localiteDeLaFiche).includes(m) : false);
  // 1. Jamais.
  if (JAMAIS_LE_SITE.some((d) => sous(h, d))) return false;
  if (sous(h, "admin.ch") || CANTONS.some((c) => sous(h, `${c}.ch`))) return false;
  if (morceaux.some((m) => m === "ville" || m === "commune" || m === "gemeinde" || m === "stadt" || m === "etat" || m === "canton")) return false;
  const principal = etiquettes.length >= 2 ? etiquettes[etiquettes.length - 2] : "";
  if (principal && (estLocalite(principal) || estLocalite(principal.replace(/-/g, "")))) return false;
  // 2. Le site connu.
  const connu = hote(siteConnu);
  if (connu && sous(h, connu)) return true;
  // 3. Pas un bureau : seulement le site connu.
  if (!bureau) return false;
  // 4. Un mot vraiment distinctif, en morceau entier.
  const mots = searchKey(nom).split(" ").filter(Boolean);
  const distinctif = (m: string) => m.length >= 4 && !NON_DISTINCTIFS.has(m) && !PRENOMS.has(m) && !estLocalite(m);
  if (!mots.some(distinctif)) return false;
  const colles = new Set<string>();
  for (let i = 0; i < mots.length; i++) {
    for (let j = i + 1; j < mots.length && j < i + 4; j++) {
      const suite = mots.slice(i, j + 1);
      if (suite.some(distinctif)) colles.add(suite.join(""));
    }
  }
  return morceaux.some((m) => (distinctif(m) && mots.includes(m)) || colles.has(m));
}

/** Les adresses e-mail d'un texte (pour savoir si une autre se trouve entre le nom et celle qu'on vérifie). */
const EMAIL = /(?<![a-z0-9._%+-])[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/g;

/** Une forme juridique suivie d'une ponctuation (« Bureau Beta SA, ») : la fin d'un AUTRE nom de bureau dans une liste. */
const AUTRE_NOM = new RegExp(`(?<![a-z0-9])${FORME_JURIDIQUE}(?![a-z0-9])\\s*[,;|(]`);

/**
 * Juste après la coordonnée, un tiret puis un autre nom de bureau (« 021 444 44 44 — Bureau Delta SA ») : dans cette liste, la
 * coordonnée est l'étiquette du nom qui la SUIT, pas de celui qui la précède.
 */
const ETIQUETTE_DU_SUIVANT = new RegExp(`^\\s*[—–:-]\\s*[^@,;|0-9]{2,60}?(?<![a-z0-9])${FORME_JURIDIQUE}(?![a-z0-9])`);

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

/**
 * La coordonnée est-elle vérifiée sur la page ? Le nom de la fiche y figure ; sur le site du bureau, la coordonnée y figure ;
 * ailleurs, elle vient APRÈS une mention du nom, à FENETRE caractères au plus de sa fin, sans autre nom de bureau ni autre
 * coordonnée de la même sorte entre les deux.
 */
export function coordonneeVerifiee({
  html,
  nom,
  sorte,
  valeur,
  siteDuBureau,
}: {
  html: string;
  nom: string;
  sorte: "email" | "telephone";
  valeur: string;
  siteDuBureau: boolean;
}): boolean {
  const texte = texteDeLaPage(html);
  if (!nomSurLaPage(texte, nom)) return false;
  const ici = sorte === "email" ? positionsDeLEmail(texte, valeur) : positionsDuTelephone(texte, valeur);
  if (ici.length === 0) return false;
  if (siteDuBureau) return true;
  const noms = mentionsDuNom(texte, nom);
  const longueur = (p: number) => {
    // La fin de la coordonnée dans le texte : l'e-mail tel quel, le numéro jusqu'au bout de sa suite de chiffres.
    if (sorte === "email") return valeur.length;
    const suite = /^(?:\+|00)?[\d\s.\-/()]*\d/.exec(texte.slice(p));
    return suite ? suite[0].length : 0;
  };
  return ici.some(
    (p) =>
      !ETIQUETTE_DU_SUIVANT.test(texte.slice(p + longueur(p), p + longueur(p) + 80)) &&
      noms.some(({ fin }) => p >= fin && p - fin <= FENETRE && !quelqueChoseEntre(texte.slice(fin, p), sorte, valeur)),
  );
}
