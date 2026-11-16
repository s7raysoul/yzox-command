import { domainToASCII } from "node:url";
import { estHoteDeLApplication } from "@/lib/hotes";

// Adresse des devis d'une entreprise (companies.quote_domain) : nettoyage de la saisie, adresse des liens envoyés au client
// et état en mots simples. Module pur (aucune lecture), testé dans domaine.test.ts.

/** Exemple montré dans les messages et le champ de saisie. */
export const EXEMPLE_DOMAINE = "devis.mon-entreprise.ch";

/** Fins d'adresse qui ne mènent jamais à un site public : refusées d'emblée. */
const FINS_RESERVEES = ["localhost", "local", "internal", "intranet", "lan", "home", "corp", "test", "example", "invalid", "onion", "home.arpa"];

export type DomaineNettoye = { domaine: string } | { error: string };

/**
 * Domaine saisi, nettoyé : minuscules, sans « https:// », sans chemin, sans point final, accents convertis (forme « xn-- »).
 * Refusé en clair : un format faux, un port, une adresse IP, une adresse locale, l'adresse de l'application.
 */
export function nettoyerDomaine(saisie: string): DomaineNettoye {
  let texte = String(saisie ?? "").trim().toLowerCase();
  if (!texte) return { error: `Indiquez une adresse, par exemple ${EXEMPLE_DOMAINE}.` };
  texte = texte.replace(/^[a-z][a-z0-9+.-]*:\/\//, "").split(/[/?#]/)[0].replace(/\.$/, "");
  if (texte.includes("@")) return { error: `Écrivez seulement le nom du site, par exemple ${EXEMPLE_DOMAINE}.` };
  if (/:\d*$/.test(texte)) return { error: `Sans numéro de port : seulement le nom, par exemple ${EXEMPLE_DOMAINE}.` };
  if (/^[\d.]+$/.test(texte) || texte.startsWith("[")) return { error: `Une adresse IP ne convient pas : indiquez un nom, par exemple ${EXEMPLE_DOMAINE}.` };
  const domaine = domainToASCII(texte);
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
  if (estHoteDeLApplication(domaine) || domaine === "netlify.app" || domaine.endsWith(".netlify.app")) {
    return { error: `C'est l'adresse de l'application : choisissez une adresse propre à l'entreprise, par exemple ${EXEMPLE_DOMAINE}.` };
  }
  return { domaine };
}

/** Colonnes de l'adresse des devis d'une entreprise. */
export type ColonnesDomaine = { quote_domain: string | null; quote_domain_verified_at: string | null };

/** Domaine à mettre dans les liens du client : seulement s'il est vérifié et toujours de bonne forme ; null sinon. */
export function domaineBranche(ligne: ColonnesDomaine | null | undefined): string | null {
  const stocke = ligne?.quote_domain;
  if (!stocke || !ligne.quote_domain_verified_at) return null;
  const propre = nettoyerDomaine(stocke);
  return "domaine" in propre && propre.domaine === stocke ? stocke : null;
}

/** Début des liens envoyés au client : https://<domaine vérifié>, sinon l'adresse de l'application (`repli`). */
export function adresseDesLiens(ligne: ColonnesDomaine | null | undefined, repli: string) {
  const domaine = domaineBranche(ligne);
  return domaine ? `https://${domaine}` : repli;
}

export type EtatAdresse = "sans-domaine" | "en-attente" | "branche";

/** État de l'adresse des devis, avec la phrase à afficher sur la carte de l'entreprise. */
export function etatDeLAdresse(ligne: ColonnesDomaine | null | undefined): { etat: EtatAdresse; domaine: string | null; phrase: string } {
  const domaine = ligne?.quote_domain ?? null;
  if (!domaine) return { etat: "sans-domaine", domaine: null, phrase: "Pas de domaine : vos liens partent avec l'adresse de l'application." };
  if (!domaineBranche(ligne)) {
    return {
      etat: "en-attente",
      domaine,
      phrase: `En attente : ${domaine} n'est pas encore vérifié. Vos liens partent avec l'adresse de l'application.`,
    };
  }
  return { etat: "branche", domaine, phrase: `Branché : vos liens partent avec ${domaine}.` };
}
