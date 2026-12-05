import { AsyncLocalStorage } from "node:async_hooks";
import { NOM_APPLICATION } from "@/brand/nom";

/**
 * Identification honnête auprès des services publics interrogés : « Erigo/0.1 (veille interne) », avec un contact quand
 * COLLECTE_CONTACT est rempli (« Erigo/0.1 (veille interne ; contact : … ) »). Aucune adresse n'est écrite dans le code.
 * Une valeur qui ne peut pas aller telle quelle dans un en-tête HTTP (accent, retour à la ligne, parenthèse, plus de 120
 * caractères) est ignorée en entier, avec un avertissement dans le journal : jamais déformée (« rené@… » ne doit pas partir
 * en « ren@… »).
 */
export function identification(contact = process.env.COLLECTE_CONTACT, avertir: (message: string) => void = console.warn) {
  const valeur = (contact ?? "").trim();
  const base = `${NOM_APPLICATION}/0.1 (veille interne`;
  if (!valeur) return `${base})`;
  if (!/^[\x20-\x27\x2a-\x7e]{1,120}$/.test(valeur)) {
    avertir("COLLECTE_CONTACT ignoré : seuls les caractères sans accent, sans parenthèse ni retour à la ligne, 120 au plus, peuvent aller dans l'identification des collectes.");
    return `${base})`;
  }
  return `${base} ; contact : ${valeur} )`;
}

export const USER_AGENT = identification();

const RETRY_DELAYS_MS = [2000, 6000];
const REQUEST_TIMEOUT_MS = 30_000;

// L'échéance d'une collecte (src/collectors/run.ts, sousEcheance) : l'heure après laquelle plus aucune requête ne part chez la
// source, pour que la tâche de fond finisse avant d'être coupée par l'hébergeur (src/jobs/budget-collecte.ts). Portée par le
// contexte de l'appel (AsyncLocalStorage) : les collecteurs n'ont rien à transmettre, et les autres usages de ce module
// (architectes, relances, géocodage des entreprises), lancés hors d'une collecte, n'ont pas d'échéance.
const echeances = new AsyncLocalStorage<{ fin: number }>();

/** Une requête refusée ou interrompue parce que le temps donné à la collecte est passé (jamais une panne de la source). */
export class TempsEcoule extends Error {
  constructor(host: string) {
    super(`Temps de collecte écoulé : ${host} n'a plus été interrogé.`);
    this.name = "TempsEcoule";
  }
}

/** Lance `fn` avec une échéance : après `fin` (instant en millisecondes), toute requête de ce module lève TempsEcoule. */
export function sousEcheance<T>(fin: number, fn: () => Promise<T>): Promise<T> {
  return echeances.run({ fin }, fn);
}

/** Le temps de l'échéance en cours, en millisecondes (Infinity hors d'une collecte bornée). */
function resteAvantEcheance() {
  const e = echeances.getStore();
  return e ? e.fin - Date.now() : Infinity;
}

/**
 * Requête avec deux nouvelles tentatives en cas d'erreur passagère (réseau, délai dépassé, 429, 5xx).
 * Les autres erreurs (403, 404…) sont remontées tout de suite. Sous une échéance (sousEcheance) : la requête attend au plus
 * jusqu'à l'échéance, et aucune requête ni nouvelle tentative ne part au-delà (TempsEcoule). `lire` : la lecture du contenu
 * (texte, octets), faite ici, dans la même tentative : le délai de la requête coupe aussi la lecture, et une lecture coupée par
 * l'échéance se dit TempsEcoule, jamais « The operation was aborted due to timeout » (une lecture coupée autrement est une
 * erreur passagère, comme une requête coupée).
 */
async function request<T>(url: string, lire: (res: Response) => Promise<T>): Promise<T> {
  const host = new URL(url).host;
  for (let attempt = 0; ; attempt++) {
    const reste = resteAvantEcheance();
    if (reste <= 0) throw new TempsEcoule(host);
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(Math.min(REQUEST_TIMEOUT_MS, reste)),
        cache: "no-store",
      });
      if (res.ok) return await lire(res);
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt >= RETRY_DELAYS_MS.length) {
        throw new Error(`HTTP ${res.status} sur ${host}`, { cause: "http" });
      }
    } catch (e) {
      const httpError = e instanceof Error && e.cause === "http";
      // Coupée par l'échéance (et non par le délai ordinaire de la requête) : le temps est passé, pas la source en panne.
      if (!httpError && resteAvantEcheance() <= 50) throw new TempsEcoule(host);
      if (httpError || attempt >= RETRY_DELAYS_MS.length) {
        throw httpError ? e : new Error(`${host} injoignable : ${(e as Error).message}`);
      }
    }
    if (resteAvantEcheance() <= RETRY_DELAYS_MS[attempt]) throw new TempsEcoule(host);
    await sleep(RETRY_DELAYS_MS[attempt]);
  }
}

export async function fetchText(url: string): Promise<string> {
  return request(url, (res) => res.text());
}

export async function fetchBytes(url: string): Promise<Uint8Array> {
  return request(url, async (res) => new Uint8Array(await res.arrayBuffer()));
}

export async function fetchJson<T>(url: string): Promise<T> {
  return JSON.parse(await fetchText(url)) as T;
}

/**
 * Page dont l'adresse vient d'une source non fiable (réponse d'un modèle) : chaque redirection est suivie à la main
 * et doit être acceptée par `allow`, et la lecture s'arrête à `maxBytes`. Pas de nouvelle tentative.
 */
/**
 * Comme fetchCheckedText, et rend aussi l'adresse finale (après les redirections, chacune contrôlée par allow) : la recherche
 * des coordonnées juge le site sur l'adresse où la page a vraiment été lue.
 */
export async function fetchCheckedPage(url: string, allow: (url: URL) => Promise<boolean>, maxBytes = 2_000_000): Promise<{ text: string; url: string }> {
  let current = new URL(url);
  for (let hop = 0; hop <= 3; hop++) {
    if (!(await allow(current))) throw new Error(`Adresse refusée : ${current.host}`);
    const res = await fetch(current, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
      redirect: "manual",
    });
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      current = new URL(location, current);
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} sur ${current.host}`);
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (reader && size < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
    await reader?.cancel().catch(() => {});
    return { text: new TextDecoder().decode(Buffer.concat(chunks)), url: current.href };
  }
  throw new Error("Trop de redirections.");
}

export async function fetchCheckedText(url: string, allow: (url: URL) => Promise<boolean>, maxBytes = 2_000_000) {
  return (await fetchCheckedPage(url, allow, maxBytes)).text;
}

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isoDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

/** "28.10.2026" → "2026-10-28" */
export function swissDateToIso(value: string) {
  const match = value.match(/(\d{2})\.(\d{2})\.(\d{4})/);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : null;
}

// Certaines sources envoient la typographie Windows-1252 sous forme de caractères de contrôle C1 (ex. \u0092 pour ’).
const CP1252_C1: Record<string, string> = {
  "\u0085": "…",
  "\u0091": "‘",
  "\u0092": "’",
  "\u0093": "“",
  "\u0094": "”",
  "\u0096": "–",
  "\u0097": "—",
};

export function fixCp1252(text: string) {
  return text.replace(/[\u0085\u0091-\u0094\u0096\u0097]/g, (c) => CP1252_C1[c]);
}

export function stripHtml(html: string) {
  return html
    .replace(/<br\s*\/?>|<\/p>|<\/li>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}
