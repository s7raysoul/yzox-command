import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { lireBordereau, empreinteFichier, nomDuFichier } from "./lecture";
import { RAISONS } from "./remplir";

// Les séries de prix gardées (lot 4, base 20261116170000, formes § 10) : une série trouvée dans le dossier d'un appel d'offres,
// ou déposée à part sur la page de l'offre, est gardée dans dossier_series (espace « dossiers », que seul le serveur lit), avec
// son empreinte, une fois par projet ; le chiffrage la lit sans la supprimer. Sans Next : le serveur (clé de service) appelle ces
// fonctions, les tests leur passent un faux client.

type Admin = SupabaseClient<Database>;
export const SERIES_BUCKET = "dossiers";
const ROOT = "dossier-series";

/** Un fichier qui ressemble à une série de prix par son nom (pour les formats qui ne se lisent pas : PDF, .xls, CSV). */
const NOM_DE_SERIE = /s[ée]rie|bordereau|soumission|descriptif|devis|cfc|bkp|leistungsverzeichnis|\blv\b|m[ée]tr[ée]|avant[- ]?m[ée]tr[ée]/i;
const FORMATS = ["xlsx", "xlsm", "xls", "csv", "pdf"] as const;
type Format = (typeof FORMATS)[number];

const extension = (nom: string) => nom.toLowerCase().split(".").pop() ?? "";

/** Ce que la série dit d'elle-même : lisible (des postes), remplissable, la raison sinon, ses feuilles. */
export type SerieLue = { name: string; format: Format; empreinte: string; taille: number; postes: number; feuilles: NonNullable<Json>; lisible: boolean; remplissable: boolean; raison: string | null };

/**
 * Le fichier est-il une série de prix, et laquelle ? Un .xlsx ou .xlsm qui se lit comme un bordereau (des postes avec une
 * quantité) ; un PDF, un .xls ou un CSV seulement si son nom le dit (« Série de prix », « Bordereau », « Soumission »…), gardé
 * comme non remplissable. null : ce n'est pas une série.
 */
export async function lireSerie(nom: string, data: Uint8Array): Promise<SerieLue | null> {
  const ext = extension(nom) as Format;
  if (!FORMATS.includes(ext)) return null;
  const base = { name: nom.slice(0, 300), format: ext, empreinte: empreinteFichier(data), taille: data.length };
  if (ext === "xlsx" || ext === "xlsm") {
    try {
      const lu = await lireBordereau(data, nom);
      if (lu.positions.length === 0) return null;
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
    } catch {
      return null;
    }
  }
  if (!NOM_DE_SERIE.test(nomDuFichier(nom))) return null;
  // Un CSV se lit pour le chiffrage, il ne se remplit pas ; un PDF ou un .xls ne se lit pas.
  if (ext === "csv") {
    try {
      const lu = await lireBordereau(data, nom);
      if (lu.positions.length === 0) return null;
      return { ...base, postes: lu.positions.length, feuilles: [] as unknown as NonNullable<Json>, lisible: true, remplissable: false, raison: RAISONS.csv };
    } catch {
      return null;
    }
  }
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
  for (const f of fichiers) {
    const serie = await lireSerie(f.name, f.data);
    if (!serie) continue;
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
      await admin.storage.from(SERIES_BUCKET).remove([path]);
      console.error("Série de prix non gardée (base)", { projectId, erreur: error?.message });
      continue;
    }
    gardees.push({ id: ligne.id, empreinte: ligne.empreinte, nouvelle: true });
  }
  return gardees;
}

/** La série à chiffrer d'un projet : la choisie, sinon la seule lisible ; null s'il y en a plusieurs sans choix, ou aucune. */
export async function serieRetenue(admin: Admin, projectId: string) {
  const { data } = await admin.from("dossier_series").select("id, empreinte, path, name, lisible, choisie").eq("project_id", projectId);
  const lisibles = (data ?? []).filter((s) => s.lisible);
  return lisibles.find((s) => s.choisie) ?? (lisibles.length === 1 ? lisibles[0] : null);
}

/**
 * Le chiffrage tout seul, après la lecture du dossier ou le choix d'une série : pour chaque entreprise dont l'offre de ce
 * chantier est en préparation (jamais une offre déposée), une fois par série et par entreprise (un chiffrage de la même
 * empreinte existe déjà : rien). lancer : startJob (les tests passent un faux, aucun appel à l'IA). Rend le nombre lancé.
 */
export async function chiffrerLesOffres(
  admin: Admin,
  projectId: string,
  lancer: (payload: { projectId: string; companyId: string; serieId: string }) => Promise<unknown>,
): Promise<number> {
  const serie = await serieRetenue(admin, projectId);
  if (!serie) return 0;
  const [{ data: offres }, { data: chiffrages }] = await Promise.all([
    admin.from("offer_drafts").select("company_id, status, depose_le").eq("project_id", projectId).eq("kind", "offre"),
    admin.from("estimates").select("company_id, source_empreinte, status").eq("project_id", projectId),
  ]);
  let n = 0;
  for (const o of offres ?? []) {
    if (o.depose_le || o.status === "ignore" || o.status === "envoye") continue;
    const deja = (chiffrages ?? []).find((e) => e.company_id === o.company_id);
    if (deja && (deja.source_empreinte === serie.empreinte || deja.status === "processing")) continue;
    // Une bibliothèque de prix vide : rien à rapprocher (la page de l'offre le dit).
    const { count } = await admin.from("price_items").select("id", { count: "exact", head: true }).eq("company_id", o.company_id);
    if (!count) continue;
    await lancer({ projectId, companyId: o.company_id, serieId: serie.id });
    n++;
  }
  return n;
}

/** Choisir la série à chiffrer (serveur seulement : une seule « choisie » par projet). Rend une erreur en clair, ou rien. */
export async function choisirLaSerie(admin: Admin, projectId: string, serieId: string): Promise<{ error?: string }> {
  const { data: serie } = await admin.from("dossier_series").select("id, project_id, lisible").eq("id", serieId).maybeSingle();
  if (!serie || serie.project_id !== projectId) return { error: "Série introuvable : rechargez la page." };
  if (!serie.lisible) return { error: "Cette série ne se lit pas : elle ne peut pas être chiffrée." };
  // D'abord retirer l'ancien choix (un seul « choisie » par projet, index unique), puis poser le nouveau.
  const { error: retire } = await admin.from("dossier_series").update({ choisie: false }).eq("project_id", projectId).neq("id", serieId).eq("choisie", true);
  if (retire) return { error: "Enregistrement impossible : réessayez." };
  const { error } = await admin.from("dossier_series").update({ choisie: true }).eq("id", serieId);
  return error ? { error: "Enregistrement impossible : réessayez." } : {};
}

/** Le nettoyage du matin : les séries gardées trop longtemps (dossier_series_a_nettoyer), lignes puis fichiers. */
export async function nettoyerSeries(admin: Admin, jours = 120) {
  const { data, error } = await admin.rpc("dossier_series_a_nettoyer", { p_jours: jours });
  if (error) throw new Error(error.message);
  const lignes = data ?? [];
  if (lignes.length === 0) return { supprimees: 0 };
  const { data: supprimees } = await admin.from("dossier_series").delete().in("id", lignes.map((l) => l.id)).select("path");
  const chemins = (supprimees ?? []).map((s) => s.path);
  if (chemins.length > 0) await admin.storage.from(SERIES_BUCKET).remove(chemins);
  return { supprimees: chemins.length };
}
