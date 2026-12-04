// Une fiche née du registre du commerce (origine « annuaire », lot « recherche-par-nom », 4.12.2026), et la règle qui dit si
// la recherche de l'e-mail et du téléphone peut partir tout de suite après un ajout (depuis le registre ou à la main).
//
// Écriture par la clé de service, après que l'action serveur a vérifié la session du membre (en-tête de la migration
// 20261204100000) : seule la clé de service peut poser l'origine « annuaire » (déclencheur architects_origine) et la source.
// Aucune migration : les colonnes de source (source_nom, source_id, source_url, source_lu_le) et l'origine « annuaire »
// existent depuis 20261207100000.
//
// Une seule fiche par nom (name_key reste unique) : si le nom normalisé est déjà au carnet (fiche venue des avis, ajoutée à
// la main, ou déjà prise au registre), rien n'est créé ; la fiche existante est seulement complétée là où elle est vide
// (adresse, canton, source), jamais écrasée. La nature suit les règles de la base (nature_de_nom : « bureau » pour une forme
// juridique ou un mot sans ambiguïté, sinon « à classer », jamais « personne » devinée) ; « ne plus contacter » reste vrai.
// Sans Next (essais : annuaire.test.ts).

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { coutAuPire, nomDeCollectivite } from "./coordonnees";
import { architectNameKey } from "./normalize";
import { PLAFOND_ATTEINT, PLAFOND_A_ZERO, type Budget } from "./plafond";
import { adresseDeLEntreprise, REGISTRE_SOURCE_NOM, type EntrepriseRegistre } from "./registre";

type Client = SupabaseClient<Database>;

export type FicheDuCarnet = { id: string; name_key: string; source_nom: string | null; source_id: string | null; address: string | null; canton: string | null };

/** Les colonnes lues pour reconnaître une entreprise du registre déjà au carnet (une lecture légère de la table). */
export const COLONNES_CARNET = "id, name_key, source_nom, source_id, address, canton";

/** La clé d'une entreprise du registre dans le carnet (null : nom trop court pour une fiche). */
export const cleDuRegistre = (e: Pick<EntrepriseRegistre, "nom">) => architectNameKey(e.nom);

/**
 * Le filtre « or » de PostgREST qui retrouve au carnet les entreprises d'une liste : même nom normalisé, ou même numéro IDE
 * déjà pris au registre. Les clés ne contiennent que [a-z0-9 ] (normalize.ts), les numéros que CHE et neuf chiffres : rien à
 * échapper, mais tout est revérifié ici.
 */
export function filtreDuCarnet(entreprises: Pick<EntrepriseRegistre, "nom" | "uid">[]): string | null {
  const cles = [...new Set(entreprises.map(cleDuRegistre).filter((k): k is string => k !== null && /^[a-z0-9 ]+$/.test(k)))];
  const uids = [...new Set(entreprises.map((e) => e.uid).filter((u) => /^CHE\d{9}$/.test(u)))];
  const parties = [
    cles.length ? `name_key.in.(${cles.map((k) => `"${k}"`).join(",")})` : null,
    uids.length ? `and(source_nom.eq.${REGISTRE_SOURCE_NOM},source_id.in.(${uids.join(",")}))` : null,
  ].filter(Boolean);
  return parties.length ? parties.join(",") : null;
}

/** La fiche du carnet qui correspond à une entreprise du registre : d'abord par numéro IDE, sinon par nom normalisé. */
export function ficheCorrespondante<F extends Pick<FicheDuCarnet, "name_key" | "source_nom" | "source_id">>(e: Pick<EntrepriseRegistre, "nom" | "uid">, fiches: F[]): F | null {
  const parUid = fiches.find((f) => f.source_nom === REGISTRE_SOURCE_NOM && f.source_id === e.uid);
  if (parUid) return parUid;
  const cle = cleDuRegistre(e);
  return (cle && fiches.find((f) => f.name_key === cle)) || null;
}

/** Ce qu'il manque à une fiche existante et que le registre peut donner, sans rien écraser. Vide : rien à écrire. */
export function complementDepuisLeRegistre(f: Pick<FicheDuCarnet, "address" | "canton" | "source_nom">, e: EntrepriseRegistre, maintenant: string) {
  const adresse = adresseDeLEntreprise(e);
  return {
    ...(!f.address && adresse ? { address: adresse } : {}),
    ...(!f.canton && e.canton ? { canton: e.canton, canton_source: "annuaire" } : {}),
    ...(!f.source_nom ? { source_nom: REGISTRE_SOURCE_NOM, source_id: e.uid, source_url: e.iri, source_lu_le: maintenant } : {}),
  };
}

export type ResultatAjoutRegistre = { etat: "cree" | "existe"; id: string; complete: boolean } | { etat: "refus"; message: string };

/**
 * Crée la fiche d'une entreprise du registre, ou rend celle du carnet qui porte déjà son nom (complétée là où elle est vide).
 * `admin` : la clé de service (l'action a vérifié la session du membre avant).
 */
export async function ajouterDepuisLeRegistre(admin: Client, e: EntrepriseRegistre, maintenant = new Date().toISOString()): Promise<ResultatAjoutRegistre> {
  const cle = cleDuRegistre(e);
  if (!cle) return { etat: "refus", message: "Ce nom est trop court pour une fiche." };
  const filtre = filtreDuCarnet([e]);
  const lire = () => admin.from("architects").select(COLONNES_CARNET).or(filtre!).limit(5);
  const { data: existantes, error } = await lire();
  if (error) return { etat: "refus", message: "Le carnet n'a pas pu être lu. Réessayez." };
  const existante = ficheCorrespondante(e, existantes ?? []);
  if (existante) return completer(admin, existante, e, maintenant);

  const { data: creee, error: erreurCreation } = await admin
    .from("architects")
    .insert({
      name: e.nom,
      name_key: cle,
      address: adresseDeLEntreprise(e),
      // Le canton du registre (« annuaire ») : la base le garde tant qu'un membre n'en choisit pas un autre.
      ...(e.canton ? { canton: e.canton, canton_source: "annuaire" } : {}),
      origine: "annuaire",
      source_nom: REGISTRE_SOURCE_NOM,
      source_id: e.uid,
      source_url: e.iri,
      source_lu_le: maintenant,
    })
    .select("id")
    .maybeSingle();
  if (creee) return { etat: "cree", id: creee.id, complete: false };
  // Créée entre-temps par un autre geste (même nom ou même numéro, 23505) : celle-là.
  if (erreurCreation?.code === "23505") {
    const { data: apres } = await lire();
    const deja = ficheCorrespondante(e, apres ?? []);
    if (deja) return completer(admin, deja, e, maintenant);
  }
  return { etat: "refus", message: "La fiche n'a pas pu être créée. Réessayez." };
}

async function completer(admin: Client, f: FicheDuCarnet, e: EntrepriseRegistre, maintenant: string): Promise<ResultatAjoutRegistre> {
  const complement = complementDepuisLeRegistre(f, e, maintenant);
  if (Object.keys(complement).length === 0) return { etat: "existe", id: f.id, complete: false };
  // Chaque champ seulement s'il est encore vide au moment d'écrire (un membre a pu le remplir entre-temps).
  let q = admin.from("architects").update(complement).eq("id", f.id);
  if ("address" in complement) q = q.is("address", null);
  if ("canton" in complement) q = q.is("canton", null);
  if ("source_nom" in complement) q = q.is("source_nom", null);
  const { data, error } = await q.select("id");
  // Un complément refusé (même numéro IDE déjà sur une autre fiche, champ rempli entre-temps) n'empêche pas d'ouvrir la fiche.
  return { etat: "existe", id: f.id, complete: !error && (data ?? []).length > 0 };
}

// ---------------------------------------------------------------------------------------------------------------------
// La recherche des coordonnées juste après un ajout.

/** Pourquoi la recherche n'est pas partie : un code court, qui va dans l'adresse de la fiche (`?recherche=…`). */
export type RaisonPasDeRecherche = "plafond-zero" | "plafond-atteint" | "plafond-illisible" | "ia" | "ne-plus-contacter" | "collectivite" | "deja-connues" | "echec";

/** La phrase de chaque raison (une phrase fixe : rien de l'adresse ne s'affiche tel quel). `reglages` : lien vers le plafond. */
export const PHRASES_PAS_DE_RECHERCHE: Record<RaisonPasDeRecherche, { phrase: string; reglages: boolean }> = {
  "plafond-zero": { phrase: PLAFOND_A_ZERO, reglages: true },
  "plafond-atteint": { phrase: PLAFOND_ATTEINT, reglages: true },
  "plafond-illisible": { phrase: "Le plafond de la recherche des coordonnées n'a pas pu être lu : la recherche n'est pas partie. Réessayez plus tard avec le bouton ci-dessous.", reglages: false },
  ia: { phrase: "L'IA n'est pas branchée : la recherche de l'e-mail et du téléphone n'est pas partie.", reglages: false },
  "ne-plus-contacter": { phrase: "Cette fiche est marquée « ne plus contacter » : ses coordonnées ne sont pas cherchées.", reglages: false },
  collectivite: { phrase: "Une collectivité (commune, ville, canton) : ses coordonnées ne sont pas cherchées.", reglages: false },
  "deja-connues": { phrase: "L'e-mail et le téléphone sont déjà connus : rien à chercher.", reglages: false },
  echec: { phrase: "La recherche de l'e-mail et du téléphone n'a pas pu partir. Réessayez avec le bouton ci-dessous.", reglages: false },
};

export function lireRaison(v: unknown): RaisonPasDeRecherche | null {
  return typeof v === "string" && Object.hasOwn(PHRASES_PAS_DE_RECHERCHE, v) ? (v as RaisonPasDeRecherche) : null;
}

export type FichePourRecherche = { name: string; email: string | null; phone: string | null; ne_plus_contacter: boolean };

/** Ce que la fiche seule dit (avant de lire le plafond) : null si rien ne l'empêche. Mêmes règles que chercherCoordonnees. */
export function raisonSurLaFiche(fiche: FichePourRecherche, iaBranchee: boolean): RaisonPasDeRecherche | null {
  if (fiche.ne_plus_contacter) return "ne-plus-contacter";
  if (nomDeCollectivite(fiche.name)) return "collectivite";
  if (fiche.email && fiche.phone) return "deja-connues";
  if (!iaBranchee) return "ia";
  return null;
}

/**
 * Ce que dit le plafond du mois : il doit pouvoir couvrir une recherche à son coût au pire (la base, par coordonnees_reserver,
 * reste le seul juge au moment de partir). Un plafond à 0 ou épuisé : rien ne part, et l'écran le dit. null : ça peut partir.
 */
export function raisonDuPlafond(budget: Budget | null, pire = coutAuPire()): RaisonPasDeRecherche | null {
  if (!budget) return "plafond-illisible";
  if (!(budget.budget_usd > 0)) return "plafond-zero";
  if (!(budget.reste_usd >= pire)) return "plafond-atteint";
  return null;
}

export type Lancement = { lancee: true; jobId: string } | { lancee: false; raison: RaisonPasDeRecherche };

/**
 * Après un ajout : lit la fiche et le plafond, puis lance la recherche de cette fiche (la même tâche que le bouton de la fiche)
 * si elle peut partir. `lireLeBudget` et `lancer` sont donnés par l'action serveur (et remplacés dans les essais).
 */
export async function lancerApresAjout(
  client: Client,
  id: string,
  { lireLeBudget, lancer, iaBranchee }: { lireLeBudget: () => Promise<Budget | null>; lancer: (id: string) => Promise<{ jobId?: string; error?: string }>; iaBranchee: boolean },
): Promise<Lancement> {
  const { data: fiche } = await client.from("architects").select("name, email, phone, ne_plus_contacter").eq("id", id).maybeSingle();
  if (!fiche) return { lancee: false, raison: "echec" };
  // Rien à chercher : le plafond n'est même pas lu.
  const raison = raisonSurLaFiche(fiche, iaBranchee) ?? raisonDuPlafond(await lireLeBudget());
  if (raison) return { lancee: false, raison };
  const r = await lancer(id).catch(() => ({ error: "échec" }) as { jobId?: string; error?: string });
  return r.jobId ? { lancee: true, jobId: r.jobId } : { lancee: false, raison: "echec" };
}

/** L'adresse de la fiche après un ajout : avec la raison quand la recherche n'est pas partie (sauf « déjà connues », sans intérêt). */
export function adresseApresAjout(id: string, l: Lancement): string {
  return !l.lancee && l.raison !== "deja-connues" ? `/architectes/${id}?recherche=${l.raison}` : `/architectes/${id}`;
}
