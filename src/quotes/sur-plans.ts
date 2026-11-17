// « Nouveau devis » à partir de plans, pour une ou plusieurs entreprises (creerUnDevisSurPlans), sans Next ni Supabase :
// l'action lui donne ses accès, les tests de faux. L'ordre est celui de l'ancien « Nouveau devis » (startQuotes) :
//   1. TOUTES les copies des plans d'abord (une par entreprise après la première, qui lit le dossier déposé) ;
//   2. puis seulement, pour chaque entreprise : le devis, puis sa lecture.
// Une lecture efface son dossier quand elle finit ou échoue : lancée avant les copies, la première pouvait effacer les
// plans avant que la suivante les copie.

export type AccesSurPlans = {
  /** Copie les plans déposés dans un dossier neuf de cette entreprise. */
  copier(companyId: string): Promise<{ folder: string } | { error: string }>;
  /** Crée le devis vide (le client du carnet repris s'il y en a un). */
  creer(companyId: string, clientId: string | undefined): Promise<{ quoteId: string; companyId: string } | { error: string }>;
  /** La version du devis créé et sa fiche du carnet. */
  relire(quoteId: string): Promise<{ version: number; clientId: string | null }>;
  /** Lance la lecture des plans de ce dossier pour ce devis. */
  joindre(quoteId: string, version: number, folder: string): Promise<{ error?: string }>;
  /** Retire des plans qui ne seront lus par aucun devis. */
  retirer(companyId: string, folder: string): Promise<void>;
  rafraichir?(companyId: string, quoteId: string): void;
};

export async function creerLesDevisSurPlans(
  ids: readonly string[],
  folder: string,
  clientIdDepart: string | undefined,
  acces: AccesSurPlans,
): Promise<{ error: string } | { quoteIds: string[]; erreurs: string[] }> {
  const erreurs: string[] = [];
  // 1. Les copies, toutes, avant la moindre lecture.
  const dossiers: ({ companyId: string; folder: string } | null)[] = [];
  for (const [i, companyId] of ids.entries()) {
    if (i === 0) {
      dossiers.push({ companyId, folder });
      continue;
    }
    const copie = await acces.copier(companyId);
    if ("error" in copie) {
      erreurs.push(copie.error);
      dossiers.push(null);
    } else dossiers.push({ companyId, folder: copie.folder });
  }
  // 2. Les devis, puis leur lecture.
  const quoteIds: string[] = [];
  let clientId = clientIdDepart;
  for (const [i, d] of dossiers.entries()) {
    if (!d) continue;
    const cree = await acces.creer(d.companyId, clientId);
    if ("error" in cree) {
      if (i === 0) {
        // Aucun devis n'est créé : aucun dossier ne sera lu, ni le déposé ni ses copies.
        for (const x of dossiers) if (x) await acces.retirer(x.companyId, x.folder);
        return { error: cree.error };
      }
      erreurs.push(cree.error);
      await acces.retirer(d.companyId, d.folder);
      continue;
    }
    quoteIds.push(cree.quoteId);
    const lu = await acces.relire(cree.quoteId);
    // Une seule fiche du carnet pour tous les devis créés ici : la première, reprise ensuite.
    clientId = clientId ?? lu.clientId ?? undefined;
    const lance = await acces.joindre(cree.quoteId, lu.version, d.folder);
    if (lance.error) erreurs.push(lance.error);
    acces.rafraichir?.(cree.companyId, cree.quoteId);
  }
  return { quoteIds, erreurs };
}
