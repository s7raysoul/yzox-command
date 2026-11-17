// Le montant final HT du suivi (quotes.outcome_amount) d'un devis pas signé en ligne, avec la trace de son origine
// (formes-base.md, u ; migration 20261117260000) :
//   « envoi » : le total de la version envoyée, posé par l'envoi, qui le suit à chaque renvoi ;
//   « saisi » : tapé par le patron (avec le moment de la saisie), jamais écrasé par un envoi, même avant le premier envoi ;
//   « avant » : tout montant d'avant la migration (la base ne devine pas, même égal au total envoyé) : il reste tel quel,
//   l'écran le dit. Un montant sans origine (écrit pendant la bascule par le code d'avant) est traité de même.
// Tant que la base n'a pas ces colonnes, le code s'en passe (erreur 42703 / PGRST204 : il écrit sans elles) et garde
// l'ancienne règle : le montant suit tant qu'il vaut le total du dernier envoi du journal.

export type OrigineMontant = "envoi" | "saisi" | "avant";

const arrondi = (v: number) => Math.round(v * 100) / 100;

/** La colonne n'existe pas encore (migration pas appliquée) : PostgreSQL 42703, PostgREST PGRST204. */
export function colonneAbsente(error: { code?: string } | null | undefined): boolean {
  return error?.code === "42703" || error?.code === "PGRST204";
}

/** Une origine lue en base ; undefined quand la colonne n'existe pas encore. */
export function origineLue(valeur: unknown): OrigineMontant | null {
  return valeur === "envoi" || valeur === "saisi" || valeur === "avant" ? valeur : null;
}

/**
 * Ancienne règle (sans la trace) : le montant a-t-il été saisi à la main ? `dernierEnvoye` : le total du dernier envoi du
 * journal ; undefined : jamais parti (le montant suit) ; null : parti, total de cet envoi inconnu (on garde).
 */
export function montantSaisiALaMain(actuel: number | string | null, dernierEnvoye: number | string | null | undefined): boolean {
  if (actuel === null || actuel === "") return false;
  if (dernierEnvoye === undefined) return false;
  if (dernierEnvoye === null) return true;
  return arrondi(Number(actuel)) !== arrondi(Number(dernierEnvoye));
}

/**
 * Le montant à poser avec un nouvel envoi, et son origine. `origine` : celle lue en base ; undefined quand la colonne
 * n'existe pas encore (ancienne règle, rien d'écrit pour l'origine). Saisi ou d'avant : gardé ; sinon le total qui part.
 */
export function montantApresEnvoi(
  actuel: number | string | null,
  origine: OrigineMontant | null | undefined,
  dernierEnvoye: number | string | null | undefined,
  totalEnvoye: number | null,
): { montant: number | null; origine?: OrigineMontant | null } {
  if (origine === undefined) return { montant: montantSaisiALaMain(actuel, dernierEnvoye) ? Number(actuel) : totalEnvoye };
  const present = actuel !== null && actuel !== "";
  if ((origine === "saisi" || origine === "avant") && present) return { montant: Number(actuel), origine };
  // Un montant sans origine (écrit par le code d'avant pendant la bascule) : on ne devine pas, il reste, comme « avant ».
  if (origine === null && present) return { montant: Number(actuel) };
  return { montant: totalEnvoye, origine: totalEnvoye === null ? null : "envoi" };
}

/** Le montant a-t-il changé (au centime) ? Le même montant réenregistré tel quel n'est pas une nouvelle saisie. */
export function montantChange(avant: number | string | null, apres: number | null): boolean {
  if (avant === null || avant === "") return apres !== null;
  return apres === null || arrondi(Number(avant)) !== arrondi(apres);
}

/** Les colonnes d'une saisie à la main (ou de son effacement), à ajouter à l'écriture du montant. */
export function traceDeSaisie(montant: number | null, maintenant = new Date()): { outcome_amount_origine: OrigineMontant | null; outcome_amount_saisi_le: string | null } {
  return montant === null ? { outcome_amount_origine: null, outcome_amount_saisi_le: null } : { outcome_amount_origine: "saisi", outcome_amount_saisi_le: maintenant.toISOString() };
}

/**
 * La seule règle d'une saisie à la main (Suivi, note de suivi) : la trace « saisi » n'est posée que si le montant change
 * au centime (« 2'098.35 » retapé « 2098.35 » n'est pas une saisie : le montant continue de suivre les envois). Rend les
 * colonnes à ajouter à l'écriture, ou rien.
 */
export function traceSiChange(avant: number | string | null, apres: number | null, maintenant = new Date()): ReturnType<typeof traceDeSaisie> | Record<string, never> {
  return montantChange(avant, apres) ? traceDeSaisie(apres, maintenant) : {};
}

/**
 * Une écriture qui porte la trace : essayée avec elle, puis, si la base n'a pas encore les colonnes, sans elle (le montant
 * est écrit quand même). `ecrire(avecTrace)` fait l'écriture.
 */
export async function avecTrace<R extends { error: { code?: string } | null }>(ecrire: (avecTrace: boolean) => PromiseLike<R>): Promise<R> {
  const r = await ecrire(true);
  return colonneAbsente(r.error) ? ecrire(false) : r;
}

/** Ce que l'écran dit de l'origine du montant final. */
export function motOrigine(origine: OrigineMontant | null, saisiLe: string | null, jour: (iso: string) => string): string | null {
  if (origine === "saisi") return saisiLe ? `saisi le ${jour(saisiLe)}` : "saisi à la main";
  if (origine === "envoi") return "repris du total envoyé";
  if (origine === "avant") return "repris d'avant la mise à jour : vérifiez-le";
  return null;
}
