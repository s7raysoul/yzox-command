// Une colonne ou un paramètre que la base n'a pas encore (migration pas appliquée) : l'écriture est refusée entière (rien
// n'est écrit), et la même écriture repart sans eux, pour qu'un geste ne casse jamais en attendant la migration.

/** PostgREST 204 (colonne inconnue) ou Postgres 42703. */
export const colonneAbsente = (e: { code?: string | null } | null | undefined) => e?.code === "PGRST204" || e?.code === "42703";

/** Écrit avec `plus` ; si la base ne connaît pas une de ces colonnes, réécrit sans elles. */
export async function avecRepli<R extends { error: { code?: string | null } | null }>(plus: Record<string, unknown>, ecrire: (plus: Record<string, unknown>) => PromiseLike<R>): Promise<R> {
  const r = await ecrire(plus);
  if (Object.keys(plus).length > 0 && colonneAbsente(r.error)) return ecrire({});
  return r;
}
