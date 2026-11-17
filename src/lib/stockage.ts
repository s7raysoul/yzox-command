// Supprimer des fichiers du stockage (Supabase Storage) en lisant le résultat (passage au navigateur, point 4) : l'API rend la
// liste des fichiers vraiment supprimés et AUCUNE erreur quand elle n'en supprime aucun (une règle d'accès qui ne permet pas
// la suppression, un mauvais chemin, un dossier au lieu d'un fichier). Une liste plus courte que la demande = des fichiers
// restés : ils sont rendus et notés au journal (le geste et le nombre, jamais un nom), jamais oubliés en silence.

type Seau = {
  remove: (chemins: string[]) => PromiseLike<{ data: { name?: string | null }[] | null; error: { message?: string } | null }>;
};

/** Le résultat d'une suppression : combien sont partis, lesquels restent (le chemin demandé). */
export type Suppression = { supprimes: number; restes: string[] };

/** Par paquets de 1000 (la limite de l'API) ; une panne d'un paquet laisse ses fichiers dans restes. */
export async function supprimerDuStockage(seau: Seau, chemins: readonly string[], geste: string): Promise<Suppression> {
  const demandes = [...new Set(chemins.filter((c) => typeof c === "string" && c.length > 0))];
  const partis = new Set<string>();
  for (let i = 0; i < demandes.length; i += 1000) {
    const paquet = demandes.slice(i, i + 1000);
    try {
      const { data, error } = await seau.remove(paquet);
      if (!error) for (const f of data ?? []) if (f?.name) partis.add(f.name);
    } catch {
      // Panne du réseau : ces fichiers restent (comptés ci-dessous).
    }
  }
  const restes = demandes.filter((c) => !partis.has(c));
  if (restes.length > 0) console.error("Fichiers non supprimés du stockage", { geste, demandes: demandes.length, restes: restes.length });
  return { supprimes: demandes.length - restes.length, restes };
}
