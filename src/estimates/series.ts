import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { avecRepli, colonneAbsente } from "@/lib/repli";
import { supprimerDuStockage } from "@/lib/stockage";
import { PRICE_BUCKET } from "./library";
import { lireBordereau, empreinteFichier, nomDuFichier } from "./lecture";
import { RAISONS } from "./remplir";
import { rendreLaReservation, reserverChiffrage } from "./reservation";

// Les séries de prix gardées (lot 4, base 20261116170000, formes § 10) : une série trouvée dans le dossier d'un appel d'offres,
// ou déposée à part sur la page de l'offre, est gardée dans dossier_series (espace « dossiers », que seul le serveur lit), avec
// son empreinte, une fois par projet ; le chiffrage la lit sans la supprimer. Sans Next : le serveur (clé de service) appelle ces
// fonctions, les tests leur passent un faux client.

type Admin = SupabaseClient<Database>;
export const SERIES_BUCKET = "dossiers";
const ROOT = "dossier-series";

// Un PDF ou un .xls n'est une série que si son nom le dit sans équivoque (« Série de prix », « Bordereau », « Soumission » en tête
// ou « formulaire de soumission ») ; « Liste des soumissionnaires », « Conditions de soumission » n'en sont jamais.
const NOM_DE_SERIE = /s[ée]ries? de prix|bordereau|^\W*(\d+\W*)?soumission\b|\b(formulaire|document|offre) de soumission\b/i;
const PAS_UNE_SERIE = /soumissionnaire|condition|r[èe]glement|liste|instruction|plan\b|cahier/i;
const FORMATS = ["xlsx", "xlsm", "xls", "csv", "pdf"] as const;
type Format = (typeof FORMATS)[number];

const extension = (nom: string) => nom.toLowerCase().split(".").pop() ?? "";

/** Ce que la série dit d'elle-même : lisible (des postes), remplissable, la raison sinon, ses feuilles. */
export type SerieLue = { name: string; format: Format; empreinte: string; taille: number; postes: number; feuilles: NonNullable<Json>; lisible: boolean; remplissable: boolean; raison: string | null };

/** Un fichier d'un dossier qui pourrait être une série de prix par son seul nom (PDF, .xls : ils ne se lisent pas). */
export const nomDeSerie = (nom: string) => {
  const n = nomDuFichier(nom);
  return NOM_DE_SERIE.test(n) && !PAS_UNE_SERIE.test(n);
};

/**
 * Le fichier est-il une série de prix, et laquelle ? Un tableur (.xlsx, .xlsm, CSV) qui se lit comme un bordereau (en-têtes
 * reconnus, des postes avec une quantité) ; un PDF ou un .xls seulement par son nom (nomDeSerie), gardé comme non lisible.
 * depot : déposé à part par le patron, son geste suffit (aucune exigence sur le nom) et l'erreur de lecture est levée telle
 * quelle. null : ce n'est pas une série (dossier seulement).
 */
export async function lireSerie(nom: string, data: Uint8Array, { depot = false }: { depot?: boolean } = {}): Promise<SerieLue | null> {
  const ext = extension(nom) as Format;
  if (!FORMATS.includes(ext)) {
    if (depot) throw new Error("Format non pris en charge : fichier Excel (.xlsx, .xlsm) ou CSV uniquement.");
    return null;
  }
  const base = { name: nom.slice(0, 300), format: ext, empreinte: empreinteFichier(data), taille: data.length };
  if (ext === "xlsx" || ext === "xlsm" || ext === "csv") {
    let lu: Awaited<ReturnType<typeof lireBordereau>>;
    try {
      lu = await lireBordereau(data, nom);
    } catch (e) {
      if (depot) throw e;
      return null;
    }
    if (lu.positions.length === 0) {
      if (depot) throw new Error("Aucune position avec une quantité dans ce fichier : vérifiez les colonnes « Désignation » et « Quantité ».");
      return null;
    }
    if (ext === "csv") return { ...base, postes: lu.positions.length, feuilles: [] as unknown as NonNullable<Json>, lisible: true, remplissable: false, raison: RAISONS.csv };
    const feuilles = lu.lecture.feuilles.map((f) => ({ nom: f.nom, rang: f.rang, lue: f.lue, remplissable: f.remplissable === true, raison: f.raison }));
    const coupe = lu.lecture.tronque || lu.lecture.coupe || lu.lecture.nonLusTronque;
    const remplissable = !coupe && feuilles.some((f) => f.remplissable);
    const raison = remplissable
      ? null
      : lu.lecture.tronque
        ? RAISONS.tronque
        : lu.lecture.coupe
          ? RAISONS.coupe
          : lu.lecture.nonLusTronque
            ? RAISONS.nonLusTronque
            : (feuilles.find((f) => f.lue && f.raison)?.raison ?? RAISONS.colonne);
    return { ...base, postes: lu.positions.length, feuilles: feuilles as unknown as NonNullable<Json>, lisible: true, remplissable, raison };
  }
  if (!depot && !nomDeSerie(nom)) return null;
  return { ...base, postes: 0, feuilles: [] as unknown as NonNullable<Json>, lisible: false, remplissable: false, raison: ext === "pdf" ? RAISONS.pdf : RAISONS.xls };
}

/** Le nom d'un fichier dans le stockage (lettres, chiffres, « . », « - », « _ »). */
const nomStockage = (nom: string) =>
  nomDuFichier(nom)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\w.-]+/g, "-")
    .replace(/^[.-]+/, "")
    .slice(0, 120) || "serie";

/**
 * Garde les séries de prix de ces fichiers pour ce projet (une fois par empreinte) : le fichier dans l'espace « dossiers », la
 * ligne dans dossier_series. Rend les séries gardées ou déjà là (identifiant et empreinte). Un fichier qui n'est pas une série
 * est ignoré ; une écriture qui échoue est dite dans le journal, sans arrêter la lecture du dossier.
 */
export async function garderSeries(admin: Admin, projectId: string, fichiers: { name: string; data: Uint8Array }[], par: string | null) {
  const gardees: { id: string; empreinte: string; nouvelle: boolean }[] = [];
  // D'abord les tableurs qui se lisent ; un PDF ou un .xls (par son nom) seulement si aucun tableur lisible n'existe, ni dans
  // ce dossier, ni déjà gardé pour ce projet.
  const lues: SerieLue[] = [];
  for (const f of fichiers) {
    const serie = await lireSerie(f.name, f.data);
    if (serie) lues.push(serie);
  }
  const { data: dejaLisibles } = await admin.from("dossier_series").select("id").eq("project_id", projectId).eq("lisible", true);
  const unTableur = lues.some((s) => s.lisible) || (dejaLisibles ?? []).length > 0;
  for (const f of fichiers) {
    const serie = lues.find((s) => s.name === f.name.slice(0, 300) && s.taille === f.data.length);
    if (!serie || (!serie.lisible && unTableur)) continue;
    const { data: deja } = await admin.from("dossier_series").select("id, empreinte").eq("project_id", projectId).eq("empreinte", serie.empreinte).maybeSingle();
    if (deja) {
      gardees.push({ id: deja.id, empreinte: deja.empreinte, nouvelle: false });
      continue;
    }
    const path = `${ROOT}/${projectId}/${crypto.randomUUID()}/${nomStockage(f.name)}`;
    const { error: envoi } = await admin.storage.from(SERIES_BUCKET).upload(path, f.data, { upsert: false });
    if (envoi) {
      console.error("Série de prix non gardée (stockage)", { projectId, erreur: envoi.message });
      continue;
    }
    const { data: ligne, error } = await admin
      .from("dossier_series")
      .insert({ project_id: projectId, path, ...serie, deposee_par: par })
      .select("id, empreinte")
      .single();
    if (error || !ligne) {
      await supprimerDuStockage(admin.storage.from(SERIES_BUCKET), [path], "série du dossier non gardée");
      console.error("Série de prix non gardée (base)", { projectId, erreur: error?.message });
      continue;
    }
    gardees.push({ id: ligne.id, empreinte: ligne.empreinte, nouvelle: true });
  }
  return gardees;
}

/**
 * Le dépôt à part sur la page de l'offre (« Aide au chiffrage ») : le fichier déposé est lu et gardé (garderLeDepot), devient
 * le choix de l'entreprise (serie_choisir : déposer une série est la choisir), puis le dépôt est retiré. Rend la série gardée
 * (son identifiant et son empreinte, pour réserver le chiffrage avec elle), ou un refus en clair.
 */
export async function garderEtChoisirLeDepot(
  admin: Admin,
  projectId: string,
  companyId: string,
  path: string,
  par: string | null,
): Promise<{ serieId: string; empreinte: string } | { error: string }> {
  const { data: blob, error } = await admin.storage.from(PRICE_BUCKET).download(path);
  if (error || !blob) return { error: "Fichier introuvable : déposez-le à nouveau." };
  if (blob.size > MAX_DEPOT_BYTES) return { error: "Le fichier dépasse 20 Mo." };
  let gardee: { id: string; nouvelle: boolean };
  try {
    gardee = await garderLeDepot(admin, projectId, { name: path.split("/").pop() ?? "serie-de-prix", data: new Uint8Array(await blob.arrayBuffer()) }, par);
  } catch (e) {
    return { error: (e as Error).message };
  }
  const choix = await choisirLaSerie(admin, projectId, gardee.id, companyId);
  if (choix.error) {
    // Le choix refusé (une course : l'offre pas encore écrite, la série illisible…) : la série gardée par CE geste est retirée
    // (ligne et fichier), pour qu'elle ne devienne pas une série de plus du chantier ; une série qui y était déjà reste.
    if (gardee.nouvelle) await retirerLaSerie(admin, gardee.id);
    return { error: choix.error };
  }
  const { data: serie } = await admin.from("dossier_series").select("empreinte").eq("id", gardee.id).maybeSingle();
  if (!serie) return { error: "Série de prix introuvable : déposez-la à nouveau." };
  await supprimerDuStockage(admin.storage.from(PRICE_BUCKET), [path], "série déposée : dépôt retiré");
  return { serieId: gardee.id, empreinte: serie.empreinte };
}

/** Retire une série gardée (sa ligne, puis son fichier) ; une lecture ou une suppression manquée est notée au journal. */
async function retirerLaSerie(admin: Admin, serieId: string) {
  const { data: retiree, error } = await admin.from("dossier_series").delete().eq("id", serieId).select("path");
  if (error) {
    console.error("Série de prix refusée non retirée", { serieId, code: error.code ?? null });
    return;
  }
  const chemins = (retiree ?? []).map((r) => r.path).filter((x): x is string => typeof x === "string");
  if (chemins.length > 0) await supprimerDuStockage(admin.storage.from(SERIES_BUCKET), chemins, "retirer une série");
}

/** Comme MAX_ESTIMATE_FILE_BYTES (run.ts) : un dépôt au-delà ne se lit pas. */
const MAX_DEPOT_BYTES = 20 * 1024 * 1024;

/**
 * Une série déposée à part sur la page de l'offre : le geste du patron suffit (aucune exigence sur le nom), gardée elle aussi
 * dans dossier_series. L'erreur de lecture est levée telle quelle (« Fichier Excel illisible… », « Ligne d'en-tête
 * introuvable… »).
 */
export async function garderLeDepot(
  admin: Admin,
  projectId: string,
  f: { name: string; data: Uint8Array },
  par: string | null,
  /** « Ajouter une série » depuis l'offre de cette entreprise : la série n'est que pour elle (dossier_series.company_id). */
  pourEntreprise: string | null = null,
): Promise<{ id: string; nouvelle: boolean }> {
  const serie = await lireSerie(f.name, f.data, { depot: true });
  if (!serie) throw new Error("Ce fichier ne se lit pas comme une série de prix.");
  const lireDeja = (colonnes: string) =>
    admin.from("dossier_series").select(colonnes).eq("project_id", projectId).eq("empreinte", serie.empreinte).maybeSingle() as unknown as PromiseLike<{ data: { id: string; company_id?: string | null } | null; error: { code?: string } | null }>;
  const lu = await lireDeja("id, company_id");
  const { data: deja } = colonneAbsente(lu.error) ? await lireDeja("id") : lu;
  if (deja) {
    // Le même fichier déjà ajouté depuis l'offre d'une AUTRE entreprise : il n'est pas à elle (une série par empreinte et par
    // chantier) ; dit en clair plutôt que rendu invisible.
    if (deja.company_id && deja.company_id !== pourEntreprise) throw new Error(SERIE_D_UNE_AUTRE_ENTREPRISE);
    return { id: deja.id, nouvelle: false };
  }
  const path = `${ROOT}/${projectId}/${crypto.randomUUID()}/${nomStockage(f.name)}`;
  const { error: envoi } = await admin.storage.from(SERIES_BUCKET).upload(path, f.data, { upsert: false });
  if (envoi) throw new Error("La série de prix n'a pas pu être gardée : réessayez.");
  const { data: ligne, error } = await avecRepli(pourEntreprise ? { company_id: pourEntreprise } : {}, (plus) =>
    admin
      .from("dossier_series")
      .insert({ project_id: projectId, path, ...serie, deposee_par: par, ...(plus as object) })
      .select("id")
      .single(),
  );
  if (error || !ligne) {
    await supprimerDuStockage(admin.storage.from(SERIES_BUCKET), [path], "série déposée non gardée");
    throw new Error("La série de prix n'a pas pu être gardée : réessayez.");
  }
  return { id: ligne.id, nouvelle: true };
}

/**
 * La série à chiffrer d'une entreprise sur un chantier : celle qu'elle a choisie (dossier_series_choix, 20261116250000), sinon
 * la seule lisible ; null s'il y en a plusieurs sans choix de sa part, ou aucune.
 */
export async function serieRetenue(admin: Admin, projectId: string, companyId: string) {
  const r = await lireSerieRetenue(admin, projectId, companyId);
  return "serie" in r ? r.serie : null;
}

export const SERIE_D_UNE_AUTRE_ENTREPRISE = "Ce fichier a déjà été ajouté depuis l'offre d'une autre entreprise de ce chantier : il ne vaut que pour elle.";

/** Une lecture manquée : jamais déguisée en autre chose (« bibliothèque vide », « plus en préparation »…). */
export const LECTURE_IMPOSSIBLE = "Lecture du dossier impossible : réessayez.";

const enLettres = ["zéro", "une", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix"];

/** Une série gardée du chantier, et le choix d'une entreprise (sa série, sa date). */
/** company_id (20261117340000) : nulle, arrivée par le dossier, pour toutes ; remplie, ajoutée depuis l'offre de cette entreprise. */
export type SerieDuChantier = { id: string; empreinte: string; path: string; name: string; lisible: boolean; deposee_le: string; company_id?: string | null };

/** Les séries qu'une entreprise voit : celles du dossier (pour toutes) et celles ajoutées depuis SON offre (la règle de la base). */
export const seriesPour = <S extends { company_id?: string | null }>(series: readonly S[], companyId: string | null | undefined): S[] =>
  series.filter((s) => !s.company_id || s.company_id === companyId);
export type ChoixDeSerie = { serie_id: string; choisie_le: string };

/** Les séries gardées d'un chantier et les choix de ses entreprises (par entreprise). */
export async function lireSeriesEtChoix(admin: Admin, projectId: string): Promise<{ series: SerieDuChantier[]; choix: Map<string, ChoixDeSerie> } | null> {
  const lireSeries = (colonnes: string) => admin.from("dossier_series").select(colonnes).eq("project_id", projectId) as unknown as PromiseLike<{ data: SerieDuChantier[] | null; error: { code?: string } | null }>;
  const [premiere, { data: choix, error: e2 }] = await Promise.all([
    lireSeries("id, empreinte, path, name, lisible, deposee_le, company_id"),
    admin.from("dossier_series_choix").select("company_id, serie_id, choisie_le").eq("project_id", projectId),
  ]);
  // Une base sans company_id (avant 20261117340000) : toutes les séries sont celles du dossier.
  const { data: series, error: e1 } = colonneAbsente(premiere.error) ? await lireSeries("id, empreinte, path, name, lisible, deposee_le") : premiere;
  if (e1 || e2) return null;
  return { series: series ?? [], choix: new Map((choix ?? []).map((c) => [c.company_id, { serie_id: c.serie_id, choisie_le: c.choisie_le }])) };
}

/** La série retenue pour une entreprise, ou ce qui manque, dit en clair (module pur, sur lireSeriesEtChoix). */
export function serieRetenuePour(series: readonly SerieDuChantier[], choix: ChoixDeSerie | undefined, companyId: string): { serie: SerieDuChantier } | { refus: string } {
  // Seulement les séries de cette entreprise (celles du dossier, et celles ajoutées depuis son offre).
  const lisibles = seriesPour(series, companyId).filter((s) => s.lisible);
  const choisie = choix ? lisibles.find((s) => s.id === choix.serie_id) : undefined;
  const serie = choisie ?? (lisibles.length === 1 ? lisibles[0] : null);
  if (serie) return { serie };
  if (lisibles.length > 1) {
    const n = enLettres[lisibles.length] ?? String(lisibles.length);
    return { refus: `${n.charAt(0).toUpperCase()}${n.slice(1)} séries de prix dans le dossier : choisissez d'abord laquelle chiffrer.` };
  }
  return { refus: "Aucune série de prix à chiffrer dans le dossier : déposez-la sur la page de l'offre." };
}

/** La série retenue d'une entreprise sur un chantier (sa choisie, sinon la seule lisible), ou ce qui manque, dit en clair. */
export async function lireSerieRetenue(admin: Admin, projectId: string, companyId: string): Promise<{ serie: SerieDuChantier } | { refus: string }> {
  const lu = await lireSeriesEtChoix(admin, projectId);
  if (!lu) return { refus: LECTURE_IMPOSSIBLE };
  return serieRetenuePour(lu.series, lu.choix.get(companyId), companyId);
}

/** Au plus, pour une lecture de dossier ou un choix de série : au-delà, l'écran propose « Chiffrer pour <entreprise> ». */
export const MAX_CHIFFRAGES_TOUT_SEULS = 5;

export type Lancement = { projectId: string; companyId: string; serieId: string; reserveLe: string; auto: true };

/**
 * Le chiffrage tout seul, après la lecture du dossier ou le choix d'une série : pour chaque entreprise dont l'offre de ce
 * chantier est en préparation, sur SA série (20261116250000 : chaque entreprise choisit la sienne ; tout seul, seulement s'il
 * n'y a qu'une série lisible, ou si elle a choisi) ; une entreprise sans liste de prix aussi (lue sans appel à l'IA, tous ses
 * postes sans prix). Jamais : une offre déposée, écartée ou partie ; un délai d'offre passé ; une série déjà chiffrée pour elle ; un chiffrage en cours ; une deuxième fois pour la
 * même entreprise et la même série (une tâche lancée toute seule l'a déjà été, réussie ou non). Le chiffrage est réservé AVANT
 * le départ de la tâche (deux lectures de dossier en même temps : une seule réservation passe). Au plus
 * MAX_CHIFFRAGES_TOUT_SEULS d'un coup ; les autres entreprises sont rendues (« à chiffrer à la main »). lancer : startJob (les
 * tests passent un faux, aucun appel à l'IA).
 */
export async function chiffrerLesOffres(
  admin: Admin,
  projectId: string,
  lancer: (payload: Lancement) => Promise<unknown>,
  maintenant = Date.now(),
  /**
   * Un geste du patron : pas limité par « une fois par série ». « Choisir la série » (geste, seulement : l'entreprise qui a
   * choisi) : seul un chiffrage terminé sans échec sur cette même série n'est pas refait. « Relancer le chiffrage »
   * (entreprise) : cette entreprise seulement, relancée pour de bon. La base refuse toujours une offre déposée, un délai
   * d'offre passé, un chiffrage en cours.
   */
  { geste = false, entreprise, seulement }: { geste?: boolean; entreprise?: string; seulement?: string } = {},
): Promise<{ lances: number; aLaMain: string[]; echecs: number; refus?: string }> {
  const vide = { lances: 0, aLaMain: [] as string[], echecs: 0 };
  const lu = await lireSeriesEtChoix(admin, projectId);
  if (!lu) return { ...vide, refus: LECTURE_IMPOSSIBLE };
  const pour = entreprise ?? seulement;
  // Une seule entreprise visée : son refus en clair d'abord (aucune série, plusieurs sans son choix).
  if (pour) {
    const r = serieRetenuePour(lu.series, lu.choix.get(pour), pour);
    if ("refus" in r) return { ...vide, refus: r.refus };
  } else if (!lu.series.some((x) => x.lisible)) {
    return { ...vide, refus: "Aucune série de prix à chiffrer dans le dossier : déposez-la sur la page de l'offre." };
  }
  const { data: projet, error: erreurProjet } = await admin.from("projects").select("offer_deadline").eq("id", projectId).maybeSingle();
  if (erreurProjet) return { ...vide, refus: LECTURE_IMPOSSIBLE };
  if (projet?.offer_deadline && Date.parse(projet.offer_deadline) < maintenant) return { ...vide, refus: "Le délai d'offre est passé : le chiffrage ne se relance plus." };
  const [{ data: offres, error: e1 }, { data: chiffrages, error: e2 }, { data: taches, error: e3 }] = await Promise.all([
    admin.from("offer_drafts").select("company_id, status, depose_le").eq("project_id", projectId).eq("kind", "offre"),
    admin.from("estimates").select("company_id, source_empreinte, status, error, updated_at").eq("project_id", projectId),
    admin.from("jobs").select("payload").eq("type", "estimate").eq("payload->>projectId", projectId),
  ]);
  if (e1 || e2 || e3) return { ...vide, refus: LECTURE_IMPOSSIBLE };
  // Les entreprises déjà lancées toutes seules, par série (« entreprise/série »).
  const dejaTenteTout = new Set(
    (taches ?? []).flatMap((t) => {
      const p = t.payload as { companyId?: unknown; serieId?: unknown; auto?: unknown } | null;
      return p?.auto === true && typeof p.companyId === "string" && typeof p.serieId === "string" ? [`${p.companyId}/${p.serieId}`] : [];
    }),
  );
  let lances = 0;
  let echecs = 0;
  const aLaMain: string[] = [];
  let refus: string | undefined;
  if (entreprise || seulement) geste = true;
  for (const o of offres ?? []) {
    if (pour && o.company_id !== pour) continue;
    if (o.depose_le || o.status === "ignore" || o.status === "envoye") continue;
    // Sa série : celle qu'elle a choisie, sinon la seule lisible ; plusieurs sans son choix : rien tout seul.
    const retenue = serieRetenuePour(lu.series, lu.choix.get(o.company_id), o.company_id);
    if (!("serie" in retenue)) {
      refus = retenue.refus;
      continue;
    }
    const { serie } = retenue;
    if (!geste && dejaTenteTout.has(`${o.company_id}/${serie.id}`)) continue;
    const deja = (chiffrages ?? []).find((e) => e.company_id === o.company_id);
    // Déjà chiffrée sur cette série : rien (tout seul) ; par « Choisir la série », seulement si ce chiffrage a abouti sans
    // échec ; « Relancer le chiffrage » : toujours. Un chiffrage en cours : la base refuse la réservation.
    if (!entreprise && deja && deja.source_empreinte === serie.empreinte && (!geste || (deja.status === "done" && !deja.error))) continue;
    // Une entreprise sans liste de prix est chiffrée aussi (tour 13, 1) : le fichier est lu, sans appel à l'IA, et tous les
    // postes sortent sans prix, à taper dans l'offre.
    if (lances >= MAX_CHIFFRAGES_TOUT_SEULS) {
      aLaMain.push(o.company_id);
      continue;
    }
    // Avec l'empreinte de la série : la base refuse aussi une autre série que celle choisie par l'entreprise.
    const r = await reserverChiffrage(admin, projectId, o.company_id, serie.empreinte);
    if ("error" in r) {
      refus = r.error;
      continue;
    }
    try {
      await lancer({ projectId, companyId: o.company_id, serieId: serie.id, reserveLe: r.reserveLe, auto: true });
      lances++;
    } catch (e) {
      echecs++;
      await rendreLaReservation(admin, r, "Le chiffrage n'a pas pu démarrer : relancez-le depuis la page de l'offre.");
      console.error("Chiffrage tout seul non lancé", { projectId, companyId: o.company_id, erreur: (e as Error).message });
    }
  }
  return { lances, aLaMain, echecs, ...(refus ? { refus } : {}) };
}

/** Le choix refusé par la base (20261116260000) : l'entreprise n'a pas (encore) d'offre sur ce chantier. */
export const OFFRE_ABSENTE_POUR_LA_SERIE = "Cette entreprise n'a pas encore d'offre sur ce chantier : attendez qu'elle soit écrite, puis choisissez la série.";

/**
 * Choisir la série à chiffrer pour une entreprise (serie_choisir, 20261116250000 : un choix par chantier et par entreprise ;
 * serieId nul : retirer son choix). Rend une erreur en clair, ou rien.
 */
export async function choisirLaSerie(admin: Admin, projectId: string, serieId: string | null, companyId: string): Promise<{ error?: string }> {
  if (serieId !== null) {
    const { data: serie } = await admin.from("dossier_series").select("id, project_id, lisible").eq("id", serieId).maybeSingle();
    if (!serie || serie.project_id !== projectId) return { error: "Série introuvable : rechargez la page." };
    if (!serie.lisible) return { error: "Cette série ne se lit pas : elle ne peut pas être chiffrée." };
  }
  // Les types générés ne savent pas dire qu'un argument peut être nul ; la fonction, elle, l'accepte (nul : retirer le choix).
  const { error } = await admin.rpc("serie_choisir", { p_project: projectId, p_company: companyId, p_serie: serieId as string });
  if (!error) return {};
  if (error.code === "55000") return { error: "L'offre est déposée : son chiffrage ne se relance plus." };
  if (error.code === "P0002") {
    const m = error.message ?? "";
    return { error: /offre/.test(m) ? OFFRE_ABSENTE_POUR_LA_SERIE : /série/.test(m) ? "Série introuvable : rechargez la page." : "Entreprise introuvable : rechargez la page." };
  }
  if (error.code === "22023") return { error: "Cette série ne se lit pas : elle ne peut pas être chiffrée." };
  if (error.code === "42501") return { error: "Ce geste est réservé à l'équipe : reconnectez-vous, puis réessayez." };
  return { error: "Enregistrement impossible : réessayez." };
}

/**
 * Le nettoyage du matin : les séries gardées trop longtemps (dossier_series_a_nettoyer), lignes puis fichiers ; puis les fichiers
 * de séries que plus aucune ligne ne nomme (dossier_series_orphelins).
 */
export async function nettoyerSeries(admin: Admin, jours = 120) {
  const { data, error } = await admin.rpc("dossier_series_a_nettoyer", { p_jours: jours });
  if (error) throw new Error(error.message);
  const lignes = data ?? [];
  let chemins: string[] = [];
  let restes = 0;
  if (lignes.length > 0) {
    const { data: supprimees } = await admin.from("dossier_series").delete().in("id", lignes.map((l) => l.id)).select("path");
    chemins = (supprimees ?? []).map((s) => s.path);
    // Un fichier resté (ligne partie) devient orphelin : le passage suivant le reprend (dossier_series_orphelins), et c'est compté.
    if (chemins.length > 0) restes += (await supprimerDuStockage(admin.storage.from(SERIES_BUCKET), chemins, "nettoyage du matin : séries trop anciennes")).restes.length;
  }
  // Les fichiers que plus aucune ligne ne nomme (chantier supprimé : ses lignes partent en cascade, pas ses fichiers ; série
  // supprimée), déposés depuis plus d'une heure (un fichier en cours d'envoi n'a pas encore sa ligne) : retirés du stockage.
  const { data: orphelins, error: erreurOrphelins } = await admin.rpc("dossier_series_orphelins", {});
  if (erreurOrphelins) return { supprimees: chemins.length, orphelins: null, erreurOrphelins: erreurOrphelins.code ?? erreurOrphelins.message, fichiersRestes: restes };
  const perdus = (orphelins ?? []).map((o) => o.path).filter((p): p is string => typeof p === "string" && p.startsWith("dossier-series/"));
  // Par paquets de mille (supprimerDuStockage), en lisant ce qui est vraiment parti.
  const orphelinsRestes = perdus.length > 0 ? (await supprimerDuStockage(admin.storage.from(SERIES_BUCKET), perdus, "nettoyage du matin : fichiers orphelins")).restes.length : 0;
  return { supprimees: chemins.length, orphelins: perdus.length - orphelinsRestes, fichiersRestes: restes + orphelinsRestes };
}
