import { aEnregistrer, probleme, type Client, type Poste } from "./postes";

// L'enregistrement tout seul de la page d'un devis (lot 5), sans React : testable avec une horloge et un envoi simulés.
//   - un changement programme un enregistrement un court instant plus tard (DELAI) ;
//   - « maintenant » l'envoie tout de suite (en quittant la page, en fermant un panneau, avant le menu, l'envoi, le PDF…) et
//     rend true quand tout ce qui est à l'écran est enregistré ;
//   - une frappe pendant un enregistrement repart à son retour (rien ne se perd) ;
//   - un conflit (devis changé ailleurs : autre onglet, autre appareil) arrête tout : seul « Recharger » en sort ;
//   - une coupure du réseau se dit, « Réessayer » renvoie ;
//   - « devis chez le client » (aConfirmer) attend la réponse du patron, puis repart confirmé.

export const DELAI = 900;

/** Ce que rend l'enregistrement : la version et l'empreinte des postes écrites ; `avis` : un champ refusé, dit au patron. */
export type Reponse = { error?: string; version?: number; empreinte?: string; avis?: string; aConfirmer?: boolean; conflit?: boolean };

export type EtatEnregistrement =
  | { sorte: "enregistre" }
  | { sorte: "en_cours" }
  | { sorte: "a_corriger"; texte: string }
  | { sorte: "erreur"; texte: string }
  | { sorte: "conflit"; texte: string }
  | { sorte: "a_confirmer"; texte: string };

export const PAS_DE_RESEAU = "Pas de réseau : rien n'est perdu à l'écran, réessayez.";
export const CONFLIT =
  "Ce devis a été changé ailleurs (un autre onglet ou un autre appareil). « Recharger » reprend la version enregistrée : vos derniers changements ici seront perdus.";

export type Contenu = { postes: Poste[]; client: Client; titre: string };
export type Charge = ReturnType<typeof aEnregistrer>;
type Horloge = { setTimeout: (f: () => void, ms: number) => unknown; clearTimeout: (t: unknown) => void };

export class Enregistreur {
  version: number;
  /**
   * L'empreinte des postes lus ou écrits ici (empreinteDesPostes, calculée par le serveur) : renvoyée avec chaque
   * enregistrement, elle fait refuser en conflit un écran dont les postes ont changé ailleurs sans changer la version (article
   * rattaché, question écartée sur un devis chez le client).
   */
  empreinte: string;
  photo: string;
  etat: EtatEnregistrement = { sorte: "enregistre" };
  confirme = false;
  private minuteur: unknown = null;
  private enVol: Promise<boolean> | null = null;
  private arrete = false;
  /** Le rang de chaque poste dans la dernière version écrite ici (clé de l'écran → rang) ; vide : ceux lus au chargement. */
  private rangs = new Map<string, number>();

  constructor(
    private readonly o: {
      version: number;
      empreinte?: string;
      photo: string;
      /** Ce qui est à l'écran, lu au moment d'enregistrer (ou branché ensuite : brancher). */
      lire?: () => Contenu;
      envoyer: (version: number, charge: Charge, confirme: boolean, empreinte: string) => Promise<Reponse>;
      surEtat: (e: EtatEnregistrement) => void;
      /** Écrit : la version, la photo enregistrée et les clés des postes envoyés, dans l'ordre (leurs nouveaux rangs). */
      surEcrit: (r: { version: number; photo: string; cles: string[]; avis?: string }) => void;
      horloge?: Horloge;
      delai?: number;
    },
  ) {
    this.version = o.version;
    this.empreinte = o.empreinte ?? "";
    this.photo = o.photo;
    if (o.lire) this.lire = o.lire;
  }

  private lire: () => Contenu = () => ({ postes: [], client: { nom: "", adresse: "", email: "", telephone: "" }, titre: "" });
  private branche = false;

  /** Branche la lecture de l'écran (React : après le premier rendu). Rien ne part avant. */
  brancher(lire: () => Contenu) {
    this.lire = lire;
    this.branche = true;
  }

  /** La réponse du patron à « Ce devis est chez le client » vaut pour la page ouverte. */
  accepterLesCorrections(oui: boolean) {
    this.confirme = oui;
  }

  private get horloge(): Horloge {
    return this.o.horloge ?? { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (t) => clearTimeout(t as ReturnType<typeof setTimeout>) };
  }

  private poser(e: EtatEnregistrement) {
    this.etat = e;
    this.o.surEtat(e);
  }

  /** Ce qui est à l'écran, avec le rang de chaque poste dans la dernière version écrite (l'écran peut ne pas l'avoir encore). */
  private contenu(): Contenu {
    const c = this.lire();
    return { ...c, postes: c.postes.map((p) => (this.rangs.has(p.cle) ? { ...p, origin: this.rangs.get(p.cle)! } : p)) };
  }

  /** Reste-t-il quelque chose à enregistrer ? (un poste neuf incomplet attend : il n'est pas compté) */
  aEnregistrer() {
    if (!this.o.lire && !this.branche) return false;
    const { postes, client, titre } = this.contenu();
    return aEnregistrer(postes, client, titre).photo !== this.photo;
  }

  /** Tout ce qui est à l'écran est-il enregistré, sans enregistrement en route ? */
  toutEnregistre() {
    return !this.enVol && this.etat.sorte === "enregistre" && !this.aEnregistrer();
  }

  /** Un changement à l'écran : l'enregistrement part un court instant plus tard. */
  changer() {
    if (this.arrete) return;
    if (this.minuteur !== null) this.horloge.clearTimeout(this.minuteur);
    this.minuteur = this.horloge.setTimeout(() => {
      this.minuteur = null;
      void this.maintenant();
    }, this.o.delai ?? DELAI);
  }

  /** La page relue après un geste du serveur : l'écran repart de cette version et de cette photo. */
  reprendre(version: number, photo: string, empreinte?: string) {
    this.version = Math.max(this.version, version);
    if (empreinte !== undefined) this.empreinte = empreinte;
    this.photo = photo;
    this.rangs = new Map();
    this.arrete = false;
    this.poser({ sorte: "enregistre" });
  }

  /** Enregistre tout de suite (et attend un enregistrement en route) ; true quand tout est enregistré. */
  async maintenant(): Promise<boolean> {
    if (this.minuteur !== null) {
      this.horloge.clearTimeout(this.minuteur);
      this.minuteur = null;
    }
    if (this.arrete) return false;
    if (!this.o.lire && !this.branche) return true;
    if (this.enVol) {
      await this.enVol;
      // Une frappe pendant l'enregistrement : elle repart maintenant.
      return this.maintenant();
    }
    this.enVol = this.une();
    try {
      return await this.enVol;
    } finally {
      this.enVol = null;
    }
  }

  private async une(): Promise<boolean> {
    const { postes, client, titre } = this.contenu();
    const charge = aEnregistrer(postes, client, titre);
    if (charge.bloquant) {
      const p = probleme(charge.bloquant)!;
      this.poser({ sorte: "a_corriger", texte: `Pas enregistré : poste ${postes.indexOf(charge.bloquant) + 1}, ${p.charAt(0).toLowerCase()}${p.slice(1)}` });
      return false;
    }
    if (!charge.champs.title) {
      this.poser({ sorte: "a_corriger", texte: "Pas enregistré : le devis a besoin d'un nom de chantier (touchez « Client »)." });
      return false;
    }
    if (charge.photo === this.photo) {
      this.poser({ sorte: "enregistre" });
      return true;
    }
    this.poser({ sorte: "en_cours" });
    let r: Reponse;
    try {
      r = await this.o.envoyer(this.version, charge, this.confirme, this.empreinte);
    } catch {
      this.poser({ sorte: "erreur", texte: PAS_DE_RESEAU });
      return false;
    }
    if (r.conflit) {
      // Renvoyer la même version échouerait toujours : seul « Recharger » en sort.
      this.arrete = true;
      this.poser({ sorte: "conflit", texte: CONFLIT });
      return false;
    }
    if (r.aConfirmer || (r.error && /^Ce devis (est chez le client|a été remis au client)\./.test(r.error))) {
      this.poser({ sorte: "a_confirmer", texte: r.error ?? "Ce devis est chez le client." });
      return false;
    }
    if (r.error || r.version === undefined) {
      this.poser({ sorte: "erreur", texte: r.error ?? "Enregistrement impossible. Réessayez." });
      return false;
    }
    this.version = r.version;
    if (r.empreinte) this.empreinte = r.empreinte;
    this.photo = charge.photo;
    this.rangs = new Map(charge.cles.map((cle, i) => [cle, i]));
    this.o.surEcrit({ version: r.version, photo: charge.photo, cles: charge.cles, avis: r.avis });
    // Une frappe arrivée pendant l'envoi : elle part aussitôt, avec la version qui vient d'être écrite.
    if (this.aEnregistrer()) return this.une();
    this.poser({ sorte: "enregistre" });
    return true;
  }

  /**
   * Une autre écriture faite depuis cette page (prix dans la bibliothèque, question écartée) : sa version et son empreinte
   * deviennent celles du prochain enregistrement, sinon il serait refusé en conflit contre notre propre geste.
   */
  ecritAilleurs(r: { version?: number; empreinte?: string }) {
    if (typeof r.version === "number") this.version = Math.max(this.version, r.version);
    if (r.empreinte) this.empreinte = r.empreinte;
  }

  /** « Corriger, puis le renvoyer » : la suite part confirmée. */
  confirmer() {
    this.confirme = true;
    this.arrete = false;
    void this.maintenant();
  }
}

/**
 * L'écran doit-il repartir des données lues ? Une version plus récente que la dernière écrite ici (un autre geste a écrit), un
 * changement de statut (la lecture des plans a fini, ou commencé), ou une relecture demandée (bibliothèque). Jamais pendant un
 * enregistrement en route : son retour amènera la bonne version.
 */
export function doitRelire(o: { versionLue: number; versionEcran: number; statutLu: string; statutEcran: string; forcer: boolean; enVol: boolean }) {
  if (o.enVol) return false;
  return o.statutLu !== o.statutEcran || o.versionLue > o.versionEcran || o.forcer;
}
