import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { Reservation } from "./coordonnees";

// Le plafond mensuel de la recherche des coordonnées (20261208100000 : coordonnees_budget(), réglé par un administrateur ;
// 0 par défaut : rien ne part). Avant CHAQUE recherche, ce qui reste est relu dans la base, et le coût au pire de la
// recherche y est réservé : une recherche ne part que si le reste, moins ce qui est déjà réservé par les recherches en cours
// de ce passage, couvre son coût au pire. Une recherche finie écrit son coût réel au registre, puis rend sa réservation.
// Trois recherches à la fois : chacune réserve avant de partir ; quand le reste ne couvre plus qu'une recherche, elles partent
// une par une ; quand il n'en couvre plus aucune, le passage s'arrête.

export type Budget = { budget_usd: number; depense_usd: number; reste_usd: number; recherches: number };

export const PLAFOND_A_ZERO =
  "Le plafond de la recherche des coordonnées est à 0 $ : aucune recherche n'est partie. Un administrateur le règle dans les Réglages.";
export const PLAFOND_ATTEINT = "Le plafond du mois est atteint : aucune recherche de plus n'est partie. Il se règle dans les Réglages.";
export const PLAFOND_ILLISIBLE = "Le plafond n'a pas pu être lu : dans le doute, aucune recherche n'est partie.";

/** Le plafond du mois, lu dans la base (clé de service ou membre de l'équipe). */
export async function lireBudget(client: SupabaseClient<Database>): Promise<Budget | null> {
  const { data, error } = await client.rpc("coordonnees_budget");
  if (error || !data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === "number" ? v : Number(v ?? NaN));
  const b = { budget_usd: n(d.budget_usd), depense_usd: n(d.depense_usd), reste_usd: n(d.reste_usd), recherches: n(d.recherches) };
  return Object.values(b).every(Number.isFinite) ? b : null;
}

export class Plafond {
  /** Ce qui est réservé par les recherches en cours de ce passage. */
  private reserve = 0;
  private enCours = 0;
  private attentes: (() => void)[] = [];
  /** La dernière lecture du plafond (pour le résultat du passage). */
  dernier: Budget | null = null;

  constructor(
    private readonly coutAuPire: number,
    private readonly lire: () => Promise<Budget | null>,
  ) {}

  /** Recherches en cours (réservations prises). */
  get occupees() {
    return this.enCours;
  }

  /** Réserve le coût au pire d'une recherche, après avoir relu le plafond ; le refus dit pourquoi en mots simples. */
  reserver = async (): Promise<Reservation> => {
    if (this.arret) return { refus: this.arret };
    if (!Number.isFinite(this.coutAuPire)) return { refus: "Le tarif du modèle de la recherche n'est pas connu : aucune recherche n'est partie." };
    const budget = await this.lire();
    if (!budget) return { refus: PLAFOND_ILLISIBLE };
    this.dernier = budget;
    if (budget.budget_usd <= 0) return { refus: PLAFOND_A_ZERO };
    // Après la lecture (et sans attente entre les deux) : le calcul et la réservation se font d'un seul tenant.
    if (this.arret) return { refus: this.arret };
    if (budget.reste_usd - this.reserve < this.coutAuPire) return { refus: PLAFOND_ATTEINT };
    this.reserve += this.coutAuPire;
    this.enCours++;
    let rendue = false;
    return {
      liberer: () => {
        if (rendue) return;
        rendue = true;
        this.reserve -= this.coutAuPire;
        this.enCours--;
        if (this.enCours === 0) for (const r of this.attentes.splice(0)) r();
      },
    };
  };

  private arret: string | null = null;

  /**
   * Plus aucune réservation sur ce passage (le registre n'a pas pu être écrit : un coût ne serait pas compté) ; celles qui
   * attendent repartent et sont refusées.
   */
  bloquer(raison: string) {
    this.arret = raison;
    for (const r of this.attentes.splice(0)) r();
  }

  /** Attend que plus aucune recherche de ce passage ne soit en cours (tout de suite s'il n'y en a pas). */
  quandLibre(): Promise<void> {
    if (this.enCours === 0 || this.arret) return Promise.resolve();
    return new Promise((r) => this.attentes.push(r));
  }
}
