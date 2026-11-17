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

// Ce qui précède un nombre suivi d'un point quand ce n'est pas une fin de phrase : une date (« le 12. »), un numéro d'article,
// d'alinéa, de chiffre ou de page (« art. 12. », « n° 4. », « p. 3. »).
const AVANT_UN_NUMERO = new Set(["le", "du", "au", "des", "dès", "des", "jusqu'au", "art", "al", "n", "no", "n°", "nr", "p", "pp", "page", "pages", "ch", "chiffre", "let", "lettre", "cf", "vol", "fig", "chap", "chapitre", "point", "section", "ss", "§"]);

const MOIS = /^\s+(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre|januar|februar|m[äa]rz|april|juni|juli|august|oktober|dezember)\b/i;

/**
 * La coupure après ce point est-elle une vraie fin de phrase ? Pas après une abréviation ni une initiale ; après un nombre,
 * seulement quand ce n'est ni une date ni un numéro (« ch. des Vignes 3. Nous », « … en 2026. Nous » se coupent ; « le 12. »,
 * « art. 12. », « n° 4. » non).
 */
function finDePhrase(texte: string, point: number, objet = false): boolean {
  if (texte[point] !== ".") return true;
  const avant = texte.slice(0, point);
  const mot = /([\p{L}\p{N}°]+)$/u.exec(avant)?.[1] ?? "";
  if (mot === "") return true;
  if (/^\p{N}+$/u.test(mot)) {
    // Dans l'objet (une ligne courte) : un nombre suivi d'un point et d'une majuscule finit la phrase (« n° 4. Nous »,
    // « du 12.11.2026. Nous », « art. 12. Nous »), sauf devant un mois (« du 12. Novembre »).
    if (objet) return !MOIS.test(texte.slice(point + 1));
    const precedent = /([\p{L}\p{N}°§']+)\.?\s*$/u.exec(avant.slice(0, avant.length - mot.length))?.[1] ?? "";
    return precedent !== "" && !AVANT_UN_NUMERO.has(precedent.toLowerCase()) && !/^\p{N}+$/u.test(precedent);
  }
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
 * la première formule générique (« Madame, Monsieur, »), même sans point avant ; sinon à la première fin de phrase ; null :
 * l'objet est toute la ligne.
 */
function coupureDeLObjet(subject: string): number | null {
  const apresObjet = (/^objet\s*:\s*/i.exec(subject)?.[0].length ?? 0);
  for (const m of subject.matchAll(new RegExp(FORMULE_RE.source, "gu"))) if (m.index > apresObjet) return m.index;
  for (const m of subject.matchAll(FORMULE_SANS_POINT_RE)) if (m.index > apresObjet) return m.index;
  // Sans formule d'appel : l'objet s'arrête à la première vraie fin de phrase (il ne reste pas tout en gras).
  for (const m of subject.matchAll(FIN_DE_PHRASE_RE)) {
    const point = m.index + m[0].search(/[.!?]/);
    const suite = m.index + m[0].length;
    if (point > apresObjet && suite < subject.length && finDePhrase(subject, point, true)) return suite;
  }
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
const net = (mot: string) =>
  mot
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[.']+$/g, "");
// Plusieurs destinataires, un tiers, une société, une collectivité, un titre : la formule générique reste.
const MOTS_DOUTEUX = new Set([
  // plusieurs personnes, un tiers, l'état civil
  "et", "ou", "und", "messieurs", "mm", "mesdames", "mmes", "nee", "veuve", "vve", "chez", "c/o", "p.a", "pa", "hoirie", "heritiers", "succession", "famille",
  // titres
  "dr", "prof", "me", "maitre", "ing", "abbe", "pere", "le", "la",
  // sociétés et collectivités
  "sa", "s.a", "sarl", "s.a.r.l", "ag", "gmbh", "snc", "sas", "cie", "fils", "freres", "immobilier", "immobiliere", "immobiliers", "gerance", "regie",
  "bureau", "architecte", "architectes", "architecture", "ingenieur", "ingenieurs", "atelier", "construction", "constructions", "entreprise", "fondation",
  "association", "commune", "ville", "municipalite", "canton", "etat", "ppe", "copropriete", "syndic", "administration", "services", "groupe", "holding",
  "consortium", "cff", "sig", "bricolage",
]);
const PARTICULES = new Set(["de", "du", "des", "d", "della", "von", "van", "der"]);

const motsDuNom = (n: string) => n.split(/\s+/).filter(Boolean);
const enMajuscules = (mot: string) => {
  // Des initiales (« J.-M. ») ne sont pas un nom en majuscules.
  if (!/\p{L}{2,}/u.test(mot)) return false;
  const lettres = mot.replace(/[^\p{L}]/gu, "");
  return lettres.length >= 2 && lettres === lettres.toLocaleUpperCase("fr-CH") && lettres !== lettres.toLocaleLowerCase("fr-CH");
};
const douteux = (mot: string, communes: ReadonlySet<string>) =>
  mot
    .split(/[-/]/)
    .some((p) => MOTS_DOUTEUX.has(net(p)) || communes.has(net(p))) || communes.has(net(mot));

/**
 * La formule d'appel pour ce destinataire : « Monsieur Dupont, » ou « Madame Dupont, » seulement quand c'est sûr ; null sinon
 * (« Madame, Monsieur, » reste). La civilité : celle enregistrée (« monsieur » ou « madame »), qui prime, sinon celle en tête
 * du nom ; jamais deux civilités. Le nom : deux mots au plus hors particule ; un prénom (ou une initiale) et le seul mot
 * tout en majuscules (« M. Jean DUPONT » → « Monsieur DUPONT, ») ; un seul mot (« Dupont ») seulement avec la civilité saisie
 * pour ce nom, et jamais tout en majuscules (« BRICOLAGE ») ni une société ou une commune. Jamais avec une virgule, une parenthèse, « née », « veuve »,
 * « c/o », « p.a. », un titre, une société, un couple ou la commune du chantier (communes).
 */
export function formuleDAppel(
  nom: string | null | undefined,
  civilite?: string | null,
  communes: readonly string[] = [],
  /**
   * La civilité choisie par le patron vaut toujours (tour 13, 3) : « Madame Dupont, » pour « Claire Dupont » (prénom puis nom,
   * la façon normale d'écrire), sinon « Madame, » seul quand le nom ne se prête pas à « Madame <nom> » (une société, un
   * couple…). false : la règle d'avant (une lettre déjà partie se réimprime telle qu'elle est partie).
   */
  { choixDuPatron = true }: { choixDuPatron?: boolean } = {},
): string | null {
  const stricte = formuleStricte(nom, civilite, communes);
  if (stricte || !choixDuPatron) return stricte;
  const enregistree = civilite?.trim() ? civiliteDuMot(civilite.trim()) : null;
  if (!enregistree) return null;
  const n = (nom ?? "").replace(/\s+/g, " ").trim();
  // Une civilité contraire en tête du nom (« M. Dupont » et « Madame » choisi) : dans le doute, « Madame, Monsieur, » reste.
  const enTete = civiliteDuMot(motsDuNom(n)[0] ?? "");
  if (enTete && enTete !== enregistree) return null;
  // « Claire Dupont », « Jean-Marc de Montmollin » : le dernier mot (avec sa particule) est le nom.
  const mots = motsDuNom(n).filter((m, i) => !(i === 0 && civiliteDuMot(m)));
  const lesCommunes = new Set(communes.map(net).filter(Boolean));
  const pleins = mots.filter((m) => !PARTICULES.has(net(m)));
  const prenomPuisNom =
    !/[,()&+;]/.test(n) &&
    pleins.length === 2 &&
    !mots.some((m) => civiliteDuMot(m) || douteux(m, lesCommunes)) &&
    pleins.every((m) => /^\p{Lu}\p{Ll}+(-\p{Lu}\p{Ll}+)*$/u.test(m));
  if (prenomPuisNom) {
    const fin = mots.length - 1;
    let debut = fin;
    while (debut > 0 && PARTICULES.has(net(mots[debut - 1]))) debut--;
    return `${enregistree} ${mots.slice(debut).join(" ")},`;
  }
  return `${enregistree},`;
}

/** La règle d'avant le tour 13 : seulement quand le nom est sûr ; null sinon. */
function formuleStricte(nom: string | null | undefined, civilite?: string | null, communes: readonly string[] = []): string | null {
  const n = (nom ?? "").replace(/\s+/g, " ").trim();
  if (!n || /[,()&+;]/.test(n)) return null;
  const lesCommunes = new Set(communes.map(net).filter(Boolean));
  let mots = motsDuNom(n);
  const enregistree = civilite?.trim() ? civiliteDuMot(civilite.trim()) : null;
  if (civilite?.trim() && !enregistree) return null;
  const duNom = civiliteDuMot(mots[0]);
  if (duNom) mots = mots.slice(1);
  if (enregistree && duNom && enregistree !== duNom) return null;
  const civ = enregistree ?? duNom;
  if (!civ || mots.length === 0) return null;
  if (mots.some((m) => civiliteDuMot(m) || douteux(m, lesCommunes))) return null;
  const pleins = mots.filter((m) => !PARTICULES.has(net(m)));
  if (pleins.length === 0 || pleins.length > 2) return null;
  if (pleins.length === 1) {
    // Un seul mot : « M. Dupont » ne se distingue pas de « M. Kevin » ; seulement quand la civilité a été saisie pour ce nom.
    const [mot] = pleins;
    if (!enregistree || !/\p{L}{2,}/u.test(mot) || enMajuscules(mot)) return null;
    return `${civ} ${mots.join(" ")},`;
  }
  // Deux mots : un prénom (ou une initiale) et le nom tout en majuscules (« M. Jean DUPONT »).
  const capitales = pleins.filter(enMajuscules);
  if (capitales.length !== 1) return null;
  const autre = pleins.find((m) => m !== capitales[0])!;
  if (!/^\p{Lu}\p{Ll}+(-\p{Lu}\p{Ll}+)*$/u.test(autre) && !/^(\p{Lu}\.-?)+$/u.test(autre)) return null;
  // La particule qui précède le nom le suit (« M. Jean DE MONTMOLLIN » → « Monsieur DE MONTMOLLIN, »).
  const fin = mots.indexOf(capitales[0]);
  let debut = fin;
  while (debut > 0 && PARTICULES.has(net(mots[debut - 1]))) debut--;
  return `${civ} ${mots.slice(debut, fin + 1).join(" ")},`;
}

const FORMULE_GENERIQUE = /^Madame,\s*Monsieur,$/;

/**
 * La règle de la formule d'appel pour une mise en page : choixDuPatron (la civilité choisie vaut, par défaut) ou false (la
 * règle d'avant) ; formule : celle gardée au départ d'une lettre partie (offer_drafts.depart_appel), qui vaut telle quelle.
 */
export type RegleFormule = { choixDuPatron?: boolean; formule?: string | null };

/**
 * La règle d'une lettre (relecture finale du lot 4, point 1) : pas encore partie, la civilité choisie aujourd'hui ; partie
 * depuis ce code, la formule gardée à son départ (depart_appel) ; partie avant ce code (rien de gardé), la règle d'avant.
 */
export function regleDeLaLettre(l: { partie: boolean; departAppel?: string | null }): RegleFormule {
  if (!l.partie) return {};
  if (l.departAppel) return { formule: l.departAppel };
  return { choixDuPatron: false };
}
const POLITESSE = /(veuillez|recevez|agr[ée]er|salutations|considération|sentiments)/i;

/**
 * Remplace le paragraphe « Madame, Monsieur, » par la formule du destinataire, et « Madame, Monsieur » dans la formule de
 * politesse qui suit (« Veuillez agréer, Madame, Monsieur, … » → « Veuillez agréer, Madame, … »). Seule la formule générique
 * écrite par l'IA est remplacée : une première ligne retouchée par le patron (« Chère Madame, », « Bonjour Claire, ») n'est
 * pas « Madame, Monsieur, » et reste telle quelle, sa politesse aussi. Rien n'est réécrit dans le texte gardé : c'est la mise
 * en page (lettre par la poste, e-mail, aperçu).
 */
export function appliquerFormule(
  paragraphes: string[],
  nom: string | null | undefined,
  civilite?: string | null,
  communes: readonly string[] = [],
  options: RegleFormule = {},
): string[] {
  // La formule gardée au départ (une lettre partie depuis ce code) vaut telle quelle ; sinon la règle (choisie, ou d'avant).
  const formule = options.formule ?? formuleDAppel(nom, civilite, communes, options);
  if (!formule) return paragraphes;
  const i = paragraphes.findIndex((p) => FORMULE_GENERIQUE.test(p.trim()));
  if (i < 0) return paragraphes;
  // La civilité seule (« Madame » ou « Monsieur ») pour la politesse ; sans civilité sûre, la politesse ne change pas.
  const civ = /^(Madame|Monsieur)\b/.exec(formule)?.[1] ?? null;
  return paragraphes.map((p, j) => {
    if (j === i) return formule;
    if (j > i && civ && (options.formule || options.choixDuPatron !== false) && POLITESSE.test(p)) return p.replace(/Madame,\s*Monsieur(?=[,.\s])/, civ);
    return p;
  });
}

/**
 * Le texte d'un e-mail (ou d'une lettre écrite d'un seul bloc de paragraphes séparés par des lignes vides) mis en page selon la
 * civilité du destinataire : appliquerFormule paragraphe par paragraphe, les séparations gardées telles quelles. Le texte
 * gardé ne change pas.
 */
export function avecLaCivilite(texte: string, nom: string | null | undefined, civilite?: string | null, communes: readonly string[] = [], options: RegleFormule = {}): string {
  const morceaux = texte.split(/(\n\s*\n)/);
  const indices = morceaux.map((_, k) => k).filter((k) => k % 2 === 0);
  const paragraphes = indices.map((k) => morceaux[k]);
  const apres = appliquerFormule(paragraphes, nom, civilite, communes, options);
  indices.forEach((k, n) => {
    // Les blancs autour du paragraphe gardés : seule sa partie écrite change.
    const avant = morceaux[k];
    if (apres[n] !== avant) morceaux[k] = avant.replace(avant.trim(), apres[n].trim());
  });
  return morceaux.join("");
}

/** Les paragraphes d'un texte comme la mise en page les voit : séparés par une ligne vide, ou découpés (lettre d'un seul tenant). */
function paragraphesDe(texte: string): string[] {
  return texte.trim().includes("\n") ? texte.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean) : decouperLettre(texte).paragraphs;
}

/**
 * La formule d'appel et la formule de politesse telles qu'elles partent (à garder au départ : depart_appel, depart_politesse ;
 * relances_postales.formule_appel, formule_politesse), avec la civilité choisie aujourd'hui. appel : jamais vide (« Madame,
 * Monsieur, » sans civilité sûre) ; politesse : le paragraphe de politesse imprimé, "" si le texte n'en a pas.
 */
export function formulesAuDepart(texte: string, nom: string | null | undefined, civilite?: string | null, communes: readonly string[] = []): { appel: string; politesse: string } {
  const avant = paragraphesDe(texte);
  const apres = appliquerFormule(avant, nom, civilite, communes);
  const i = avant.findIndex((p) => FORMULE_GENERIQUE.test(p.trim()));
  const politesse = apres.slice(i + 1).find((p) => POLITESSE.test(p)) ?? "";
  return { appel: formuleDAppel(nom, civilite, communes) ?? "Madame, Monsieur,", politesse };
}

/**
 * Un texte entier mis en page selon une règle (le Word, l'aperçu) : un texte écrit avec des retours garde ses blancs
 * (avecLaCivilite) ; une lettre d'un seul tenant est découpée comme le PDF la découpe (objet, puis paragraphes).
 */
export function texteSelonLaRegle(texte: string, nom: string | null | undefined, civilite: string | null | undefined, communes: readonly string[], regle: RegleFormule): string {
  if (texte.trim().includes("\n")) return avecLaCivilite(texte, nom, civilite, communes, regle);
  const { subject, paragraphs } = decouperLettre(texte);
  return [subject, ...appliquerFormule(paragraphs, nom, civilite, communes, regle)].filter((x): x is string => Boolean(x)).join("\n\n");
}
