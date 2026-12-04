// Une fiche née du registre du commerce (origine « annuaire », lot « recherche-par-nom », 4.12.2026), et la règle qui dit si
// la recherche de l'e-mail et du téléphone part toute seule après un ajout (depuis le registre ou à la main).
//
// Écriture par la clé de service, après que l'action serveur a vérifié la session du membre (en-tête de la migration
// 20261204100000) : seule la clé de service peut poser l'origine « annuaire » (déclencheur architects_origine) et la source.
// Aucune migration : les colonnes de source (source_nom, source_id, source_url, source_lu_le) et l'origine « annuaire »
// existent depuis 20261207100000.
//
// Une seule fiche par nom normalisé (name_key est unique en base) : « Atelier X SA » et « Atelier X Sàrl » ont la même clé.
// Le rapprochement d'une entreprise du registre avec une fiche du carnet (rapprochement) est donc prudent :
//   - même numéro IDE déjà posé sur la fiche : c'est elle ;
//   - même nom, mais la fiche porte un AUTRE numéro IDE du registre : une autre entreprise (rien n'est écrit) ;
//   - même nom, la fiche a un canton et ce n'est pas celui du registre : un homonyme d'un autre canton (rien n'est écrit) ;
//   - même nom, même canton, et une seule entreprise du registre à ce nom : c'est elle, complétée là où elle est vide
//     (adresse, canton, source), jamais écrasée ;
//   - même nom, mais la fiche n'a pas de canton, ou plusieurs entreprises du registre portent ce nom : incertain ; rien n'est
//     écrit sans que le patron dise « C'est la même entreprise » (confirme).
// La nature suit les règles de la base (nature_de_nom : « bureau » pour une forme juridique ou un mot sans ambiguïté, sinon
// « à classer », jamais « personne » devinée) ; « ne plus contacter » reste vrai. Une raison individuelle, ou une fiche qui
// n'est pas un bureau, ne garde que le code postal et la localité (la rue est souvent un domicile).
// Sans Next (essais : annuaire.test.ts).

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { coutAuPire, nomDeCollectivite } from "./coordonnees";
import { architectNameKey, plain } from "./normalize";
import { PLAFOND_ATTEINT, PLAFOND_A_ZERO, type Budget } from "./plafond";
import { adresseCourte, adresseDeLEntreprise, FORME_INDIVIDUELLE, nomSansMention, REGISTRE_SOURCE_NOM, type EntrepriseRegistre } from "./registre";

type Client = SupabaseClient<Database>;

export type FicheDuCarnet = {
  id: string;
  name_key: string;
  nature: string | null;
  source_nom: string | null;
  source_id: string | null;
  address: string | null;
  canton: string | null;
};

/** Les colonnes lues pour reconnaître une entreprise du registre déjà au carnet (une lecture légère de la table). */
export const COLONNES_CARNET = "id, name_key, nature, source_nom, source_id, address, canton";

/** La clé d'une entreprise du registre dans le carnet, sans « en liquidation » ni « succursale de … » (null : trop court). */
export const cleDuRegistre = (e: Pick<EntrepriseRegistre, "nom">) => architectNameKey(nomSansMention(e.nom));

/**
 * La nature que la base donnera à ce nom (même règle que public.nature_de_nom, migration 20261207100000 ; annuaire.test.ts
 * compare la liste des mots au texte de la migration) : « bureau » ou null.
 */
const MOTS_DE_BUREAU = ["s a r l", "s a", "et cie", "sarl", "sa", "gmbh", "ag", "sagl", "snc", "cie", "ltd", "architectes", "architekten", "architecture", "architektur", "atelier", "ateliers", "bureau", "studio", "associes", "partenaires", "partner", "partners"];
export const MOTS_DE_BUREAU_POUR_ESSAI = MOTS_DE_BUREAU;
export function natureDuNom(nom: string): "bureau" | null {
  const t = ` ${plain(nom)} `;
  return MOTS_DE_BUREAU.some((m) => t.includes(` ${m} `)) ? "bureau" : null;
}

/** L'entreprise est-elle celle d'une personne (raison individuelle, ou nom qui ne dit pas un bureau) ? */
export function estIndividuelle(e: Pick<EntrepriseRegistre, "nom" | "forme">): boolean {
  return e.forme === FORME_INDIVIDUELLE || natureDuNom(nomSansMention(e.nom)) !== "bureau";
}

/** L'adresse gardée pour cette entreprise : complète pour un bureau, code postal et localité pour une personne. */
export function adresseGardee(e: EntrepriseRegistre, individuelle = estIndividuelle(e)): string | null {
  return individuelle ? adresseCourte(e) : adresseDeLEntreprise(e);
}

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

/** Comment une entreprise du registre se rapproche d'une fiche du carnet. */
export type Rapprochement<F> =
  | { sorte: "meme"; fiche: F; par: "uid" | "nom" }
  /** Même nom, mais on ne peut pas être sûr que ce soit elle (fiche sans canton, ou plusieurs entreprises à ce nom). */
  | { sorte: "incertain"; fiche: F }
  /** Même nom, mais la fiche est déjà une autre entreprise du registre (autre numéro IDE). */
  | { sorte: "autre-entreprise"; fiche: F }
  /** Même nom, autre canton. */
  | { sorte: "autre-canton"; fiche: F };

/** Le rapprochement prudent (voir l'en-tête) ; null : aucune fiche ne porte ce nom ni ce numéro. */
export function rapprochement<F extends Pick<FicheDuCarnet, "name_key" | "source_nom" | "source_id" | "canton">>(
  e: Pick<EntrepriseRegistre, "nom" | "uid" | "canton">,
  fiches: F[],
): Rapprochement<F> | null {
  const parUid = fiches.find((f) => f.source_nom === REGISTRE_SOURCE_NOM && f.source_id === e.uid);
  if (parUid) return { sorte: "meme", fiche: parUid, par: "uid" };
  const cle = cleDuRegistre(e);
  const parNom = cle ? fiches.find((f) => f.name_key === cle) : undefined;
  if (!parNom) return null;
  if (parNom.source_nom === REGISTRE_SOURCE_NOM && parNom.source_id && parNom.source_id !== e.uid) return { sorte: "autre-entreprise", fiche: parNom };
  if (parNom.canton && e.canton && parNom.canton !== e.canton) return { sorte: "autre-canton", fiche: parNom };
  if (!parNom.canton) return { sorte: "incertain", fiche: parNom };
  return { sorte: "meme", fiche: parNom, par: "nom" };
}

/**
 * Le rapprochement de toute une liste du registre : quand plusieurs entreprises de la liste mènent par leur nom à la même
 * fiche (homonymes du même canton), aucune n'est sûre : toutes deviennent « incertain ».
 */
export function rapprocherTout<F extends Pick<FicheDuCarnet, "id" | "name_key" | "source_nom" | "source_id" | "canton">>(
  entreprises: Pick<EntrepriseRegistre, "nom" | "uid" | "canton">[],
  fiches: F[],
): Map<string, Rapprochement<F> | null> {
  const liens = new Map(entreprises.map((e) => [e.uid, rapprochement(e, fiches)] as const));
  const parFiche = new Map<string, number>();
  for (const l of liens.values()) if (l && l.sorte !== "autre-canton" && l.sorte !== "autre-entreprise" && !(l.sorte === "meme" && l.par === "uid")) parFiche.set(l.fiche.id, (parFiche.get(l.fiche.id) ?? 0) + 1);
  for (const [uid, l] of liens) if (l?.sorte === "meme" && l.par === "nom" && (parFiche.get(l.fiche.id) ?? 0) > 1) liens.set(uid, { sorte: "incertain", fiche: l.fiche });
  return liens;
}

/**
 * Ce qu'il manque à la MÊME fiche (rapprochement « meme ») et que le registre peut donner, sans rien écraser. Une fiche qui
 * n'est pas un bureau, ou une raison individuelle, ne reçoit que le code postal et la localité. Vide : rien à écrire.
 */
export function complementDepuisLeRegistre(f: Pick<FicheDuCarnet, "address" | "canton" | "source_nom" | "nature">, e: EntrepriseRegistre, maintenant: string) {
  if (f.canton && e.canton && f.canton !== e.canton) return {};
  const adresse = adresseGardee(e, f.nature !== "bureau" || estIndividuelle(e));
  return {
    ...(!f.address && adresse ? { address: adresse } : {}),
    ...(!f.canton && e.canton ? { canton: e.canton, canton_source: "annuaire" } : {}),
    ...(!f.source_nom ? { source_nom: REGISTRE_SOURCE_NOM, source_id: e.uid, source_url: e.iri, source_lu_le: maintenant } : {}),
  };
}

/**
 * Ce que dit l'écran quand le patron veut ajouter une entreprise dont le nom est déjà au carnet pour une AUTRE entreprise :
 * vrai et faisable aujourd'hui (le carnet garde une fiche par nom, sans « SA » ni « Sàrl »).
 */
export const HOMONYME_EXPLICATION =
  "Votre carnet garde une seule fiche par nom (sans « SA » ni « Sàrl »). Pour ajouter aussi celle-ci, ajoutez-la à la main avec sa localité dans le nom.";

export const INCERTAIN = "Même nom dans votre carnet : vérifiez que c'est bien elle. Rien n'a été écrit sur sa fiche.";

export type ResultatAjoutRegistre =
  | { etat: "cree"; id: string; nature: string | null }
  | { etat: "existe"; id: string; complete: boolean; pasComplete: string | null }
  | { etat: "homonyme"; id: string; message: string }
  | { etat: "incertain"; id: string; message: string }
  | { etat: "refus"; message: string };

export type OptionsAjout = {
  /** Le patron a dit « C'est la même entreprise » : la fiche incertaine peut être complétée. */
  confirme?: boolean;
  /**
   * Combien d'entreprises du registre portent ce nom dans ce canton (relu au moment d'écrire, pour un rapprochement par le nom
   * seulement) ; null : on ne sait pas (registre muet), donc incertain.
   */
  compterHomonymes?: () => Promise<number | null>;
  maintenant?: string;
};

/**
 * Crée la fiche d'une entreprise du registre, ou rend la même fiche du carnet (complétée là où elle est vide), ou refuse
 * d'écrire sur l'homonyme d'une autre entreprise. `admin` : la clé de service (l'action a vérifié la session avant).
 */
export async function ajouterDepuisLeRegistre(admin: Client, e: EntrepriseRegistre, options: OptionsAjout = {}): Promise<ResultatAjoutRegistre> {
  const maintenant = options.maintenant ?? new Date().toISOString();
  const cle = cleDuRegistre(e);
  if (!cle) return { etat: "refus", message: "Ce nom est trop court pour une fiche." };
  const filtre = filtreDuCarnet([e]);
  const lire = () => admin.from("architects").select(COLONNES_CARNET).or(filtre!).limit(5);
  const { data: existantes, error } = await lire();
  if (error) return { etat: "refus", message: "Le carnet n'a pas pu être lu. Réessayez." };
  const r = rapprochement(e, existantes ?? []);
  if (r) return suite(admin, r, e, maintenant, options);

  const individuelle = estIndividuelle(e);
  const { data: creee, error: erreurCreation } = await admin
    .from("architects")
    .insert({
      name: e.nom,
      name_key: cle,
      address: adresseGardee(e, individuelle),
      // Le canton du registre (« annuaire ») : la base le garde tant qu'un membre n'en choisit pas un autre.
      ...(e.canton ? { canton: e.canton, canton_source: "annuaire" } : {}),
      origine: "annuaire",
      source_nom: REGISTRE_SOURCE_NOM,
      source_id: e.uid,
      source_url: e.iri,
      source_lu_le: maintenant,
    })
    .select("id, nature")
    .maybeSingle();
  if (creee) {
    // Filet : la base n'a pas fait un bureau de ce nom alors que la rue a été gardée : seule la localité reste.
    if (creee.nature !== "bureau" && !individuelle) await admin.from("architects").update({ address: adresseCourte(e) }).eq("id", creee.id);
    return { etat: "cree", id: creee.id, nature: creee.nature };
  }
  // Créée entre-temps par un autre geste (même nom ou même numéro, 23505) : on la relit.
  if (erreurCreation?.code === "23505") {
    const { data: apres } = await lire();
    const deja = rapprochement(e, apres ?? []);
    if (deja) return suite(admin, deja, e, maintenant, options);
  }
  return { etat: "refus", message: "La fiche n'a pas pu être créée. Réessayez." };
}

async function suite(admin: Client, r: Rapprochement<FicheDuCarnet>, e: EntrepriseRegistre, maintenant: string, options: OptionsAjout): Promise<ResultatAjoutRegistre> {
  if (r.sorte === "autre-canton" || r.sorte === "autre-entreprise") {
    const qui = r.sorte === "autre-canton" ? "une entreprise d'un autre canton" : "une autre entreprise du registre";
    return { etat: "homonyme", id: r.fiche.id, message: `Ce nom est déjà dans votre carnet pour ${qui} : rien n'a été écrit sur sa fiche. ${HOMONYME_EXPLICATION}` };
  }
  // Par le nom seulement : sûr si une seule entreprise du registre porte ce nom dans ce canton ; sinon, seulement sur confirmation.
  let sur = r.sorte === "meme" && r.par === "uid";
  if (r.sorte === "meme" && r.par === "nom") sur = ((await options.compterHomonymes?.()) ?? null) === 1;
  if (!sur && !options.confirme) return { etat: "incertain", id: r.fiche.id, message: INCERTAIN };
  return completer(admin, r.fiche, e, maintenant);
}

async function completer(admin: Client, f: FicheDuCarnet, e: EntrepriseRegistre, maintenant: string): Promise<ResultatAjoutRegistre> {
  const complement = complementDepuisLeRegistre(f, e, maintenant);
  if (Object.keys(complement).length === 0) return { etat: "existe", id: f.id, complete: false, pasComplete: null };
  // Chaque champ seulement s'il est encore vide au moment d'écrire (un membre a pu le remplir entre-temps).
  let q = admin.from("architects").update(complement).eq("id", f.id);
  if ("address" in complement) q = q.is("address", null);
  if ("canton" in complement) q = q.is("canton", null);
  if ("source_nom" in complement) q = q.is("source_nom", null);
  const { data, error } = await q.select("id");
  if (error) {
    const pourquoi = error.code === "23505" ? "ce numéro IDE est déjà sur une autre fiche du carnet" : "l'enregistrement a échoué";
    return { etat: "existe", id: f.id, complete: false, pasComplete: `Sa fiche n'a pas été complétée : ${pourquoi}.` };
  }
  if ((data ?? []).length === 0) return { etat: "existe", id: f.id, complete: false, pasComplete: "Sa fiche n'a pas été complétée : elle a été modifiée entre-temps." };
  return { etat: "existe", id: f.id, complete: true, pasComplete: null };
}

// ---------------------------------------------------------------------------------------------------------------------
// La recherche des coordonnées juste après un ajout.

/** Pourquoi la recherche n'est pas partie : un code court, qui va dans l'adresse de la fiche (`?recherche=…`). */
export type RaisonPasDeRecherche =
  | "plafond-zero"
  | "plafond-atteint"
  | "plafond-illisible"
  | "ia"
  | "ne-plus-contacter"
  | "collectivite"
  | "deja-connues"
  | "pas-un-bureau"
  | "liquidation"
  | "autre-activite"
  | "echec";

/** La phrase de chaque raison (une phrase fixe : rien de l'adresse ne s'affiche tel quel). `reglages` : lien vers le plafond. */
export const PHRASES_PAS_DE_RECHERCHE: Record<RaisonPasDeRecherche, { phrase: string; reglages: boolean }> = {
  "plafond-zero": { phrase: PLAFOND_A_ZERO, reglages: true },
  "plafond-atteint": { phrase: PLAFOND_ATTEINT, reglages: true },
  "plafond-illisible": { phrase: "Le plafond de la recherche des coordonnées n'a pas pu être lu : la recherche n'est pas partie. Réessayez plus tard avec le bouton ci-dessous.", reglages: false },
  ia: { phrase: "L'IA n'est pas branchée : la recherche de l'e-mail et du téléphone n'est pas partie.", reglages: false },
  "ne-plus-contacter": { phrase: "Cette fiche est marquée « ne plus contacter » : ses coordonnées ne sont pas cherchées.", reglages: false },
  collectivite: { phrase: "Une collectivité (commune, ville, canton) : ses coordonnées ne sont pas cherchées.", reglages: false },
  "deja-connues": { phrase: "L'e-mail et le téléphone sont déjà connus : rien à chercher.", reglages: false },
  "pas-un-bureau": {
    phrase: "Ce n'est pas un bureau : la recherche de l'e-mail et du téléphone ne part pas toute seule. Si vous la voulez, appuyez sur « Chercher son e-mail et son téléphone ».",
    reglages: false,
  },
  liquidation: {
    phrase: "Cette entreprise est en liquidation : la recherche de l'e-mail et du téléphone ne part pas toute seule. Si vous la voulez, appuyez sur « Chercher son e-mail et son téléphone ».",
    reglages: false,
  },
  "autre-activite": {
    phrase: "Ni le nom ni le but de cette entreprise ne parlent d'architecture : la recherche de l'e-mail et du téléphone ne part pas toute seule. Si vous la voulez, appuyez sur « Chercher son e-mail et son téléphone ».",
    reglages: false,
  },
  echec: { phrase: "La recherche de l'e-mail et du téléphone n'a pas pu partir. Réessayez avec le bouton ci-dessous.", reglages: false },
};

/**
 * LA règle du départ automatique pour une entreprise du registre (une seule fonction, pour le libellé du bouton à l'écran ET
 * pour l'action qui lance la recherche) : jamais pour une raison individuelle ni un nom qui ne dit pas « bureau » (une fiche
 * qui ne sera pas un bureau), ni pour une entreprise en liquidation, ni pour une « autre activité ». null : elle part (si la
 * fiche et le plafond le permettent). Si null, la base fera de cette fiche un bureau : natureDuNom porte sur le nom SANS ses
 * mentions, qui n'a que des mots du nom complet, celui que juge nature_de_nom.
 */
export function raisonDuRegistre(e: Pick<EntrepriseRegistre, "nom" | "forme" | "enLiquidation" | "architecture">): RaisonPasDeRecherche | null {
  if (estIndividuelle(e)) return "pas-un-bureau";
  if (e.enLiquidation) return "liquidation";
  if (!e.architecture) return "autre-activite";
  return null;
}

export function lireRaison(v: unknown): RaisonPasDeRecherche | null {
  return typeof v === "string" && Object.hasOwn(PHRASES_PAS_DE_RECHERCHE, v) ? (v as RaisonPasDeRecherche) : null;
}

export type FichePourRecherche = { name: string; email: string | null; phone: string | null; ne_plus_contacter: boolean; nature: string | null };

/**
 * Ce que la fiche seule dit (avant de lire le plafond) : null si rien ne l'empêche. Mêmes règles que chercherCoordonnees, plus
 * deux règles de prudence pour le départ automatique (choix du 4.12.2026) : seulement pour un bureau, jamais pour une
 * entreprise en liquidation. Le bouton de la fiche reste dans tous les cas.
 */
export function raisonSurLaFiche(fiche: FichePourRecherche, iaBranchee: boolean, { raisonAvant = null }: { raisonAvant?: RaisonPasDeRecherche | null } = {}): RaisonPasDeRecherche | null {
  if (fiche.ne_plus_contacter) return "ne-plus-contacter";
  if (nomDeCollectivite(fiche.name)) return "collectivite";
  if (fiche.email && fiche.phone) return "deja-connues";
  if (raisonAvant) return raisonAvant;
  if (fiche.nature !== "bureau") return "pas-un-bureau";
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

/**
 * Le lancement après un ajout. lancee avec sansIA : la tâche part pour l'étape sans IA (gratuite), mais l'IA ne suivra pas
 * (plafond à 0, épuisé, illisible, ou IA pas branchée : v4.13).
 */
export type Lancement = { lancee: true; jobId: string; sansIA?: RaisonPasDeRecherche } | { lancee: false; raison: RaisonPasDeRecherche };

/**
 * Après un ajout : lit la fiche et le plafond, puis lance la recherche de cette fiche (la même tâche que le bouton de la fiche)
 * si elle peut partir. `lireLeBudget` et `lancer` sont donnés par l'action serveur (et remplacés dans les essais).
 */
export async function lancerApresAjout(
  client: Client,
  id: string,
  {
    lireLeBudget,
    lancer,
    iaBranchee,
    raisonAvant = null,
  }: {
    lireLeBudget: () => Promise<Budget | null>;
    lancer: (id: string) => Promise<{ jobId?: string; error?: string }>;
    iaBranchee: boolean;
    /** Pour une entreprise du registre : raisonDuRegistre(e), la même règle que le libellé du bouton. */
    raisonAvant?: RaisonPasDeRecherche | null;
  },
): Promise<Lancement> {
  const { data: fiche } = await client.from("architects").select("name, email, phone, ne_plus_contacter, nature").eq("id", id).maybeSingle();
  if (!fiche) return { lancee: false, raison: "echec" };
  // Rien à chercher tout seul (marquée, collectivité, déjà connues, pas un bureau, liquidation) : le plafond n'est même pas lu.
  // v4.13 : l'IA pas branchée ou le plafond ne retiennent plus la tâche : l'étape sans IA (gratuite) part toujours ; l'IA
  // suivra si le plafond le permet (la base en reste le seul juge).
  const raison = raisonSurLaFiche(fiche, true, { raisonAvant });
  if (raison) return { lancee: false, raison };
  const sansIA = !iaBranchee ? ("ia" as const) : raisonDuPlafond(await lireLeBudget());
  const r = await lancer(id).catch(() => ({ error: "échec" }) as { jobId?: string; error?: string });
  return r.jobId ? { lancee: true, jobId: r.jobId, ...(sansIA ? { sansIA } : {}) } : { lancee: false, raison: "echec" };
}

/** L'adresse de la fiche après un ajout : avec la raison quand la recherche n'est pas partie (sauf « déjà connues », sans intérêt). */
export function adresseApresAjout(id: string, l: Lancement): string {
  return !l.lancee && l.raison !== "deja-connues" ? `/architectes/${id}?recherche=${l.raison}` : `/architectes/${id}`;
}
