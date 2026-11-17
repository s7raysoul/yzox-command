// « Nouveau devis » à partir de plans, pour une ou plusieurs entreprises (creerUnDevisSurPlans), sans Next ni Supabase :
// l'action lui donne ses accès, les tests de faux. Une lecture par l'IA ne doit jamais partir deux fois pour un même dépôt
// (double appui, réponse perdue puis nouvel essai, dossier d'un autre devis encore en lecture). Dans cet ordre :
//   0. le dépôt déjà servi (un devis en est né, ou un devis lit ce dossier) : refusé, avec où est le devis, avant tout ;
//   1. le premier devis naît AVEC le dossier déposé (la réservation, sous l'index unique quotes_plans_folder_key) : un second
//      appui échoue là, avant d'avoir rien versé, copié ni créé ; et dès cet instant, « le devis de ce dossier »
//      (lireLeDevisDuDossier) répond qu'un devis existe : l'écran ne peut plus conclure « rien n'est créé » pendant que le
//      serveur prépare encore (le plan du SITN peut prendre trente secondes) ;
//   1b. la préparation (plans venus du chantier versés dans le dépôt, dépôt relu) ; si elle échoue, le premier devis (vide,
//      jamais envoyé) est supprimé, avec la fiche du carnet créée pour lui, et les plans déposés sont retirés ;
//   2. TOUTES les copies des plans pour les entreprises suivantes (une lecture efface son dossier en finissant : lancée avant
//      les copies, la première pourrait effacer les plans avant qu'on les copie) ;
//   3. les autres devis, chacun né avec sa copie ;
//   4. puis seulement les lectures.
// Chaque devis porte l'identifiant du dépôt (depot-plans.ts) : il se retrouve même quand la lecture a libéré le dossier.

import type { DevisDuDepot } from "./depot-plans";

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
  /** Crée le devis vide, né avec son dossier de plans (réservé dans la base) et l'identifiant du dépôt. `ficheCreee` : la fiche du carnet créée pour lui. */
  creer(companyId: string, clientId: string | undefined, folder: string): Promise<{ quoteId: string; companyId: string; ficheCreee?: string } | { error: string; dejaPris?: boolean }>;
  /** Supprime le premier devis quand la préparation échoue (vide, jamais envoyé), et la fiche du carnet créée pour lui. */
  annuler(quoteId: string, ficheCreee?: string): Promise<void>;
  /** La version du devis créé et sa fiche du carnet. */
  relire(quoteId: string): Promise<{ version: number; clientId: string | null }>;
  /** Lance la lecture des plans de ce dossier pour ce devis. */
  joindre(quoteId: string, version: number, folder: string): Promise<{ error?: string }>;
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
): Promise<{ error: string; devis?: DevisDuDepot[] } | { quoteIds: string[]; erreurs: string[] }> {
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
    // Le devis disparaît (avant le retrait : retirer ne touche jamais un dossier qu'un devis tient), puis les plans.
    await acces.annuler(premier.quoteId, premier.ficheCreee);
    await acces.retirer(premiere, folder);
    return { error: prepare.error };
  }
  const lu = await acces.relire(premier.quoteId);
  // Une seule fiche du carnet pour tous les devis créés ici : la première, reprise ensuite.
  const clientId = clientIdDepart ?? lu.clientId ?? undefined;

  // 2. Les copies, toutes, avant la moindre lecture.
  const erreurs: string[] = [];
  const copies: { companyId: string; folder: string }[] = [];
  for (const companyId of suivantes) {
    const copie = await acces.copier(companyId);
    if ("error" in copie) erreurs.push(copie.error);
    else copies.push({ companyId, folder: copie.folder });
  }

  // 3. Les autres devis, chacun né avec sa copie.
  const lectures = [{ quoteId: premier.quoteId, companyId: premier.companyId, version: lu.version, folder }];
  for (const c of copies) {
    const cree = await acces.creer(c.companyId, clientId, c.folder);
    if ("error" in cree) {
      erreurs.push(cree.error);
      await acces.retirer(c.companyId, c.folder);
      continue;
    }
    lectures.push({ quoteId: cree.quoteId, companyId: cree.companyId, version: (await acces.relire(cree.quoteId)).version, folder: c.folder });
  }

  // 4. Les lectures.
  for (const l of lectures) {
    const lance = await acces.joindre(l.quoteId, l.version, l.folder);
    if (lance.error) erreurs.push(lance.error);
    acces.rafraichir?.(l.companyId, l.quoteId);
  }
  return { quoteIds: lectures.map((l) => l.quoteId), erreurs };
}
