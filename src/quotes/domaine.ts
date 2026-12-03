import { domainToASCII, domainToUnicode } from "node:url";
import { NOM_APPLICATION } from "@/brand/nom";
import { estHoteDeLApplication, hoteDeLAppUrl, hoteDUneAdresse, variablesDesHotes, type VariablesHotes } from "@/lib/hotes";

// Adresse des devis d'une entreprise (companies.quote_domain) : nettoyage de la saisie, adresse des liens envoyés au client
// et état en mots simples. Module pur (aucune lecture), testé dans domaine.test.ts.

/** Exemple montré dans les messages et le champ de saisie. */
export const EXEMPLE_DOMAINE = "devis.mon-entreprise.ch";

/** Fins d'adresse qui ne mènent jamais à un site public : refusées d'emblée. */
const FINS_RESERVEES = ["localhost", "local", "internal", "intranet", "lan", "home", "corp", "test", "example", "invalid", "onion", "home.arpa"];

/**
 * Noms réservés à l'application, les mêmes que la base (contrôle companies_quote_domain_reserve_check, migration
 * 20261117100000 : localhost, netlify.app et le domaine .ch du nom de l'application) : le nom et tous ses sous-domaines.
 */
export const NOMS_RESERVES = ["localhost", "netlify.app", `${NOM_APPLICATION.toLowerCase()}.ch`];

/**
 * `converti` : la saisie avec ses accents, quand le domaine enregistré est sa forme internet (« xn--… ») ; à montrer avant
 * d'enregistrer.
 */
export type DomaineNettoye = { domaine: string; converti?: string } | { error: string };

/**
 * Domaine saisi, nettoyé : minuscules, sans « https:// », sans chemin, sans point final ; un nom à accents est converti dans
 * sa forme internet (« xn--… », rendue dans `converti`). Refusé en clair : un format faux, un port, une adresse IP, une
 * adresse locale, un nom réservé à l'application, un caractère qui se changerait en un autre (« ⓔ » en « e »).
 */
export function nettoyerDomaine(saisie: string): DomaineNettoye {
  let texte = String(saisie ?? "").trim().normalize("NFC").toLowerCase();
  if (!texte) return { error: `Indiquez une adresse, par exemple ${EXEMPLE_DOMAINE}.` };
  texte = texte.replace(/^[a-z][a-z0-9+.-]*:\/\//, "").split(/[/?#]/)[0].replace(/\.$/, "");
  if (texte.includes("@")) return { error: `Écrivez seulement le nom du site, par exemple ${EXEMPLE_DOMAINE}.` };
  if (/:\d*$/.test(texte)) return { error: `Sans numéro de port : seulement le nom, par exemple ${EXEMPLE_DOMAINE}.` };
  if (/^[\d.]+$/.test(texte) || texte.startsWith("[")) return { error: `Une adresse IP ne convient pas : indiquez un nom, par exemple ${EXEMPLE_DOMAINE}.` };
  const domaine = domainToASCII(texte);
  // Un nom qui ne se relit pas tel qu'il a été écrit contient un caractère remplacé en silence (ⓔ, lettres pleine chasse…).
  const ascii = /^[\x00-\x7f]*$/.test(texte);
  if (!ascii && domaine && domainToUnicode(domaine) !== texte) {
    return { error: "Cette adresse contient un caractère spécial qui serait remplacé par un autre : écrivez-la avec des lettres ordinaires (les accents sont permis)." };
  }
  const morceaux = domaine.split(".");
  const formeJuste =
    domaine.length > 0 &&
    domaine.length <= 253 &&
    morceaux.length >= 2 &&
    morceaux.every((m) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(m)) &&
    /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(morceaux[morceaux.length - 1]);
  if (!formeJuste) return { error: `Cette adresse n'a pas la bonne forme : par exemple ${EXEMPLE_DOMAINE}.` };
  if (FINS_RESERVEES.some((fin) => domaine === fin || domaine.endsWith(`.${fin}`))) {
    return { error: "Cette adresse ne mène pas à un site public : choisissez l'adresse internet de l'entreprise." };
  }
  if (estHoteDeLApplication(domaine) || NOMS_RESERVES.some((nom) => domaine === nom || domaine.endsWith(`.${nom}`))) {
    return { error: `Cette adresse est réservée à l'application : choisissez une adresse propre à l'entreprise, par exemple ${EXEMPLE_DOMAINE}.` };
  }
  return ascii ? { domaine } : { domaine, converti: texte };
}

/** Colonnes de l'adresse des devis d'une entreprise. */
export type ColonnesDomaine = { quote_domain: string | null; quote_domain_verified_at: string | null };

/** Phrase d'un domaine vérifié qui ne sert pas, faute d'APP_URL sur le serveur. */
export const SANS_APP_URL =
  "l'adresse de l'application (APP_URL) n'est pas réglée sur le serveur : sans elle, ce domaine montrerait toute l'application. Vos liens partent avec l'adresse de l'application.";

/**
 * Domaine à mettre dans les liens du client : seulement s'il est vérifié, toujours de bonne forme, et si APP_URL est réglée
 * (sans elle, le proxy ne ferme pas les domaines des entreprises : aucun lien ne doit y partir) ; null sinon.
 */
export function domaineBranche(ligne: ColonnesDomaine | null | undefined, env: VariablesHotes = variablesDesHotes()): string | null {
  const stocke = ligne?.quote_domain;
  if (!stocke || !ligne.quote_domain_verified_at || !hoteDeLAppUrl(env)) return null;
  const propre = nettoyerDomaine(stocke);
  return "domaine" in propre && propre.domaine === stocke ? stocke : null;
}

/** Début des liens envoyés au client : https://<domaine vérifié>, sinon l'adresse de l'application (`repli`). */
export function adresseDesLiens(ligne: ColonnesDomaine | null | undefined, repli: string, env: VariablesHotes = variablesDesHotes()) {
  const domaine = domaineBranche(ligne, env);
  return domaine ? `https://${domaine}` : repli;
}

/** Le nom de l'application est-il lisible dans cet hôte ? Un tel hôte ne va jamais dans le lien d'un client. */
function porteLeNom(hote: string) {
  return hote.includes(NOM_APPLICATION.toLowerCase());
}

/** Adresse d'un seul déploiement chez l'hébergeur (« <quelque-chose>--<site>.netlify.app ») : figée, jamais dans un lien. */
function dUnSeulDeploiement(hote: string) {
  return hote.endsWith(".netlify.app") && hote.includes("--");
}

/**
 * Adresse des liens du client pour une entreprise sans domaine vérifié, telle que la règle LIENS_CLIENTS_URL :
 * « https://<hôte> », sans chemin. Elle sert à garder ces liens sur une adresse neutre quand l'équipe ouvre l'application
 * par une adresse à son nom. null si la variable est vide, écrite avec un autre protocole que https (sans protocole, https
 * est sous-entendu), ou si elle ne désigne pas une adresse de l'application : sur toute autre adresse, la page du devis ne
 * s'ouvrirait pas et le lien serait mort chez le client. null aussi pour une adresse qui porte le nom de l'application
 * (elle ne doit jamais se lire chez un client) et pour l'adresse d'un seul déploiement.
 */
export function adresseNeutreDesLiens(valeur: string | null | undefined, env: VariablesHotes = variablesDesHotes()): string | null {
  const texte = valeur?.trim();
  if (!texte || (texte.includes("://") && !/^https:\/\//i.test(texte))) return null;
  const hote = hoteDUneAdresse(texte);
  if (!hote || !estHoteDeLApplication(hote, env) || porteLeNom(hote) || dUnSeulDeploiement(hote)) return null;
  return `https://${hote}`;
}

/**
 * Adresse du site chez l'hébergeur (« https://<SITE_NAME>.netlify.app »), quand elle est connue : une adresse de
 * l'application qui ne dépend d'aucun nom de domaine. null hors production réglée (APP_URL absente ou pas en https : en
 * local, même avec SITE_NAME, un lien ne part jamais vers le site en ligne, où son jeton n'existe pas), si SITE_NAME manque
 * ou est illisible, ou si ce nom porte celui de l'application.
 */
export function adresseDuSiteChezLHebergeur(env: VariablesHotes = variablesDesHotes()): string | null {
  const site = env.SITE_NAME?.trim().toLowerCase();
  const enLigne = Boolean(hoteDeLAppUrl(env)) && /^https:\/\//i.test(env.APP_URL?.trim() ?? "");
  if (!enLigne || !site || !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(site) || site.includes("--")) return null;
  const hote = `${site}.netlify.app`;
  return porteLeNom(hote) ? null : `https://${hote}`;
}

/**
 * Adresse des liens d'une entreprise sans domaine vérifié, dans l'ordre : LIENS_CLIENTS_URL si elle est retenue ; sinon
 * l'adresse du site chez l'hébergeur si elle est connue (une variable oubliée ou mal écrite ne met donc pas le nom de
 * l'application dans le lien d'un client) ; sinon `repli`, l'adresse de l'application. `refusee` : la variable est réglée
 * mais n'a pas été retenue (à dire au journal).
 */
export function adresseDesLiensSansDomaineDe(
  reglee: string | null | undefined,
  repli: string,
  env: VariablesHotes = variablesDesHotes(),
): { adresse: string; refusee: boolean } {
  const neutre = adresseNeutreDesLiens(reglee, env);
  if (neutre) return { adresse: neutre, refusee: false };
  return { adresse: adresseDuSiteChezLHebergeur(env) ?? repli, refusee: Boolean(reglee?.trim()) };
}

export type EtatAdresse = "sans-domaine" | "en-attente" | "branche";

/** État de l'adresse des devis, avec la phrase à afficher sur la carte de l'entreprise. */
export function etatDeLAdresse(
  ligne: ColonnesDomaine | null | undefined,
  env: VariablesHotes = variablesDesHotes(),
): { etat: EtatAdresse; domaine: string | null; phrase: string } {
  const domaine = ligne?.quote_domain ?? null;
  if (!domaine) return { etat: "sans-domaine", domaine: null, phrase: "Pas de domaine : vos liens partent avec l'adresse de l'application." };
  if (ligne?.quote_domain_verified_at && !hoteDeLAppUrl(env)) return { etat: "en-attente", domaine, phrase: `En attente : ${SANS_APP_URL}` };
  if (!domaineBranche(ligne, env)) {
    return {
      etat: "en-attente",
      domaine,
      phrase: `En attente : ${domaine} n'est pas encore vérifié. Vos liens partent avec l'adresse de l'application.`,
    };
  }
  return { etat: "branche", domaine, phrase: `Branché : vos liens partent avec ${domaine}.` };
}
