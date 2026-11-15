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

/**
 * Requête avec deux nouvelles tentatives en cas d'erreur passagère (réseau, délai dépassé, 429, 5xx).
 * Les autres erreurs (403, 404…) sont remontées tout de suite.
 */
async function request(url: string): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(30_000),
        cache: "no-store",
      });
      if (res.ok) return res;
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt >= RETRY_DELAYS_MS.length) {
        throw new Error(`HTTP ${res.status} sur ${new URL(url).host}`, { cause: "http" });
      }
    } catch (e) {
      const httpError = e instanceof Error && e.cause === "http";
      if (httpError || attempt >= RETRY_DELAYS_MS.length) {
        throw httpError ? e : new Error(`${new URL(url).host} injoignable : ${(e as Error).message}`);
      }
    }
    await sleep(RETRY_DELAYS_MS[attempt]);
  }
}

export async function fetchText(url: string): Promise<string> {
  return (await request(url)).text();
}

export async function fetchBytes(url: string): Promise<Uint8Array> {
  return new Uint8Array(await (await request(url)).arrayBuffer());
}

export async function fetchJson<T>(url: string): Promise<T> {
  return JSON.parse(await fetchText(url)) as T;
}

/**
 * Page dont l'adresse vient d'une source non fiable (réponse d'un modèle) : chaque redirection est suivie à la main
 * et doit être acceptée par `allow`, et la lecture s'arrête à `maxBytes`. Pas de nouvelle tentative.
 */
export async function fetchCheckedText(url: string, allow: (url: URL) => Promise<boolean>, maxBytes = 2_000_000) {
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
    return new TextDecoder().decode(Buffer.concat(chunks));
  }
  throw new Error("Trop de redirections.");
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
