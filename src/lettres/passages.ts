// Les passages à compléter d'une lettre, dits pour l'écran (lot 4, étape 4, G2 et D3), module pur.

/** La fin d'un texte, au plus max caractères, coupée à un mot entier (« …de la villa » plutôt que « …a villa »). */
export function finAuMot(texte: string, max: number): string {
  const t = texte.replace(/\s+/g, " ").trim();
  if (t.length <= max) {
    // La base coupe déjà le contexte (draft_holes) : commencé par une minuscule, il peut commencer au milieu d'un mot
    // (« ns d'agréer ») ; le premier mot part alors, remplacé par « … ».
    const espace = t.indexOf(" ");
    return /^[a-zà-ÿœæ]/.test(t) && espace > 0 ? `…${t.slice(espace + 1)}` : t;
  }
  const bout = t.slice(-max);
  const espace = bout.indexOf(" ");
  return `…${espace >= 0 && espace < bout.length - 1 ? bout.slice(espace + 1) : bout}`;
}

/** Ce que la carte de l'entreprise sait, pour préremplir un passage. */
export type Connu = { localite?: string | null; telephone?: string | null; email?: string | null; signataire?: string | null; fonction?: string | null };

const SAIT: { motif: RegExp; cle: keyof Connu }[] = [
  { motif: /localit|lieu de base|si[eè]ge/i, cle: "localite" },
  { motif: /t[ée]l[ée]phone|num[ée]ro de t/i, cle: "telephone" },
  { motif: /e-?mail|courriel/i, cle: "email" },
  { motif: /signataire|qui signe/i, cle: "signataire" },
  { motif: /fonction/i, cle: "fonction" },
];

/**
 * Un passage qui demande plusieurs choses (« localité de base, années d'activité ») : ce que la carte sait déjà se préremplit,
 * et le reste se dit (« années d'activité »). null : le passage ne demande qu'une chose, ou la carte n'en sait aucune.
 */
export function preremplirPassage(libelle: string | null, connu: Connu): { valeur: string; reste: string[] } | null {
  const parts = (libelle ?? "")
    .split(/\s*(?:,|;|\bet\b)\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) return null;
  const valeurs: string[] = [];
  const reste: string[] = [];
  for (const p of parts) {
    const s = SAIT.find((x) => x.motif.test(p));
    const v = s ? connu[s.cle]?.trim() : null;
    if (v) valeurs.push(v);
    else reste.push(p);
  }
  if (valeurs.length === 0) return null;
  return { valeur: reste.length > 0 ? `${valeurs.join(", ")}, ` : valeurs.join(", "), reste };
}

/** Les notes « À vérifier » sans répétition (même texte à la casse et aux blancs près), dans l'ordre. */
export function notesUniques(notes: readonly string[]): string[] {
  const vues = new Set<string>();
  const sortie: string[] = [];
  for (const n of notes) {
    const t = n.trim();
    const cle = t.toLowerCase().replace(/\s+/g, " ").replace(/[.\s]+$/, "");
    if (!t || vues.has(cle)) continue;
    vues.add(cle);
    sortie.push(t);
  }
  return sortie;
}

/**
 * La signature apparaît deux fois (étape 7, vérificateur) : une lettre de l'ancien format finit son e-mail par les crochets
 * de la signature, que la carte a remplis (« Jean Exemple, Gérant, 021… »), puis l'e-mail ajoute le bloc de signature. Vrai
 * quand la fin du texte porte la première ligne du bloc (le signataire) et au moins une des suivantes. Rien n'est corrigé ici.
 */
export function signatureEnDouble(corps: string, signature: string): boolean {
  const lignes = signature
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (lignes.length < 2) return false;
  const fin = corps.trim().slice(-240);
  if (!fin.includes(lignes[0])) return false;
  const apres = fin.slice(fin.lastIndexOf(lignes[0]));
  return lignes.slice(1, 4).some((l) => l.length >= 3 && apres.includes(l));
}
