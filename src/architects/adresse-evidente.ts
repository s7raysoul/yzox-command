// L'étape sans IA de la recherche des coordonnées (demande du patron, 4.12.2026 : « sur une recherche Google je le trouve tout
// de suite ») : avant tout appel payant, l'application essaie elle-même l'adresse évidente du site du bureau, tirée de son nom
// (« https://www.dupont-architectes.ch/ »), lit sa page d'accueil et ses pages « contact », « impressum », « à propos »,
// « bureau », et en tire l'e-mail et le téléphone avec les règles de vérification de toujours (src/architects/page.ts).
//
// Règles :
//   - un site deviné n'est retenu que si sa page d'accueil porte le nom de la fiche ET sa localité, et que son domaine passe
//     la règle du site du bureau (estLeSiteDuBureau, sur l'adresse essayée et sur l'adresse finale après redirection) ;
//   - même retenu, un site deviné n'ÉCRIT RIEN sur la fiche sans PREUVE FORTE (relecture du 4.12.2026 : « zorglub.ch » peut
//     être le site d'un électricien homonyme de la même ville) : la rue de l'adresse de la fiche doit être écrite sur une des
//     pages lues (l'accueil, la page contact…). Sans elle, le site, l'e-mail et le téléphone lus deviennent des propositions
//     (« site trouvé d'après le nom du bureau : vérifiez que c'est bien lui ») et l'IA part comme si rien n'avait été trouvé ;
//   - jamais d'adresse devinée pour une fiche qui n'est pas un bureau (personne, ou nature inconnue) : seulement le site déjà
//     connu et cru de la fiche (« manuel », « verifie ») ou vérifié comme dans la recherche payante ;
//   - une coordonnée n'est jamais devinée : elle est lue sur la page ; un e-mail sur un autre domaine que le site (une agence
//     web dans le pied de page) n'est pas gardé, il est proposé (« Trouvé, à vérifier ») ;
//   - jamais un site interdit (sites-interdits.ts), jamais une adresse privée (le lecteur prudent de coordonnees.ts) ;
//   - bornes : ADRESSES_MAX adresses essayées, PAGES_MAX pages lues sur le site (accueil compris), DELAI_ESSAI_MS par page,
//     ETAPE_SANS_IA_MS en tout ; un site à la fois, une pause entre deux pages du même site ;
//   - n'écrit rien : rend ce qui a été trouvé ; l'appelant (chercherCoordonnees) décide.

import { isEmail } from "@/lib/validation";
import type { CoordonneeGardee, FichePrete, Refusee } from "./coordonnees";
import { code } from "./motifs";
import { localityOf, searchKey } from "./normalize";
import { PRENOMS, adresseDuDomaineDuBureau, estLeSiteDuBureau, motDeMetier, societeAuPrenom as societeAuPrenomDuNom, examinerLaPage, localiteSurLaPage, motsSignificatifs, nomSurLaPage, texteDeLaPage, type OptionsSite } from "./page";
import { isSafePublicUrl } from "./safe-url";
import { sourceInterdite } from "./sites-interdits";
import { estUnMobile, telephoneEnregistre, telephoneSuisse } from "./telephone";

/** Adresses évidentes essayées au plus par fiche. */
export const ADRESSES_MAX = 8;
/** Pages lues au plus sur le site retenu, accueil compris. */
export const PAGES_MAX = 4;
/** Le délai d'une page (adresse essayée ou page du site), redirections comprises. */
export const DELAI_ESSAI_MS = 10_000;
/** Toute l'étape, au plus : au-delà, plus aucune page ne part (une page en cours a encore DELAI_ESSAI_MS). */
export const ETAPE_SANS_IA_MS = 60_000;
/** La pause entre deux pages du même site. */
export const PAUSE_MEME_SITE_MS = 500;
/** Propositions au plus par sorte et par passage de l'étape (le reste serait du bruit : numéros de collaborateurs…). */
const PROPOSITIONS_PAR_SORTE = 2;

/** Une page lue : son texte (HTML) et l'adresse où elle a vraiment été lue (après redirection). */
export type PageLue = { html: string; url: string };

export type DependancesSansIA = {
  /** Lit une page ; null si elle ne se lit pas (erreur, délai, adresse refusée). */
  lire: (url: string) => Promise<PageLue | null>;
  attendre?: (ms: number) => Promise<void>;
  maintenant?: () => number;
};

export type ResultatSansIA = {
  /** Les domaines essayés (adresses évidentes), dans l'ordre. */
  essayes: string[];
  /** L'accueil du site retenu (vérifié), ou null. */
  site: string | null;
  /** Le site a été trouvé par son adresse évidente (la fiche n'en avait pas de cru). */
  siteDevine: boolean;
  /** Les pages lues sur le site retenu. */
  pagesLues: string[];
  email: CoordonneeGardee | null;
  phone: CoordonneeGardee | null;
  /** Les coordonnées vues sur le site mais refusées : des propositions. */
  refusees: Refusee[];
  motifs: string[];
  /** Un site deviné, lu, mais sans la rue de la fiche (pas de preuve forte) : proposé seulement ; null sinon. */
  siteAVerifier: string | null;
  /** Rien n'a été essayé : le nom ne donne aucune adresse (« nom »), ou la fiche n'est pas un bureau (« personne »). */
  sansEssai?: "nom" | "personne" | "nom_de_personne";
};

/**
 * Les types de voie : le mot de l'adresse de la fiche (à plat) et ses écritures sur une page (texteDeLaPage). « ZI » et
 * « Z.I. » se valent ; « zone » aussi (« Zone industrielle »).
 */
const TYPES_DE_VOIE: { mots: RegExp; page: string }[] = [
  { mots: /^(?:rue|r)$/, page: "rue|r\\." },
  { mots: /^(?:route|rte)$/, page: "route|rte\\.?" },
  { mots: /^(?:chemin|ch|chem)$/, page: "chemin|ch\\.?|chem\\.?" },
  { mots: /^(?:avenue|av|ave)$/, page: "avenue|av\\.?|ave\\.?" },
  { mots: /^(?:place|pl)$/, page: "place|pl\\.?" },
  { mots: /^(?:boulevard|bd|boul)$/, page: "boulevard|bd\\.?|boul\\.?" },
  { mots: /^(?:impasse|imp)$/, page: "impasse|imp\\.?" },
  { mots: /^quai$/, page: "quai" },
  { mots: /^allee$/, page: "allee" },
  { mots: /^(?:sentier|sent)$/, page: "sentier|sent\\.?" },
  { mots: /^passage$/, page: "passage" },
  { mots: /^ruelle$/, page: "ruelle" },
  { mots: /^(?:promenade|prom)$/, page: "promenade|prom\\.?" },
  { mots: /^(?:faubourg|fbg)$/, page: "faubourg|fbg\\.?" },
  { mots: /^esplanade$/, page: "esplanade" },
  { mots: /^cours$/, page: "cours" },
  { mots: /^clos$/, page: "clos" },
  { mots: /^square$/, page: "square" },
  { mots: /^(?:zi|zone)$/, page: "z[^a-z0-9]{0,2}i\\.?|zone(?:[^a-z0-9]+industrielle)?" },
];
const TOUS_LES_TYPES = TYPES_DE_VOIE.map((x) => x.page).join("|");
/** Les articles d'un nom de voie : interchangeables (« Route de » / « Route du »), jamais un mot du nom. */
const PARTICULES = new Set(["de", "du", "des", "la", "le", "les", "l", "d", "da", "del", "di"]);
const ENTRE = "[^a-z0-9]+(?:(?:de|du|des|la|le|les|l|d|da|del|di)[^a-z0-9]+)*";
/** Un suffixe alémanique de nom de voie (« Bahnhofstrasse », « Sägeweg », « Marktgasse », « Bahnhofplatz »). */
const SUFFIXE_DE_VOIE = /(?:strasse|str|weg|gasse|platz)$/;
const echapper = (m: string) => m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** La rue d'une fiche, analysée : son type (null : nom alémanique), les mots propres de son nom, son numéro, NPA et localité. */
export type RueDeLaFiche = { typePage: string | null; nom: string[]; numero: string | null; npa: string | null; localite: string | null };

/**
 * La rue de l'adresse d'une fiche, si c'est un VRAI nom de voie (relecture du 4.12.2026) : un segment qui commence par un type
 * de voie (rue, route, chemin, avenue, place, impasse, quai, boulevard, ruelle, sentier, passage, allée, ZI, zone…) ou qui finit
 * par « strasse », « weg », « gasse », « platz » ; jamais un segment égal à la localité ; jamais une case postale. null : pas de
 * rue (une fiche sans rue n'écrit jamais rien d'un site deviné).
 */
export function rueDeLaFiche(adresse: string | null | undefined): RueDeLaFiche | null {
  if (!adresse) return null;
  const segments = adresse.split(/\s*,\s*/).filter(Boolean);
  const dernier = segments[segments.length - 1] ?? "";
  const lieu = /^(?:ch-)?(\d{4})\s+(.+)$/i.exec(dernier.trim());
  const npa = lieu?.[1] ?? null;
  const localite = lieu ? texteDeLaPage(lieu[2]).trim() : null;
  for (const segment of segments) {
    const t = texteDeLaPage(segment).trim();
    if (!/[a-z]/.test(t) || /^(?:ch-)?\d{4}\b/.test(t) || /^(?:case postale|cp|postfach|c\.? ?p\.?)\b/.test(t)) continue;
    if (localite && t === localite) continue;
    // Le numéro de maison en fin de segment : « 12 », « 12a », « 12 a », « 12bis », « 12-14 » (le premier numéro compte).
    const fin = /(?:^|[^a-z0-9])(\d+)(?:\s?([a-z]|bis))?(?:\s*-\s*\d+(?:\s?[a-z])?)?\s*$/.exec(t);
    const avantNumero = fin ? t.slice(0, fin.index + (fin[0].length - fin[0].trimStart().length)) : t;
    const motsAvant = [...avantNumero.matchAll(/[a-z0-9]+/g)].map((m) => m[0]);
    const numeroMot = fin && motsAvant.length > 0 ? `${fin[1]}${fin[2] ?? ""}` : null;
    const sansNumero = numeroMot ? motsAvant : [...t.matchAll(/[a-z0-9]+/g)].map((m) => m[0]);
    // « Z.I. » → « z i » à plat : recollé.
    const tete = sansNumero[0] === "z" && sansNumero[1] === "i" ? ["zi", ...sansNumero.slice(2)] : sansNumero;
    // « Grand-Rue » : la voie n'a pas d'autre nom que le sien ; elle s'écrit sans type, nom « grand rue ».
    if (tete.length === 2 && tete[0] === "grand" && tete[1] === "rue") return { typePage: null, nom: tete, numero: numeroMot, npa, localite };
    const type = TYPES_DE_VOIE.find((x) => x.mots.test(tete[0] ?? ""));
    if (type) {
      const nom = tete.slice(1).filter((m) => !PARTICULES.has(m));
      if (!nom.some((m) => m.length >= 3)) continue;
      return { typePage: type.page, nom, numero: numeroMot, npa, localite };
    }
    if (tete.length >= 1 && SUFFIXE_DE_VOIE.test(tete[tete.length - 1]) && tete.join("").length >= 6) {
      return { typePage: null, nom: tete, numero: numeroMot, npa, localite };
    }
  }
  return null;
}

/** Ce qui suit un nom de voie sur la page : le numéro de maison de la fiche (« 12 », « 12a », « n° 12 »). */
const apresLeNumero = (numero: string) => {
  // « 12a » s'écrit aussi « 12 a » ; « 12 » est suivi de rien, d'un tiret (« 12-14 ») ou d'un autre signe.
  const m = /^(\d+)([a-z]|bis)?$/.exec(numero);
  const n = m ? `${m[1]}${m[2] ? `\\s?${m[2]}` : ""}` : echapper(numero);
  return `[^a-z0-9]{0,3}(?:n[o°]\\s*)?${n}(?![0-9a-z])`;
};

/**
 * La PREUVE FORTE qu'un site deviné est celui de la fiche (relecture du 4.12.2026), sur un même texte de page :
 *   1. la rue de la fiche est un vrai nom de voie (rueDeLaFiche) ;
 *   2. elle est écrite à côté (80 caractères) du numéro postal de la fiche (ou de sa localité si la fiche n'a pas de numéro
 *      postal) : « nous intervenons à Lausanne » ailleurs sur la page ne suffit pas ;
 *   3. si la fiche a un numéro de maison, il suit la rue ;
 *   4. une rue écrite sans son type (« Arsenaux 6 ») compte si son nom propre, le numéro de maison et le numéro postal de la
 *      fiche sont ensemble.
 * Les articles se valent (« Route de » / « Route du »), les abréviations aussi (« Rte », « Ch. », « Av. », « Str. »), mais pas
 * un mot de plus (« Route de Moncor » n'est pas « Route du Petit-Moncor »).
 */
export function preuveDeLaRue(texte: string, adresse: string | null | undefined): boolean {
  const r = rueDeLaFiche(adresse);
  if (!r) return false;
  const corps = r.nom.map((m) => echapper(m).replace(/(strasse|str)$/, "(?:strasse|str\\.?)")).join(ENTRE);
  const proche = (debut: number, fin: number) => {
    const autour = texte.slice(Math.max(0, debut - 80), fin + 80);
    if (r.npa) return new RegExp(`(?<![0-9])${r.npa}(?![0-9])`).test(autour);
    return r.localite !== null && r.localite.length >= 3 && new RegExp(`(?<![a-z0-9])${echapper(r.localite).replace(/ /g, "[^a-z0-9]+")}(?![a-z0-9])`).test(autour);
  };
  const essayer = (motif: string, sansType = false) => {
    for (const m of texte.matchAll(new RegExp(motif, "g"))) {
      // Sans son type : jamais au bout d'une autre voie (« Route du Petit-Moncor 15 » n'est pas « Moncor 15 ») : ni collé par
      // un trait d'union, ni un type de voie dans les mots juste avant.
      if (sansType) {
        const avant = texte.slice(Math.max(0, m.index - 30), m.index);
        if (/-\s*$/.test(avant) || new RegExp(`(?:^|[^a-z0-9])(?:${TOUS_LES_TYPES})(?:[^a-z0-9]+[a-z0-9]+){0,3}[^a-z0-9]*$`).test(avant)) continue;
      }
      if (proche(m.index, m.index + m[0].length)) return true;
    }
    return false;
  };
  const numero = r.numero ? apresLeNumero(r.numero) : "";
  const avecType = r.typePage ? `(?<![a-z0-9])(?:${r.typePage})${ENTRE}${corps}(?![a-z0-9])${numero}` : `(?<![a-z0-9])${corps}(?![a-z0-9])${numero}`;
  if (essayer(avecType)) return true;
  // 4. Sans son type : le nom propre, le numéro de maison et le numéro postal ensemble.
  if (r.typePage && r.numero && r.npa) return essayer(`(?<![a-z0-9])${corps}${apresLeNumero(r.numero)}`, true);
  return false;
}

/** La rue de la fiche est-elle prouvée sur ce texte de page ? (voir preuveDeLaRue) */
export function rueSurLaPage(texte: string, adresse: string | null | undefined): boolean {
  return preuveDeLaRue(texte, adresse);
}

const LIAISONS = new Set(["et", "und", "and"]);
const ETIQUETTE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Les adresses évidentes du site d'un bureau, tirées de son nom (sans forme juridique) : ses mots collés, puis séparés par des
 * tirets, puis ses mots distinctifs (sans « architectes », « atelier »…) collés et séparés, puis son premier mot distinctif ;
 * en « .ch » d'abord, puis en « .com ». Seulement celles dont le domaine passe la règle du site du bureau (jamais un
 * annuaire, une commune, une localité, un mot d'un autre métier ; toujours un mot distinctif du nom) et qui ne sont pas un
 * site interdit. ADRESSES_MAX au plus. Une fiche qui n'est pas un bureau : aucune.
 */
/**
 * Le nom d'un bureau, lu pour les adresses devinées (sixième relecture) : ses mots, les prénoms qu'il contient (un prénom de la
 * liste ; une initiale, « F. », « Ch. », « J.-L. », ou une lettre seule ; un prénom composé dont une moitié est connue, « Jean-
 * Louis », compte entier), les noms de personne (les voisins d'un prénom), et ses mots propres (hors métier).
 */
/** Des mots courants qu'une lettre seule peut précéder sans être une initiale (« A Carré », « Plan B »). */
const MOTS_COURANTS = new Set(["carre", "plus", "point", "deux", "trois", "quatre", "cinq", "zero", "un", "une", "et", "la", "le", "les", "du", "de", "des", "ou", "connect", "line", "plan", "projet", "studio"]);

function analyseDuNom(nom: string): {
  tous: string[];
  propres: string[];
  prenoms: Set<string>;
  personne: Set<string>;
  queDesPersonnes: boolean;
  societeAuPrenom: boolean;
} {
  const tous = searchKey(nom)
    .split(" ")
    .filter((m) => m && !LIAISONS.has(m));
  const prenomsDuNom = new Set<string>();
  const initiales = new Set<string>();
  const bruts = nom.split(/\s+/).filter(Boolean);
  bruts.forEach((brut, i) => {
    const mots = searchKey(brut).split(" ").filter(Boolean);
    // Une initiale : « F. », « Ch. », « J.-L. » ; une majuscule seule seulement juste avant un mot qui n'est ni du métier ni
    // courant, et pas après un mot du métier (« F Exemplo » oui ; « Groupe E Connect », « Plan B », « Bureau A », « Atelier X »,
    // « A Carré » non). Jamais le « d » de « d'architecture ».
    const pointee = /^\p{L}{1,2}\.(?:-?\p{L}{1,2}\.)*$/u.test(brut);
    let lettreSeule = false;
    if (/^\p{Lu}$/u.test(brut)) {
      const suivant = searchKey(bruts[i + 1] ?? "").split(" ")[0] ?? "";
      const precedent = searchKey(bruts[i - 1] ?? "").split(" ").filter(Boolean).pop() ?? "";
      lettreSeule = suivant.length > 2 && !motDeMetier(suivant) && !MOTS_COURANTS.has(suivant) && !(precedent && motDeMetier(precedent));
    }
    const initiale = pointee || lettreSeule;
    if (initiale) for (const m of mots) initiales.add(m);
    const compose = brut.includes("-") && mots.length > 1 && mots.some((m) => PRENOMS.has(m)) && mots.every((m) => !motDeMetier(m));
    if (initiale || compose) for (const m of mots) prenomsDuNom.add(m);
  });
  const prenoms = new Set(tous.filter((m) => PRENOMS.has(m) || prenomsDuNom.has(m)));
  const personne = new Set<string>(prenoms);
  tous.forEach((m, i) => {
    if (!prenoms.has(m)) return;
    for (const voisin of [tous[i - 1], tous[i + 1]]) if (voisin && !motDeMetier(voisin) && voisin.length > 2) personne.add(voisin);
  });
  const propres = tous.filter((m) => !motDeMetier(m) && m.length > 2 && !prenoms.has(m));
  // Le nom ne dit qu'une personne : aucun mot propre hors prénoms et noms de personne (« F. Exemplo SA », « Kevin Exemplo
  // Architecte », « Exemplo Luc architecte »), ou un seul prénom.
  // Une société dont le seul mot propre est un nom de famille qui est aussi un prénom, avec un mot du métier ET une forme de
  // société (« Kaspar architectes EPFZ SA », « Holzbau Rüedi AG ») : c'est le nom d'une société ; « nom-architectes.ch » reste.
  const societe = initiales.size === 0 && prenoms.size === 1 && propres.length === 0 && societeAuPrenomDuNom(nom) !== null;
  const queDesPersonnes = !societe && prenoms.size > 0 && propres.every((m) => personne.has(m));
  return { tous, propres, prenoms, personne, queDesPersonnes, societeAuPrenom: societe };
}

/** Le nom du bureau est-il celui d'une personne (aucune adresse n'est alors devinée) ? */
export function nomDePersonneSeul(nom: string): boolean {
  return analyseDuNom(nom).queDesPersonnes;
}

export function adressesEvidentes(nom: string, o: OptionsSite): string[] {
  if (!o.bureau) return [];
  // Le nom d'une personne dans le nom du bureau (variante 2 du relecteur, cinquième relecture ; initiales et prénoms composés,
  // sixième relecture) :
  //   - les mots « propres » du nom : hors mots de métier et mots communs (« architecte », « atelier », « bureau »…) et hors
  //     prénoms ;
  //   - si le nom ne dit qu'une personne (des prénoms, et seulement leurs voisins comme mots propres), AUCUNE adresse n'est
  //     devinée (la fiche garde « Voir sur Google ») ; deux mots sans prénom (« Haller Gut Architekten ») gardent leurs adresses ;
  //   - un prénom est retiré de toutes les étiquettes, et ses voisins sont des noms de personne : aucune étiquette n'est faite
  //     que de noms de personne ;
  //   - une adresse d'un seul mot seulement si le nom n'a qu'un mot propre, de 3 caractères au moins, qui n'est pas un nom de
  //     personne (« CSD Ingénieurs » → csd.ch) ; avec un mot de métier d'architecture, aussi « mot-architectes.ch ».
  const { tous, propres, prenoms, personne, queDesPersonnes, societeAuPrenom } = analyseDuNom(nom);
  if (societeAuPrenom) {
    // Seulement des adresses qui portent aussi le mot du métier (« kaspar-architectes.ch », « holzbau-ruedi.ch ») : jamais le
    // nom seul.
    const [nomDeFamille] = [...prenoms];
    const archi = tous.some((m) => /^archit/.test(m));
    return versAdresses(nom, o, [tous.join(""), tous.join("-"), archi ? `${nomDeFamille}-architectes` : "", archi ? `${nomDeFamille}architectes` : ""]);
  }
  if (propres.length === 0 || queDesPersonnes) return [];
  const mots = tous.filter((m) => !prenoms.has(m));
  const distinctifs = motsSignificatifs(nom).filter((m) => !LIAISONS.has(m) && !prenoms.has(m));
  // Un mot de deux lettres au plus (« d », « l », « st ») ne fait pas d'une étiquette autre chose que le nom d'une personne.
  const queLaPersonne = (ms: string[]) => ms.length === 0 || ms.every((m) => personne.has(m) || motDeMetier(m) || m.length <= 2);
  const seul = propres.length === 1 && propres[0].length >= 3 && !personne.has(propres[0]) && prenoms.size === 0 ? propres[0] : "";
  const architecture = tous.some((m) => /^archit/.test(m));
  const etiquettes = [
    queLaPersonne(mots) ? "" : mots.join(""),
    queLaPersonne(mots) ? "" : mots.join("-"),
    queLaPersonne(distinctifs) || distinctifs.length < 2 ? "" : distinctifs.join(""),
    queLaPersonne(distinctifs) || distinctifs.length < 2 ? "" : distinctifs.join("-"),
    seul,
    seul && architecture ? `${seul}-architectes` : "",
    seul && architecture ? `${seul}architectes` : "",
    seul && architecture ? `${seul}-architecte` : "",
  ];
  return versAdresses(nom, o, etiquettes);
}

/** Les étiquettes devenues adresses (.ch, puis .com), uniques, sûres, qui passent la règle du site du bureau. */
function versAdresses(nom: string, o: OptionsSite, etiquettes: string[]): string[] {
  const vues = new Set<string>();
  const uniques = etiquettes.filter((e) => e.length >= 3 && ETIQUETTE.test(e) && !vues.has(e) && vues.add(e));
  const adresses: string[] = [];
  for (const suffixe of ["ch", "com"]) {
    for (const e of uniques) {
      const url = `https://www.${e}.${suffixe}/`;
      if (!isSafePublicUrl(url) || sourceInterdite(url)) continue;
      if (!estLeSiteDuBureau(url, nom, null, o)) continue;
      adresses.push(url);
    }
  }
  return adresses.slice(0, ADRESSES_MAX);
}

/** L'hôte sans « www. », en minuscules ; null si illisible. */
function hoteDe(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** Les mots d'un lien qui disent une page de coordonnées, par ordre de préférence. */
const PAGES_UTILES: RegExp[] = [
  /contact|kontakt|coordonn|nous-joindre|joindre/,
  /impressum|mentions|legal|imprint/,
  /a-propos|apropos|about|qui-sommes|ueber-uns|uber-uns|bureau|atelier|equipe|team/,
];

/**
 * Les pages utiles du site, d'après les liens de sa page d'accueil : même site (l'hôte, avec ou sans « www. »), http(s), pas
 * un fichier (pdf, image), pas l'accueil lui-même ; rangées « contact » d'abord, puis « impressum », puis « à propos ».
 */
export function pagesUtiles(html: string, accueil: string, max = PAGES_MAX - 1): string[] {
  const hote = hoteDe(accueil);
  if (!hote) return [];
  const trouvees: { url: string; rang: number; ordre: number }[] = [];
  let ordre = 0;
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]{0,400}?)<\/a\s*>/gi)) {
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(m[1])?.[1]?.trim();
    if (!href || /^(?:mailto|tel|javascript|data):/i.test(href) || href.startsWith("#")) continue;
    let u: URL;
    try {
      u = new URL(href.replace(/&amp;/g, "&"), accueil);
    } catch {
      continue;
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") continue;
    if (hoteDe(u.href) !== hote) continue;
    if (/\.(?:pdf|jpe?g|png|gif|svg|webp|zip|docx?|xlsx?|mp4)$/i.test(u.pathname)) continue;
    u.hash = "";
    if (u.pathname === "/" && !u.search) continue;
    // Un chemin mal encodé (« /offre-100%-sur-mesure ») : lu tel quel, jamais une erreur.
    let chemin = u.pathname;
    try {
      chemin = decodeURIComponent(u.pathname);
    } catch {
      // Gardé encodé.
    }
    const quoi = `${chemin.toLowerCase()} ${texteDeLaPage(m[2])}`
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .replace(/\s+/g, "-");
    const rang = PAGES_UTILES.findIndex((re) => re.test(quoi));
    if (rang < 0) continue;
    if (trouvees.some((t) => t.url === u.href)) continue;
    trouvees.push({ url: u.href, rang, ordre: ordre++ });
  }
  return trouvees
    .sort((a, b) => a.rang - b.rang || a.ordre - b.ordre)
    .slice(0, max)
    .map((t) => t.url);
}

/** Les adresses e-mail d'un texte de page (texteDeLaPage : « [at] » et entités déjà remis). */
const EMAIL = /(?<![a-z0-9._%+-])[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?![a-z0-9-])/g;
/** Les suites qui ressemblent à un numéro (comme page.ts). */
const SUITE = /(?:\+|00)?\d[\d\s.\-/()]*\d/g;
/** Les messageries publiques : une adresse là n'est pas « sur un autre domaine que le site » (petits bureaux). */
const MESSAGERIES = new Set([
  "gmail.com", "bluewin.ch", "hispeed.ch", "sunrise.ch", "gmx.ch", "gmx.net", "gmx.com", "outlook.com", "hotmail.com", "hotmail.ch",
  "yahoo.com", "yahoo.fr", "icloud.com", "me.com", "protonmail.com", "proton.me", "netplus.ch", "vtxnet.ch", "swissonline.ch",
]);
/** Les parties d'adresse qui disent l'adresse générale du bureau : préférées. */
const GENERALE = /^(?:info|contact|bureau|office|mail|hello|bonjour|admin|secretariat|atelier|architecture|archi|accueil)$/;
/** Ce qui n'est pas une adresse de contact (images « @2x », adresses d'exemple ou de services techniques). */
const PAS_UNE_ADRESSE = /\.(?:png|jpe?g|gif|svg|webp)$|@(?:\d+x|example\.|domain\.|sentry|wixpress|.*\.wix\.)/;

/** Les e-mails et les numéros d'une page, sans doublon, dans l'ordre de la page. */
export function coordonneesDeLaPage(html: string): { emails: string[]; telephones: string[] } {
  const texte = texteDeLaPage(html);
  const emails = [...new Set([...texte.matchAll(EMAIL)].map((m) => m[0].replace(/\.$/, "")))].filter((e) => isEmail(e) && !PAS_UNE_ADRESSE.test(e));
  // Une suite peut coller deux numéros (« +41260001234 026 000 12 34 », « 021 … / 026 … ») : ses groupes de chiffres sont
  // essayés de proche en proche (comme positionsDuTelephone de page.ts), le plus court numéro complet d'abord.
  const telephones: string[] = [];
  for (const m of texte.matchAll(SUITE)) {
    const groupes = [...m[0].matchAll(/(\+|00)?\s*(\(\s*0\s*\)\s*)?\d+/g)].map((g) => g[0]);
    for (let i = 0; i < groupes.length; i++) {
      let essai = "";
      for (let j = i; j < groupes.length && j < i + 6; j++) {
        essai += ` ${groupes[j]}`;
        const t = telephoneEnregistre(essai.trim());
        if (t) {
          if (!telephones.includes(t)) telephones.push(t);
          i = j;
          break;
        }
      }
    }
  }
  return { emails, telephones };
}

const attendreParDefaut = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * L'étape sans IA pour une fiche prête (preparerLaFiche) : trouve le site (celui de la fiche, ou son adresse évidente pour un
 * bureau), lit ses pages utiles et rend ce qui est vérifié, ce qui est proposé, et ce qui a été essayé. N'écrit rien.
 */
export async function chercherSansIA(p: FichePrete, deps: DependancesSansIA): Promise<ResultatSansIA> {
  const { f, manque, emailDuBureau, localites } = p;
  const maintenant = deps.maintenant ?? Date.now;
  const attendre = deps.attendre ?? attendreParDefaut;
  const fin = maintenant() + ETAPE_SANS_IA_MS;
  const bureau = f.nature === "bureau";
  const pasUnBureau = !bureau;
  const o: OptionsSite = { bureau, localites, localiteDeLaFiche: localityOf(f.address), adresse: f.address };
  const r: ResultatSansIA = { essayes: [], site: null, siteDevine: false, pagesLues: [], email: null, phone: null, refusees: [], motifs: [], siteAVerifier: null };
  const lire = async (url: string): Promise<PageLue | null> => {
    if (maintenant() >= fin) return null;
    let minuterie: ReturnType<typeof setTimeout> | undefined;
    const delai = new Promise<null>((res) => (minuterie = setTimeout(() => res(null), DELAI_ESSAI_MS)));
    try {
      return await Promise.race([deps.lire(url).catch(() => null), delai]);
    } finally {
      clearTimeout(minuterie);
    }
  };

  /** L'accueil porte le nom et la localité de la fiche, et l'adresse finale passe encore la règle du site. */
  const accueilVerifie = (page: PageLue, essai: string, siteCru: string | null): string | null => {
    if (sourceInterdite(page.url) || !isSafePublicUrl(page.url)) return null;
    const final = new URL(page.url).origin + "/";
    if (!estLeSiteDuBureau(final, f.name, siteCru ?? essai, o) && !(siteCru && hoteDe(final) === hoteDe(siteCru))) return null;
    const texte = texteDeLaPage(page.html);
    return nomSurLaPage(texte, f.name, bureau) && localiteSurLaPage(texte, f.address) ? final : null;
  };

  // 1. Le site : celui de la fiche (cru, ou vérifié ici), sinon l'adresse évidente (un bureau seulement).
  let accueil: PageLue | null = null;
  const siteCru = f.website && (f.website_provenance === "manuel" || f.website_provenance === "verifie") && isSafePublicUrl(f.website) && !sourceInterdite(f.website) ? f.website : null;
  if (f.website && isSafePublicUrl(f.website) && !sourceInterdite(f.website)) {
    const origine = new URL(f.website).origin + "/";
    // Un site sans provenance, pour un bureau : il doit passer la règle du site comme dans la recherche payante.
    if (siteCru || estLeSiteDuBureau(origine, f.name, null, o)) {
      const page = await lire(origine);
      const ok = page ? accueilVerifie(page, origine, siteCru ? origine : null) : null;
      if (page && ok) {
        accueil = page;
        r.site = ok;
      }
    }
  } else if (!f.website) {
    for (const essai of adressesEvidentes(f.name, o)) {
      if (maintenant() >= fin) break;
      r.essayes.push(hoteDe(essai) ?? essai);
      const page = await lire(essai);
      const ok = page ? accueilVerifie(page, essai, null) : null;
      if (page && ok) {
        accueil = page;
        r.site = ok;
        r.siteDevine = true;
        r.motifs.push(code("site", "evident_verifie"));
        break;
      }
    }
    if (!r.site && r.essayes.length > 0) r.motifs.push(code("site", "evident_rien"));
    if (r.essayes.length === 0) r.sansEssai = !bureau ? "personne" : nomDePersonneSeul(p.f.name) ? "nom_de_personne" : "nom";
  }
  if (!accueil || !r.site) return r;

  // 2. Les pages : l'accueil, puis les pages utiles qu'il montre.
  const pages: PageLue[] = [accueil];
  r.pagesLues.push(accueil.url);
  for (const url of pagesUtiles(accueil.html, accueil.url)) {
    if (pages.length >= PAGES_MAX || maintenant() >= fin) break;
    await attendre(PAUSE_MEME_SITE_MS);
    const page = await lire(url);
    if (!page || hoteDe(page.url) !== hoteDe(r.site) || sourceInterdite(page.url)) continue;
    pages.push(page);
    r.pagesLues.push(page.url);
  }

  // 3. Les coordonnées, page par page, vérifiées sur la page où elles sont écrites (le site est vérifié : siteDuBureau).
  const domaineDuSite = hoteDe(r.site);
  const proposer = (sorte: "email" | "telephone", valeur: string, url: string, motif: string) => {
    if (r.refusees.filter((x) => x.sorte === sorte).length >= PROPOSITIONS_PAR_SORTE) return;
    if (r.refusees.some((x) => x.sorte === sorte && x.valeur === valeur)) return;
    r.refusees.push({ sorte, valeur, url, motif });
  };
  const candidatsEmail: { valeur: string; page: PageLue }[] = [];
  const candidatsTel: { valeur: string; page: PageLue }[] = [];
  for (const page of pages) {
    const { emails, telephones } = coordonneesDeLaPage(page.html);
    for (const e of emails) if (!candidatsEmail.some((c) => c.valeur === e)) candidatsEmail.push({ valeur: e, page });
    for (const t of telephones) if (!candidatsTel.some((c) => c.valeur === t)) candidatsTel.push({ valeur: t, page });
  }

  if (manque.includes("email")) {
    // L'adresse générale du bureau d'abord, puis celles du domaine du site, puis les autres.
    const rang = (e: string) => {
      const [local, domaine] = e.split("@");
      const duSite = domaine === domaineDuSite || (domaineDuSite !== null && domaine.endsWith(`.${domaineDuSite}`));
      return (GENERALE.test(local) ? 0 : 2) + (duSite ? 0 : 1);
    };
    for (const { valeur, page } of [...candidatsEmail].sort((a, b) => rang(a.valeur) - rang(b.valeur))) {
      // Une personne : jamais l'adresse générale de son bureau (déjà sur la fiche du bureau) ; ni gardée ni proposée.
      if (valeur === emailDuBureau) continue;
      const domaine = valeur.split("@")[1];
      const duBureau = adresseDuDomaineDuBureau(valeur, f.name, o);
      const duSite = domaine === domaineDuSite || (domaineDuSite !== null && domaine.endsWith(`.${domaineDuSite}`)) || duBureau;
      const ex = examinerLaPage({ html: page.html, nom: f.name, sorte: "email", valeur, siteDuBureau: true, adresse: f.address, adresseDuDomaineDuBureau: duBureau, bureau });
      if ("refus" in ex) {
        if (ex.refus !== "absente" && ex.refus !== "fax") proposer("email", valeur, page.url, ex.refus);
        continue;
      }
      if (!duSite && !MESSAGERIES.has(domaine)) {
        proposer("email", valeur, page.url, "autre_domaine");
        continue;
      }
      if (!r.email) r.email = { valeur, url: page.url, type: ex.confiance === "haute" ? "site_du_bureau" : "site_non_confirme", confiance: ex.confiance };
      break;
    }
  }

  if (manque.includes("telephone")) {
    // Le numéro fixe d'abord, dans l'ordre des pages (contact avant le reste).
    const tries = [...candidatsTel].sort((a, b) => Number(estUnMobile(a.valeur)) - Number(estUnMobile(b.valeur)));
    for (const { valeur, page } of tries) {
      if (!telephoneSuisse(valeur)) continue;
      const ex = examinerLaPage({ html: page.html, nom: f.name, sorte: "telephone", valeur, siteDuBureau: true, adresse: f.address, bureau });
      // Hors d'un bureau, un mobile n'est gardé que confirmé sur le site (« haute ») ; sinon ni gardé ni proposé (il peut être privé).
      if (pasUnBureau && estUnMobile(valeur) && ("refus" in ex || ex.confiance !== "haute")) continue;
      if ("refus" in ex) {
        if (ex.refus !== "absente" && ex.refus !== "fax") proposer("telephone", valeur, page.url, ex.refus);
        continue;
      }
      r.phone = { valeur, url: page.url, type: ex.confiance === "haute" ? "site_du_bureau" : "site_non_confirme", confiance: ex.confiance };
      break;
    }
  }
  // Ce qui a été gardé ne se propose pas (un même numéro refusé sur une page, gardé sur une autre).
  r.refusees = r.refusees.filter((x) => !(x.sorte === "email" && x.valeur === r.email?.valeur) && !(x.sorte === "telephone" && x.valeur === r.phone?.valeur));

  // 4. La preuve forte d'un site deviné : la rue de la fiche, écrite sur une des pages lues. Sans elle, rien n'est gardé :
  // le site, l'e-mail et le téléphone lus deviennent des propositions, et l'IA part comme si rien n'avait été trouvé.
  if (r.siteDevine && !pages.some((pg) => rueSurLaPage(texteDeLaPage(pg.html), f.address))) {
    const doute = "devine_a_verifier";
    const site = r.site;
    r.refusees = [
      { sorte: "site", valeur: site, url: accueil.url, motif: doute },
      ...(r.email ? [{ sorte: "email" as const, valeur: r.email.valeur, url: r.email.url, motif: doute }] : []),
      ...(r.phone ? [{ sorte: "telephone" as const, valeur: r.phone.valeur, url: r.phone.url, motif: doute }] : []),
      ...r.refusees,
    ];
    r.siteAVerifier = site;
    r.site = null;
    r.siteDevine = false;
    r.email = null;
    r.phone = null;
    r.motifs = r.motifs.map((m) => (m === code("site", "evident_verifie") ? code("site", "evident_a_verifier") : m));
  }
  return r;
}
