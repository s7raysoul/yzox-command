// Mise en page du texte d'une lettre imprimée (lot 4, accord du patron du 16.11.2026 : « oui, les deux »), module pur. Le texte
// enregistré n'est jamais réécrit : seul le rendu le découpe. (a) Des paragraphes propres, même quand l'IA a écrit la lettre d'un
// seul tenant, sans retours à la ligne (l'« Objet » en gras ne prend plus toute la lettre). (b) La formule d'appel « Madame,
// Monsieur, » devient « Monsieur Dupont, » ou « Madame Dupont, » quand le nom du destinataire dit sa civilité.

const SUBJECT_RE = /^objet\s*:/i;
// Formules d'appel courantes, en début de phrase.
const FORMULE_RE = /(?:^|(?<=[.!?:]\s))(Madame,\s*Monsieur,|Mesdames,\s*Messieurs,|Mesdames et Messieurs,|Madame,|Monsieur,|(?:Madame|Monsieur|Ma[îi]tre)\s+[A-ZÀ-Ý][^,.\n]{0,40},|Bonjour[^,.\n]{0,40},)\s*/u;
// Dans l'objet d'une lettre d'un seul tenant, sans point avant : seules les formules génériques (jamais « Monsieur Dupont, », qui
// peut appartenir à l'objet).
const FORMULE_SANS_POINT_RE = /(?<=\s)(Madame,\s*Monsieur,|Mesdames,\s*Messieurs,|Mesdames et Messieurs,)\s*/gu;
// Formules de fin : elles commencent un paragraphe.
const FIN_RE = /\s+(?=(?:Veuillez agréer|Nous vous prions d'agréer|Je vous prie d'agréer|Dans l'attente|Nous restons à votre disposition|Avec nos (?:meilleures|sincères|cordiales) salutations|Meilleures salutations|Recevez, )\b)/gu;
// Un paragraphe trop long se coupe entre deux phrases.
const PARAGRAPHE_MAX = 500;

// Fin de phrase possible : un point (ou « ! », « ? »), d'éventuels guillemets ou parenthèses fermants, un blanc, puis une
// majuscule (ou un guillemet ouvrant).
const FIN_DE_PHRASE_RE = /[.!?]["»”)\]]*(\s+)(?=[«"“(]?[A-ZÀ-ÖØ-Ý])/gu;
// Ce qui précède un point sans finir une phrase : abréviations courantes, initiales, nombres (« le 12. », « 5 m. »).
const ABREVIATIONS = new Set(["m", "mm", "mme", "mmes", "mlle", "dr", "pr", "me", "ch", "rte", "av", "bd", "ex", "etc", "n", "no", "n°", "art", "al", "cf", "env", "tél", "tel", "réf", "ref", "st", "ste", "vol", "chap", "p", "pp", "fig", "min", "max", "sàrl", "sa"]);

/** La coupure après ce point est-elle une vraie fin de phrase ? (pas après une abréviation, une initiale ni un nombre). */
function finDePhrase(texte: string, point: number): boolean {
  if (texte[point] !== ".") return true;
  const avant = texte.slice(0, point);
  const mot = /([\p{L}\p{N}°]+)$/u.exec(avant)?.[1] ?? "";
  if (mot === "") return true;
  if (/^\p{N}+$/u.test(mot)) return false;
  if (/^\p{L}$/u.test(mot)) return false;
  // « p. ex. » : le « ex » d'une abréviation en deux mots.
  return !ABREVIATIONS.has(mot.toLowerCase());
}

/**
 * Coupe un long paragraphe entre deux phrases, par positions : chaque morceau est une tranche du texte, coupée seulement dans un
 * blanc qui suit une vraie fin de phrase. Aucun caractère n'est perdu ni ajouté (hors blancs entre deux paragraphes).
 */
function couperLongs(paragraphe: string): string[] {
  if (paragraphe.length <= PARAGRAPHE_MAX) return [paragraphe];
  // Les coupures possibles : la position du premier caractère de la phrase suivante.
  const coupures: number[] = [];
  for (const m of paragraphe.matchAll(FIN_DE_PHRASE_RE)) {
    const point = m.index + m[0].search(/[.!?]/);
    if (finDePhrase(paragraphe, point)) coupures.push(m.index + m[0].length);
  }
  const sortie: string[] = [];
  let debut = 0;
  let derniere = -1;
  for (const c of coupures) {
    if (c - debut > PARAGRAPHE_MAX && derniere > debut) {
      sortie.push(paragraphe.slice(debut, derniere));
      debut = derniere;
    }
    derniere = c;
  }
  if (paragraphe.length - debut > PARAGRAPHE_MAX && derniere > debut) {
    sortie.push(paragraphe.slice(debut, derniere));
    debut = derniere;
  }
  sortie.push(paragraphe.slice(debut));
  return sortie.map((p) => p.trim()).filter(Boolean);
}

/**
 * Où l'objet d'une lettre d'un seul tenant s'arrête : à la première formule d'appel après une fin de phrase (ou « : »), qui ne
 * suit pas directement « Objet : » (« Objet : Monsieur Dupont, villa. Madame, Monsieur, … » coupe avant « Madame ») ; sinon à
 * la première formule générique (« Madame, Monsieur, »), même sans point avant ; null : l'objet est toute la ligne.
 */
function coupureDeLObjet(subject: string): number | null {
  const apresObjet = (/^objet\s*:\s*/i.exec(subject)?.[0].length ?? 0);
  for (const m of subject.matchAll(new RegExp(FORMULE_RE.source, "gu"))) if (m.index > apresObjet) return m.index;
  for (const m of subject.matchAll(FORMULE_SANS_POINT_RE)) if (m.index > apresObjet) return m.index;
  return null;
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
  // L'objet a avalé la lettre (écrite d'un seul tenant, sans aucun retour) : il s'arrête à la formule d'appel. Une lettre écrite
  // avec des retours garde son objet tel quel (« Objet : Monsieur Dupont, villa… » reste entier).
  const seulTenant = !texte.trim().includes("\n");
  if (subject && seulTenant) {
    const coupe = coupureDeLObjet(subject);
    if (coupe !== null) {
      reste = [subject.slice(coupe).trim(), reste.trim()].filter(Boolean).join(" ");
      subject = subject.slice(0, coupe).trim();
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

// Les civilités reconnues, en tête du nom (« M. », « Monsieur », « Mme », « Madame ») ou enregistrées à part
// (offer_drafts.recipient_civilite).
const CIVILITE_MOT: Record<string, "Monsieur" | "Madame"> = { m: "Monsieur", monsieur: "Monsieur", mme: "Madame", madame: "Madame" };
const civiliteDuMot = (mot: string) => CIVILITE_MOT[mot.toLowerCase().replace(/\.$/, "")] ?? null;
// Un nom qui n'est pas celui d'une personne seule : une société, un couple, plusieurs destinataires.
const PAS_UNE_PERSONNE_RE = /(^|[\s,(])(sa|s\.a\.|sàrl|sarl|s\.à\s?r\.l\.|ag|gmbh|snc|sas|sàrl\.|et|und|&|\/)(?=$|[\s,).])/iu;
const tout_en_majuscules = (mot: string) => {
  const lettres = mot.replace(/[^\p{L}]/gu, "");
  return lettres.length >= 2 && lettres === lettres.toLocaleUpperCase("fr-CH") && lettres !== lettres.toLocaleLowerCase("fr-CH");
};

/**
 * La formule d'appel pour ce destinataire : « Monsieur Dupont, » ou « Madame Dupont, » seulement quand c'est sûr ; null sinon
 * (« Madame, Monsieur, » reste). La civilité : celle enregistrée (civilite, « monsieur » ou « madame »), qui prime, sinon celle en
 * tête du nom ; jamais deux civilités. Le nom de famille : le seul mot après la civilité (« M. Dupont »), ou le seul mot tout en
 * majuscules (« M. Jean DUPONT » → « Monsieur DUPONT, ») ; plusieurs mots sans repère (« Jean Dupont »), une société (SA,
 * Sàrl…), « et », « & » : null.
 */
export function formuleDAppel(nom: string | null | undefined, civilite?: string | null): string | null {
  const n = (nom ?? "").replace(/\s+/g, " ").trim();
  if (!n || PAS_UNE_PERSONNE_RE.test(n)) return null;
  let mots = n.split(" ");
  const enregistree = civilite?.trim() ? civiliteDuMot(civilite.trim()) : null;
  if (civilite?.trim() && !enregistree) return null;
  const duNom = civiliteDuMot(mots[0]);
  if (duNom) mots = mots.slice(1);
  if (enregistree && duNom && enregistree !== duNom) return null;
  const civ = enregistree ?? duNom;
  if (!civ || mots.length === 0) return null;
  // Deux civilités (« Monsieur Madame Dupont ») : on ne choisit pas.
  if (mots.some((m) => civiliteDuMot(m))) return null;
  if (mots.length === 1) return /\p{L}{2,}/u.test(mots[0]) ? `${civ} ${mots[0]},` : null;
  const capitales = mots.filter(tout_en_majuscules);
  return capitales.length === 1 ? `${civ} ${capitales[0]},` : null;
}

/** Remplace le paragraphe « Madame, Monsieur, » (seule formule générique remplacée) par la formule du destinataire. */
export function appliquerFormule(paragraphes: string[], nom: string | null | undefined, civilite?: string | null): string[] {
  const formule = formuleDAppel(nom, civilite);
  if (!formule) return paragraphes;
  const i = paragraphes.findIndex((p) => /^Madame,\s*Monsieur,$/.test(p.trim()));
  return i < 0 ? paragraphes : paragraphes.map((p, j) => (j === i ? formule : p));
}
