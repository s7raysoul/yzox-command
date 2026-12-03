// Base simulée en mémoire pour les tests (jamais importée par l'application) : chaque requête PostgREST faite par
// supabase-js est interceptée (globalThis.fetch), rien ne sort de la machine, rien n'est écrit dans une vraie base.
// Filtres compris : eq, neq, is.null, not.is.null, in.(…), gte, lte ; « or » est ignoré (rien n'est filtré par lui).
// « on_conflict » (upsert) est ignoré lui aussi : l'écriture est seulement notée.

export const URL_SIMULEE = "http://base-simulee.invalid";

type Ligne = Record<string, unknown>;
export type ErreurSimulee = { code: string; message: string };

export type BaseSimulee = {
  tables: Record<string, Ligne[]>;
  /** Colonnes ou tables inconnues (migration pas encore appliquée) : toute requête qui les nomme échoue (42703). */
  absentes: string[];
  /** Écritures reçues : « PATCH companies {…} ». */
  ecritures: string[];
  /** Refus d'une écriture, comme la base le ferait (contrôle, index unique…) ; null : acceptée. */
  refuser: (table: string, corps: Ligne) => ErreurSimulee | null;
  /** Remet fetch à sa place. */
  fermer: () => void;
};

function garde(ligne: Ligne, cle: string, valeur: string): boolean {
  if (valeur.startsWith("eq.")) return String(ligne[cle]) === valeur.slice(3);
  if (valeur.startsWith("neq.")) return String(ligne[cle]) !== valeur.slice(4);
  if (valeur === "is.null") return ligne[cle] == null;
  if (valeur === "not.is.null") return ligne[cle] != null;
  if (valeur.startsWith("in.(")) return valeur.slice(4, -1).split(",").map((v) => v.replace(/^"|"$/g, "")).includes(String(ligne[cle]));
  if (valeur.startsWith("gte.")) return ligne[cle] != null && String(ligne[cle]) >= valeur.slice(4);
  if (valeur.startsWith("lte.")) return ligne[cle] != null && String(ligne[cle]) <= valeur.slice(4);
  throw new Error(`filtre non simulé : ${cle}=${valeur}`);
}

function filtrer(lignes: Ligne[], params: URLSearchParams) {
  return lignes.filter((ligne) => [...params].every(([cle, valeur]) => ["select", "limit", "order", "or", "offset", "columns", "on_conflict"].includes(cle) || garde(ligne, cle, valeur)));
}

/** Colonnes demandées par « select=a, b, c(x, y) » : seulement le premier niveau. */
function choisir(ligne: Ligne, select: string | null) {
  if (!select || select === "*") return ligne;
  const noms = select.replace(/\([^)]*\)/g, "").split(",").map((n) => n.trim()).filter(Boolean);
  return Object.fromEntries(noms.map((n) => [n, ligne[n] ?? null]));
}

const json = (corps: unknown, status = 200, entetes: Record<string, string> = {}) =>
  new Response(JSON.stringify(corps), { status, headers: { "Content-Type": "application/json", ...entetes } });

export function ouvrirBaseSimulee(tables: Record<string, Ligne[]>): BaseSimulee {
  const fetchAvant = globalThis.fetch;
  const base: BaseSimulee = { tables, absentes: [], ecritures: [], refuser: () => null, fermer: () => (globalThis.fetch = fetchAvant) };
  globalThis.fetch = (async (entree: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof entree === "string" ? entree : entree instanceof URL ? entree.href : entree.url);
    if (url.origin !== URL_SIMULEE) throw new Error(`appel réel refusé : ${url.href}`);
    const methode = (init?.method ?? "GET").toUpperCase();
    const table = url.pathname.replace("/rest/v1/", "");
    const demande = `${table} ${url.searchParams.get("select") ?? ""} ${[...url.searchParams.keys()].join(" ")} ${typeof init?.body === "string" ? init.body : ""}`;
    const absente = base.absentes.find((c) => new RegExp(`\\b${c}\\b`).test(demande));
    if (absente) return json({ code: "42703", message: `${absente} does not exist` }, 400);
    const lignes = filtrer(base.tables[table] ?? [], url.searchParams);
    if (methode === "HEAD") return new Response(null, { status: 200, headers: { "Content-Range": `*/${lignes.length}` } });
    if (methode === "GET") return json(lignes.map((l) => choisir(l, url.searchParams.get("select"))));
    const corps = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Ligne;
    base.ecritures.push(`${methode} ${table} ${JSON.stringify(corps)}`);
    const refus = base.refuser(table, corps);
    if (refus) return json(refus, 409);
    if (methode === "PATCH") {
      for (const l of lignes) Object.assign(l, corps);
      return json(lignes.map((l) => choisir(l, url.searchParams.get("select"))));
    }
    return json([], 201);
  }) as typeof fetch;
  return base;
}
