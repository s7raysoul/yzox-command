// « Nouveau devis » à partir de plans, pour une ou plusieurs entreprises (creerUnDevisSurPlans), sans Next ni Supabase :
// l'action lui donne ses accès, les tests de faux. Une lecture par l'IA ne doit jamais partir deux fois pour un même dépôt
// (double appui, réponse perdue puis nouvel essai, dossier d'un autre devis encore en lecture). Dans cet ordre :
//   0. le dépôt déjà servi (un devis en est né, ou un devis lit ce dossier) : refusé, avec où est le devis, avant tout ;
//   1. le premier devis naît AVEC le dossier déposé (la réservation, sous l'index unique quotes_plans_folder_key), et
//      « lecture en cours » (plans-joints.ts, enPreparation) : un second appui échoue là, avant d'avoir rien versé, copié ni
//      créé ; dès cet instant, « le devis de ce dossier » (lireLeDevisDuDossier) répond qu'un devis existe, et ce devis ne se
//      présente jamais « prêt » : sa page est verrouillée et suit la lecture, les listes le disent « lecture en cours » ;
//   1b. la préparation (plans venus du chantier versés dans le dépôt, dépôt relu) ; si elle échoue, le premier devis passe
//      en échec (« La préparation des plans a échoué », ses deux issues), et les plans déposés sont retirés ;
//   2. TOUTES les copies des plans pour les entreprises suivantes (une lecture efface son dossier en finissant : lancée avant
//      les copies, la première pourrait effacer les plans avant qu'on les copie) ;
//   3. les autres devis, chacun né avec sa copie, « lecture en cours » lui aussi ;
//   4. puis seulement les lectures, chacune une seule fois et jamais après « Arrêter la lecture » (lancerLaLectureDuDevisNe).
// Chaque devis porte l'identifiant du dépôt (depot-plans.ts) : il se retrouve même quand la lecture a libéré le dossier.

import type { DevisDuDepot } from "./depot-plans";
import { PREPARATION_ARRETEE } from "./plans-joints";

export type AccesSurPlans = {
  /** Les devis déjà nés de ce dépôt, ou qui lisent ce dossier ; null : illisible. */
  dejaServi(): Promise<DevisDuDepot[] | null>;
  /**
   * Après la vérification, avant toute création : les plans venus du chantier versés dans le dépôt, puis le dépôt relu.
   * Un refus arrête tout ; rien n'est encore créé.
   */
  preparer?(): Promise<{ error?: string }>;
  /** Copie les plans déposés dans un dossier neuf de cette entreprise. */
  copier(companyId: string): Promise<{ folder: string } | { error: string }>;
  /** Crée le devis vide, né « lecture en cours » avec son dossier de plans (réservé dans la base) et l'identifiant du dépôt. */
  creer(companyId: string, clientId: string | undefined, folder: string): Promise<{ quoteId: string; companyId: string } | { error: string; dejaPris?: boolean }>;
  /** Le devis est-il encore en préparation pour ce dossier (ni arrêté, ni supprimé, ni lancé) ? */
  encorePrepare(quoteId: string, folder: string): Promise<boolean>;
  /** Arrête un devis né en préparation (comme « Arrêter la lecture ») : prêt, dossier libéré ; seulement s'il l'est encore. */
  arreter(quoteId: string, folder: string): Promise<void>;
  /** La préparation a échoué : le devis (né « lecture en cours ») passe en échec avec la raison (echouerLaPreparation). */
  echouer(quoteId: string, folder: string, raison: string): Promise<void>;
  /** La version du devis créé et sa fiche du carnet. */
  relire(quoteId: string): Promise<{ version: number; clientId: string | null }>;
  /** Lance la lecture d'un devis né en préparation (lancerLaLectureDuDevisNe : une seule fois, jamais après un arrêt). */
  joindre(quoteId: string, folder: string): Promise<{ error?: string; arretee?: boolean }>;
  /** Retire des plans qui ne seront lus par aucun devis (jamais un dossier qu'un devis tient : retirerPlansRates le vérifie). */
  retirer(companyId: string, folder: string): Promise<void>;
  rafraichir?(companyId: string, quoteId: string): void;
  /** La phrase d'un dépôt qui a déjà servi (où est le devis). */
  phrase(devis: DevisDuDepot[]): string;
};

export const DEPOT_ILLISIBLE = "Impossible de vérifier si ces plans ont déjà servi : rien n'est créé, réessayez dans un instant.";

export async function creerLesDevisSurPlans(
  ids: readonly string[],
  folder: string,
  clientIdDepart: string | undefined,
  acces: AccesSurPlans,
): Promise<{ error: string; devis?: DevisDuDepot[]; enEchec?: string } | { quoteIds: string[]; erreurs: string[] }> {
  if (ids.length === 0) return { error: "Choisissez l'entreprise qui fait le devis." };
  // 0. Déjà servi : où est le devis ; rien n'est touché (ni copie, ni création, ni retrait des plans).
  const servi = await acces.dejaServi();
  if (servi === null) return { error: DEPOT_ILLISIBLE };
  if (servi.length > 0) return { error: acces.phrase(servi), devis: servi };

  // 1. Le premier devis réserve le dossier déposé, avant la préparation.
  const [premiere, ...suivantes] = ids;
  const premier = await acces.creer(premiere, clientIdDepart, folder);
  if ("error" in premier) {
    if (premier.dejaPris) {
      // Un autre appui l'a pris entre la vérification et l'écriture : on dit lequel, on ne retire rien.
      const pris = await acces.dejaServi();
      return pris?.length ? { error: acces.phrase(pris), devis: pris } : { error: premier.error };
    }
    // Aucun devis : les plans déposés ne seront lus par personne.
    await acces.retirer(premiere, folder);
    return { error: premier.error };
  }

  // 1b. La préparation, le dossier déjà tenu par le premier devis.
  const prepare = await acces.preparer?.();
  if (prepare?.error) {
    // Le devis passe en échec (« La préparation des plans a échoué », ses deux issues sur sa page) ; jamais supprimé sous
    // les yeux du patron. Puis les plans, que plus aucun devis ne tient.
    await acces.echouer(premier.quoteId, folder, prepare.error);
    await acces.retirer(premiere, folder);
    return { error: prepare.error, enEchec: premier.quoteId };
  }
  const lu = await acces.relire(premier.quoteId);
  // Une seule fiche du carnet pour tous les devis créés ici : la première, reprise ensuite.
  const clientId = clientIdDepart ?? lu.clientId ?? undefined;

  // « Arrêter la lecture » sur le premier devis (ou sa suppression) pendant la préparation arrête TOUT : ses plans ont pu être
  // reversés après l'arrêt (le plan du SITN qui arrivait), ils ne doivent servir à aucune copie ni aucune lecture.
  const toutArreter = async (autres: { quoteId: string; companyId: string; folder: string }[], copiesFaites: { companyId: string; folder: string }[]) => {
    for (const a of autres) {
      await acces.arreter(a.quoteId, a.folder);
      await acces.retirer(a.companyId, a.folder);
    }
    for (const c of copiesFaites) await acces.retirer(c.companyId, c.folder);
    await acces.retirer(premiere, folder);
    return { quoteIds: [premier.quoteId, ...autres.map((a) => a.quoteId)], erreurs: [PREPARATION_ARRETEE] };
  };
  if (!(await acces.encorePrepare(premier.quoteId, folder))) return toutArreter([], []);

  // 2. Les copies, toutes, avant la moindre lecture.
  const erreurs: string[] = [];
  const copies: { companyId: string; folder: string }[] = [];
  for (const companyId of suivantes) {
    const copie = await acces.copier(companyId);
    if ("error" in copie) erreurs.push(copie.error);
    else copies.push({ companyId, folder: copie.folder });
  }
  // Relu avant de faire naître les autres devis : arrêté pendant les copies, rien de plus ne naît.
  if (!(await acces.encorePrepare(premier.quoteId, folder))) return toutArreter([], copies);

  // 3. Les autres devis, chacun né avec sa copie.
  const autres: { quoteId: string; companyId: string; folder: string }[] = [];
  for (const c of copies) {
    const cree = await acces.creer(c.companyId, clientId, c.folder);
    if ("error" in cree) {
      erreurs.push(cree.error);
      await acces.retirer(c.companyId, c.folder);
      continue;
    }
    autres.push({ quoteId: cree.quoteId, companyId: cree.companyId, folder: c.folder });
  }

  // 4. Les lectures : le premier d'abord. Son lancement est la dernière vérification (une seule écriture conditionnelle,
  // lancerLaLectureDuDevisNe) : arrêté entre-temps, aucun autre ne part, et les autres devis sont arrêtés eux aussi.
  const lancePremier = await acces.joindre(premier.quoteId, folder);
  acces.rafraichir?.(premier.companyId, premier.quoteId);
  if (lancePremier.arretee) return toutArreter(autres, []);
  if (lancePremier.error) {
    erreurs.push(lancePremier.error);
    await acces.retirer(premiere, folder);
  }
  const lectures = [{ quoteId: premier.quoteId, companyId: premier.companyId, folder }, ...autres];
  for (const l of autres) {
    const lance = await acces.joindre(l.quoteId, l.folder);
    if (lance.error) {
      erreurs.push(lance.error);
      // Arrêtée pendant la préparation, ou en échec : plus aucun devis ne tient ce dossier, ses plans partent.
      await acces.retirer(l.companyId, l.folder);
    }
    acces.rafraichir?.(l.companyId, l.quoteId);
  }
  return { quoteIds: lectures.map((l) => l.quoteId), erreurs };
}
