// Les personnes du registre du commerce, sans rien de privé (lot « recherche qui trouve », troisième relecture). Module pur, sans
// Next, partagé par la lecture de la Feuille officielle (fosc.ts) et la validation du dossier de l'IA (dossier.ts).
//
// La forme publiée : « Nom, Prénom, de Origine, à Domicile, fonction, signature, parts » (français), « Nom, Vorname, von
// Herkunft, in Wohnort, Funktion, Unterschrift » (allemand), « Cognome, Nome, da Origine, in Domicilio, funzione, firma »
// (italien). On ne garde que le nom, le prénom, la fonction, les parts et la signature : tout morceau entre virgules qui n'est
// pas l'un d'eux est retiré (origines et domiciles, même multiples ou sans préposition, nationalités, naissances, adresses).

/** Un morceau qui commence par un lieu d'origine ou de domicile (préposition), ou qui dit une nationalité, une naissance. */
export const MORCEAU_LIEU =
  /^(?:(?:de|du|des|à|a|au|aux|von|vom|in|im|aus|da|di|dal|dalla|della|del|dei|degli|nun in|neu in|bisher in|jetzt in|ora in|maintenant à|maintenant au|actuellement à)\s|d['’]\s?\p{L}|(?:domicili|originaire|ressortissant|citoyen|nationalit|geb\.|geboren|heimat|wohnhaft|staatsangeh|cittadin|attinente|nato|nata|n[ée]e?\s(?:le|en)))/iu;

/** Une nationalité écrite seule ou avec son nom (« français », « deutscher Staatsangehöriger », « cittadino italiano »). */
export const NATIONALITE =
  /\b(?:ressortissante?|citoyenne?|staatsangehörige?r?|cittadin[oa]|fran[çc]aise?|suisses?|allemande?|italienne?|portugaise?|espagnole?|belges?|autrichienne?|britannique|am[ée]ricaine?|kosovare?|serbe|croate|turque?|marocaine?|tunisienne?|alg[ée]rienne?|deutsche[rn]?|schweizer(?:in)?|italienische[rn]?|franz[öo]sische[rn]?|[öo]sterreichische[rn]?|portugiesische[rn]?|spanische[rn]?|italian[oa]|svizzer[oa]|tedesc[oa]|frances[ei])\b/i;

/** Les mots d'une fonction, de parts ou d'une signature (français, allemand, italien, anglais). */
export const VOCABULAIRE =
  /associ|g[ée]rant|pr[ée]sident|vice|directeu|directric|direction|administrat|membre|secr[ée]tai|tr[ée]sori|liquidat|fond[ée]e? de pouvoir|procur|titulaire|propri[ée]tai|fondat|architect|ing[ée]nieu|responsable|partenaire|partner|signature|sign[ée]|parts?\b|actions?\b|capital|gesellschaft|geschäftsf|pr[äa]sident|mitglied|verwaltungsrat|direktor|prokur|inhaber|vorsitz|unterschrift|stammanteil|aktie|zeichnungs|kollektiv|einzel|socio|socia|gerente|amministrat|direttor|membro|firma|quot[ae]|azion|consiglio|revis|organe|liquidator/i;

/** « Nom » ou « Nom Prénom » : les mots qui commencent par une majuscule (particules « de », « von », « van » à part). */
function majuscules(t: string): number {
  return t.split(/\s+/).filter((m) => /^\p{Lu}/u.test(m)).length;
}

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
  const [premier, second] = t.split(/\s*,\s*/).map((m) => m.trim());
  if (!premier || MORCEAU_LIEU.test(premier)) return "";
  if (second && majuscules(premier) === 1 && PRENOM.test(second) && !MORCEAU_LIEU.test(second) && !NATIONALITE.test(second)) return `${premier}, ${second}`;
  return premier;
}

/** Une fonction, des parts ou une signature : seulement les morceaux qui en sont (leurs mots, ou des chiffres de parts). */
export function morceauxDeFonction(t: string): string {
  return t
    .split(/\s*[,;]\s*/)
    .map((m) => m.trim())
    .filter((m) => m && !MORCEAU_LIEU.test(m) && !NATIONALITE.test(m) && !ADRESSE.test(m) && (VOCABULAIRE.test(m) || /\d/.test(m)))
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
    const utile = VOCABULAIRE.test(nu) || /\d/.test(nu);
    if (etat === "nom" && prenomPermis && PRENOM.test(nu)) {
      gardes.push(m);
      etat = "prenom";
      return;
    }
    if (etat === "lieux" && !utile) return;
    if (/^\p{Lu}/u.test(nu) && !utile) return;
    gardes.push(m);
    etat = "autre";
  });
  return gardes.join(", ");
}
