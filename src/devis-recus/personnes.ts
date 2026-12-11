import { CFC_GROUPS } from "@/lib/referentiels";

// Les données de personnes d'un devis reçu (lot « devis reçus », « Devis à comparer ») : ce qui se garde, et sous quelle
// forme. Module pur.
//
// La méthode (relectures du 11.12.2026) : des FORMES FERMÉES partout où c'est possible, un filet par motifs seulement sur le
// texte libre qui reste nécessaire.
//   - Le numéro du devis : un jeton strict (numeroDuDevis), ou rien ; jamais un téléphone, un numéro AVS ni un IBAN.
//   - La localité de l'entreprise et la commune du chantier : un nom de la liste officielle des localités (npa_localites,
//     répertoire de swisstopo), lue par le serveur et passée ici (communeSure) ; sans cette liste, rien.
//   - L'objet : plus de texte libre ; une liste de mots choisis dans une liste fermée (NATURES_TRAVAUX), et le libellé que
//     voit le patron est composé par le code (libelleDuDevis).
//   - Les raisons (pas un devis, ligne illisible) et les notes : des valeurs fermées mises en phrases par le code.
//   - L'entreprise émettrice : sa raison sociale passe par le filet ; une civilité ou un nom connu la remplace par
//     ENTREPRISE_NON_LUE, avec une note.
//   - Le texte libre qui reste (titres, désignations, compléments, travaux, unités, numéros de position, libellés
//     d'information, texte d'une ligne illisible) : la consigne interdit les personnes, et sansPersonne() passe sur TOUS ces
//     champs, avec les noms connus (le patron, l'équipe).
// Les noms connus ne sont retirés mot par mot que s'ils ne sont pas des mots courants : « Pierre naturelle », « laine de
// roche », « bardage bois » restent intacts même si l'équipe compte un Pierre, une Roche ou un Bois ; « Pierre Roche » (le
// prénom et le nom qui se suivent, dans un ordre ou l'autre) est retiré.
// Le risque qui reste, accepté : un nom nu inconnu (sans civilité, sans libellé « Contact : ») au milieu d'une désignation,
// que ni la consigne ni le filet n'auraient arrêté. Il resterait dans une table privée, lue par les administrateurs
// seulement, jamais montrée à un client ni reprise dans un devis (« Préparer mon devis » n'emploie que les mots du patron).

/** Les natures de travaux reconnues (d'après les groupes CFC de src/lib/referentiels.ts et les ouvrages de la bibliothèque). */
export const NATURES_TRAVAUX = [
  "travaux préparatoires", "démolition", "échafaudage", "terrassement", "maçonnerie", "béton armé", "charpente", "ossature bois",
  "dalle bois", "couverture", "ferblanterie", "étanchéité", "façade", "isolation", "fenêtres", "fenêtres de toit",
  "portes extérieures", "portes intérieures", "stores", "volets", "pergola", "véranda", "vitrerie", "électricité", "chauffage",
  "ventilation", "sanitaire", "cuisine", "ascenseur", "plâtrerie", "cloisons", "plafonds", "serrurerie", "menuiserie",
  "escaliers", "chapes", "revêtements de sol", "parquet", "carrelage", "pierre naturelle", "peinture intérieure",
  "peinture extérieure", "nettoyage", "aménagements extérieurs", "autre",
] as const;
export type NatureTravaux = (typeof NATURES_TRAVAUX)[number];

/** Les natures lues : seulement des valeurs de la liste, sans doublon, six au plus (les premières : les plus importantes). */
export function naturesLues(v: unknown): NatureTravaux[] {
  const liste = Array.isArray(v) ? v : [];
  return [...new Set(liste.filter((x): x is NatureTravaux => typeof x === "string" && (NATURES_TRAVAUX as readonly string[]).includes(x)))].slice(0, 6);
}

/** Ce que garde un devis dont la raison sociale ne se lit pas, ou nommait une personne connue (la base exige un texte). */
export const ENTREPRISE_NON_LUE = "Entreprise non lue";

// ---------------------------------------------------------------------------------------------------------------------------
// Les mots courants : un nom connu qui en est un n'est pas retiré seul.

/** Un mot comparable : minuscules, sans accents. */
export const motComparable = (m: string) => m.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * Les mots courants de la construction et de la langue qui sont aussi des noms de famille ou des prénoms fréquents en Suisse
 * romande, plus les mots des groupes CFC et des natures de travaux. Le serveur y ajoute les mots des désignations de la
 * bibliothèque de l'entreprise (motsDesDesignations).
 */
const MOTS_COURANTS_DE_BASE = [
  "pierre", "roche", "bois", "blanc", "blanche", "noir", "rouge", "vert", "gris", "brun", "mur", "murs", "porte", "portes", "fenetre",
  "toit", "sol", "plafond", "carre", "lac", "mont", "pont", "champ", "champs", "pre", "fontaine", "chene", "sapin", "meleze", "frene",
  "hetre", "noyer", "fer", "acier", "verre", "sable", "gravier", "terre", "eau", "vent", "soleil", "neige", "maison", "cour",
  "jardin", "marche", "chapelle", "eglise", "chateau", "moulin", "grange", "ferme", "bonjour", "martin", "michel", "rose",
  "vigne", "vignes", "foret", "bosquet", "rocher", "colline", "riviere", "ruisseau", "port", "place", "ville", "village", "faure",
  "lefebvre", "petit", "grand", "jeune", "vieux", "neuf", "bon", "bel", "beau", "belle", "joli", "doux", "fort", "long", "court",
  "fournier", "boulanger", "charpentier", "menuisier", "macon", "couvreur", "peintre", "serrurier", "meunier", "berger", "fabre",
  "chevalier", "renard", "loup", "lion", "coq", "pinson", "merle", "corbeau", "colombe", "agneau", "mouton", "boeuf", "vache",
  "paris", "france", "suisse", "romand", "romande", "lausanne", "geneve", "fribourg", "neuchatel", "vaud", "valais", "jura",
  "angle", "coin", "bord", "rive", "cote", "haut", "bas", "milieu", "centre", "nord", "sud", "est", "ouest", "lumiere", "ombre",
];

const motsDe = (t: string) => motComparable(t).split(/[^a-z0-9]+/).filter((m) => m.length >= 3);

/** Les mots des désignations (la bibliothèque de l'entreprise), pour la garde des mots courants. */
export function motsDesDesignations(designations: Iterable<string>): Set<string> {
  const s = new Set<string>();
  for (const d of designations) for (const m of motsDe(d)) s.add(m);
  return s;
}

/** La garde de base : mots courants, mots des groupes CFC, mots des natures de travaux. */
export const MOTS_COURANTS: ReadonlySet<string> = new Set([
  ...MOTS_COURANTS_DE_BASE,
  ...CFC_GROUPS.flatMap((g) => [g.label, ...g.codes.map((c) => c.label)]).flatMap(motsDe),
  ...NATURES_TRAVAUX.flatMap(motsDe),
]);

// ---------------------------------------------------------------------------------------------------------------------------
// Le filet sur le texte libre.

const CIVILITE = String.raw`(?:M|MM|Mr|Mrs|Ms|Mme|Mmes|Mlle|Mlles|Monsieur|Messieurs|Madame|Mesdames|Mademoiselle|Famille|Fam|Herr|Herrn|Frau|Hr|Fr|Sig|Sig\.ra|Signor|Signora|Sgr|Dr|Prof|Me|Maître)\.?`;
const NOM = String.raw`(?:(?:de|du|des|da|di|dos|das|van|von|le|la|del|della)\s+)?\p{Lu}[\p{L}'’-]*`;
/** Une civilité, avec ou sans point, suivie d'un à trois noms : « M Dupont », « Mme. Rossi », « Herrn Meier », « M. de Pury ». */
const PERSONNE = new RegExp(String.raw`(?<![\p{L}])${CIVILITE}\s+(?:(?:et|&)\s+${CIVILITE}\s+)?${NOM}(?:\s+${NOM}){0,2}`, "gu");
/**
 * Les libellés qui annoncent une personne. Avec deux-points (« Contact : pierre martin »), les mots qui suivent sont retirés
 * jusqu'à la ponctuation, quelle que soit leur casse ; sans deux-points, seulement « chez », « attn », « à l'attention de »,
 * suivis d'un nom à majuscule (« chez les Rossi », « Chez M Dupont »). « client » ou « responsable » sans deux-points sont
 * des mots du métier (« fourniture du client », « responsable du chantier »).
 */
const LIBELLES_AVEC_DEUX_POINTS =
  /\b(?:contact|interlocut(?:eur|rice)|vendeu(?:r|se)|repr[ée]sentant(?:e)?|responsable|chef de projet|conducteur de travaux|affaire trait[ée]e par|trait[ée]e? par|client|cliente|ma[îi]tre d'ouvrage|destinataire|propri[ée]taire|g[ée]rant(?:e)?|personne de contact|ansprechpartner)\s*:\s*/giu;
const MOTS_APRES_DEUX_POINTS = /(?:\p{L}\.?\s*-\s*)?[\p{L}'’.-]+(?:\s+[\p{L}'’.-]+){0,3}/uy;
const LIBELLES_SANS_DEUX_POINTS = /\b(?:chez|attn|[àa] l'attention de|c\/o)\s+(?:(?:les|la famille|famille)\s+)?/giu;
const NOMS_APRES = new RegExp(String.raw`(?:${CIVILITE}\s+)?${NOM}(?:\s+${NOM}){0,3}`, "uy");

function remplacerApresLibelles(t: string, libelles: RegExp, noms: RegExp): string {
  let sortie = "";
  let i = 0;
  for (const m of t.matchAll(libelles)) {
    const fin = m.index + m[0].length;
    if (fin < i) continue;
    noms.lastIndex = fin;
    const n = noms.exec(t);
    if (!n || !n[0].trim()) continue;
    sortie += `${t.slice(i, fin)}[personne]`;
    i = fin + n[0].length;
  }
  return sortie + t.slice(i);
}

/** Les téléphones suisses (« 079/123.45.67 », « +41 (0)21 123 45 67 ») et étrangers (« +33 6 12 34 56 78 », « +49 170 1234567 »). */
const TELEPHONE_SUISSE = /(?:\+\s?41|0041|\(0\)|\b0)\s?(?:\(0\)\s?)?\d{2}\s?[\s./-]?\s?\d{3}\s?[\s./-]?\s?\d{2}\s?[\s./-]?\s?\d{2}\b/g;
const TELEPHONE_ETRANGER = /(?:\+|\b00)\s?(?!41\b)\d{1,3}[\s./-]?(?:\(0\)\s?)?\d{1,4}(?:[\s./-]?\d{2,4}){2,5}\b/g;
/** Les e-mails, même écrits avec des espaces ou « (at) ». */
const EMAIL = /[\w.+-]+\s*(?:@|\(\s*at\s*\)|\[\s*at\s*\])\s*[\w-]+(?:\s*(?:\.|\(\s*dot\s*\))\s*[\w-]+)+/gi;
const WEB = /\b(?:https?:\/\/|www\.)[^\s|,;]+/gi;
/** Un IBAN (« CH93 0076 2011 6238 5295 7 ») et un numéro AVS (« 756.1234.5678.97 »). */
const IBAN = /\b(?:CH|LI|FR|DE|IT|AT|BE|LU|NL|ES|PT|GB)\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,3})?\b/g;
const AVS = /\b756[.\s]?\d{4}[.\s]?\d{4}[.\s]?\d{2}\b/g;
/** Les références de projet, de dossier, de client : « Réf. DUPONT-12345 », « Projet : … », « 12345-Nom-Commune ». */
const REFERENCE_LIBELLE =
  /\b(?:r[ée]f(?:[ée]rence)?s?|votre r[ée]f[ée]rence|notre r[ée]f[ée]rence|projet|dossier|affaire|commande client)\b\.?\s*(?:n[°o]\.?\s*)?(?::\s*[^\s,;|]+|[^\s,;|]*\d[^\s,;|]*)/giu;
/**
 * Une référence collée, seulement sous les deux formes vues : un numéro puis deux mots à majuscule (« 12345-Nom-Commune »),
 * ou un nom en capitales puis un numéro (« DUPONT-12345 »). « DN 100-ABC » et « 123-Alu » ne sont pas des références.
 */
const REFERENCE_COLLEE = /\b(?:\d{3,}[-_]\p{Lu}\p{Ll}{2,}[-_]\p{Lu}[\p{L}\d._-]*|\p{Lu}{4,}[-_]\d{4,}[\p{L}\d._-]*)/gu;
/**
 * Une rue et son numéro, noms complets ou abrégés (« Ch. des Vignes 14bis », « Av. de la Gare 3 », « Rte du Lac 2a ») ; le
 * numéro n'est pas suivi d'une unité (« chemin de câbles 60 mm » n'est pas une adresse).
 */
const RUE =
  /\b(?:rue|ruelle|route|rte|chemin|ch|avenue|av|boulevard|bd|place|pl|impasse|imp|allée|quai|sentier|promenade|strasse|str|gasse|weg|via)\b\.?\s+[^,|;\n\d]{1,40}?\s\d{1,4}\s?(?:bis|ter|[a-z])?\b(?!\s?(?:mm|cm|m|m2|m²|m3|m³|kg|t|%|x|×|pce|pces|pièces?|pcs|h|l|kw|w)\b)/giu;
/**
 * Une rue sans numéro, ou abrégée et suivie d'une virgule : le mot de rue, un article (« de », « des », « de la »…) puis un nom
 * à majuscule (« Chemin des Vignes », « Ch. des Vignes, 1000 Ville »). Un nom en minuscule (« chemin de câbles ») n'en est pas une.
 */
const MOTS_DE_RUE = ["rue", "ruelle", "route", "rte", "chemin", "ch", "avenue", "av", "boulevard", "bd", "place", "impasse", "allée", "quai", "sentier", "promenade"];
const RUE_SANS_NUMERO = new RegExp(
  String.raw`\b(?:${MOTS_DE_RUE.map((m) => `[${m[0].toUpperCase()}${m[0]}]${m.slice(1)}`).join("|")})\b\.?\s+(?:de la|de l'|de|du|des|d')\s*\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+)?`,
  "gu",
);

/** Un texte sans accents, de même longueur (une lettre pour une lettre) : les positions trouvées valent pour l'original. */
function sansAccents(t: string): string {
  return Array.from(t, (ch) => {
    const b = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
    return b.length === ch.length ? b : ch;
  }).join("");
}

const PARTICULES = new Set(["de", "du", "des", "da", "di", "dos", "das", "van", "von", "le", "la", "del", "della"]);
const echapper = (m: string) => m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Les motifs d'une personne connue : son nom complet, dans un ordre ou l'autre (« Pierre Roche », « Roche Pierre »,
 * « Jean Da Costa Exemple », « Da Costa Exemple Jean ») ; et chacun de ses mots seul, sauf les mots courants.
 */
function motifsDUnNom(personne: string, motsCourants: ReadonlySet<string>): RegExp[] {
  const mots = sansAccents(personne).split(/[\s,]+/).filter(Boolean);
  const pleins = mots.filter((m) => !PARTICULES.has(m.toLowerCase()) && m.length >= 2);
  if (pleins.length === 0) return [];
  const motifs: RegExp[] = [];
  const suite = (ms: string[]) => ms.map(echapper).join("\\s+");
  if (mots.length >= 2) {
    motifs.push(new RegExp(`(?<![\\p{L}\\d])${suite(mots)}(?![\\p{L}\\d])`, "giu"));
    motifs.push(new RegExp(`(?<![\\p{L}\\d])${suite([...mots.slice(1), mots[0]])}(?![\\p{L}\\d])`, "giu"));
    motifs.push(new RegExp(`(?<![\\p{L}\\d])${suite([mots[0], mots[mots.length - 1]])}(?![\\p{L}\\d])`, "giu"));
  }
  for (const m of pleins) {
    if (m.length >= 3 && !motsCourants.has(motComparable(m))) motifs.push(new RegExp(`(?<![\\p{L}\\d])${echapper(m)}(?![\\p{L}\\d])`, "giu"));
  }
  return motifs;
}

/** Les noms connus retirés d'un texte, sans tenir compte des majuscules ni des accents. */
function sansNoms(texte: string, personnes: readonly string[], motsCourants: ReadonlySet<string>): string {
  let t = texte;
  for (const p of personnes) {
    for (const motif of motifsDUnNom(p, motsCourants)) {
      const trouves = [...sansAccents(t).matchAll(motif)].reverse();
      for (const m of trouves) t = `${t.slice(0, m.index)}[personne]${t.slice(m.index + m[0].length)}`;
    }
  }
  return t;
}

export type OptionsFilet = { personnes?: readonly string[]; motsCourants?: ReadonlySet<string> };

/**
 * Le texte libre sans ce qui nommerait une personne : e-mail, site, IBAN, numéro AVS, téléphone (suisse ou étranger),
 * libellé (« Contact : ») et ce qui suit, civilité et noms, référence de projet, rue (avec ou sans numéro), noms connus.
 * Remplacé par « [personne] », « [adresse] », « [téléphone] », « [site] », « [compte] » ou « [référence] ».
 */
export function sansPersonne(texte: string, personnes: readonly string[] = [], motsCourants: ReadonlySet<string> = MOTS_COURANTS): string {
  let t = texte
    .replace(EMAIL, "[adresse]")
    .replace(WEB, "[site]")
    .replace(IBAN, "[compte]")
    .replace(AVS, "[compte]")
    .replace(TELEPHONE_SUISSE, "[téléphone]")
    .replace(TELEPHONE_ETRANGER, "[téléphone]");
  t = remplacerApresLibelles(t, LIBELLES_AVEC_DEUX_POINTS, MOTS_APRES_DEUX_POINTS);
  t = remplacerApresLibelles(t, LIBELLES_SANS_DEUX_POINTS, NOMS_APRES);
  t = t
    .replace(PERSONNE, "[personne]")
    .replace(REFERENCE_LIBELLE, "[référence]")
    .replace(REFERENCE_COLLEE, "[référence]")
    .replace(RUE, "[adresse]")
    .replace(RUE_SANS_NUMERO, "[adresse]");
  return sansNoms(t, personnes, motsCourants).replace(/\s+/g, " ").trim();
}

/** Le texte contient-il une marque du filet ? */
export const aUneMarque = (t: string) => /\[(personne|adresse|téléphone|site|compte|référence)\]/.test(t);

// ---------------------------------------------------------------------------------------------------------------------------
// Les formes fermées.

/** Contient-il un des noms connus ? */
export function contientUnNom(texte: string, personnes: readonly string[], motsCourants: ReadonlySet<string> = MOTS_COURANTS): boolean {
  return sansNoms(texte, personnes, motsCourants) !== texte;
}

/**
 * Le numéro du devis : un jeton strict (lettres, chiffres, tiret, point, barre), coupé au premier espace après un éventuel
 * « N° », 30 caractères au plus, avec au moins un chiffre ; des groupes de chiffres séparés d'espaces sont recollés
 * (« 2026 0117 »). Pas quatre lettres de suite (un mot, peut-être un nom), pas un nom connu, pas un téléphone, un numéro AVS
 * ou un IBAN : rien.
 */
export function numeroDuDevis(t: string, personnes: readonly string[] = []): string | null {
  const brut = t.trim();
  if (/\b756[.\s]?\d{4}[.\s]?\d{4}[.\s]?\d{2}\b/.test(brut) || new RegExp(IBAN.source).test(brut)) return null;
  if (new RegExp(TELEPHONE_SUISSE.source).test(brut) || new RegExp(TELEPHONE_ETRANGER.source).test(brut)) return null;
  let s = brut.replace(/^(?:offre|devis|soumission|n[°o]\.?|no\.?|nr\.?|#|:|\s)+/i, "").trim();
  if (/^\d+(?: \d+)+(?:\s|$)/.test(s)) s = s.replace(/^(\d+(?: \d+)+).*$/, "$1").replace(/ /g, "");
  const jeton = s.split(/\s/)[0] ?? "";
  if (!/^[A-Za-z0-9][A-Za-z0-9./-]{0,29}$/.test(jeton) || !/\d/.test(jeton)) return null;
  if (/\p{L}{4,}/u.test(jeton)) return null;
  // Dix chiffres ou plus d'un seul tenant qui commencent par 0 : un téléphone collé.
  if (/^0\d{9,}$/.test(jeton.replace(/[./-]/g, ""))) return null;
  if (contientUnNom(jeton, personnes, new Set())) return null;
  return jeton;
}

/**
 * Un nom de commune seul, pris dans la liste officielle des localités (`localites` : leurs noms comparables, lus par le
 * serveur dans npa_localites) ; le numéro postal devant est retiré. Sans la liste, ou un nom qui n'y est pas : rien.
 */
export function communeSure(t: string, localites: ReadonlySet<string> | null | undefined): string | null {
  if (!localites || localites.size === 0) return null;
  const s = t.trim().replace(/^(?:CH-)?\d{4}\s+/i, "").replace(/\s+/g, " ");
  if (!s || s.length > 60 || /\d/.test(s)) return null;
  return localites.has(cleDeLocalite(s)) ? s : null;
}

/** La clé comparable d'une localité (comme public.cle_texte : minuscules, sans accents, espaces simples). */
export const cleDeLocalite = (s: string) => motComparable(s).replace(/[^a-z0-9]+/g, " ").trim();

/** La raison sociale : passée par le filet ; une personne nommée (civilité, libellé, nom connu) la remplace par ENTREPRISE_NON_LUE. */
export function entrepriseSure(t: string, personnes: readonly string[], motsCourants: ReadonlySet<string> = MOTS_COURANTS): { entreprise: string; note: string | null } {
  const brut = t.replace(/\s+/g, " ").trim();
  if (!brut) return { entreprise: ENTREPRISE_NON_LUE, note: "entreprise non lue sur le devis" };
  const filtre = sansPersonne(brut, personnes, motsCourants);
  if (/\[personne\]/.test(filtre)) return { entreprise: ENTREPRISE_NON_LUE, note: "entreprise non gardée : elle nommait une personne" };
  const net = filtre.replace(/\[(adresse|téléphone|site|compte|référence)\]/g, "").replace(/[\s,;:|-]+$/u, "").replace(/\s+/g, " ").trim();
  return net ? { entreprise: net.slice(0, 200), note: null } : { entreprise: ENTREPRISE_NON_LUE, note: "entreprise non lue sur le devis" };
}
