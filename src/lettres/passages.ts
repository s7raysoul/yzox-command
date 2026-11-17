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
  // Un seul renseignement que la carte connaît (« [à compléter : e-mail] ») : prérempli aussi (étape 9, N5).
  if (parts.length === 1) {
    const s = SAIT.find((x) => x.motif.test(parts[0]));
    const v = s ? connu[s.cle]?.trim() : null;
    return v ? { valeur: v, reste: [] } : null;
  }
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
  return retirerSignatureDouble(corps, signature) !== null;
}

/**
 * Ce que « Retirer la signature en double » retire (étape 9, N1) : depuis la première ligne du bloc de signature (le
 * signataire) jusqu'à la fin du texte de l'e-mail, quand cette fin reprend aussi une des lignes suivantes du bloc ; le reste du
 * texte est rendu tel quel (sans les blancs ni la virgule laissés en fin). null : rien à retirer.
 */
export function retirerSignatureDouble(corps: string, signature: string): { texte: string; retire: string } | null {
  const lignes = signature
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (lignes.length < 2) return null;
  const fin = corps.trimEnd();
  const debutFin = Math.max(0, fin.length - 240);
  const at = fin.lastIndexOf(lignes[0]);
  if (at < debutFin) return null;
  const retire = fin.slice(at);
  if (!lignes.slice(1, 4).some((l) => l.length >= 3 && retire.includes(l))) return null;
  // Ce qui suit le signataire ne doit être que la signature (pas une phrase qui continue).
  if (retire.length > 200) return null;
  const avant = fin.slice(0, at);
  // Sur la même ligne (« distinguées. Jean Exemple, … ») : les séparateurs laissés partent ; sur sa ligne : seulement les blancs.
  const texte = /\n[ \t]*$/.test(avant) ? avant.trimEnd() : avant.replace(/[\s,;–-]+$/, "");
  return { texte, retire: retire.trim() };
}

/** Ce que la carte et la lettre savent déjà, pour juger si une note de l'analyse est encore vraie (N2). */
export type DejaSu = {
  /** Les textes de la lettre tels qu'ils sont (objet, texte de l'e-mail, lettre). */
  textes: string[];
  carte: { telephone?: string | null; email?: string | null; signataire?: string | null; fonction?: string | null; localite?: string | null; adresse?: string | null; raisonSociale?: string | null };
  /** La lettre est partie (ou postée) : une note « avant l'envoi » ne vaut plus (étape 14, N2). */
  partie?: boolean;
  destinataire: { email?: string | null; nom?: string | null; adresse?: string | null; telephone?: string | null };
};

const plein = (v: string | null | undefined) => Boolean(v && v.trim());

/**
 * Les mots qui désignent le destinataire d'une lettre ou d'une offre (l'architecte, le maître d'ouvrage, le requérant,
 * l'adjudicateur, le mandant…), une seule liste pour notesEncoreVraies et vientDeLaCarte : une note qui en parle concerne le
 * destinataire, jamais une coordonnée de l'entreprise (relecteur : « l'adresse e-mail de l'adjudicateur » se cachait dès que
 * l'entreprise avait un e-mail).
 */
const MOTS_DU_DESTINATAIRE = /destinataire|architecte|bureau|ma[iî]tre d'ouvrage|ma[iî]tre de l'ouvrage|requ[ée]rant|adjudicat(eur|rice)|pouvoir adjudicateur|\bmandant/;

/** La note parle-t-elle du destinataire (MOTS_DU_DESTINATAIRE) ? */
export function parleDuDestinataire(note: string): boolean {
  return MOTS_DU_DESTINATAIRE.test(note.toLowerCase());
}

/**
 * Les notes « À vérifier » encore vraies (étape 9, N2) : une note qui cite un « [à compléter : …] » absent du texte est
 * close ; celle qui demande une coordonnée de l'entreprise que la carte porte, ou une coordonnée du destinataire qu'il a, aussi.
 * Dans le doute (rien de reconnu), la note reste.
 */
export function notesEncoreVraies(notes: readonly string[], su: DejaSu): string[] {
  const tout = su.textes.join("\n");
  return notes.filter((note) => {
    const n = note.toLowerCase();
    // Partie : ce qui était à vérifier avant l'envoi ne l'est plus.
    if (su.partie && /avant (l'envoi|de l'envoyer|d'envoyer|de la poster|l'impression)/.test(n)) return false;
    // Un passage cité qui n'est plus dans le texte.
    // (La marque « [Essai] » d'une lettre d'essai n'est pas un passage.)
    const cites = [...note.matchAll(/\[[^\]\n]{1,200}\]/g)].map((m) => m[0]).filter((c) => c.toLowerCase() !== "[essai]");
    if (cites.length > 0 && cites.every((c) => !tout.includes(c))) return false;
    const duDestinataire = parleDuDestinataire(n);
    if (duDestinataire) {
      if (/e-?mail|courriel/.test(n) && plein(su.destinataire.email)) return false;
      if (/t[ée]l[ée]phone|num[ée]ro/.test(n) && plein(su.destinataire.telephone)) return false;
      if (/adresse(?! e-?mail)/.test(n) && plein(su.destinataire.adresse)) return false;
      if (/\bnom\b/.test(n) && plein(su.destinataire.nom)) return false;
      return true;
    }
    if (/t[ée]l[ée]phone|num[ée]ro de t/.test(n) && plein(su.carte.telephone)) return false;
    if (/e-?mail|courriel/.test(n) && plein(su.carte.email)) return false;
    if (/signataire|signature|qui signe/.test(n) && plein(su.carte.signataire)) return false;
    if (/fonction/.test(n) && plein(su.carte.fonction)) return false;
    if (/localit[ée]|lieu de base/.test(n) && plein(su.carte.localite)) return false;
    if (/raison sociale|nom exact de l'entreprise/.test(n) && plein(su.carte.raisonSociale)) return false;
    return true;
  });
}

/**
 * Les coordonnées de l'entreprise reprises dans le texte de l'e-mail (l'IA ne suit pas toujours la consigne) : le bloc de
 * signature les porte déjà ; « À vérifier » le dit, sans bloquer.
 */
export function coordonneesDansLeTexte(corps: string, carte: { telephone?: string | null; email?: string | null }): boolean {
  const chiffres = (v: string) => v.replace(/\D/g, "");
  const tel = carte.telephone?.trim() ? chiffres(carte.telephone) : "";
  if (tel.length >= 6 && chiffres(corps).includes(tel)) return true;
  const mail = carte.email?.trim().toLowerCase();
  return Boolean(mail && corps.toLowerCase().includes(mail));
}
