// Le carnet des architectes (écran /architectes, 4.12.2026) : bureaux ET personnes. Ce que l'adresse de la page dit (canton,
// nom cherché, bureaux ou personnes, ajoutés à la main, « ne plus contacter », ordre), l'appel de public.architectes_chercher
// qui en sort, et la lecture de sa réponse. Fonctions pures, sans lecture : l'écran et ses essais (carnet.test.ts) s'en
// servent. Rien ici n'importe le serveur : le navigateur s'en sert aussi (« Voir la suite », « Son bureau »).

import { formatCount as formatN } from "@/estimates/numbers";
import { CANTONS, CANTONS_DE_L_APPLICATION, estUnCanton, nomDuCanton, type SigleCanton } from "./cantons";
import { localityOf, searchKey } from "./normalize";

/** Fiches par page : « Voir la suite » en ajoute autant. La base en accepte 200 au plus par appel. */
export const FICHES_PAR_PAGE = 50;

/** La nature d'une fiche : un bureau, une personne, ou pas encore classée (la base ne devine jamais une personne). */
export type Nature = "bureau" | "personne";
/** Le filtre de nature : « inconnue » = les fiches pas encore classées. */
export type FiltreNature = Nature | "inconnue";

export type Filtres = {
  /** Un canton, « sans » (les fiches sans canton) ou null (tous). */
  canton: SigleCanton | "sans" | null;
  /** Le nom cherché, tel que tapé (100 caractères au plus). */
  q: string;
  /** Bureaux, personnes, fiches à classer, ou null (toutes). */
  nature: FiltreNature | null;
  /** Seulement les fiches ajoutées à la main. */
  aLaMain: boolean;
  /** Seulement les fiches venues du registre du commerce (origine « annuaire »). Jamais avec aLaMain : une origine à la fois. */
  duRegistre: boolean;
  /** Seulement les fiches marquées « ne plus contacter ». */
  nePlusContacter: boolean;
  /** « activite » : les plus actifs d'abord ; « nom » : de A à Z. */
  tri: "activite" | "nom";
};

export const SANS_FILTRE: Filtres = { canton: null, q: "", nature: null, aLaMain: false, duRegistre: false, nePlusContacter: false, tri: "activite" };

type Parametres = Record<string, string | string[] | undefined>;

const premier = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

// La nature dans l'adresse : des mots lisibles (« a-classer » plutôt que « inconnue »).
const NATURE_DANS_L_ADRESSE: Record<FiltreNature, string> = { bureau: "bureaux", personne: "personnes", inconnue: "a-classer" };

/** Les filtres lus dans l'adresse ; une valeur inconnue est ignorée (jamais d'erreur pour un lien abîmé). */
export function lireFiltres(p: Parametres): Filtres {
  const canton = premier(p.canton).trim();
  const sigle = canton.toUpperCase();
  const nature = premier(p.nature).trim().toLowerCase();
  return {
    canton: canton.toLowerCase() === "sans" ? "sans" : estUnCanton(sigle) ? sigle : null,
    q: premier(p.q).trim().slice(0, 100),
    nature: (Object.keys(NATURE_DANS_L_ADRESSE) as FiltreNature[]).find((n) => NATURE_DANS_L_ADRESSE[n] === nature) ?? null,
    aLaMain: premier(p.origine) === "main",
    duRegistre: premier(p.origine) === "registre",
    nePlusContacter: premier(p.contacter) === "non",
    tri: premier(p.tri) === "nom" ? "nom" : "activite",
  };
}

/** L'adresse de la page pour ces filtres (les valeurs par défaut n'y sont pas écrites) ; `change` remplace une partie. */
export function adresseDuCarnet(f: Filtres, change: Partial<Filtres> = {}): string {
  const g = { ...f, ...change };
  const p = new URLSearchParams();
  if (g.canton) p.set("canton", g.canton);
  if (g.q) p.set("q", g.q);
  if (g.nature) p.set("nature", NATURE_DANS_L_ADRESSE[g.nature]);
  if (g.aLaMain) p.set("origine", "main");
  else if (g.duRegistre) p.set("origine", "registre");
  if (g.nePlusContacter) p.set("contacter", "non");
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
  p_nature: string | undefined;
  p_ne_plus_contacter: boolean | undefined;
};

/** L'appel de architectes_chercher pour ces filtres : la recherche passe par searchKey, comme la clé des noms. */
export function argumentsDeRecherche(f: Filtres, apres = 0, limite = FICHES_PAR_PAGE): ArgumentsChercher {
  const cle = f.q ? searchKey(f.q) : "";
  return {
    p_canton: f.canton === "sans" ? "inconnu" : (f.canton ?? undefined),
    p_cle: cle || undefined,
    p_origine: f.aLaMain ? "main" : f.duRegistre ? "annuaire" : undefined,
    p_tri: f.tri,
    p_limite: Math.min(200, Math.max(1, Math.floor(limite))),
    p_apres: Math.max(0, Math.floor(apres)),
    p_nature: f.nature ?? undefined,
    // Seulement « vrai » : sans ce filtre, les fiches marquées restent dans la liste, avec leur marque (rien n'est caché).
    p_ne_plus_contacter: f.nePlusContacter ? true : undefined,
  };
}

export type Fiche = {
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
  nature: Nature | null;
  bureau_id: string | null;
  bureau_nom: string | null;
  /** Pour un bureau : le nombre de personnes rattachées. */
  personnes: number;
  ne_plus_contacter: boolean;
  ne_plus_contacter_le: string | null;
  ne_plus_contacter_raison: string | null;
  source_nom: string | null;
};

export type ReponseChercher = {
  total: number;
  avecEmail: number;
  parCanton: { canton: string | null; n: number }[];
  fiches: Fiche[];
};

const nombre = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const texte = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);

/** Une nature lue telle quelle, jamais devinée. */
export function natureLue(v: unknown): Nature | null {
  return v === "bureau" || v === "personne" ? v : null;
}

/** La réponse de architectes_chercher, lue sans confiance aveugle : ce qui manque vaut zéro ou vide. */
export function lireReponseChercher(data: unknown): ReponseChercher {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const parCanton = Array.isArray(d.par_canton)
    ? d.par_canton.map((x) => ({ canton: texte((x as Record<string, unknown>)?.canton), n: nombre((x as Record<string, unknown>)?.n) }))
    : [];
  const fiches = Array.isArray(d.bureaux)
    ? d.bureaux
        .filter((b): b is Record<string, unknown> => Boolean(b) && typeof b === "object" && typeof (b as Record<string, unknown>).id === "string")
        .map((b) => ({
          id: b.id as string,
          name: texte(b.name) ?? "Fiche sans nom",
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
          nature: natureLue(b.nature),
          bureau_id: texte(b.bureau_id),
          bureau_nom: texte(b.bureau_nom),
          personnes: nombre(b.personnes),
          ne_plus_contacter: b.ne_plus_contacter === true,
          ne_plus_contacter_le: texte(b.ne_plus_contacter_le),
          ne_plus_contacter_raison: texte(b.ne_plus_contacter_raison),
          source_nom: texte(b.source_nom),
        }))
    : [];
  return { total: nombre(d.total), avecEmail: nombre(d.avec_email), parCanton, fiches };
}

export type PastilleCanton = { cle: SigleCanton | "sans" | null; label: string; n: number; pris: boolean };

/**
 * Les pastilles des cantons : « Tous », puis les quatre cantons de l'application (toujours, même à zéro : on sait qu'ils sont
 * là), puis les autres cantons qui ont des fiches (ordre officiel), puis « Sans canton » s'il y en a (ou s'il est pris).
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

/**
 * Le mot qui compte la liste : « bureaux » et « personnes » quand la liste n'a que cela, « fiches à classer », et sinon
 * « architectes » (bureaux et personnes ensemble : jamais « bureaux » pour une liste qui contient des personnes).
 */
export function motDuCompte(n: number, nature: FiltreNature | null): string {
  const pluriel = n > 1;
  if (nature === "bureau") return pluriel ? "bureaux" : "bureau";
  if (nature === "personne") return pluriel ? "personnes" : "personne";
  if (nature === "inconnue") return pluriel ? "fiches à classer" : "fiche à classer";
  return pluriel ? "architectes" : "architecte";
}

/** Le titre de la carte de la liste : le canton choisi, sinon la nature, sinon « Résultats » ou « Architectes ». */
export function titreDeLaListe(f: Filtres): string {
  if (f.canton === "sans") return "Sans canton";
  if (f.canton) return nomDuCanton(f.canton);
  if (f.nature === "bureau") return "Bureaux";
  if (f.nature === "personne") return "Personnes";
  if (f.nature === "inconnue") return "À classer";
  if (f.nePlusContacter) return "Ne plus contacter";
  return f.q ? "Résultats" : "Architectes";
}

/** La phrase sous le titre : combien de fiches pour ce choix, et combien ont un e-mail. */
export function phraseDuCarnet(r: Pick<ReponseChercher, "total" | "avecEmail">, f: Filtres): string {
  const pluriel = r.total > 1;
  // « ajouté » s'accorde : au féminin pour les personnes et les fiches à classer.
  const feminin = f.nature === "personne" || f.nature === "inconnue";
  const ajoute = `ajouté${feminin ? "e" : ""}${pluriel ? "s" : ""} à la main`;
  const precisions = [f.aLaMain ? ajoute : f.duRegistre ? "du registre du commerce" : "", f.nePlusContacter ? "à ne plus contacter" : "", ouDansLeCanton(f.canton), f.q ? `pour «\u00a0${f.q}\u00a0»` : ""]
    .filter(Boolean)
    .join(" ");
  if (r.total === 0) {
    if (!(f.q || f.canton || f.aLaMain || f.duRegistre || f.nature || f.nePlusContacter)) return "Aucun architecte pour l'instant.";
    // Un nom cherché : le carnet n'a rien, mais le registre du commerce, plus bas, peut l'avoir (ne pas dire « aucun » tout court).
    if (f.q) return `Rien dans votre carnet ${precisions}. Regardez dans le registre du commerce, plus bas.`;
    return `${[feminin ? "Aucune" : "Aucun", motDuCompte(1, f.nature), precisions].filter(Boolean).join(" ")}.`;
  }
  // L'ordre se dit aussi : au téléphone, la pastille « De A à Z » peut être hors de l'écran.
  const ordre = f.tri === "nom" ? " De\u00a0A\u00a0à\u00a0Z." : "";
  return `${[`${formatN(r.total)} ${motDuCompte(r.total, f.nature)}`, precisions].filter(Boolean).join(" ")}, dont ${formatN(r.avecEmail)} avec e-mail.${ordre}`;
}

/** « 50 sur 416 montrés. » (« montrées » pour des personnes ou des fiches à classer) ; null quand tout est montré. */
export function phraseDeLaSuite(montres: number, total: number, nature: FiltreNature | null = null): string | null {
  const feminin = nature === "personne" || nature === "inconnue";
  return total > montres ? `${formatN(montres)} sur ${formatN(total)} montré${feminin ? "e" : ""}s.` : null;
}

/** Le plus grand nombre de fiches relues d'un coup au retour (la base en rend 200 au plus par appel). */
export const MONTRES_MAX = 200;

/**
 * Le nombre de fiches montrées, lu dans l'adresse (`n`, posé par « Voir la suite ») : au retour d'une fiche, la liste se
 * relit en une seule lecture jusqu'à l'endroit quitté. Entre une page et MONTRES_MAX ; une valeur fausse vaut une page.
 */
export function lireNombreMontre(p: Parametres): number {
  const n = Number.parseInt(premier(p.n), 10);
  if (!Number.isFinite(n) || n <= FICHES_PAR_PAGE) return FICHES_PAR_PAGE;
  return Math.min(MONTRES_MAX, n);
}

/** L'adresse de la page avec le nombre montré (rien au-dessous d'une page ; plafonné à MONTRES_MAX). */
export function adresseAvecNombre(f: Filtres, montres: number): string {
  const href = adresseDuCarnet(f);
  const n = Math.min(MONTRES_MAX, Math.floor(montres));
  if (n <= FICHES_PAR_PAGE) return href;
  return `${href}${href.includes("?") ? "&" : "?"}n=${n}`;
}

/**
 * Ce que l'écran propose quand la liste est vide : rien pour « Ne plus contacter » ni « À classer » (ajouter n'y a pas de
 * sens) ; sinon « Ajouter un architecte », prérempli avec le nom cherché seulement s'il ressemble à un nom entier (au moins
 * deux mots : « Marie Dupont », « Atelier Lumière ») ; « dup » ou « dupont » seuls ne préremplissent rien.
 */
export function ajoutPropose(f: Filtres): { nom: string | null } | null {
  if (f.nePlusContacter || f.nature === "inconnue") return null;
  const mots = searchKey(f.q).split(" ").filter((m) => m.length >= 2);
  return { nom: mots.length >= 2 ? f.q : null };
}

/** « Bulle, FR » : la localité et le canton, comme le lieu d'un chantier ; le canton seul quand la localité manque. */
export function lieuDeLaFiche(f: Pick<Fiche, "address" | "canton">): string | null {
  const localite = localityOf(f.address);
  return [localite, f.canton].filter(Boolean).join(", ") || null;
}

/**
 * Sous le nom d'une fiche dans la liste : pour une personne, son bureau d'abord ; le lieu (« Bulle, FR ») ; pour un bureau,
 * ses personnes ; les chantiers pour vos métiers des trois derniers mois (le nombre dit ce qu'il compte) ; « ajouté à la
 * main ». null : rien à dire.
 */
export function sousTitreFiche(f: Pick<Fiche, "address" | "canton" | "relevant_90d" | "origine" | "nature" | "bureau_nom" | "personnes">): string | null {
  const chantiers = f.relevant_90d > 0 ? `${formatN(f.relevant_90d)} ${f.relevant_90d > 1 ? "chantiers" : "chantier"} pour vous en 3 mois` : null;
  const personnes = f.nature === "bureau" && f.personnes > 0 ? `${formatN(f.personnes)} ${f.personnes > 1 ? "personnes" : "personne"}` : null;
  const ajoute = f.origine === "main" ? (f.nature === "personne" ? "ajoutée à la main" : "ajouté à la main") : null;
  return [f.nature === "personne" ? f.bureau_nom : null, lieuDeLaFiche(f), personnes, chantiers, ajoute].filter(Boolean).join(" · ") || null;
}

/** Ce que la nature d'une fiche dit en mots (le lecteur d'écran, la fiche). */
export function motDeLaNature(nature: Nature | null): string {
  return nature === "bureau" ? "Bureau" : nature === "personne" ? "Personne" : "Pas encore classé";
}

/**
 * L'adresse d'une fiche ouverte depuis une liste du carnet (une recherche, un canton…) : `liste` (la requête de la liste,
 * « q=…&canton=… ») suit dans `?liste=`, pour que le rond retour y ramène. `base` : l'adresse de la fiche si elle en a déjà
 * une (« ?recherche=… »). Rien n'est ajouté pour la liste entière.
 */
export function ficheDepuisLaListe(id: string, liste: string, base = `/architectes/${id}`): string {
  const propre = new URL(adresseDuCarnet(lireFiltres(Object.fromEntries(new URLSearchParams(String(liste ?? ""))))), "http://x").search.slice(1);
  if (!propre) return base;
  return `${base}${base.includes("?") ? "&" : "?"}liste=${encodeURIComponent(propre)}`;
}

/** Le retour d'une fiche vers la liste d'où l'on vient : relue comme une adresse du carnet (jamais une adresse libre). */
export function retourVersLaListe(liste: string | null | undefined): string | null {
  if (!liste) return null;
  const adresse = adresseDuCarnet(lireFiltres(Object.fromEntries(new URLSearchParams(String(liste).slice(0, 300)))));
  return adresse === "/architectes" ? null : adresse;
}

/** La requête d'une liste du carnet (« q=…&canton=… »), sans le nombre montré : ce que `liste` emporte. */
export function requeteDeLaListe(f: Filtres): string {
  return new URL(adresseDuCarnet(f), "http://x").search.slice(1);
}
