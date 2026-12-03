// Le carnet des architectes (écran /architectes, 4.12.2026) : ce que l'adresse de la page dit (canton, nom cherché, ajoutés à
// la main, ordre), l'appel de public.architectes_chercher qui en sort, et la lecture de sa réponse. Fonctions pures, sans
// lecture : l'écran et ses essais (carnet.test.ts) s'en servent. Rien ici n'importe le serveur : le navigateur s'en sert aussi
// (« Voir la suite »).

import { CANTONS, CANTONS_DE_L_APPLICATION, estUnCanton, nomDuCanton, type SigleCanton } from "./cantons";
import { formatCount as formatN } from "@/estimates/numbers";
import { localityOf, searchKey } from "./normalize";

/** Bureaux par page : « Voir la suite » en ajoute autant. La base en accepte 200 au plus par appel. */
export const BUREAUX_PAR_PAGE = 50;

export type Filtres = {
  /** Un canton, « sans » (les bureaux sans canton) ou null (tous). */
  canton: SigleCanton | "sans" | null;
  /** Le nom cherché, tel que tapé (100 caractères au plus). */
  q: string;
  /** Seulement les bureaux ajoutés à la main. */
  aLaMain: boolean;
  /** « activite » : les plus actifs d'abord (l'ordre d'avant) ; « nom » : de A à Z. */
  tri: "activite" | "nom";
};

export const SANS_FILTRE: Filtres = { canton: null, q: "", aLaMain: false, tri: "activite" };

type Parametres = Record<string, string | string[] | undefined>;

const premier = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Les filtres lus dans l'adresse ; une valeur inconnue est ignorée (jamais d'erreur pour un lien abîmé). */
export function lireFiltres(p: Parametres): Filtres {
  const canton = premier(p.canton).trim();
  const sigle = canton.toUpperCase();
  return {
    canton: canton.toLowerCase() === "sans" ? "sans" : estUnCanton(sigle) ? sigle : null,
    q: premier(p.q).trim().slice(0, 100),
    aLaMain: premier(p.origine) === "main",
    tri: premier(p.tri) === "nom" ? "nom" : "activite",
  };
}

/** L'adresse de la page pour ces filtres (les valeurs par défaut n'y sont pas écrites) ; `change` remplace une partie. */
export function adresseDuCarnet(f: Filtres, change: Partial<Filtres> = {}): string {
  const g = { ...f, ...change };
  const p = new URLSearchParams();
  if (g.canton) p.set("canton", g.canton);
  if (g.q) p.set("q", g.q);
  if (g.aLaMain) p.set("origine", "main");
  if (g.tri === "nom") p.set("tri", "nom");
  const s = p.toString();
  return s ? `/architectes?${s}` : "/architectes";
}

export type ArgumentsChercher = {
  p_canton: string | undefined;
  p_cle: string | undefined;
  p_origine: string | undefined;
  p_tri: "activite" | "nom";
  p_limite: number;
  p_apres: number;
};

/** L'appel de architectes_chercher pour ces filtres : la recherche passe par searchKey, comme la clé des noms. */
export function argumentsDeRecherche(f: Filtres, apres = 0, limite = BUREAUX_PAR_PAGE): ArgumentsChercher {
  const cle = f.q ? searchKey(f.q) : "";
  return {
    p_canton: f.canton === "sans" ? "inconnu" : (f.canton ?? undefined),
    p_cle: cle || undefined,
    p_origine: f.aLaMain ? "main" : undefined,
    p_tri: f.tri,
    p_limite: Math.min(200, Math.max(1, Math.floor(limite))),
    p_apres: Math.max(0, Math.floor(apres)),
  };
}

export type Bureau = {
  id: string;
  name: string;
  address: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  canton: string | null;
  canton_source: string | null;
  origine: string;
  ajoute_le: string | null;
  ajoute_par_nom: string | null;
  projects_total: number;
  relevant_90d: number;
  last_project_on: string | null;
  cantons_chantiers: string[];
};

export type ReponseChercher = {
  total: number;
  avecEmail: number;
  parCanton: { canton: string | null; n: number }[];
  bureaux: Bureau[];
};

const nombre = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const texte = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);

/** La réponse de architectes_chercher, lue sans confiance aveugle : ce qui manque vaut zéro ou vide. */
export function lireReponseChercher(data: unknown): ReponseChercher {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const parCanton = Array.isArray(d.par_canton)
    ? d.par_canton.map((x) => ({ canton: texte((x as Record<string, unknown>)?.canton), n: nombre((x as Record<string, unknown>)?.n) }))
    : [];
  const bureaux = Array.isArray(d.bureaux)
    ? d.bureaux
        .filter((b): b is Record<string, unknown> => Boolean(b) && typeof b === "object" && typeof (b as Record<string, unknown>).id === "string")
        .map((b) => ({
          id: b.id as string,
          name: texte(b.name) ?? "Bureau sans nom",
          address: texte(b.address),
          email: texte(b.email),
          phone: texte(b.phone),
          website: texte(b.website),
          canton: texte(b.canton),
          canton_source: texte(b.canton_source),
          origine: texte(b.origine) ?? "avis",
          ajoute_le: texte(b.ajoute_le),
          ajoute_par_nom: texte(b.ajoute_par_nom),
          projects_total: nombre(b.projects_total),
          relevant_90d: nombre(b.relevant_90d),
          last_project_on: texte(b.last_project_on),
          cantons_chantiers: Array.isArray(b.cantons_chantiers) ? b.cantons_chantiers.filter((c): c is string => typeof c === "string") : [],
        }))
    : [];
  return { total: nombre(d.total), avecEmail: nombre(d.avec_email), parCanton, bureaux };
}

export type PastilleCanton = { cle: SigleCanton | "sans" | null; label: string; n: number; pris: boolean };

/**
 * Les pastilles des cantons : « Tous », puis les quatre cantons de l'application (toujours, même à zéro : on sait qu'ils sont
 * là), puis les autres cantons qui ont des bureaux (ordre officiel), puis « Sans canton » s'il y en a (ou s'il est pris).
 * Les nombres ne tiennent pas compte du canton choisi (par_canton) : chaque pastille dit ce qu'on verrait en la touchant.
 */
export function pastillesDesCantons(parCanton: ReponseChercher["parCanton"], choisi: Filtres["canton"]): PastilleCanton[] {
  const n = new Map<string | null, number>(parCanton.map((x) => [x.canton, x.n]));
  const tous = parCanton.reduce((s, x) => s + x.n, 0);
  const pastilles: PastilleCanton[] = [{ cle: null, label: "Tous", n: tous, pris: choisi === null }];
  for (const s of CANTONS_DE_L_APPLICATION) pastilles.push({ cle: s, label: nomDuCanton(s), n: n.get(s) ?? 0, pris: choisi === s });
  for (const c of CANTONS) {
    if (CANTONS_DE_L_APPLICATION.includes(c.sigle)) continue;
    if ((n.get(c.sigle) ?? 0) > 0 || choisi === c.sigle) pastilles.push({ cle: c.sigle, label: c.nom, n: n.get(c.sigle) ?? 0, pris: choisi === c.sigle });
  }
  const sans = n.get(null) ?? 0;
  if (sans > 0 || choisi === "sans") pastilles.push({ cle: "sans", label: "Sans canton", n: sans, pris: choisi === "sans" });
  return pastilles;
}

const ARTICLE: Partial<Record<SigleCanton, string>> = { VS: "du ", TI: "du ", JU: "du ", GR: "des ", UR: "d’", OW: "d’", NW: "d’", AG: "d’", AR: "d’", AI: "d’" };

/** « dans le canton de Genève », « du Valais », « sans canton », « » (tous) : pour les phrases de l'écran. */
export function ouDansLeCanton(canton: Filtres["canton"]): string {
  if (canton === "sans") return "sans canton";
  if (!canton) return "";
  return `dans le canton ${ARTICLE[canton] ?? "de "}${nomDuCanton(canton)}`;
}

/** La phrase sous le titre : combien de bureaux pour ce choix, et combien ont un e-mail. */
export function phraseDuCarnet(r: Pick<ReponseChercher, "total" | "avecEmail">, f: Filtres): string {
  const precisions = (pluriel: boolean) =>
    [f.aLaMain ? (pluriel ? "ajoutés à la main" : "ajouté à la main") : "", ouDansLeCanton(f.canton), f.q ? `pour «\u00a0${f.q}\u00a0»` : ""].filter(Boolean).join(" ");
  if (r.total === 0) return f.q || f.canton || f.aLaMain ? `Aucun bureau ${precisions(false)}.` : "Aucun bureau pour l'instant.";
  const bureaux = `${formatN(r.total)} ${r.total > 1 ? "bureaux" : "bureau"}`;
  return `${[bureaux, precisions(r.total > 1)].filter(Boolean).join(" ")}, dont ${formatN(r.avecEmail)} avec e-mail.`;
}

/** « 50 sur 416 montrés. » sous une liste qui continue ; null quand tout est montré. */
export function phraseDeLaSuite(montres: number, total: number): string | null {
  return total > montres ? `${formatN(montres)} sur ${formatN(total)} montrés.` : null;
}

/**
 * Sous le nom d'un bureau dans la liste : sa localité, ses chantiers pour vos métiers des trois derniers mois (le nombre dit
 * ce qu'il compte), et « ajouté à la main » pour un bureau donné par un membre. null : rien à dire.
 */
export function sousTitreBureau(b: Pick<Bureau, "address" | "relevant_90d" | "origine">): string | null {
  const chantiers = b.relevant_90d > 0 ? `${formatN(b.relevant_90d)} ${b.relevant_90d > 1 ? "chantiers" : "chantier"} pour vous en 3 mois` : null;
  return [localityOf(b.address), chantiers, b.origine === "main" ? "ajouté à la main" : null].filter(Boolean).join(" · ") || null;
}
