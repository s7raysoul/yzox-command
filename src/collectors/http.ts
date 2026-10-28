// Identification honnête et neutre auprès des services publics interrogés.
const USER_AGENT = "YzoxCommand/0.1 (veille interne)";

export async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(30_000),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} sur ${new URL(url).host}`);
  }
  return res.text();
}

export async function fetchBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(30_000),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} sur ${new URL(url).host}`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

export async function fetchJson<T>(url: string): Promise<T> {
  return JSON.parse(await fetchText(url)) as T;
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
