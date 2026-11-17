import { MAX_PLAN_BYTES, MAX_PLANS, MAX_PLANS_BYTES, PLAN_EXTENSIONS, planFolder } from "@/quotes/limits";
import { storageName } from "@/lib/storage-name";

// « Partir des plans » dans le nouveau devis (lot 5) : les règles du dépôt, sans React (testées). Les mêmes limites que
// l'ancien écran (formats, 50 Mo par plan, 100 Mo en tout, 20 plans), dites simplement ; et le verrou qui fait qu'un seul
// geste du patron lance la lecture, jamais deux.

/** Ce que l'écran dit des plans acceptés, sous le bouton qui les choisit. */
export const PLANS_ACCEPTES = "PDF, JPEG, PNG ou WebP · 50 Mo par plan, 100 Mo en tout, 20 plans au plus.";
export const TRAVAUX_DEMANDES = "Décrivez les travaux à chiffrer sur ces plans : l'IA ne chiffre que ce qui est décrit.";

/** Un refus qui porte sur les travaux à chiffrer (dit sous leur champ) plutôt que sur les plans (dit sous la liste). */
export const estRefusDesTravaux = (refus: string) => refus === TRAVAUX_DEMANDES || refus.startsWith("La description");

export type FichierDePlan = { name: string; size: number; lastModified: number };

const PLACE_PLEINE = "place pleine";

const TYPES: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
export const extensionDuPlan = (nom: string) => (nom.lastIndexOf(".") > 0 ? nom.slice(nom.lastIndexOf(".") + 1).toLowerCase() : "");
export const typeDuPlan = (f: { name: string; type?: string }) => f.type || TYPES[extensionDuPlan(f.name)] || "application/octet-stream";

/**
 * Ajoute des plans choisis à ceux déjà là : les formats refusés, les plans trop lourds et ceux en trop sont écartés (le premier
 * refus est dit), un même fichier choisi deux fois n'est gardé qu'une fois. `place` : combien de plans peuvent encore venir
 * (20, moins le plan publié et ceux du dossier cochés).
 */
export function ajouterDesPlans<F extends FichierDePlan>(actuels: readonly F[], nouveaux: readonly F[], place: number): { fichiers: F[]; refus: string | null } {
  const fichiers = [...actuels];
  let refus: string | null = null;
  // Les plans écartés faute de place : comptés, pour dire combien ne sont pas ajoutés (vu au navigateur : « 20 plans au plus. »
  // seul ne disait pas que des plans choisis manquaient).
  let enTrop = 0;
  for (const f of nouveaux) {
    const ext = extensionDuPlan(f.name);
    const dejaLa = fichiers.some((x) => x.name === f.name && x.size === f.size && x.lastModified === f.lastModified);
    const probleme =
      ext === "heic" || ext === "heif"
        ? `« ${f.name} » est une photo HEIC : enregistrez-la en JPEG, ou faites-en une capture d'écran.`
        : !(PLAN_EXTENSIONS as readonly string[]).includes(ext)
          ? `« ${f.name} » : PDF, JPEG, PNG ou WebP seulement.`
          : f.size > MAX_PLAN_BYTES
            ? `« ${f.name} » dépasse 50 Mo.`
            : !dejaLa && fichiers.length >= place
              ? PLACE_PLEINE
              : null;
    if (probleme === PLACE_PLEINE) enTrop += 1;
    if (probleme) {
      refus ??= probleme;
      continue;
    }
    if (!dejaLa) fichiers.push(f);
  }
  if (refus === PLACE_PLEINE) refus = `${MAX_PLANS} plans au plus : ${enTrop === 1 ? "1 plan n'est pas ajouté" : `${enTrop} plans ne sont pas ajoutés`}.`;
  return { fichiers, refus };
}

/**
 * Ce qui empêche de lancer la lecture, dans l'ordre où le patron le corrige ; null : tout y est. `fournis` : les plans que le
 * serveur joint lui-même (plan publié, plans du dossier cochés) et leur poids connu (le plan publié compte 50 Mo).
 */
export function refusDuDepot(o: { fichiers: readonly FichierDePlan[]; fournis: { nombre: number; octets: number }; description: string }): string | null {
  if (o.fichiers.length + o.fournis.nombre === 0) return "Ajoutez au moins un plan.";
  if (o.fichiers.length + o.fournis.nombre > MAX_PLANS) return `${MAX_PLANS} plans au plus, plans du chantier compris.`;
  if (o.fichiers.reduce((s, f) => s + f.size, 0) + o.fournis.octets > MAX_PLANS_BYTES) return "Les plans dépassent 100 Mo en tout : retirez-en.";
  if (!o.description.trim()) return TRAVAUX_DEMANDES;
  if (o.description.trim().length > 10_000) return "La description est trop longue (10 000 caractères au plus).";
  return null;
}

/** Le dossier d'un dépôt (celui de la première entreprise, comme le serveur l'attend) et le chemin de chaque plan. */
export function dossierDuDepot(premiereEntreprise: string, unique: string) {
  return planFolder(premiereEntreprise, unique);
}
export function cheminDuPlan(dossier: string, rang: number, nom: string) {
  const ext = extensionDuPlan(nom);
  return `${dossier}/${String(rang + 1).padStart(2, "0")}-${storageName(nom.slice(0, nom.length - ext.length - 1))}.${ext}`;
}

/**
 * Un seul départ : le premier geste lance, les suivants ne font rien tant que le premier n'a pas fini. Un départ qui n'a
 * rien créé (dépôt raté, refus du serveur avant toute création) rend la main pour réessayer ; un départ qui a créé un devis
 * reste verrouillé (la page s'en va vers le devis).
 */
export class UnSeulDepart {
  private parti = false;
  get enRoute() {
    return this.parti;
  }
  /** Rend la main après coup : seulement quand on sait que rien n'a été créé (une vérification après une coupure). */
  rendre() {
    this.parti = false;
  }

  async lancer(geste: () => Promise<"cree" | "rien_cree">): Promise<boolean> {
    if (this.parti) return false;
    this.parti = true;
    try {
      const fin = await geste();
      if (fin === "rien_cree") this.parti = false;
    } catch (e) {
      this.parti = false;
      throw e;
    }
    return true;
  }
}

/**
 * Ce qui suit l'appel qui crée le devis et lance la lecture (creerUnDevisSurPlans). Trois cas, jamais confondus :
 *   - « cree » : un devis au moins (la page du premier s'ouvre) ;
 *   - « refuse » : le serveur a répondu sans rien créer : les plans déposés sont retirés, la main est rendue ;
 *   - « incertain » : la réponse s'est perdue (coupure). Le serveur a peut-être créé le devis et lancé la lecture : le bouton
 *     reste verrouillé, les plans restent, l'écran vérifie avant de rendre la main (jamais une seconde lecture à l'aveugle).
 */
export function issueDeLaCreation(r: { coupure: true } | { coupure?: false; quoteIds?: string[]; error?: string }): "cree" | "refuse" | "incertain" {
  if (r.coupure) return "incertain";
  return r.quoteIds?.length ? "cree" : "refuse";
}

/** Après une création incertaine, ce que dit la vérification : le devis existe (l'ouvrir), rien n'est créé, ou on ne sait pas. */
export type Verification = { quoteId: string } | { aucun: true } | null;

/** La suite d'une vérification : ouvrir le devis trouvé ; rendre la main (et retirer les plans) seulement si rien n'est créé. */
export function apresVerification(v: Verification): "ouvrir" | "rendre_la_main" | "attendre" {
  if (v === null) return "attendre";
  return "quoteId" in v ? "ouvrir" : "rendre_la_main";
}

export const CREATION_INCERTAINE = "On ne sait pas si le devis est créé : la connexion a coupé pendant la création.";
