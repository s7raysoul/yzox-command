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
import { textePrive } from "./texte-prive";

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

export type LectureFosc = {
  /** « CHF 20 000 » (le capital nominal de la publication la plus récente qui le donne), ou null. */
  capital: string | null;
  /** La date d'inscription au registre (journal de l'inscription), si l'inscription date d'après septembre 2018 ; ou null. */
  dateInscription: string | null;
  /** Les publications, la plus récente d'abord. */
  publications: PublicationFosc[];
};

export type DependancesFosc = { fetch?: typeof fetch };

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", removeNSPrefix: true, htmlEntities: true, parseTagValue: false });

/** CHE123456789, CHE-123.456.789 → CHE-123.456.789 ; sinon null. */
export function ideFosc(uid: string | null | undefined): string | null {
  const m = /^CHE-?(\d{3})\.?(\d{3})\.?(\d{3})$/.exec((uid ?? "").trim());
  return m ? `CHE-${m[1]}.${m[2]}.${m[3]}` : null;
}

/** Les morceaux entre virgules qui disent un lieu d'origine, un domicile, une nationalité ou une naissance. */
const MORCEAU_PRIVE =
  /^(?:(?:de|du|des|à|a|von|vom|in|aus|da|di|nun in|neu in|bisher in|maintenant à|actuellement à|n[ée]e? (?:le|en))\s|d['’]\s?\p{L}|(?:domicili|originaire|ressortissant|citoyen|nationalit|geb\.|geboren|heimat|wohnhaft|staatsangeh|cittadin|attinente))/iu;
/** Un nombre de quatre chiffres suivi d'une localité (un numéro postal) : une adresse. */
const NUMERO_POSTAL = /^[1-9]\d{3}\s+\p{L}/u;
/** Une nationalité écrite seule (« ressortissant français », « deutscher Staatsangehöriger », « cittadino italiano »). */
const NATIONALITE = /\b(?:ressortissante?|citoyenne?|staatsangehörige?r?|cittadin[oa])\b/i;

/**
 * Le texte d'une publication sans rien de privé : chaque phrase est coupée en morceaux entre virgules ; un morceau qui dit
 * l'origine, le domicile, une nationalité, une naissance ou une adresse est retiré ; une phrase où il reste un texte privé
 * est retirée entière. Le but de l'entreprise (déjà lu au registre ouvert) est retiré aussi, pour faire court.
 */
export function texteFoscSansPrive(brut: string): string {
  const texte = brut.replace(/<[^>]*>/g, " ").replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, " ").replace(/\s+/g, " ").trim();
  // Les phrases : coupées sur « . » suivi d'un espace et d'une majuscule (pas dans « CHF 20'000.00 » ni « S.A. »).
  const phrases = texte.split(/(?<=[.;])\s+(?=[A-ZÀ-ÜÉ])/u);
  const gardees: string[] = [];
  for (const phrase of phrases) {
    if (/^(?:But|Zweck|Scopo)\s*:/i.test(phrase)) continue;
    const morceaux = phrase
      .split(/,\s+/)
      .map((m) => m.trim())
      .filter((m, i) => {
        if (!m) return false;
        // « Associés-gérants: Dupont Jean » : le morceau commence après les deux-points.
        const nu = m.replace(/^[^:]{1,60}:\s*/, "");
        if (i > 0 && MORCEAU_PRIVE.test(nu)) return false;
        if (NUMERO_POSTAL.test(nu) || NATIONALITE.test(nu)) return false;
        if (i > 0 && /^(?:rue|route|rte|chemin|ch\.|avenue|av\.|place|impasse|quai|boulevard|bd|all[ée]e|sentier|c\/o)\b/i.test(nu)) return false;
        return true;
      });
    const propre = morceaux.join(", ").replace(/\s+([.;])$/, "$1");
    if (!propre || textePrive(propre)) continue;
    gardees.push(propre);
  }
  return gardees.join(" ").slice(0, FOSC_TEXTE_MAX).trim();
}

/** 20000.00 → « CHF 20 000 » (la devise dite par le texte, CHF sinon). */
export function capitalLisible(nominal: unknown, texte: string): string | null {
  const n = Number(String(nominal ?? "").trim());
  if (!Number.isFinite(n) || n <= 0 || n > 1e12) return null;
  const devise = /\bCapital(?:e)?\s*(?:social|-actions)?\s*:\s*(CHF|EUR|USD|GBP)\b|\bKapital\s*:\s*(CHF|EUR|USD|GBP)\b/i.exec(texte);
  const d = (devise?.[1] ?? devise?.[2] ?? "CHF").toUpperCase();
  const entier = Math.round(n);
  const chiffres = String(entier).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${d} ${chiffres}${Math.abs(n - entier) > 0.001 ? `,${n.toFixed(2).split(".")[1]}` : ""}`;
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
export function publicationLue(xml: string, ide: string, url: string): (PublicationFosc & { capital: string | null; journal: string | null }) | null {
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
  };
}

/** La FOSC pour ce n° IDE (voir l'en-tête) ; rien de publié depuis 2018, n° IDE illisible ou service muet : null. */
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
  if (!xmlListe) return null;
  let toutes: ReturnType<typeof publicationsDeLaListe>;
  try {
    toutes = publicationsDeLaListe(xmlListe);
  } catch {
    return null;
  }
  if (toutes.length === 0) return null;
  // Les plus récentes, et l'inscription (HR01) si elle est plus ancienne.
  const choisies = toutes.slice(0, FOSC_PUBLICATIONS_MAX - 1);
  const inscription = toutes.find((p) => p.sousRubrique === "HR01");
  if (inscription && !choisies.includes(inscription)) choisies.push(inscription);
  else if (toutes[FOSC_PUBLICATIONS_MAX - 1]) choisies.push(toutes[FOSC_PUBLICATIONS_MAX - 1]);

  const lues: NonNullable<ReturnType<typeof publicationLue>>[] = [];
  for (const p of choisies) {
    const url = `${FOSC_API}/${p.id}/xml`;
    const xml = await lire(url, deps);
    if (!xml) continue;
    try {
      const l = publicationLue(xml, ide, url);
      if (l) lues.push(l);
    } catch {
      // Une publication illisible : les autres restent.
    }
  }
  if (lues.length === 0) return null;
  lues.sort((a, b) => b.date.localeCompare(a.date));
  const inscrite = lues.find((l) => l.genre === "inscription");
  return {
    capital: lues.find((l) => l.capital)?.capital ?? null,
    dateInscription: inscrite ? (inscrite.journal ?? inscrite.date) : null,
    publications: lues.map(({ date, genre, texte, url }) => ({ date, genre, texte, url })),
  };
}
