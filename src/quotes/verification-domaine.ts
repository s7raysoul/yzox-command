import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { lookup as dnsLookup, type LookupAddress, type LookupOptions } from "node:dns";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import { CHEMIN_VERIFICATION } from "@/lib/chemins-client";

// Vérification de l'adresse des devis d'une entreprise : le serveur appelle https://<domaine>/verification-adresse-devis avec
// un défi tiré au hasard, et n'accepte que la réponse signée par l'application (empreinte du domaine et du défi, avec une clé
// tirée d'ENCRYPTION_KEY). Une réponse juste prouve que le domaine mène bien à ce site, avec un cadenas valable, et que le
// site y voit le bon hôte (celui que lisent le proxy et la page du client). Un défi neuf à chaque fois : une réponse
// recopiée ne sert à rien.
//
// L'adresse vient d'une saisie : l'appel est protégé. Seulement https et le port 443, nom d'hôte déjà nettoyé
// (src/quotes/domaine.ts), aucune adresse interne (vérifiée au moment même de la connexion, pas avant : une réponse DNS
// changée entre deux ne passe pas), aucune redirection suivie, délai court, réponse de petite taille.

/** Défi envoyé au domaine (43 caractères base64url pour 32 octets) ; la route refuse toute autre forme. */
export const DEFI_RE = /^[A-Za-z0-9_-]{32,64}$/;

/** Délai de l'appel, connexion et réponse comprises. */
export const DELAI_MS = 5_000;

/** Taille maximale de la réponse lue (le défi et la signature font une centaine de caractères). */
export const TAILLE_MAX = 1_024;

/** Clé de la vérification, tirée d'ENCRYPTION_KEY (déjà réglée en production) ; null sans elle. */
function cle() {
  const secret = process.env.ENCRYPTION_KEY;
  return secret ? createHash("sha256").update(`adresse-des-devis:${secret}`).digest() : null;
}

/** Réponse de l'application, sur cet hôte, à ce défi ; null sans clé du serveur. */
export function signatureDeVerification(hote: string, defi: string): string | null {
  const k = cle();
  return k ? createHmac("sha256", k).update(`${hote}\n${defi}`).digest("hex") : null;
}

/**
 * Réponse de la route de vérification : le défi reçu, un point, la signature de l'hôte et du défi. null pour un défi mal
 * formé ou un serveur sans clé.
 */
export function reponseDeVerification(hote: string, defi: string): string | null {
  if (!DEFI_RE.test(defi)) return null;
  const signature = signatureDeVerification(hote, defi);
  return signature ? `${defi}.${signature}` : null;
}

export function nouveauDefi() {
  return randomBytes(32).toString("base64url");
}

/** Réponse reçue égale à la signature attendue (comparaison à temps constant). */
export function signatureJuste(recue: string, attendue: string) {
  const a = Buffer.from(recue.trim());
  const b = Buffer.from(attendue);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Adresses jamais appelées : internes, locales, réservées, et les adresses IPv6 qui portent une adresse IPv4 (elles pourraient
// mener à une adresse interne). Deux listes : une règle IPv6 « ::ffff:0:0/96 » attraperait aussi toute adresse IPv4.
const INTERDITES_V4 = new BlockList();
const INTERDITES_V6 = new BlockList();
for (const [reseau, prefixe] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  INTERDITES_V4.addSubnet(reseau, prefixe, "ipv4");
}
for (const [reseau, prefixe] of [
  ["::", 128],
  ["::1", 128],
  ["::ffff:0:0", 96],
  ["::", 96],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
] as const) {
  INTERDITES_V6.addSubnet(reseau, prefixe, "ipv6");
}

/** Adresse IP qu'aucun appel ne doit joindre (interne, locale, réservée) ; une forme illisible est interdite aussi. */
export function adresseIpInterdite(ip: string) {
  const famille = isIP(ip);
  if (famille === 4) return INTERDITES_V4.check(ip, "ipv4");
  if (famille === 6) return INTERDITES_V6.check(ip, "ipv6");
  return true;
}

type Rappel = (erreur: NodeJS.ErrnoException | null, adresse: string | LookupAddress[], famille?: number) => void;
type Resolveur = (hote: string, options: LookupOptions & { all: true }, rappel: (erreur: NodeJS.ErrnoException | null, adresses: LookupAddress[]) => void) => void;

/**
 * Résolution DNS pour la connexion elle-même : toutes les adresses du nom sont lues, et une seule adresse interne suffit à
 * refuser. Branchée sur la connexion (option `lookup`), elle juge l'adresse réellement jointe.
 */
export function resolutionSure(resoudre: Resolveur = dnsLookup as unknown as Resolveur) {
  return (hote: string, options: LookupOptions, rappel: Rappel) => {
    resoudre(hote, { ...options, all: true }, (erreur, adresses) => {
      if (erreur) return rappel(erreur, "");
      if (!adresses?.length || adresses.some((a) => adresseIpInterdite(a.address))) {
        return rappel(Object.assign(new Error(`${hote} mène à une adresse interne`), { code: "ADRESSE_INTERDITE" }), "");
      }
      if (options.all) return rappel(null, adresses);
      return rappel(null, adresses[0].address, adresses[0].family);
    });
  };
}

export type Echec = "cle" | "dns" | "interdite" | "certificat" | "delai" | "reseau" | "trop-grand" | "redirection" | "autre-site";
export type ReponseAppel = { statut: number; corps: string } | { echec: Echec };
/** Appel GET d'une adresse https ; remplacé dans les tests (aucun appel réel). */
export type Appeleur = (adresse: URL) => Promise<ReponseAppel>;

function classerErreur(erreur: NodeJS.ErrnoException): Echec {
  const code = erreur.code ?? "";
  if (code === "ADRESSE_INTERDITE") return "interdite";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN" || code === "ENODATA") return "dns";
  if (/CERT|TLS|SSL|SELF_SIGNED|UNABLE_TO_VERIFY|ALTNAME/i.test(code)) return "certificat";
  if (code === "ETIMEDOUT") return "delai";
  return "reseau";
}

/** Appel réel : https seulement, port 443, aucune redirection suivie, délai et taille bornés, adresse jugée à la connexion. */
export const appelHttps: Appeleur = (adresse) =>
  new Promise((resolve) => {
    if (adresse.protocol !== "https:" || (adresse.port !== "" && adresse.port !== "443")) return resolve({ echec: "reseau" });
    let fini = false;
    const finir = (reponse: ReponseAppel) => {
      if (fini) return;
      fini = true;
      clearTimeout(minuterie);
      requete.destroy();
      resolve(reponse);
    };
    const requete = httpsRequest(
      adresse,
      { method: "GET", agent: false, lookup: resolutionSure(), timeout: DELAI_MS, headers: { Accept: "text/plain", "User-Agent": "verification-adresse-devis" } },
      (reponse) => {
        const statut = reponse.statusCode ?? 0;
        const morceaux: Buffer[] = [];
        let taille = 0;
        reponse.on("data", (morceau: Buffer) => {
          taille += morceau.length;
          if (taille > TAILLE_MAX) return finir({ echec: "trop-grand" });
          morceaux.push(morceau);
        });
        reponse.on("end", () => finir({ statut, corps: Buffer.concat(morceaux).toString("utf8") }));
        reponse.on("error", () => finir({ echec: "reseau" }));
      },
    );
    const minuterie = setTimeout(() => finir({ echec: "delai" }), DELAI_MS);
    requete.on("timeout", () => finir({ echec: "delai" }));
    requete.on("error", (erreur) => finir({ echec: classerErreur(erreur) }));
    requete.end();
  });

/** Vérifie que ce domaine (déjà nettoyé) mène à ce site : un appel, une réponse signée attendue. */
export async function verifierDomaine(domaine: string, appeler: Appeleur = appelHttps): Promise<{ ok: true } | { ok: false; raison: Echec }> {
  const defi = nouveauDefi();
  // La réponse doit porter le défi qu'on vient de tirer, et la signature de CE domaine pour ce défi.
  const attendue = reponseDeVerification(domaine, defi);
  if (!attendue) return { ok: false, raison: "cle" };
  const adresse = new URL(`https://${domaine}${CHEMIN_VERIFICATION}`);
  adresse.searchParams.set("defi", defi);
  if (adresse.hostname !== domaine) return { ok: false, raison: "autre-site" };
  const reponse = await appeler(adresse);
  if ("echec" in reponse) return { ok: false, raison: reponse.echec };
  if (reponse.statut >= 300 && reponse.statut < 400) return { ok: false, raison: "redirection" };
  if (reponse.statut !== 200 || !signatureJuste(reponse.corps, attendue)) return { ok: false, raison: "autre-site" };
  return { ok: true };
}

/** Message pour l'équipe quand la vérification échoue : ce qu'il faut faire, en mots simples. */
export function messageDEchec(domaine: string, raison: Echec) {
  switch (raison) {
    case "cle":
      return "La vérification est impossible : la clé du serveur (ENCRYPTION_KEY) manque.";
    case "dns":
      return `${domaine} n'existe pas encore sur internet : ajoutez l'enregistrement CNAME chez l'hébergeur du domaine, puis réessayez.`;
    case "interdite":
      return `${domaine} mène à une adresse interne : il doit pointer vers l'adresse Netlify du site.`;
    case "certificat":
      return `${domaine} répond, mais son cadenas n'est pas encore prêt : réessayez quand https://${domaine} s'ouvre avec le cadenas.`;
    case "delai":
    case "reseau":
      return `${domaine} ne répond pas encore : vérifiez l'enregistrement CNAME et l'alias du domaine sur Netlify, puis réessayez.`;
    case "trop-grand":
    case "redirection":
    case "autre-site":
      return `${domaine} répond, mais ne mène pas à ce site : vérifiez que le CNAME pointe vers l'adresse Netlify du site et que le domaine est ajouté sur Netlify.`;
  }
}
