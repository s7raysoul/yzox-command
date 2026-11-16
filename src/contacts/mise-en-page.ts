// Mise en page du texte d'une lettre imprimée (lot 4, accord du patron du 16.11.2026 : « oui, les deux »), module pur. Le texte
// enregistré n'est jamais réécrit : seul le rendu le découpe. (a) Des paragraphes propres, même quand l'IA a écrit la lettre d'un
// seul tenant, sans retours à la ligne (l'« Objet » en gras ne prend plus toute la lettre). (b) La formule d'appel « Madame,
// Monsieur, » devient « Monsieur Dupont, » ou « Madame Dupont, » quand le nom du destinataire dit sa civilité.

const SUBJECT_RE = /^objet\s*:/i;
// Formules d'appel courantes, en début de phrase.
const FORMULE_RE = /(?:^|(?<=[.!?:]\s))(Madame,\s*Monsieur,|Mesdames,\s*Messieurs,|Mesdames et Messieurs,|Madame,|Monsieur,|(?:Madame|Monsieur|Ma[îi]tre)\s+[A-ZÀ-Ý][^,.\n]{0,40},|Bonjour[^,.\n]{0,40},)\s*/u;
// Formules de fin : elles commencent un paragraphe.
const FIN_RE = /\s+(?=(?:Veuillez agréer|Nous vous prions d'agréer|Je vous prie d'agréer|Dans l'attente|Nous restons à votre disposition|Avec nos (?:meilleures|sincères|cordiales) salutations|Meilleures salutations|Recevez, )\b)/gu;
// Un paragraphe trop long se coupe entre deux phrases.
const PARAGRAPHE_MAX = 500;

/** Coupe un long paragraphe entre deux phrases (jamais au milieu d'une phrase) ; un paragraphe court reste entier. */
function couperLongs(paragraphe: string): string[] {
  if (paragraphe.length <= PARAGRAPHE_MAX) return [paragraphe];
  const phrases = paragraphe.match(/[^.!?]+[.!?]+(?:["»)]+)?\s*|[^.!?]+$/g) ?? [paragraphe];
  const sortie: string[] = [];
  let courant = "";
  for (const phrase of phrases) {
    if (courant && (courant + phrase).length > PARAGRAPHE_MAX) {
      sortie.push(courant.trim());
      courant = "";
    }
    courant += phrase;
  }
  if (courant.trim()) sortie.push(courant.trim());
  return sortie;
}

/**
 * L'objet et les paragraphes d'une lettre. Une lettre écrite avec des retours à la ligne garde exactement le découpage d'avant
 * (paragraphes séparés par une ligne vide). Une lettre d'un seul tenant (aucun retour) : l'objet s'arrête à la formule d'appel,
 * qui forme son propre paragraphe ; les formules de fin commencent un paragraphe ; un paragraphe trop long se coupe entre deux
 * phrases. Les mots ne changent jamais.
 */
export function decouperLettre(texte: string): { subject: string | null; paragraphs: string[] } {
  const lignes = texte.replace(/\r\n?/g, "\n").split("\n");
  const iObjet = lignes.findIndex((l) => SUBJECT_RE.test(l.trim()));
  let subject = iObjet >= 0 ? lignes[iObjet].trim() : null;
  let reste = lignes.filter((_, i) => i !== iObjet).join("\n");
  // L'objet a avalé la lettre (écrite d'un seul tenant) : il s'arrête à la formule d'appel.
  let seulTenant = !texte.trim().includes("\n");
  if (subject) {
    const m = FORMULE_RE.exec(subject);
    if (m && m.index > 0) {
      reste = [subject.slice(m.index).trim(), reste.trim()].filter(Boolean).join(" ");
      subject = subject.slice(0, m.index).trim();
      seulTenant = true;
    }
  }
  const avant = reste
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!seulTenant) return { subject, paragraphs: avant };
  const paragraphes = avant.flatMap((p) => {
    const m = FORMULE_RE.exec(p);
    const tete = m && m.index === 0 ? [m[1].trim()] : [];
    const corps = (m && m.index === 0 ? p.slice(m[0].length) : p).trim();
    return [...tete, ...(corps ? corps.split(FIN_RE) : [])].map((x) => x.trim()).filter(Boolean);
  });
  return { subject, paragraphs: paragraphes.flatMap(couperLongs) };
}

const CIVILITES: [RegExp, "Monsieur" | "Madame"][] = [
  [/^(monsieur|m\.)\s+/i, "Monsieur"],
  [/^(madame|mme\.?)\s+/i, "Madame"],
];

/**
 * La formule d'appel pour ce destinataire : « Monsieur Dupont, » ou « Madame Dupont, » quand son nom commence par sa civilité
 * (« M. Jean Dupont », « Madame Anne Dupont ») ; null sinon (un bureau, un couple, un nom sans civilité : « Madame, Monsieur, »
 * reste). Le nom de famille : ce qui suit le prénom (« Jean de Montmollin » → « de Montmollin »).
 */
export function formuleDAppel(nom: string | null | undefined): string | null {
  const n = (nom ?? "").replace(/\s+/g, " ").trim();
  if (!n || /\bet\b|&|\//i.test(n)) return null;
  for (const [re, civilite] of CIVILITES) {
    if (!re.test(n)) continue;
    const mots = n.replace(re, "").split(" ").filter(Boolean);
    if (mots.length === 0) return null;
    const famille = mots.length > 1 ? mots.slice(1).join(" ") : mots[0];
    return `${civilite} ${famille},`;
  }
  return null;
}

/** Remplace le paragraphe « Madame, Monsieur, » (seule formule générique remplacée) par la formule du destinataire. */
export function appliquerFormule(paragraphes: string[], nom: string | null | undefined): string[] {
  const formule = formuleDAppel(nom);
  if (!formule) return paragraphes;
  const i = paragraphes.findIndex((p) => /^Madame,\s*Monsieur,$/.test(p.trim()));
  return i < 0 ? paragraphes : paragraphes.map((p, j) => (j === i ? formule : p));
}
