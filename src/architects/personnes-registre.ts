// Les personnes du registre du commerce, sans rien de privé (lot « recherche qui trouve », troisième relecture). Module pur, sans
// Next, partagé par la lecture de la Feuille officielle (fosc.ts) et la validation du dossier de l'IA (dossier.ts).
//
// La forme publiée : « Nom, Prénom, de Origine, à Domicile, fonction, signature, parts » (français), « Nom, Vorname, von
// Herkunft, in Wohnort, Funktion, Unterschrift » (allemand), « Cognome, Nome, da Origine, in Domicilio, funzione, firma »
// (italien). On ne garde que le nom, le prénom, la fonction, les parts et la signature : tout morceau entre virgules qui n'est
// pas l'un d'eux est retiré (origines et domiciles, même multiples ou sans préposition, nationalités, naissances, adresses).

import { sansOrigineNiDomicile } from "./texte-prive";

/** Un morceau qui commence par un lieu d'origine ou de domicile (préposition), ou qui dit une nationalité, une naissance. */
export const MORCEAU_LIEU =
  /^(?:(?:de|du|des|à|a|au|aux|von|vom|in|im|aus|da|di|dal|dalla|della|del|dei|degli|nun in|neu in|bisher in|jetzt in|ora in|maintenant à|maintenant au|actuellement à)\s|d['’]\s?\p{L}|(?:domicili|originaire|ressortissant|citoyen|nationalit|geb\.|geboren|heimat|wohnhaft|staatsangeh|cittadin|attinente|nato|nata|n[ée]e?\s(?:le|en)))/iu;

/** Une nationalité écrite seule ou avec son nom (« français », « deutscher Staatsangehöriger », « cittadino italiano »). */
export const NATIONALITE =
  /\b(?:ressortissante?|citoyenne?|staatsangehörige?r?|cittadin[oa]|fran[çc]aise?|suisses?|allemande?|italienne?|portugaise?|espagnole?|belges?|autrichienne?|britannique|am[ée]ricaine?|kosovare?|serbe|croate|turque?|marocaine?|tunisienne?|alg[ée]rienne?|deutsche[rn]?|schweizer(?:in)?|italienische[rn]?|franz[öo]sische[rn]?|[öo]sterreichische[rn]?|portugiesische[rn]?|spanische[rn]?|italian[oa]|svizzer[oa]|tedesc[oa]|frances[ei])\b/i;

/** Les mots d'une fonction, de parts ou d'une signature (français, allemand, italien, anglais). */
export const VOCABULAIRE =
  /associ|g[ée]rant|pr[ée]sident|vice|directeu|directric|direction|administrat|membre|secr[ée]tai|tr[ée]sori|liquidat|fond[ée]e? de pouvoir|procur|titulaire|propri[ée]tai|fondat|architect|ing[ée]nieu|responsable|partenaire|partner|signature|sign[ée]|parts?\b|actions?\b|capital|gesellschaft|geschäftsf|pr[äa]sident|mitglied|verwaltungsrat|direktor|prokur|inhaber|vorsitz|unterschrift|stammanteil|aktie|zeichnungs|kollektiv|einzel|socio|socia|gerente|amministrat|direttor|membro|firma|quot[ae]|azion|consiglio|revis|organe|liquidator/i;

/** Les particules d'un nom de famille, avec ou sans majuscule (« De Testaz », « da Exemplo », « Von Probe », « van Dijk »). */
const PARTICULE = /^(?:de|du|des|da|di|dal|del|della|dei|degli|von|vom|van|der|den|ten|le|la|d['’].*)$/i;

/** « Nom » ou « Nom Prénom » : les mots qui commencent par une majuscule, les particules à part. */
function majuscules(t: string): number {
  return t.split(/\s+/).filter((m) => /^\p{Lu}/u.test(m) && !PARTICULE.test(m)).length;
}

/** Un mot de parts ou de capital : seul un chiffre qui l'accompagne est gardé (« 100 parts », « CHF 20 000 », « 2000 Stammanteile »). */
const MOT_DE_PARTS = /parts?\b|quot[ae]|stammanteil|anteil|chf|actions?\b|aktie|azion|capital|kapital/i;
/** Une année ou un âge dans une fonction (« Jahrgang 1975 », « (1975) », « âgé de 51 ans ») : retiré. */
const ANNEE_OU_AGE = /\s*(?:\(\s*(?:19|20)\d{2}\s*\)|jahrgang\s*\d{2,4}|[âa]g[ée]e?\s+de\s+\d+\s*ans|geb\.?\s*\d[\d.]*|n[ée]e?\s+en\s+\d{4})/giu;

/** Un morceau utile d'une fonction : ses mots, ou des chiffres seulement avec un mot de parts ou de capital. */
function morceauUtile(m: string): boolean {
  return /\d/.test(m) ? MOT_DE_PARTS.test(m) : VOCABULAIRE.test(m);
}

/** Un lieu de domicile en fin de morceau, sans virgule (« associé gérant au Locle », « Gesellschafter in Bern »). */
const DOMICILE_EN_FIN = /\s+(?:à|a|au|aux|in|im|nun in)\s+\p{Lu}.*$/u;

/** Un prénom écrit seul entre virgules : un à trois mots à majuscule (tirets permis), sans chiffre ni « et ». */
const PRENOM = /^\p{Lu}[\p{L}'’.-]*(?:[ -]\p{Lu}[\p{L}'’.-]*){0,2}$/u;

/** Un numéro postal suivi d'une localité, une adresse de rue. */
const ADRESSE = /^(?:[1-9]\d{3}\s+\p{L}|(?:rue|route|rte|chemin|ch\.|avenue|av\.|place|impasse|quai|boulevard|bd|all[ée]e|sentier|c\/o|grand-rue)\b)/iu;

/** Un nouveau nom dans une liste (« et Essai Anne », « und Muster Hans », « e Rossi Marco »). */
const NOUVEAU_NOM = /^(?:et|und|e|sowie|ainsi que|ed)\s+\p{Lu}/u;

/**
 * Le nom d'une personne : le premier morceau (« Nom » ou « Nom Prénom »), plus un prénom seulement si le premier morceau n'a
 * qu'un mot à majuscule (« Robert, Luc ») ; tout le reste est retiré (« Martin Paul, français » → « Martin Paul » ; « Dupont
 * Jean, Bâle et Berne » → « Dupont Jean »). Un nom sans virgule n'est jamais coupé (« Pierre de Meuron »).
 */
export function nomDePersonne(t: string): string {
  // Une parenthèse (« Jean Exemplo (de Lausanne, à Pully) », « (Pully) ») : le nom s'arrête avant elle. Puis l'origine suivie du
  // domicile, et un domicile seul en fin de nom (« Jean Exemplo à Pully »).
  const net = sansOrigineNiDomicile(t.split("(")[0]).replace(DOMICILE_EN_FIN, "").trim();
  const [premier, second] = net.split(/\s*,\s*/).map((m) => m.trim());
  // Le premier morceau est le nom : une particule en tête (« De Testaz », « da Exemplo ») n'est pas une origine.
  if (!premier || !/\p{Lu}/u.test(premier)) return "";
  if (second && majuscules(premier) === 1 && PRENOM.test(second) && !MORCEAU_LIEU.test(second) && !NATIONALITE.test(second)) return `${premier}, ${second}`;
  // « de Bulle » seul (particule en minuscules, un seul mot, pas de prénom) : peut-être une origine, pas un nom sûr.
  if (/^\p{Ll}/u.test(premier) && majuscules(premier) <= 1) return "";
  return premier;
}

/** Une fonction, des parts ou une signature : seulement les morceaux qui en sont (leurs mots, ou des chiffres de parts). */
export function morceauxDeFonction(t: string): string {
  return t
    .split(/\s*[,;]\s*/)
    .map((m) => sansOrigineNiDomicile(m.replace(ANNEE_OU_AGE, "")).replace(DOMICILE_EN_FIN, "").trim())
    .filter((m) => m && !MORCEAU_LIEU.test(m) && !NATIONALITE.test(m) && !ADRESSE.test(m) && morceauUtile(m))
    .join(", ");
}

/**
 * Une phrase de la Feuille officielle sans rien de privé, morceau par morceau :
 *   - le premier morceau (étiquette et nom, ou début de phrase) et chaque nouveau nom (« et … ») restent, puis un prénom ;
 *   - un lieu (préposition) ouvre une suite de lieux : tout est retiré jusqu'au prochain morceau qui est une fonction, des
 *     parts, une signature ou un nouveau nom (plusieurs communes d'origine, puis le domicile) ;
 *   - nationalité, naissance, adresse : retirés ;
 *   - un autre morceau à majuscule (une localité sans préposition, « Bâle et Berne ») est retiré ; un morceau en minuscules
 *     reste.
 */
export function phraseSansLieux(phrase: string): string {
  const morceaux = phrase.split(/,\s+/).map((m) => m.trim());
  const gardes: string[] = [];
  let etat: "nom" | "prenom" | "lieux" | "autre" = "autre";
  let prenomPermis = false;
  morceaux.forEach((m, i) => {
    if (!m) return;
    // « Associés-gérants: Dupont Jean » : le morceau commence après les deux-points.
    const nu = m.replace(/^[^:]{1,60}:\s*/, "");
    if (i === 0 || NOUVEAU_NOM.test(nu)) {
      if (i > 0 && (NATIONALITE.test(nu) || ADRESSE.test(nu))) return;
      // Dans une suite de lieux, « und Luzern » est encore un lieu : un nouveau nom a deux mots à majuscule (« et Essai Anne »)
      // ou est suivi d'un prénom (« e Rossi, Marco »).
      if (etat === "lieux") {
        const suivant = (morceaux[i + 1] ?? "").trim();
        const deuxMots = majuscules(nu.replace(NOUVEAU_NOM, (x) => x.slice(-1))) >= 2;
        if (!deuxMots && !(PRENOM.test(suivant) && !MORCEAU_LIEU.test(suivant))) return;
      }
      gardes.push(m);
      etat = "nom";
      prenomPermis = majuscules(nu.replace(NOUVEAU_NOM, (x) => x.slice(-1))) === 1;
      return;
    }
    if (MORCEAU_LIEU.test(nu)) {
      etat = "lieux";
      return;
    }
    if (NATIONALITE.test(nu) || ADRESSE.test(nu)) return;
    const utile = morceauUtile(nu.replace(ANNEE_OU_AGE, ""));
    if (etat === "nom" && prenomPermis && PRENOM.test(nu)) {
      gardes.push(m);
      etat = "prenom";
      return;
    }
    if (etat === "lieux" && !utile) return;
    if (/^\p{Lu}/u.test(nu) && !utile) return;
    // Juste après une personne, un morceau en minuscules qui n'est ni une fonction, ni des parts, ni une signature est retiré
    // (une nationalité : « brésilien », « polonaise », quelle qu'elle soit).
    if ((etat === "nom" || etat === "prenom") && !utile) return;
    gardes.push(m);
    etat = "autre";
  });
  return gardes.join(", ");
}

/**
 * Les noms des personnes citées par une publication de la Feuille officielle (déjà nettoyée) : le nom qui suit l'étiquette
 * (« Associés-gérants: Exemplo, Jean ») et chaque nouveau nom (« et Essai Anne »). Sert à reconnaître ces personnes dans les
 * textes libres de l'IA (marqueDePersonne).
 */
export function nomsDansLeTexte(texte: string): string[] {
  const noms: string[] = [];
  for (const phrase of texte.split(/(?<=[.;])\s+/)) {
    const deux = phrase.indexOf(":");
    if (deux < 0 || deux > 60) continue;
    const morceaux = phrase.slice(deux + 1).split(/,\s+/).map((m) => m.trim());
    morceaux.forEach((m, i) => {
      if (i === 0 || NOUVEAU_NOM.test(m)) noms.push(m.replace(NOUVEAU_NOM, (x) => x.slice(-1)).replace(/[.;]$/, ""));
    });
  }
  return noms.filter((n) => /\p{Lu}/u.test(n));
}
