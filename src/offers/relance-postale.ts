import { decouperLettre } from "@/contacts/mise-en-page";

// La deuxième lettre par la poste (décision du patron, 17.11.2026) : un modèle court et fixe, écrit ici et nulle part ailleurs,
// sans IA. Le patron le relit (et peut le retoucher) avant d'imprimer ; une relance retouchée n'est jamais réécrite (le texte
// n'est écrit qu'une fois, à la préparation). Module pur.
//
// Le texte gardé porte la formule générique « Madame, Monsieur, » : la civilité du destinataire s'applique à la mise en page,
// comme pour la lettre (appliquerFormule, src/contacts/mise-en-page.ts) ; la signature vient de la carte de l'entreprise
// (letterDocument). Un morceau qui manque n'est jamais inventé : « [à compléter : …] », qui retient l'impression.

/** La phrase fixe choisie par le patron, mot pour mot. */
export const SANS_NOUVELLES =
  "Sans nouvelles de votre part, nous nous permettons de revenir vers vous : nous restons à votre disposition pour une visite, un devis ou un conseil.";
/** La politesse quand la première lettre n'en a pas de reconnaissable. */
export const POLITESSE_D_USAGE = "Nous vous prions d'agréer, Madame, Monsieur, nos salutations distinguées.";
export const TROU_DATE = "[à compléter : date de la première lettre]";
/** Le passage ne remplace que le nom de la commune : « à » reste devant (« votre projet à [à compléter : …] »). */
export const TROU_COMMUNE = "[à compléter : commune du projet]";

const POLITESSE = /(veuillez|recevez|agr[ée]er|salutations|considération|sentiments)/i;
const jourEtMois = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", timeZone: "Europe/Zurich" });
const annee = new Intl.DateTimeFormat("fr-CH", { year: "numeric", timeZone: "Europe/Zurich" });

/** « le 5 novembre » (l'année ajoutée si elle n'est pas celle d'aujourd'hui : « le 5 novembre 2025 ») ; null si illisible. */
export function dateEnLettres(iso: string | null | undefined, aujourdhui: Date): string | null {
  // Un jour sans heure (depart_date_lettre, un jour de Zurich) : midi UTC, le même jour à Zurich.
  const d = iso ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  const jour = jourEtMois.format(d).replace(/^1 /, "1er ");
  return annee.format(d) === annee.format(aujourdhui) ? jour : `${jour} ${annee.format(d)}`;
}

/** « à Cully », « au Mont-sur-Lausanne », « aux Bioux », « à La Tour-de-Peilz » ; null sans commune. */
export function aLaCommune(commune: string | null | undefined): string | null {
  const c = (commune ?? "").trim();
  if (!c) return null;
  if (/^Le\s/.test(c)) return `au ${c.slice(3)}`;
  if (/^Les\s/.test(c)) return `aux ${c.slice(4)}`;
  return `à ${c}`;
}

/** L'objet de la première lettre, sans « Objet : » ; null si elle n'en a pas. */
export function objetDeLaLettre(lettre: string): string | null {
  const s = decouperLettre(lettre).subject;
  const o = s?.replace(/^objet\s*:\s*/i, "").trim();
  return o ? o : null;
}

/** La formule de politesse de la première lettre (son dernier paragraphe de politesse), sinon celle d'usage. */
export function politesseDeLaLettre(lettre: string): string {
  const paragraphes = decouperLettre(lettre).paragraphs;
  for (let i = paragraphes.length - 1; i >= 0; i--) if (POLITESSE.test(paragraphes[i])) return paragraphes[i].trim();
  return POLITESSE_D_USAGE;
}

/**
 * La deuxième lettre : l'objet de la première (tel quel), puis la formule d'appel, la phrase qui rappelle la première lettre
 * (sa date de départ, la commune du projet), la phrase du patron et la politesse de la première lettre. Les paragraphes sont
 * séparés par une ligne vide (la mise en page les garde tels quels).
 */
export function deuxiemeLettre(premiere: { texte: string; partieLe: string | null }, commune: string | null, aujourdhui: Date): { objet: string | null; texte: string } {
  const le = dateEnLettres(premiere.partieLe, aujourdhui) ?? TROU_DATE;
  const ou = aLaCommune(commune) ?? `à ${TROU_COMMUNE}`;
  const texte = ["Madame, Monsieur,", `Nous vous avons écrit le ${le} au sujet de votre projet ${ou}. ${SANS_NOUVELLES}`, politesseDeLaLettre(premiere.texte)].join("\n\n");
  return { objet: objetDeLaLettre(premiere.texte), texte };
}

/** Le texte que la lettre imprime : « Objet : … » en tête quand il y en a un, puis le corps. */
export const texteAImprimer = (r: { objet: string | null; texte: string }) => (r.objet?.trim() ? `Objet : ${r.objet.trim()}\n\n${r.texte}` : r.texte);

/**
 * La prochaine relance proposée à « Oui, postée » : la règle de la base (relance_postale_postee sans date) — 7 jours comme une
 * relance partie, plus 3 pour la poste, un samedi ou un dimanche avancé au lundi. `aujourdhui` : « AAAA-MM-JJ » à Zurich.
 */
export function prochaineRelanceProposee(aujourdhui: string): string {
  const d = new Date(`${aujourdhui}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 10);
  const jour = d.getUTCDay();
  if (jour === 6) d.setUTCDate(d.getUTCDate() + 2);
  if (jour === 0) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Le passage de la commune complété par le patron (« à [à compléter : commune du projet] » devenu « à Le Mont-sur-Lausanne ») :
 * « à Le » devient « au », « à Les » devient « aux », dans la phrase du modèle seulement (« votre projet à … »).
 */
export function contracterLaCommune(texte: string): string {
  return texte.replace(/(votre projet )à Les (?=\S)/g, "$1aux ").replace(/(votre projet )à Le (?=\S)/g, "$1au ");
}

const ORDINAUX = ["deuxième", "troisième", "quatrième", "cinquième", "sixième", "septième", "huitième", "neuvième", "dixième"];

/** Le libellé d'une relance par la poste selon son rang (1 : « Deuxième lettre », 2 : « Troisième lettre »…). */
export function libelleDeLaRelance(rang: number): string {
  const o = ORDINAUX[rang - 1] ?? `${rang + 1}e`;
  return `${o.charAt(0).toUpperCase()}${o.slice(1)} lettre`;
}
