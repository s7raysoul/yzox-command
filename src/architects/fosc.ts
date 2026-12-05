// La Feuille officielle suisse du commerce (FOSC), lue par le CODE, gratuitement, par le n° IDE (lot « recherche qui trouve »,
// 4.12.2026). C'est la source officielle de ce que le registre du commerce publie sur une entreprise : capital, inscription,
// personnes inscrites avec leur fonction, leurs parts et leur signature.
//
// Pourquoi elle, et pas l'extrait cantonal (relevé du 4.12.2026, docs/sources.md) :
//   - l'extrait cantonal (Fribourg, Genève, Neuchâtel) est une page publique par n° IDE, mais c'est une application qui se
//     remplit dans le navigateur : la page seule est vide, et son service de données refuse toute lecture hors navigateur
//     (réponse 403). On s'arrête là : on ne contourne pas. L'IA ne peut pas la lire non plus (la lecture de page ne lance pas
//     le JavaScript). Vaud : prestations.vd.ch, jamais ouvert ;
//   - la FOSC a une interface officielle (amtsblattportal.ch, SECO) : « The API is freely accessible for anyone to use »
//     (https://amtsblattportal.ch/docs/api/, 1.1 Terms of use). Elle couvre les publications depuis septembre 2018 : une
//     entreprise sans changement depuis n'y a rien (alors : « non trouvé »).
//
// Usage sobre : seulement à la demande (« Tout chercher sur ce bureau »), une liste et quatre publications au plus, l'une après
// l'autre, avec un délai court. L'adresse du service est fixe ; le n° IDE est revérifié (CHE-123.456.789) avant d'entrer dans
// l'adresse. Rien ne lève : une erreur rend null.
//
// Données personnelles : le texte publié dit l'origine et le domicile de chaque personne (« Dupont Jean, de Bulle, à Pully »),
// parfois sa nationalité ou sa date de naissance. Le code les retire AVANT que le texte n'aille à l'IA ou dans la base
// (texteFoscSansPrive) : chaque morceau entre virgules qui commence par « de », « à », « von », « in »… est retiré, et une phrase
// où il reste un texte privé (textePrive) est retirée entière. Aucun import de Next (fonctions Netlify).

import { XMLParser } from "fast-xml-parser";
import { USER_AGENT } from "@/collectors/http";
import { phraseSansLieux } from "./personnes-registre";
import { sansOrigineNiDomicile, textePrive } from "./texte-prive";

export const FOSC_API = "https://amtsblattportal.ch/api/v1/publications";
/** Publications lues au plus (les plus récentes, plus l'inscription si elle est plus ancienne). */
export const FOSC_PUBLICATIONS_MAX = 4;
/** Texte gardé au plus par publication, une fois nettoyé. */
export const FOSC_TEXTE_MAX = 1_500;
export const FOSC_DELAI_MS = 8_000;
/** Une page XML lue au plus (une publication fait quelques kilo-octets). */
const TAILLE_MAX = 300_000;

export type PublicationFosc = {
  /** Date de publication (AAAA-MM-JJ). */
  date: string;
  /** « inscription », « modification », « radiation » ou « autre ». */
  genre: "inscription" | "modification" | "radiation" | "autre";
  /** Le texte publié, sans origine, domicile, nationalité, date de naissance ni adresse de rue. */
  texte: string;
  /** L'adresse publique de la publication (XML officiel). */
  url: string;
};

/** Une information tirée d'une publication : sa date de publication et son adresse. */
export type ReferenceFosc = { date: string; url: string };

export type LectureFosc = {
  /**
   * « lue » : au moins une publication lue pour ce n° IDE ; « aucune » : le service a répondu, rien depuis septembre 2018 ;
   * « muette » : le service n'a pas répondu (erreur, délai, réponse illisible).
   */
  etat: "lue" | "aucune" | "muette";
  /** Le capital nominal (« CHF 20 000 ») de la publication la plus récente qui le donne, avec cette publication ; ou null. */
  capital: (ReferenceFosc & { valeur: string }) | null;
  /** L'inscription (sa publication ; « journal » : la date d'inscription au registre), si elle date d'après septembre 2018. */
  inscription: (ReferenceFosc & { journal: string }) | null;
  /** Une radiation publiée, ou null. */
  radiation: ReferenceFosc | null;
  /** Le dernier événement de faillite publié (prononcée, révoquée, suspendue, clôturée, ou à lire), ou null. */
  faillite: (ReferenceFosc & { etat: EtatFaillite }) | null;
  /** Les publications, la plus récente d'abord. */
  publications: PublicationFosc[];
};

const MUETTE: LectureFosc = { etat: "muette", capital: null, inscription: null, radiation: null, faillite: null, publications: [] };
const AUCUNE: LectureFosc = { ...MUETTE, etat: "aucune" };

export type DependancesFosc = { fetch?: typeof fetch };

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", removeNSPrefix: true, htmlEntities: true, parseTagValue: false });

/** CHE123456789, CHE-123.456.789 → CHE-123.456.789 ; sinon null. */
export function ideFosc(uid: string | null | undefined): string | null {
  const m = /^CHE-?(\d{3})\.?(\d{3})\.?(\d{3})$/.exec((uid ?? "").trim());
  return m ? `CHE-${m[1]}.${m[2]}.${m[3]}` : null;
}

/**
 * Le texte d'une publication sans rien de privé : chaque phrase passe par phraseSansLieux (personnes-registre.ts : seuls le
 * nom, le prénom, la fonction, les parts et la signature restent) ; une phrase où il reste un texte privé est retirée entière.
 * Le but de l'entreprise (déjà lu au registre ouvert) est retiré aussi, pour faire court.
 */
export function texteFoscSansPrive(brut: string): string {
  const texte = brut.replace(/<[^>]*>/g, " ").replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
  // Les phrases : coupées sur « . » ou « ; » suivi d'un espace et d'une majuscule, jamais après une abréviation (« St. Gallen »,
  // « Ste. Croix », « S. Antonino », « Dr. ») ; pas dans « CHF 20'000.00 » ni « S.A. ».
  const brutes = texte.split(/(?<=[.;])\s+(?=[A-ZÀ-ÜÉ])/u);
  const phrases: string[] = [];
  for (const b of brutes) {
    const avant = phrases[phrases.length - 1];
    if (avant !== undefined && /(?:^|[\s(,])(?:St|Ste|Sta|S|Sto|Dr|Prof|Me|Mme|Mlle|M|Hr|Fr)\.$/.test(avant)) phrases[phrases.length - 1] = `${avant} ${b}`;
    else phrases.push(b);
  }
  const gardees: string[] = [];
  for (const phrase of phrases) {
    if (/^(?:But|Zweck|Scopo)\s*:/i.test(phrase)) continue;
    // Une parenthèse qui dit un lieu ou une année (« Exemplo Jean (de Bulle, à Pully) », « (Pully) », « (1975) ») est retirée
    // AVANT de couper aux virgules : sinon « (de Bulle, » resterait collé au nom.
    const sansParentheses = phrase
      .replace(/\s*\((?:de|d['’]|du|des|von|vom|da|di|à|a|au|aux|in)\s[^)]*\)/giu, "")
      .replace(/\s*\(\p{Lu}[\p{L}\s.'’-]*\)/gu, "")
      .replace(/\s*\(\s*(?:19|20)\d{2}\s*\)/g, "");
    const propre = phraseSansLieux(sansOrigineNiDomicile(sansParentheses)).replace(/\s+([.;])$/, "$1");
    if (!propre || textePrive(propre)) continue;
    gardees.push(/[.;]$/.test(propre) ? propre : `${propre}.`);
  }
  return gardees.join(" ").slice(0, FOSC_TEXTE_MAX).trim();
}

/** 20000.00 → « CHF 20 000 » (la devise dite par le texte, CHF sinon). */
export function capitalLisible(nominal: unknown, texte: string): string | null {
  const n = Number(String(nominal ?? "").trim());
  if (!Number.isFinite(n) || n <= 0 || n > 1e12) return null;
  const devise = /\bCapital(?:e)?\s*(?:social|-actions)?\s*:\s*(CHF|EUR|USD|GBP)\b|\bKapital\s*:\s*(CHF|EUR|USD|GBP)\b/i.exec(texte);
  const d = (devise?.[1] ?? devise?.[2] ?? "CHF").toUpperCase();
  // La partie entière (jamais arrondie : 20 000,50 reste « 20 000,50 »), puis les centimes s'il y en a.
  const centimes = Math.round(n * 100);
  const entier = Math.trunc(centimes / 100);
  const reste = centimes % 100;
  const chiffres = String(entier).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${d} ${chiffres}${reste ? `,${String(reste).padStart(2, "0")}` : ""}`;
}

/** Lit une adresse fixe du service, avec un délai et une taille bornés ; null en cas d'erreur. */
async function lire(url: string, deps: DependancesFosc): Promise<string | null> {
  try {
    const r = await (deps.fetch ?? fetch)(url, { headers: { Accept: "application/xml", "User-Agent": USER_AGENT }, redirect: "error", signal: AbortSignal.timeout(FOSC_DELAI_MS) });
    if (!r.ok) return null;
    const t = await r.text();
    return t.length > TAILLE_MAX ? null : t;
  } catch {
    return null;
  }
}

type Noeud = Record<string, unknown>;
const objet = (v: unknown): Noeud => (v && typeof v === "object" && !Array.isArray(v) ? (v as Noeud) : {});
const liste = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const texteDe = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

/** Les identifiants (et sous-rubriques) des publications du registre du commerce pour ce n° IDE, les plus récentes d'abord. */
export function publicationsDeLaListe(xml: string): { id: string; sousRubrique: string; date: string }[] {
  const racine = objet(objet(parser.parse(xml))["bulk-export"]);
  return liste(racine.publication)
    .map((p) => {
      const meta = objet(objet(p).meta);
      return { id: texteDe(meta.id), sousRubrique: texteDe(meta.subRubric), date: texteDe(meta.publicationDate) };
    })
    .filter((p) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(p.id) && /^\d{4}-\d{2}-\d{2}$/.test(p.date))
    .sort((a, b) => b.date.localeCompare(a.date));
}

const GENRES: Record<string, PublicationFosc["genre"]> = { HR01: "inscription", HR02: "modification", HR03: "radiation" };

/**
 * Une publication lue : seulement si elle concerne CE n° IDE (une fusion peut citer une autre entreprise). Rend le texte
 * nettoyé, le capital (structuré) et la date du journal.
 */
/**
 * Une faillite publiée : « prononcee » (la société est dissoute par suite de faillite), « revoquee » (le jugement de faillite
 * est annulé), « suspendue » (la procédure est suspendue faute d'actif), « cloturee », ou « a_lire » (une publication de
 * faillite que le code ne sait pas classer : on renvoie à la publication).
 */
export type EtatFaillite = "prononcee" | "revoquee" | "suspendue" | "cloturee" | "a_lire";

type PublicationLue = PublicationFosc & { capital: string | null; journal: string | null; faillite: EtatFaillite | null };

/**
 * La faillite d'une publication. D'abord la structure (confrontée le 4.12.2026 à de vraies publications de la Feuille
 * officielle : transaction/update/changements/statusChanged/bankruptcy, « dissolution » pour une faillite prononcée,
 * « revocation » pour un jugement de faillite annulé, « dismissal » pour une procédure suspendue faute d'actif) ; sans elle, le
 * texte, en cherchant d'abord ce qui lève ou suspend (« révoquée », « suspendue », « clôturée ») avant « prononcée ».
 */
function failliteDe(contenu: Record<string, unknown>, brut: string): EtatFaillite | null {
  const b = objet(objet(objet(objet(objet(contenu.transaction).update).changements).statusChanged).bankruptcy);
  const vrai = (v: unknown) => texteDe(v) === "true";
  if (vrai(b.revocation)) return "revoquee";
  if (vrai(b.dismissal)) return "suspendue";
  if (vrai(b.dissolution)) return "prononcee";
  if (vrai(b.cancellation) || vrai(b.summary)) return "a_lire";
  if (!/(?:faillite|konkurs|fallimento)/i.test(brut)) return null;
  if (/r[ée]voqu|widerruf|revoc|annul/i.test(brut)) return "revoquee";
  if (/suspendu|eingestellt|sospes/i.test(brut)) return "suspendue";
  if (/cl[ôo]tur|geschlossen|abgeschlossen|chius/i.test(brut)) return "cloturee";
  if (/prononc|ouvert|er[öo]ffnet|dichiarat|aperto|dissoute par suite/i.test(brut)) return "prononcee";
  return "a_lire";
}

/**
 * Une publication lue : seulement si elle concerne CE n° IDE (une fusion peut citer une autre entreprise). Rend le texte
 * nettoyé, le capital (structuré), la date du journal et une faillite.
 */
export function publicationLue(xml: string, ide: string, url: string): PublicationLue | null {
  const racine = objet(objet(parser.parse(xml)).publication);
  const meta = objet(racine.meta);
  const contenu = objet(racine.content);
  const communs = [objet(contenu.commonsNew), objet(contenu.commonsActual)];
  const concerne = communs.some((c) => liste(c.company).some((e) => texteDe(objet(e).uid) === ide));
  if (!concerne) return null;
  const date = texteDe(meta.publicationDate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const brut = texteDe(contenu.publicationText);
  const capitalNoeud = communs.map((c) => objet(c.capital)).find((c) => c.nominal !== undefined);
  const journal = texteDe(contenu.journalDate);
  return {
    date,
    genre: GENRES[texteDe(meta.subRubric)] ?? "autre",
    texte: texteFoscSansPrive(brut),
    url,
    capital: capitalNoeud ? capitalLisible(capitalNoeud.nominal, brut) : null,
    journal: /^\d{4}-\d{2}-\d{2}$/.test(journal) ? journal : null,
    faillite: failliteDe(contenu, brut),
  };
}

/**
 * La FOSC pour ce n° IDE (voir l'en-tête) : « lue », « aucune » (rien depuis 2018) ou « muette » (le service n'a pas répondu) ;
 * null seulement pour un n° IDE illisible (rien n'est demandé).
 */
export async function lireLaFosc(uid: string | null | undefined, deps: DependancesFosc = {}): Promise<LectureFosc | null> {
  const ide = ideFosc(uid);
  if (!ide) return null;
  const params = new URLSearchParams({
    publicationStates: "PUBLISHED",
    rubrics: "HR",
    keyword: ide,
    "pageRequest.size": "20",
    "pageRequest.sortOrders": "column:PUBLICATION_DATE|direction:DESC",
  });
  const xmlListe = await lire(`${FOSC_API}/xml?${params}`, deps);
  if (!xmlListe) return MUETTE;
  let toutes: ReturnType<typeof publicationsDeLaListe>;
  try {
    toutes = publicationsDeLaListe(xmlListe);
  } catch {
    return MUETTE;
  }
  if (toutes.length === 0) return /<total>\s*0\s*<\/total>/.test(xmlListe) ? AUCUNE : MUETTE;
  // Les plus récentes, et l'inscription (HR01) si elle est plus ancienne.
  const choisies = toutes.slice(0, FOSC_PUBLICATIONS_MAX - 1);
  const inscription = toutes.find((p) => p.sousRubrique === "HR01");
  if (inscription && !choisies.includes(inscription)) choisies.push(inscription);
  else if (toutes[FOSC_PUBLICATIONS_MAX - 1]) choisies.push(toutes[FOSC_PUBLICATIONS_MAX - 1]);

  const lues: PublicationLue[] = [];
  let repondu = 0;
  for (const p of choisies) {
    const url = `${FOSC_API}/${p.id}/xml`;
    const xml = await lire(url, deps);
    if (!xml) continue;
    try {
      const l = publicationLue(xml, ide, url);
      repondu++;
      if (l) lues.push(l);
    } catch {
      // Une publication illisible : les autres restent.
    }
  }
  if (lues.length === 0) return repondu > 0 ? AUCUNE : MUETTE;
  lues.sort((a, b) => b.date.localeCompare(a.date));
  const inscrite = lues.find((l) => l.genre === "inscription");
  const avecCapital = lues.find((l) => l.capital);
  const radiee = lues.find((l) => l.genre === "radiation");
  // La faillite : le dernier événement de faillite publié, dit tel quel (une révocation plus récente remplace la faillite).
  const evenement = lues.find((l) => l.faillite);
  return {
    etat: "lue",
    capital: avecCapital ? { valeur: avecCapital.capital!, date: avecCapital.date, url: avecCapital.url } : null,
    inscription: inscrite ? { date: inscrite.date, url: inscrite.url, journal: inscrite.journal ?? inscrite.date } : null,
    radiation: radiee ? { date: radiee.date, url: radiee.url } : null,
    faillite: evenement?.faillite ? { date: evenement.date, url: evenement.url, etat: evenement.faillite } : null,
    publications: lues.map(({ date, genre, texte, url }) => ({ date, genre, texte, url })),
  };
}
