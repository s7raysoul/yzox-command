// Le suivi de la lecture des plans sur la page d'un devis (module pur, testé) : l'écran relit où en est la lecture
// (suivreLaLecture) sans marteler le serveur. Le premier tour vient vite, puis l'attente s'allonge jusqu'à un plafond ;
// rien ne se relit tant que l'onglet est caché ; dès que la lecture n'est plus « en cours », la page se relit une fois.

export type EtatDeLecture = "aucune" | "en_cours" | "interrompue" | "echouee" | "echec_plans_joints";

/** Attente avant le tour `n` (0, 1, 2…) : 4 s, puis × 1,5 à chaque tour, jamais plus de 20 s. */
export function prochainDelai(n: number): number {
  return Math.min(20_000, Math.round(4_000 * 1.5 ** Math.max(0, n)));
}

/** La lecture a-t-elle changé d'état depuis ce que montre la page (fin, échec, arrêt ailleurs) ? Alors la page se relit. */
export function lectureChangee(montre: EtatDeLecture, lu: EtatDeLecture | null): boolean {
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

  constructor(
    private readonly o: {
      montre: EtatDeLecture;
      lire: () => Promise<EtatDeLecture | null>;
      cache: () => boolean;
      surChangement: () => void;
      horloge?: Horloge;
    },
  ) {}

  private get horloge(): Horloge {
    return this.o.horloge ?? { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (t) => clearTimeout(t as ReturnType<typeof setTimeout>) };
  }

  demarrer() {
    if (this.o.montre !== "en_cours" || this.arrete) return;
    this.programmer();
  }

  private programmer() {
    this.minuteur = this.horloge.setTimeout(() => void this.unTour(), prochainDelai(this.tour));
  }

  private async unTour() {
    if (this.arrete) return;
    // Onglet caché : on n'interroge pas ; on revient au même rythme quand il revient (reprendre()).
    if (this.o.cache()) {
      this.minuteur = null;
      return;
    }
    let lu: EtatDeLecture | null = null;
    try {
      lu = await this.o.lire();
    } catch {
      lu = null;
    }
    if (this.arrete) return;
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
    if (this.arrete || this.o.montre !== "en_cours") return;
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
