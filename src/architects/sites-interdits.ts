// Les sites que la recherche des coordonnées ne lit jamais et n'accepte jamais comme source (module pur, sans Next) : leurs
// conditions interdisent les robots (docs/sources.md). Partagé par la recherche payante (src/architects/coordonnees.ts) et
// l'étape sans IA (src/architects/adresse-evidente.ts).

/**
 * Sites dont les conditions interdisent les robots (docs/sources.md), et le guichet de l'État de Vaud (prestations.vd.ch : on n'y
 * touche jamais) : jamais cherchés, jamais lus, jamais acceptés comme source.
 * Annuaires d'entreprises (conditions lues le 4.12.2026, lot « recherche qui trouve ») : moneyhouse.ch (« utilisation
 * personnelle et non commerciale », extension à d'autres systèmes sur accord exprès), help.ch (robots et moissonnage
 * interdits), northdata (lecture par scripts interdite) ; easymonitoring.ch et business-monitor.ch (conditions illisibles :
 * refus du serveur ; exclus par prudence). Le registre se lit à la source officielle (Feuille officielle suisse du commerce,
 * src/architects/fosc.ts).
 */
export const SITES_INTERDITS = [
  "local.ch",
  "search.ch",
  "architectes.ch",
  "prestations.vd.ch",
  "moneyhouse.ch",
  "help.ch",
  "northdata.com",
  "northdata.ch",
  "northdata.de",
  "easymonitoring.ch",
  "business-monitor.ch",
] as const;

/** Un nom d'hôte interdit : un site interdit lui-même, ou un de ses sous-domaines (« www.architectes.ch », « fr.local.ch »). */
function hoteInterdit(hote: string): boolean {
  const h = hote.toLowerCase().replace(/\.$/, "");
  return SITES_INTERDITS.some((s) => h === s || h.endsWith(`.${s}`));
}

/**
 * Une étiquette de nom d'hôte écrite à la manière d'un relais (traducteur « www-local-ch.translate.goog ») : les points
 * deviennent des tirets, les tirets d'origine sont doublés. Décodée : « www.local.ch ».
 */
function etiquetteDeRelais(etiquette: string): string {
  return etiquette.replace(/--/g, "\u0000").replace(/-/g, ".").replace(/\u0000/g, "-");
}

/** Un nom d'hôte qui est un site interdit, ou qui en porte un sous la forme d'un relais (une de ses étiquettes). */
function hoteOuRelaisInterdit(hote: string): boolean {
  if (hoteInterdit(hote)) return true;
  return hote.split(".").some((e) => e.includes("-") && hoteInterdit(etiquetteDeRelais(e)));
}

/** Les paramètres de suivi d'une adresse (provenance d'une visite, jamais une page relayée). */
const PARAMETRES_DE_SUIVI = /^(?:utm_[a-z_]+|ref|referrer|referer|source|src|fbclid|gclid|msclkid|mc_cid|mc_eid)$/i;

/** Les noms d'hôte écrits dans un texte (chemin, paramètres d'une adresse). */
const NOM_D_HOTE = /[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+/g;

/**
 * Une page source refusée (20261212100000, correction du défaut de la v4.9) :
 *   - un site interdit lui-même ou un de ses sous-domaines (« local.ch », « www.architectes.ch », « tel.search.ch ») ;
 *   - un relais qui y mène : un traducteur (« local-ch.translate.goog », « www-architectes-ch.translate.goog »), ou une adresse
 *     interdite écrite dans le chemin ou les paramètres (cache, « ?u=https://www.local.ch/… », « /https://local.ch/… ») ;
 *   - une adresse illisible.
 * Le propre site d'un bureau dont le NOM contient un de ces mots n'est pas interdit : « atelier-architectes.ch »,
 * « architectes-associes.ch », « monsearch.ch », « glocal.ch ». Jusqu'à la v4.11, tout caractère autre qu'une lettre ou un
 * chiffre devant le nom interdit suffisait, tiret compris : « pero-architectes.ch » était refusé, comme source et comme page
 * à lire, dans la recherche payante aussi.
 */
export function sourceInterdite(url: string | null | undefined): boolean {
  if (!url) return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return true;
  }
  if (hoteOuRelaisInterdit(u.hostname)) return true;
  // Les paramètres de suivi (« ?utm_source=local.ch », « ?ref=search.ch ») ne sont pas un relais : retirés avant de juger,
  // sauf s'ils portent une adresse complète (« ?ref=https://www.local.ch/… » est jugé comme un relais).
  for (const cle of [...u.searchParams.keys()]) {
    if (!PARAMETRES_DE_SUIVI.test(cle)) continue;
    if (u.searchParams.getAll(cle).some((v) => /:\/\/|%3a%2f%2f/i.test(v))) continue;
    u.searchParams.delete(cle);
  }
  // Le chemin, les paramètres et l'ancre, décodés (trois fois au plus : une adresse encodée deux fois dans un relais).
  let reste = `${u.pathname}${u.search}${u.hash}`.toLowerCase();
  for (let i = 0; i < 3; i++) {
    let d: string;
    try {
      d = decodeURIComponent(reste);
    } catch {
      break;
    }
    if (d === reste) break;
    reste = d.toLowerCase();
  }
  return [...reste.matchAll(NOM_D_HOTE)].some((m) => hoteOuRelaisInterdit(m[0]));
}

