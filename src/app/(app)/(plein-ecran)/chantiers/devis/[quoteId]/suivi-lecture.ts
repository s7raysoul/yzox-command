// Le suivi de la lecture des plans sur la page d'un devis (module pur, testé) : l'écran relit où en est la lecture
// (suivreLaLecture) sans marteler le serveur. Le premier tour vient vite, puis l'attente s'allonge jusqu'à un plafond ;
// rien ne se relit tant que l'onglet est caché ; dès que la lecture n'est plus « en cours », la page se relit une fois.

export type EtatDeLecture = "aucune" | "en_cours" | "interrompue" | "echouee" | "echec_plans_joints";

/** Attente avant le tour `n` (0, 1, 2…) : 4 s, puis × 1,5 à chaque tour, jamais plus de 20 s. */
export function prochainDelai(n: number): number {
  return Math.min(20_000, Math.round(4_000 * 1.5 ** Math.max(0, n)));
}

/**
 * Ce que suit l'écran : l'état de la lecture, et « preparation » pour une lecture en cours dont les plans se préparent encore
 * (« Partir des plans ») : le passage de la préparation à la lecture relit la page (son titre change).
 */
export type EtatSuivi = EtatDeLecture | "preparation";

/** Ce que rend un tour : l'état lu, null si la réponse manque (réseau), « disparu » si le devis n'existe plus. */
export type TourLu = EtatSuivi | null | "disparu";

/** Ce que l'écran montre au départ du suivi. */
export const etatSuivi = (etat: EtatDeLecture, preparation: boolean): EtatSuivi => (etat === "en_cours" && preparation ? "preparation" : etat);

const suivie = (e: EtatSuivi) => e === "en_cours" || e === "preparation";

/** Le devis a été supprimé (ailleurs, ou dans un autre onglet) : le suivi s'arrête et le dit, avec le retour à la liste. */
export const DEVIS_DISPARU = "Ce devis n'existe plus.";

/** La réponse de suivreLaLecture lue en un tour : « Devis introuvable. » veut dire supprimé, pas une panne. */
export function tourDuServeur(r: { error?: string; lecture?: { etat: EtatDeLecture; preparation?: boolean } }): TourLu {
  if (r.error === "Devis introuvable.") return "disparu";
  return r.lecture ? etatSuivi(r.lecture.etat, Boolean(r.lecture.preparation)) : null;
}

/** La lecture a-t-elle changé d'état depuis ce que montre la page (fin, échec, arrêt ailleurs) ? Alors la page se relit. */
export function lectureChangee(montre: EtatSuivi, lu: EtatSuivi | null): boolean {
  return lu !== null && lu !== montre;
}

type Horloge = { setTimeout: (f: () => void, ms: number) => unknown; clearTimeout: (t: unknown) => void };

/**
 * La boucle du suivi, sans React : `lire` interroge le serveur, `cache` dit si l'onglet est caché, `surChangement` relit la
 * page. Un tour qui échoue (réseau) ne casse rien : le suivant repart avec la même attente allongée.
 */
export class SuiviDeLecture {
  private tour = 0;
  private minuteur: unknown = null;
  private arrete = false;
  // Une interrogation part et n'est pas revenue : reprendre() (l'onglet revient) n'en lance pas une seconde à côté.
  private interrogation = false;

  constructor(
    private readonly o: {
      montre: EtatSuivi;
      lire: () => Promise<TourLu>;
      cache: () => boolean;
      surChangement: () => void;
      /** Le devis n'existe plus : plus aucun tour, l'écran le dit. */
      surDisparition?: () => void;
      horloge?: Horloge;
    },
  ) {}

  private get horloge(): Horloge {
    return this.o.horloge ?? { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (t) => clearTimeout(t as ReturnType<typeof setTimeout>) };
  }

  demarrer() {
    if (!suivie(this.o.montre) || this.arrete) return;
    this.programmer();
  }

  private programmer() {
    this.minuteur = this.horloge.setTimeout(() => void this.unTour(), prochainDelai(this.tour));
  }

  private async unTour() {
    if (this.arrete || this.interrogation) return;
    // Onglet caché : on n'interroge pas ; on revient au même rythme quand il revient (reprendre()).
    if (this.o.cache()) {
      this.minuteur = null;
      return;
    }
    let lu: TourLu = null;
    this.interrogation = true;
    try {
      lu = await this.o.lire();
    } catch {
      lu = null;
    } finally {
      this.interrogation = false;
    }
    if (this.arrete) return;
    if (lu === "disparu") {
      this.arrete = true;
      this.o.surDisparition?.();
      return;
    }
    if (lectureChangee(this.o.montre, lu)) {
      this.arrete = true;
      this.o.surChangement();
      return;
    }
    this.tour += 1;
    this.programmer();
  }

  /** L'onglet revient : un tour tout de suite, puis le rythme reprend. */
  reprendre() {
    // Une interrogation en cours : sa fin programmera le tour suivant ; rien à lancer de plus.
    if (this.arrete || this.interrogation || !suivie(this.o.montre)) return;
    if (this.minuteur !== null) this.horloge.clearTimeout(this.minuteur);
    this.minuteur = null;
    void this.unTour();
  }

  arreter() {
    this.arrete = true;
    if (this.minuteur !== null) this.horloge.clearTimeout(this.minuteur);
    this.minuteur = null;
  }
}
