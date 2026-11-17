import { MAX_PLAN_BYTES, MAX_PLANS, MAX_PLANS_BYTES, PLAN_EXTENSIONS, planFolder } from "@/quotes/limits";
import { storageName } from "@/lib/storage-name";

// « Partir des plans » dans le nouveau devis (lot 5) : les règles du dépôt, sans React (testées). Les mêmes limites que
// l'ancien écran (formats, 50 Mo par plan, 100 Mo en tout, 20 plans), dites simplement ; et le verrou qui fait qu'un seul
// geste du patron lance la lecture, jamais deux.

/** Ce que l'écran dit des plans acceptés, sous le bouton qui les choisit. */
export const PLANS_ACCEPTES = "PDF, JPEG, PNG ou WebP · 50 Mo par plan, 100 Mo en tout, 20 plans au plus.";
export const TRAVAUX_DEMANDES = "Décrivez les travaux à chiffrer sur ces plans : l'IA ne chiffre que ce qui est décrit.";

export type FichierDePlan = { name: string; size: number; lastModified: number };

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
  for (const f of nouveaux) {
    const ext = extensionDuPlan(f.name);
    const probleme =
      ext === "heic" || ext === "heif"
        ? "Photo HEIC : enregistrez-la en JPEG."
        : !(PLAN_EXTENSIONS as readonly string[]).includes(ext)
          ? `« ${f.name} » : PDF, JPEG, PNG ou WebP seulement.`
          : f.size > MAX_PLAN_BYTES
            ? `« ${f.name} » dépasse 50 Mo.`
            : fichiers.length >= place
              ? `${MAX_PLANS} plans au plus.`
              : null;
    if (probleme) {
      refus ??= probleme;
      continue;
    }
    if (!fichiers.some((x) => x.name === f.name && x.size === f.size && x.lastModified === f.lastModified)) fichiers.push(f);
  }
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
