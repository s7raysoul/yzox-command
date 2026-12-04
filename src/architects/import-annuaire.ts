// L'import d'un coup des entreprises du registre du commerce dont le nom dit « archit… », dans les quatre cantons de
// l'application (lot « import-annuaire », étape 2 de « tous les architectes par canton », 4.12.2026). Lancé par
// scripts/annuaire-importer.ts, jamais par l'application.
//
// Trois temps :
//   1. la lecture du registre, un canton à la fois (une requête bornée par canton ; le canton vient de la liste fixe) ;
//   2. le plan (fonction pure) : pour chaque entreprise, « créer », « compléter », « déjà là », « liquidation » ou « à voir à
//      la main » avec sa raison. Les règles de rapprochement sont celles de l'ajout un par un (annuaire.ts : rapprocherTout,
//      complementDepuisLeRegistre, adresseGardee), avec ce que l'import sait de plus : il a lu TOUT le registre des cantons
//      demandés, il sait donc combien d'entreprises portent chaque nom ;
//   3. l'exécution par la clé de service, par paquets de 50 fiches, avec un journal écrit au fil de l'eau (une ligne par
//      fiche créée ou complétée) qui sert à défaire l'import (defaireImport).
//
// Décisions (patron et orchestrateur, 4.12.2026) : les entreprises en liquidation ne sont pas importées ; une raison
// individuelle ne garde que le code postal et la localité ; aucune recherche payante, aucune tâche ; une fiche « ne plus
// contacter » n'est jamais touchée ; deux homonymes nouveaux : le premier est créé, le second va dans « à voir ».
//
// Charge : aucune lecture lourde (aucun appel de fonction de la base) ; une lecture légère de la table par tranches de 1 000
// fiches, puis des écritures de 50 lignes au plus. À l'insertion d'une fiche tournent les déclencheurs légers de la table
// (architects_canton, architects_nature, architects_origine, architects_ne_plus_contacter et son journal) ; aucun
// déclencheur de notes (les notes ne lisent pas la table des architectes).
//
// Sans Next (essais : import-annuaire.test.ts).

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { COLONNES_CARNET, adresseGardee, cleDuRegistre, complementDepuisLeRegistre, estIndividuelle, rapprocherTout, type FicheDuCarnet } from "./annuaire";
import { CANTONS_DE_L_APPLICATION, type SigleCanton } from "./cantons";
import { REGISTRE_GRAPHE, REGISTRE_SOURCE_NOM, interroger, lireReponseRegistre, type Dependances, type EntrepriseRegistre } from "./registre";

type Client = SupabaseClient<Database>;

// ---------------------------------------------------------------------------------------------------------------------
// 1. La lecture du registre.

/** Lignes au plus par canton (Vaud : 740 entreprises, quelques lignes en double). Atteint : la lecture est jugée incomplète. */
export const IMPORT_LIMITE = 5_000;
/** Délai d'une requête (mesuré le 4.12.2026 : 0,5 à 1,4 s par canton). */
export const DELAI_IMPORT_MS = 30_000;

/** Un canton de l'application ? (le seul texte qui entre dans la requête, revérifié ici). */
export function estCantonDImport(c: string): c is SigleCanton {
  return (CANTONS_DE_L_APPLICATION as readonly string[]).includes(c);
}

/**
 * La requête d'un canton : les entreprises dont la raison sociale contient « archit », sans tenir compte de la casse
 * (« Architektur », « architecte », « ARCHITETTO » ; le motif n'a pas de lettre accentuée). Ni le but ni le tri : le nom suffit.
 */
export function requeteImport(canton: SigleCanton): string {
  if (!estCantonDImport(canton)) throw new Error("Canton refusé pour l'import.");
  return `PREFIX schema: <http://schema.org/>
PREFIX admin: <https://schema.ld.admin.ch/>
SELECT ?e ?nom ?langue ?canton ?localite ?cp ?rue ?uid ?forme WHERE { GRAPH <${REGISTRE_GRAPHE}> {
  VALUES ?canton { "${canton}" }
  ?a schema:addressRegion ?canton .
  ?e schema:address ?a ; schema:name ?nom .
  FILTER(REGEX(?nom, "archit", "i"))
  ?e a admin:ZefixOrganisation .
  BIND(LANG(?nom) AS ?langue)
  OPTIONAL { ?a schema:addressLocality ?localite }
  OPTIONAL { ?a schema:postalCode ?cp }
  OPTIONAL { ?a schema:streetAddress ?rue }
  OPTIONAL { ?e schema:identifier ?idn . ?idn schema:name "CompanyUID" ; schema:value ?uid }
  OPTIONAL { ?e schema:additionalType ?t . GRAPH ?g { ?t schema:name ?forme } FILTER(LANG(?forme) = "fr") }
} } LIMIT ${IMPORT_LIMITE}`;
}

/** L'ordre des langues de la raison sociale : français, sans langue (la raison inscrite), allemand, italien, anglais, le reste. */
export const ORDRE_DES_LANGUES = ["fr", "", "de", "it", "en"];

/** Les lignes triées par la langue de leur nom (tri stable : à langue égale, l'ordre de la réponse reste). */
export function lignesParLangue(lignes: unknown[]): unknown[] {
  const rang = (l: unknown) => {
    const v = (l as { langue?: { value?: unknown } } | null)?.langue?.value;
    const i = ORDRE_DES_LANGUES.indexOf(typeof v === "string" ? v.toLowerCase() : "");
    return i >= 0 ? i : ORDRE_DES_LANGUES.length;
  };
  return lignes.map((l, i) => ({ l, i, r: rang(l) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.l);
}

export type LectureCanton = { ok: true; entreprises: EntrepriseRegistre[]; lignes: number } | { ok: false; raison: "delai" | "reseau" | "reponse" | "tronquee" };

/** Lit un canton. Ne lève pas ; une réponse qui atteint la limite est refusée (« tronquee ») : rien n'est importé à moitié. */
export async function lireCantonAuRegistre(canton: SigleCanton, deps: Dependances = {}): Promise<LectureCanton> {
  const r = await interroger(requeteImport(canton), DELAI_IMPORT_MS, deps);
  if (!r.ok) return r;
  const lignes = (r.json as { results?: { bindings?: unknown[] } } | null)?.results?.bindings;
  if (!Array.isArray(lignes)) return { ok: false, raison: "reponse" };
  if (lignes.length >= IMPORT_LIMITE) return { ok: false, raison: "tronquee" };
  // Une entreprise peut avoir sa raison sociale en plusieurs langues : la ligne gardée (la première par n° IDE, registre.ts)
  // est choisie dans un ordre fixe, pas au hasard de la réponse.
  const lues = lireReponseRegistre({ results: { bindings: lignesParLangue(lignes) } });
  if (!lues) return { ok: false, raison: "reponse" };
  // Seulement le canton demandé, et un nom qui dit vraiment « archit » (revérifié ici).
  return { ok: true, lignes: lignes.length, entreprises: lues.filter((e) => e.canton === canton && /archit/i.test(e.nom)) };
}

// ---------------------------------------------------------------------------------------------------------------------
// 2. Le plan.

export type FicheImport = FicheDuCarnet & { ne_plus_contacter: boolean };
export const COLONNES_IMPORT = `${COLONNES_CARNET}, ne_plus_contacter`;

export type Sort = "creer" | "completer" | "deja-la" | "liquidation" | "a-voir";
export const SORTS: readonly Sort[] = ["creer", "completer", "deja-la", "liquidation", "a-voir"];

export type RaisonAVoir =
  /** Le carnet a ce nom pour une entreprise d'un autre canton. */
  | "homonyme-autre-canton"
  /** Le carnet a ce nom pour une autre entreprise du registre (autre n° IDE). */
  | "autre-numero-ide"
  /** Plusieurs entreprises du registre portent ce nom (une fiche, ou aucune fiche encore) : on ne sait pas laquelle. */
  | "plusieurs-candidats"
  /** Même nom qu'une entreprise créée juste avant par cet import (le nom normalisé est unique au carnet). */
  | "homonyme-nouveau"
  /** Une succursale (« …, succursale de … ») d'une entreprise créée juste avant par cet import : même nom, une seule fiche. */
  | "succursale"
  /** La fiche du carnet n'a pas de canton, et tous les cantons n'ont pas été lus : on ne peut pas compter les homonymes. */
  | "fiche-sans-canton"
  /** La fiche du carnet n'a pas de canton, et son adresse n'a pas le code postal du registre (peut-être à l'étranger). */
  | "fiche-sans-canton-ailleurs"
  /** Le nom, sans « SA » ni « Sàrl », est trop court pour une fiche. */
  | "nom-trop-court"
  /** L'écriture a échoué (dit par l'exécution). */
  | "echec-ecriture";

export const PHRASES_A_VOIR: Record<RaisonAVoir, string> = {
  "homonyme-autre-canton": "même nom au carnet pour une entreprise d'un autre canton",
  "autre-numero-ide": "même nom au carnet pour une autre entreprise du registre (autre n° IDE)",
  "plusieurs-candidats": "plusieurs entreprises du registre portent ce nom",
  "homonyme-nouveau": "même nom qu'une autre entreprise créée par cet import",
  succursale: "succursale d'une entreprise créée par cet import (même nom)",
  "fiche-sans-canton": "même nom au carnet, fiche sans canton (tous les cantons n'ont pas été lus)",
  "fiche-sans-canton-ailleurs": "même nom au carnet, fiche sans canton dont l'adresse n'a pas le code postal du registre",
  "nom-trop-court": "nom trop court pour une fiche",
  "echec-ecriture": "l'écriture a échoué",
};

export type Complement = ReturnType<typeof complementDepuisLeRegistre>;

export type Decision =
  | { sort: "creer"; e: EntrepriseRegistre; cle: string }
  | { sort: "completer"; e: EntrepriseRegistre; fiche: FicheImport; complement: Complement }
  | { sort: "deja-la"; e: EntrepriseRegistre; fiche: FicheImport; neplusContacter: boolean }
  | { sort: "liquidation"; e: EntrepriseRegistre }
  | { sort: "a-voir"; e: EntrepriseRegistre; raison: RaisonAVoir; fiche?: FicheImport };

/** Une succursale : dite dans le nom (« …, succursale de … ») ou par la forme juridique (« Succursale suisse… »). */
export const estSuccursale = (e: Pick<EntrepriseRegistre, "succursale" | "forme">) => e.succursale || /^succursale/i.test(e.forme ?? "");

const rangCanton = (c: SigleCanton | null) => {
  const i = c ? CANTONS_DE_L_APPLICATION.indexOf(c) : -1;
  return i >= 0 ? i : CANTONS_DE_L_APPLICATION.length;
};

/**
 * Le plan d'import (pure fonction). `tousLesCantons` : les quatre cantons ont été lus (le nombre d'entreprises par nom est
 * alors connu partout). L'ordre est fixe (les sièges avant les succursales, puis Vaud, Fribourg, Genève, Neuchâtel, puis le
 * n° IDE) : entre deux homonymes nouveaux, le même est toujours le premier, et une reprise refait le même plan.
 */
export function planDImport(entreprises: EntrepriseRegistre[], fiches: FicheImport[], { maintenant, tousLesCantons }: { maintenant: string; tousLesCantons: boolean }): Decision[] {
  const parUid = new Map<string, EntrepriseRegistre>();
  for (const e of entreprises) if (!parUid.has(e.uid)) parUid.set(e.uid, e);
  // Les sièges avant les succursales (le siège d'abord créé, sa succursale reconnue ensuite), puis Vaud, Fribourg, Genève,
  // Neuchâtel, puis le n° IDE.
  const liste = [...parUid.values()].sort((a, b) => Number(estSuccursale(a)) - Number(estSuccursale(b)) || rangCanton(a.canton) - rangCanton(b.canton) || a.uid.localeCompare(b.uid));

  // Combien d'entreprises lues (en liquidation comprises : un homonyme en liquidation laisse un doute) portent chaque nom.
  // Par nom (pour une fiche sans canton) et par nom et canton (pour une fiche du même canton : la règle de l'ajout un par un).
  const candidats = new Map<string, number>();
  const plus = (k: string) => candidats.set(k, (candidats.get(k) ?? 0) + 1);
  for (const e of liste) {
    const cle = cleDuRegistre(e);
    if (cle) {
      plus(cle);
      plus(`${cle}|${e.canton}`);
    }
  }
  const liens = rapprocherTout(liste, fiches);
  const creees = new Set<string>();

  return liste.map((e): Decision => {
    if (e.enLiquidation) return { sort: "liquidation", e };
    const cle = cleDuRegistre(e);
    if (!cle) return { sort: "a-voir", e, raison: "nom-trop-court" };
    const l = liens.get(e.uid) ?? null;
    if (!l) {
      if (creees.has(cle)) return { sort: "a-voir", e, raison: estSuccursale(e) ? "succursale" : "homonyme-nouveau" };
      creees.add(cle);
      return { sort: "creer", e, cle };
    }
    if (l.sorte === "autre-canton") return { sort: "a-voir", e, raison: "homonyme-autre-canton", fiche: l.fiche };
    if (l.sorte === "autre-entreprise") return { sort: "a-voir", e, raison: "autre-numero-ide", fiche: l.fiche };
    if (l.sorte === "incertain") {
      // Incertain pour l'ajout un par un : fiche sans canton, ou plusieurs entreprises à ce nom. L'import, qui a tout lu,
      // complète une fiche sans canton quand une seule entreprise des quatre cantons porte ce nom (décision du 4.12.2026).
      if (l.fiche.canton || (candidats.get(cle) ?? 0) !== 1) return { sort: "a-voir", e, raison: "plusieurs-candidats", fiche: l.fiche };
      if (!tousLesCantons) return { sort: "a-voir", e, raison: "fiche-sans-canton", fiche: l.fiche };
      // Une fiche sans canton peut être à l'étranger (un bureau français qui dépose à Genève) : seulement si son adresse est
      // vide ou porte le code postal du registre.
      if (!adresseCompatible(l.fiche.address, e.codePostal)) return { sort: "a-voir", e, raison: "fiche-sans-canton-ailleurs", fiche: l.fiche };
    } else if (l.par === "nom" && (candidats.get(`${cle}|${e.canton}`) ?? 0) !== 1) {
      return { sort: "a-voir", e, raison: "plusieurs-candidats", fiche: l.fiche };
    }
    if (l.fiche.ne_plus_contacter) return { sort: "deja-la", e, fiche: l.fiche, neplusContacter: true };
    const complement = complementDepuisLeRegistre(l.fiche, e, maintenant);
    if (Object.keys(complement).length === 0) return { sort: "deja-la", e, fiche: l.fiche, neplusContacter: false };
    return { sort: "completer", e, fiche: l.fiche, complement };
  });
}

/** L'adresse d'une fiche est-elle vide, ou porte-t-elle ce code postal suisse (quatre chiffres, pas au milieu d'un nombre) ? */
export function adresseCompatible(adresse: string | null, codePostal: string | null): boolean {
  if (!adresse?.trim()) return true;
  if (!codePostal || !/^\d{4}$/.test(codePostal)) return false;
  return new RegExp(`(?<![\\d])${codePostal}(?![\\d])`).test(adresse);
}

/** Les succursales créées par le plan, par canton et au total (une succursale dont le siège n'est pas dans les quatre cantons). */
export function succursalesCreees(plan: Pick<Decision, "sort" | "e">[]): Record<string, number> {
  const n: Record<string, number> = {};
  for (const d of plan)
    if (d.sort === "creer" && estSuccursale(d.e)) {
      n[d.e.canton ?? "?"] = (n[d.e.canton ?? "?"] ?? 0) + 1;
      n.total = (n.total ?? 0) + 1;
    }
  return n;
}

/** La fiche à créer (mêmes champs que l'ajout un par un ; la nature est laissée à la base, public.nature_de_nom). */
export function ligneACreer(e: EntrepriseRegistre, cle: string, maintenant: string) {
  return {
    name: e.nom,
    name_key: cle,
    // Une raison individuelle, ou un nom dont la base ne fera pas un bureau : le code postal et la localité seulement.
    address: adresseGardee(e, estIndividuelle(e)),
    ...(e.canton ? { canton: e.canton, canton_source: "annuaire" } : {}),
    origine: "annuaire",
    source_nom: REGISTRE_SOURCE_NOM,
    source_id: e.uid,
    source_url: e.iri,
    source_lu_le: maintenant,
  };
}

export type Bilan = Record<string, Record<Sort, number>>;

/** Les nombres par canton et par sort (« total » en dernier). */
export function bilanDuPlan(plan: Pick<Decision, "sort" | "e">[]): Bilan {
  const vide = () => Object.fromEntries(SORTS.map((s) => [s, 0])) as Record<Sort, number>;
  const b: Bilan = {};
  for (const d of plan) {
    const c = d.e.canton ?? "?";
    (b[c] ??= vide())[d.sort]++;
    (b.total ??= vide())[d.sort]++;
  }
  return b;
}

// ---------------------------------------------------------------------------------------------------------------------
// 3. L'exécution, et le journal qui permet de la défaire.

export type LigneJournal =
  | { type: "debut"; lu_le: string; hote: string; cantons: string[] }
  // Seulement ce que la défaite lit : l'identifiant de la fiche et son n° IDE (aucun nom : une raison individuelle est le
  // nom d'une personne).
  | { type: "cree"; id: string; uid: string }
  | { type: "complete"; id: string; uid: string; champs: Complement };

/** Ce que l'exécution demande à la base (la clé de service en vrai, une doublure dans les essais). */
export interface BaseImport {
  lireFiches(): Promise<FicheImport[]>;
  inserer(lignes: ReturnType<typeof ligneACreer>[]): Promise<{ ok: true; creees: { id: string; source_id: string | null }[] } | { ok: false; code: string | null }>;
  /** Complète une fiche, chaque champ seulement s'il est encore vide ; rend vrai si la ligne a été écrite. */
  completer(id: string, champs: Complement): Promise<boolean>;
}

export const PAQUET = 50;

export type ResultatExecution = { creees: number; completees: number; echecs: { e: EntrepriseRegistre; raison: RaisonAVoir }[] };

/**
 * Exécute le plan : les créations par paquets de 50 (un paquet refusé par une clé unique est repris fiche par fiche), puis les
 * compléments un par un. Le journal reçoit chaque fiche créée juste après l'écriture, chaque complément juste avant.
 */
export async function executerPlan(
  base: BaseImport,
  plan: Decision[],
  { maintenant, journal, pause = async () => {} }: { maintenant: string; journal: (l: LigneJournal) => void; pause?: () => Promise<void> },
): Promise<ResultatExecution> {
  const res: ResultatExecution = { creees: 0, completees: 0, echecs: [] };
  const aCreer = plan.filter((d): d is Extract<Decision, { sort: "creer" }> => d.sort === "creer");
  const noter = (creees: { id: string; source_id: string | null }[]) => {
    for (const c of creees) journal({ type: "cree", id: c.id, uid: c.source_id ?? "" });
    res.creees += creees.length;
  };
  for (let i = 0; i < aCreer.length; i += PAQUET) {
    const paquet = aCreer.slice(i, i + PAQUET);
    const r = await base.inserer(paquet.map((d) => ligneACreer(d.e, d.cle, maintenant)));
    if (r.ok) noter(r.creees);
    else
      for (const d of paquet) {
        const un = await base.inserer([ligneACreer(d.e, d.cle, maintenant)]);
        if (un.ok) noter(un.creees);
        else res.echecs.push({ e: d.e, raison: "echec-ecriture" });
      }
    await pause();
  }
  for (const d of plan) {
    if (d.sort !== "completer") continue;
    journal({ type: "complete", id: d.fiche.id, uid: d.e.uid, champs: d.complement });
    if (await base.completer(d.fiche.id, d.complement)) res.completees++;
    else res.echecs.push({ e: d.e, raison: "echec-ecriture" });
  }
  return res;
}

/** La base réelle, par la clé de service (lectures de la table seulement, jamais d'appel de fonction). */
export function baseSupabase(admin: Client): BaseImport {
  return {
    async lireFiches() {
      const toutes: FicheImport[] = [];
      for (let de = 0; ; de += 1000) {
        const { data, error } = await admin.from("architects").select(COLONNES_IMPORT).order("id").range(de, de + 999);
        if (error) throw new Error(`Le carnet n'a pas pu être lu : ${error.message}`);
        toutes.push(...((data ?? []) as FicheImport[]));
        if ((data ?? []).length < 1000) return toutes;
      }
    },
    async inserer(lignes) {
      const { data, error } = await admin.from("architects").insert(lignes).select("id, source_id");
      return error ? { ok: false, code: error.code ?? null } : { ok: true, creees: data ?? [] };
    },
    async completer(id, champs) {
      let q = admin.from("architects").update(champs).eq("id", id).eq("ne_plus_contacter", false);
      if ("address" in champs) q = q.is("address", null);
      if ("canton" in champs) q = q.is("canton", null);
      if ("source_nom" in champs) q = q.is("source_nom", null);
      const { data, error } = await q.select("id");
      return !error && (data ?? []).length === 1;
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Défaire.

/** Une ligne du journal relue (une ligne illisible est ignorée et comptée). */
export function lireJournal(texte: string): { lignes: LigneJournal[]; illisibles: number } {
  const lignes: LigneJournal[] = [];
  let illisibles = 0;
  for (const brut of texte.split(/\r?\n/)) {
    if (!brut.trim()) continue;
    try {
      const l = JSON.parse(brut) as LigneJournal;
      const id = (l as { id?: unknown }).id;
      const okId = typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);
      if (l.type === "debut" && typeof l.lu_le === "string") lignes.push(l);
      else if (l.type === "cree" && okId && typeof l.uid === "string") lignes.push(l);
      else if (l.type === "complete" && okId && l.champs && typeof l.champs === "object") lignes.push(l);
      else illisibles++;
    } catch {
      illisibles++;
    }
  }
  return { lignes, illisibles };
}

/** Ce que la défaite demande à la base. */
export interface BaseDefaire {
  /** Les fiches créées par ces lancements (origine « annuaire », lues au registre à l'une de ces dates). */
  creeesLe(dates: string[]): Promise<string[]>;
  /** L'état des fiches : leur origine, leur source, si elles ont été modifiées depuis leur création, et si quelque chose s'y rattache. */
  etat(ids: string[]): Promise<Map<string, EtatFiche>>;
  supprimer(ids: string[]): Promise<number>;
  /** Remet à vide les champs écrits par l'import, si la fiche porte encore ce que l'import y a écrit ; vrai si écrit. */
  vider(id: string, champs: Complement): Promise<boolean>;
  /** Les valeurs actuelles de ces champs. */
  valeurs(id: string, champs: string[]): Promise<Record<string, unknown> | null>;
}

export type EtatFiche = { origine: string; source_nom: string | null; source_id: string | null; modifiee: boolean; rattachee: boolean; ne_plus_contacter: boolean };

export type ResultatDefaire = {
  /** Fiches de l'import (origine « annuaire ») qui portent en base la date de lecture d'un des lancements. */
  enBaseALaDate: number;
  /** Fiches créées selon le journal. */
  dansLeJournal: number;
  supprimees: number;
  viderees: number;
  gardees: { id: string; raison: string }[];
  dejaFait: number;
};

const memeValeur = (a: unknown, b: unknown) => (a == null && b == null) || (a != null && b != null && (a === b || new Date(String(a)).getTime() === new Date(String(b)).getTime()));

/**
 * Défait un ou plusieurs lancements : supprime les fiches qu'ils ont créées (seulement si personne ne les a modifiées ni n'y a
 * rattaché un chantier, un client, une recherche ou une personne : sinon elles sont gardées et dites), et remet à vide les
 * champs qu'ils ont complétés (seulement si la fiche porte encore exactement ce que l'import y a écrit). Les fiches créées
 * par un lancement coupé avant d'écrire son journal sont retrouvées par leur date de lecture au registre.
 */
export async function defaireImport(base: BaseDefaire, lignes: LigneJournal[], { aBlanc }: { aBlanc: boolean }): Promise<ResultatDefaire> {
  const res: ResultatDefaire = { enBaseALaDate: 0, dansLeJournal: 0, supprimees: 0, viderees: 0, gardees: [], dejaFait: 0 };
  const dates = lignes.flatMap((l) => (l.type === "debut" ? [l.lu_le] : []));
  const crees = new Map<string, string>();
  for (const l of lignes) if (l.type === "cree") crees.set(l.id, l.uid);
  res.dansLeJournal = crees.size;
  const orphelines = dates.length ? await base.creeesLe(dates) : [];
  res.enBaseALaDate = orphelines.length;
  for (const id of orphelines) if (!crees.has(id)) crees.set(id, "");

  const ids = [...crees.keys()];
  for (let i = 0; i < ids.length; i += PAQUET) {
    const paquet = ids.slice(i, i + PAQUET);
    const etats = await base.etat(paquet);
    const aSupprimer: string[] = [];
    for (const id of paquet) {
      const s = etats.get(id);
      const uid = crees.get(id);
      if (!s) res.dejaFait++;
      else if (s.origine !== "annuaire" || s.source_nom !== REGISTRE_SOURCE_NOM || (uid && s.source_id !== uid)) res.gardees.push({ id, raison: "ce n'est plus la fiche créée par l'import" });
      else if (s.ne_plus_contacter) res.gardees.push({ id, raison: "marquée « ne plus contacter » depuis l'import" });
      else if (s.modifiee) res.gardees.push({ id, raison: "modifiée depuis l'import" });
      else if (s.rattachee) res.gardees.push({ id, raison: "un chantier, un client, une recherche ou une personne s'y rattache" });
      else aSupprimer.push(id);
    }
    if (aSupprimer.length) res.supprimees += aBlanc ? aSupprimer.length : await base.supprimer(aSupprimer);
  }

  for (const l of lignes) {
    if (l.type !== "complete") continue;
    const champs = Object.keys(l.champs);
    const actuelles = await base.valeurs(l.id, champs);
    if (!actuelles) {
      res.gardees.push({ id: l.id, raison: "fiche introuvable" });
      continue;
    }
    const ecrits = champs.filter((c) => c !== "canton_source" && c !== "source_lu_le");
    if (ecrits.every((c) => actuelles[c] == null)) {
      res.dejaFait++;
      continue;
    }
    if (!champs.every((c) => memeValeur(actuelles[c], (l.champs as Record<string, unknown>)[c]))) {
      res.gardees.push({ id: l.id, raison: "complétée par l'import puis modifiée depuis" });
      continue;
    }
    if (aBlanc || (await base.vider(l.id, l.champs))) res.viderees++;
    else res.gardees.push({ id: l.id, raison: "modifiée pendant la défaite" });
  }
  return res;
}

/** La base réelle pour défaire, par la clé de service. */
export function baseDefaireSupabase(admin: Client): BaseDefaire {
  return {
    async creeesLe(dates) {
      // Par tranches de 1 000 (l'API ne rend pas plus d'un coup).
      const ids: string[] = [];
      for (let de = 0; ; de += 1000) {
        const { data, error } = await admin.from("architects").select("id").eq("origine", "annuaire").eq("source_nom", REGISTRE_SOURCE_NOM).in("source_lu_le", dates).order("id").range(de, de + 999);
        if (error) throw new Error(`Lecture impossible : ${error.message}`);
        ids.push(...(data ?? []).map((d) => d.id));
        if ((data ?? []).length < 1000) return ids;
      }
    },
    async etat(ids) {
      // Une lecture légère après l'autre (jamais en même temps).
      const fiches = await admin.from("architects").select("id, origine, source_nom, source_id, created_at, updated_at, ne_plus_contacter").in("id", ids);
      const projets = await admin.from("projects").select("architect_id").in("architect_id", ids);
      const clients = await admin.from("clients").select("architect_id").in("architect_id", ids);
      const recherches = await admin.from("architectes_recherches").select("architect_id").in("architect_id", ids);
      const personnes = await admin.from("architects").select("bureau_id").in("bureau_id", ids);
      for (const r of [fiches, projets, clients, recherches, personnes]) if (r.error) throw new Error(`Lecture impossible : ${r.error.message}`);
      const lies = new Set<string>([
        ...(projets.data ?? []).map((x) => x.architect_id),
        ...(clients.data ?? []).map((x) => x.architect_id),
        ...(recherches.data ?? []).map((x) => x.architect_id),
        ...(personnes.data ?? []).map((x) => x.bureau_id),
      ].filter((x): x is string => !!x));
      return new Map(
        (fiches.data ?? []).map((f) => [
          f.id,
          { origine: f.origine, source_nom: f.source_nom, source_id: f.source_id, modifiee: f.updated_at !== f.created_at, rattachee: lies.has(f.id), ne_plus_contacter: f.ne_plus_contacter },
        ]),
      );
    },
    async supprimer(ids) {
      // Revérifié au moment d'effacer : toujours de l'import, jamais modifiée (updated_at égale à created_at est vérifié par etat).
      const { data, error } = await admin.from("architects").delete().in("id", ids).eq("origine", "annuaire").eq("source_nom", REGISTRE_SOURCE_NOM).eq("ne_plus_contacter", false).select("id");
      if (error) throw new Error(`Suppression impossible : ${error.message}`);
      return (data ?? []).length;
    },
    async valeurs(id, champs) {
      const { data, error } = await admin.from("architects").select(champs.join(", ")).eq("id", id).maybeSingle();
      if (error) throw new Error(`Lecture impossible : ${error.message}`);
      return (data as Record<string, unknown> | null) ?? null;
    },
    async vider(id, champs) {
      const remise = Object.fromEntries(Object.keys(champs).map((c) => [c, null])) as Database["public"]["Tables"]["architects"]["Update"];
      let q = admin.from("architects").update(remise).eq("id", id);
      // Seulement si la fiche porte encore ce que l'import y a écrit (le n° IDE pour la source, le texte pour l'adresse et le canton).
      const c = champs as Record<string, string | undefined>;
      if (c.address) q = q.eq("address", c.address);
      if (c.canton) q = q.eq("canton", c.canton);
      if (c.source_id) q = q.eq("source_nom", REGISTRE_SOURCE_NOM).eq("source_id", c.source_id);
      const { data, error } = await q.select("id");
      return !error && (data ?? []).length === 1;
    },
  };
}
