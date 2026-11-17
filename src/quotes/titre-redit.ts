// Un devis créé avec le client seul a pour titre le nom du client (le titre est obligatoire en base). Les écrans de l'équipe
// ne le montrent pas une seconde fois comme « chantier » : même règle que la liste des chantiers (src/chantiers/rail.ts).

const simple = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").replace(/[\s\-–—,.]+/g, " ").trim().toLowerCase();

/** Le titre redit-il seulement le nom du client (« Marie Exemple », « Marie Exemple - ») ? */
export function titreReditLeClient(titre: string | null | undefined, client: string | null | undefined): boolean {
  return Boolean(titre?.trim() && client?.trim() && simple(titre) === simple(client));
}
