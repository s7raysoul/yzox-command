import { addDays } from "@/documents/status";
import { crochetsRestants } from "@/offers/crochets";

// La deuxième lettre par la poste (décision du patron, 17.11.2026 : un modèle court et fixe, sans IA), côté écran : module pur.
// Le texte, la base et ses refus sont ceux du développeur (src/offers/relance-postale*.ts, _lettres/actions.ts) ; ici, ce que
// l'écran en dit : où elle en est, ce qui retient l'impression, le geste suivant. Rien ne part seul : on l'imprime, puis le
// patron dit « Oui, postée ».

/** Ce que l'écran lit d'une relance par la poste (la table relances_postales, 20261117330000). */
export type RelanceVue = {
  id: string;
  rang: number;
  statut: "preparation" | "postee";
  imprimee_le: string | null;
  postee_le: string | null;
  prochaine_relance_le: string | null;
};

/**
 * Où elle en est : à compléter (un passage ou le destinataire retient l'impression), à imprimer, imprimée (pas encore dite
 * postée), postée.
 */
export type EtatDeuxieme = "a_completer" | "a_imprimer" | "imprimee" | "postee";

export function etatDeuxiemeLettre(r: Pick<RelanceVue, "statut" | "imprimee_le">, pret: boolean): EtatDeuxieme {
  if (r.statut === "postee") return "postee";
  if (!pret) return "a_completer";
  return r.imprimee_le ? "imprimee" : "a_imprimer";
}

const ORDINAUX = ["deuxième", "troisième", "quatrième", "cinquième"];

/** Le nom de la lettre selon son rang (la première relance est la deuxième lettre) : « deuxième », « troisième »… */
export function ordinalDeLaLettre(rang: number): string {
  return ORDINAUX[rang - 1] ?? `${rang + 1}e`;
}

/** « Deuxième lettre », « Troisième lettre ». */
export function nomDeLaLettre(rang: number): string {
  const o = ordinalDeLaLettre(rang);
  return `${o.charAt(0).toUpperCase()}${o.slice(1)} lettre`;
}

/** Ce qui manque au destinataire pour que la lettre s'imprime (la règle de la base : un nom, une adresse avec un NPA). */
export function manqueDuDestinataire(r: { recipient_name: string | null; recipient_address: string | null }): string | null {
  const nom = Boolean(r.recipient_name?.trim());
  const npa = /\b[1-9]\d{3}\b/.test(r.recipient_address ?? "");
  if (nom && npa) return null;
  if (!nom && !npa) return "le nom et l'adresse du destinataire";
  return nom ? "l'adresse du destinataire, avec son numéro postal" : "le nom du destinataire";
}

/**
 * Pourquoi elle ne part pas encore avec les autres (« Lettres à imprimer ») : un passage resté dans l'objet ou le texte (la
 * règle des crochets, celle du PDF), ou le destinataire incomplet ; null : elle s'imprime.
 */
export function refusDeLaDeuxieme(r: { objet: string | null; texte: string; recipient_name: string | null; recipient_address: string | null }): string | null {
  const passages = crochetsRestants(r.objet, r.texte).length;
  if (passages > 0) return `${passages > 1 ? `${passages} passages restent` : "un passage reste"} à compléter : ouvrez-la pour le faire.`;
  const dest = manqueDuDestinataire(r);
  return dest ? `il manque ${dest} : ouvrez-la pour le compléter.` : null;
}

/** La phrase sous le titre de l'écran, selon où elle en est. `jour` : une date déjà dite (« 17 novembre 2026 »). */
export function phraseDeLEtat(
  etat: EtatDeuxieme,
  o: { passages: number; manque: string | null; imprimeeLe: string | null; posteeLe: string | null; prochaine: string | null },
): string {
  switch (etat) {
    case "a_completer": {
      const morceaux = [o.passages > 0 ? (o.passages > 1 ? `${o.passages} passages` : "1 passage") : null, o.manque].filter(Boolean);
      // Pas prête sans rien de nommé : la lecture des passages a manqué (jamais dite prête).
      if (morceaux.length === 0) return "Pas encore prête à imprimer : rechargez la page.";
      return `Avant de l'imprimer, complétez ${morceaux.join(" et ")}.`;
    }
    case "a_imprimer":
      return "Relisez-la, puis imprimez-la : elle part avec le courrier, dans une enveloppe à fenêtre.";
    case "imprimee":
      return `Imprimée${o.imprimeeLe ? ` le ${o.imprimeeLe}` : ""}. Une fois à la poste, dites-le ici.`;
    case "postee":
      return `Postée${o.posteeLe ? ` le ${o.posteeLe}` : ""}.${o.prochaine ? ` Prochaine relance le ${o.prochaine}.` : ""}`;
  }
}

/**
 * Le message après « Oui, postée ». `nom` : « Deuxième lettre » (nomDeLaLettre) ; `prochaine` : la date dite (« vendredi 27
 * novembre ») ; null si la base n'en a pas posé.
 */
export function messagePostee(nom: string, prochaine: string | null): string {
  return `${nom} notée postée.${prochaine ? ` Prochaine relance le ${prochaine}.` : ""}`;
}

/**
 * Les dates proposées pour la prochaine relance, à « Oui, postée » : celle de la base (prochaineProposee), puis une et deux
 * semaines plus tard ; toutes entre demain et dans 180 jours (la règle de la base).
 */
export function datesDeRelance(proposee: string, aujourdhui: string): { min: string; max: string; choix: string[] } {
  const min = addDays(aujourdhui, 1);
  const max = addDays(aujourdhui, 180);
  const choix = [proposee, addDays(proposee, 7), addDays(proposee, 14)].filter((j, i, t) => j >= min && j <= max && t.indexOf(j) === i);
  return { min, max, choix };
}

/**
 * Sur l'écran de la lettre partie par la poste : la relance en préparation (on l'ouvre plutôt que d'en préparer une autre),
 * la dernière postée (dite), et le nom de la prochaine (« Lui écrire une deuxième lettre », puis « une troisième »).
 */
export function suiteDesRelances(relances: readonly RelanceVue[]): { enPreparation: RelanceVue | null; dernierePostee: RelanceVue | null; prochaine: string } {
  const triees = [...relances].sort((a, b) => a.rang - b.rang);
  const enPreparation = triees.find((r) => r.statut === "preparation") ?? null;
  const postees = triees.filter((r) => r.statut === "postee");
  const dernierePostee = postees[postees.length - 1] ?? null;
  const rangSuivant = (triees[triees.length - 1]?.rang ?? 0) + 1;
  return { enPreparation, dernierePostee, prochaine: `Lui écrire une ${ordinalDeLaLettre(rangSuivant)} lettre` };
}

/** L'adresse de l'écran de la deuxième lettre. */
export const lienDeuxiemeLettre = (projectId: string, companyId: string, relanceId: string) => `/chantiers/${projectId}/lettre/${companyId}/relance/${relanceId}`;

/**
 * « Lettres à imprimer » : la phrase du panneau « postées ? » selon ce qui part (des premières lettres, des deuxièmes, ou les
 * deux). Une première lettre fait passer son chantier à « Contacté » ; une deuxième pose sa prochaine relance.
 */
export function introPostees(n: { premieres: number; deuxiemes: number }): string {
  const premieres =
    n.premieres > 0 ? `Chaque chantier passe à « Contacté » ; le suivi ${n.premieres > 1 ? `des ${n.premieres} lettres` : "de la lettre"} démarre aujourd'hui.` : null;
  const deuxiemes =
    n.deuxiemes > 0 ? (n.deuxiemes > 1 ? `Les ${n.deuxiemes} deuxièmes lettres posent chacune leur prochaine relance.` : "La deuxième lettre pose sa prochaine relance.") : null;
  return [premieres, deuxiemes].filter(Boolean).join(" ");
}

/** Le message après « Oui, postées » dans « Lettres à imprimer ». */
export function messagePostees(n: { premieres: number; deuxiemes: number }): string {
  const total = n.premieres + n.deuxiemes;
  if (n.premieres === 0) return n.deuxiemes > 1 ? `${n.deuxiemes} deuxièmes lettres notées postées : leur prochaine relance est posée.` : "Deuxième lettre notée postée : sa prochaine relance est posée.";
  if (n.deuxiemes === 0) return total > 1 ? `${total} lettres postées : chaque chantier passe à « Contacté ».` : "Lettre postée : le chantier passe à « Contacté ».";
  return `${total} lettres postées : les premières font passer leur chantier à « Contacté », les deuxièmes posent leur prochaine relance.`;
}

/**
 * « C'est posté » ne se propose qu'une fois la lettre imprimée dans son texte actuel (relecture finale du lot 4 ; la base le
 * refuse aussi, 20261117340000 : « Imprimez-la d'abord : le texte a changé depuis l'impression. »). `imprimeeIci` : imprimée
 * dans cette visite, depuis le dernier texte enregistré (la base n'a pas encore été relue).
 */
export function peutDirePostee(etat: EtatDeuxieme, imprimeeIci: boolean): boolean {
  return etat === "imprimee" || (etat === "a_imprimer" && imprimeeIci);
}

/** La phrase du panneau « postée ? » : la date que la lettre garde, seulement quand elle a été imprimée. */
export function introPostee(imprimeeLe: string | null, imprimeeIci: boolean): string {
  if (imprimeeLe) return `Elle reste datée du ${imprimeeLe}, le jour de son impression, et ne se modifie plus ensuite.`;
  if (imprimeeIci) return "Elle reste datée d'aujourd'hui, le jour de son impression, et ne se modifie plus ensuite.";
  return "Imprimez-la d'abord : le texte a changé depuis l'impression.";
}
