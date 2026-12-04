// La vérification d'une coordonnée sur la page que l'application relit elle-même (module pur). Une coordonnée n'est gardée
// que si elle figure en toutes lettres sur la page ET que la page parle bien de cette fiche :
//   - le nom de la fiche figure sur la page (sa forme normalisée : les mots dans l'ordre, ou tous ses mots significatifs) ;
//   - sur une page qui n'est pas le site du bureau (un annuaire qui liste vingt bureaux), la coordonnée doit en plus être
//     PROCHE du nom (FENETRE caractères) : celle d'un voisin de liste ne passe pas ;
//   - l'e-mail se compare avec ses limites (« info@abc.ch » n'est pas trouvé dans « xinfo@abc.ch.exemple »).
// Le site du bureau (confiance « haute ») : la page est sur le site déjà connu de la fiche, ou sur un nom de domaine qui
// porte un mot significatif du nom de la fiche (« atelier-dupont.ch » pour « Atelier Dupont SA »). Ce n'est jamais le
// modèle qui en décide.

import { searchKey } from "./normalize";
import { telephoneSuisse } from "./telephone";

/** Distance au plus, en caractères du texte de la page, entre le nom de la fiche et la coordonnée hors du site du bureau. */
export const FENETRE = 300;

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

/** Où le nom de la fiche figure dans le texte : ses mots (sans forme juridique) dans l'ordre, séparés par autre chose que des lettres. */
export function positionsDuNom(texte: string, nom: string): number[] {
  const mots = searchKey(nom).split(" ").filter(Boolean);
  if (mots.length === 0) return [];
  const re = new RegExp(`(?<![a-z0-9])${mots.map(echapper).join("[^a-z0-9]+")}(?![a-z0-9])`, "g");
  return [...texte.matchAll(re)].map((m) => m.index);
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

/** L'hôte d'une adresse, sans « www. » ; null si illisible. */
function hote(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  } catch {
    return null;
  }
}

/**
 * La page est-elle sur le site du bureau ? Le même hôte que le site déjà connu de la fiche (saisi ou trouvé avant), ou un
 * nom de domaine dont les lettres portent un mot significatif du nom (quatre lettres au moins : « dupont » dans
 * « atelier-dupont.ch »). Les annuaires connus ne le sont jamais.
 */
export function estLeSiteDuBureau(url: string | null | undefined, nom: string, siteConnu: string | null | undefined): boolean {
  const h = hote(url);
  if (!h) return false;
  if (ANNUAIRES.some((a) => h === a || h.endsWith(`.${a}`))) return false;
  const connu = hote(siteConnu);
  if (connu && (h === connu || h.endsWith(`.${connu}`))) return true;
  // Le nom de domaine sans son suffixe (« .ch », « .com ») : ses lettres seulement.
  const etiquettes = h.split(".");
  const domaine = etiquettes.slice(0, -1).join("").replace(/[^a-z0-9]/g, "");
  return motsSignificatifs(nom).some((m) => m.length >= 4 && domaine.includes(m));
}

/** Annuaires et réseaux qui listent beaucoup de bureaux : jamais « le site du bureau ». */
const ANNUAIRES = ["sia.ch", "reg.ch", "linkedin.com", "facebook.com", "instagram.com", "moneyhouse.ch", "zefix.ch", "houzz.ch", "houzz.com", "google.com", "yelp.ch", "firmenwissen.ch", "easymonitoring.ch", "help.ch"];

/**
 * La coordonnée est-elle vérifiée sur la page ? Le nom de la fiche y figure ; sur le site du bureau, la coordonnée y figure ;
 * ailleurs, elle figure à FENETRE caractères au plus d'une mention du nom.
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
  const noms = positionsDuNom(texte, nom);
  return ici.some((p) => noms.some((q) => Math.abs(p - q) <= FENETRE));
}
