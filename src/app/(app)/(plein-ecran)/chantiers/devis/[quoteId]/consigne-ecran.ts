import { parseSwissNumber, PRIX_UNITAIRE_MAX, PRIX_UNITAIRE_MAX_TEXTE } from "@/estimates/numbers";
import { relativeDateTime, todayZurich } from "@/lib/format";
import {
  IA_NE_REPOND_PAS,
  POSTE_CHANGE,
  QUANTITE_MAX,
  RIEN_DE_GARDE,
  TOUT_LE_DEVIS,
  totauxDeLaSelection,
  type Intention,
  type LigneChangee,
  type Portee,
  type Proposition,
  type Selection,
  type Totaux,
} from "@/quotes/consigne";
import type { EtatConsigne } from "@/quotes/consigne-serveur";
import type { EtatDuDevis } from "@/quotes/par-etat";
import { quoteLineTotal, type QuotePosition } from "@/quotes/positions";
import type { PosteServeur } from "./types";

// « Modifier avec l'IA » sur l'écran du devis (maquette acceptée le 25.11.2026) : la logique de l'écran, sans React (module pur,
// testé). Trois entrées (tout le devis, un poste, des postes à ajouter), un seul panneau et une seule relecture. Ce que fait le
// serveur (src/quotes/consigne*.ts) fait foi : ce module ne décide que de ce qui se montre.

// ——— Le bouton : présent, grisé avec sa raison, ou absent ———

export type Disponibilite = { sorte: "absente" } | { sorte: "grisee"; raison: string } | { sorte: "prete" };

export const RAISON_LECTURE = "L'IA lit les plans de ce devis : attendez la fin de la lecture.";
export const RAISON_ENVOI = "Un envoi attend votre réponse plus haut : rien ne change d'ici là.";

/**
 * Absent : devis signé ou perdu (il ne se modifie plus), lecture des plans en échec, aucun poste (rien à modifier). Grisé avec sa
 * raison : pendant une lecture des plans, ou tant qu'un envoi attend sa réponse. Sinon prêt.
 */
export function disponibiliteIA(d: { etat: EtatDuDevis; signe: boolean; status: "processing" | "done" | "error"; enSuspens: boolean; nombrePostes: number }): Disponibilite {
  if (d.signe || d.etat === "signe" || d.etat === "perdu") return { sorte: "absente" };
  if (d.status === "error") return { sorte: "absente" };
  if (d.nombrePostes === 0) return { sorte: "absente" };
  if (d.status === "processing") return { sorte: "grisee", raison: RAISON_LECTURE };
  if (d.enSuspens) return { sorte: "grisee", raison: RAISON_ENVOI };
  return { sorte: "prete" };
}

// ——— Quel contenu montrer ———

export type Phase = "saisie" | "travail" | "question" | "relecture" | "perimee" | "sans_effet" | "echec";

/** Une proposition, une question ou un travail en cours attendent : une entrée les montre, plutôt qu'une demande neuve. */
export function attendQuelqueChose(etat: EtatConsigne): boolean {
  return etat.etat === "en_cours" || etat.etat === "question" || etat.etat === "prete";
}

/**
 * Le contenu du panneau. `nouvelle` : le patron a touché une entrée (ou « Changer la demande ») : la saisie, sauf si un travail,
 * une question ou une proposition attendent (le serveur refuse une deuxième demande en même temps).
 */
export function phaseDeLaConsigne(etat: EtatConsigne, nouvelle: boolean): Phase {
  switch (etat.etat) {
    case "en_cours":
      return "travail";
    case "question":
      return "question";
    case "prete":
      return etat.devisChange ? "perimee" : "relecture";
    case "sans_effet":
      return nouvelle ? "saisie" : "sans_effet";
    case "echec":
      return nouvelle ? "saisie" : "echec";
    default:
      return "saisie";
  }
}

/**
 * La carte en haut du devis (téléphone), quand le panneau est fermé : ce qui attend le patron. Un échec ou « rien à changer »
 * fermés le sont chez le serveur (l'état devient « annulée ») : la carte ne revient sur aucun appareil.
 */
export type CarteDuHaut = { sorte: "travail" | "prete" | "perimee" | "question" | "sans_effet" | "echec"; texte: string; bouton: string };

/** Une proposition dont le devis a changé depuis (dans cet onglet, un autre, ou sur un autre appareil) : elle ne vaut plus. */
export const PROPOSITION_PERIMEE = "Le devis a changé depuis cette proposition : elle ne vaut plus.";

/** Pour quoi est la demande, quand elle ne porte pas sur tout le devis : « pour le poste 6 », « pour des postes à ajouter ». */
export function pourQuoi(portee: Portee | null): string {
  if (portee?.sorte === "poste") return `pour le poste ${portee.rang + 1}`;
  if (portee?.sorte === "ajout") return "pour des postes à ajouter";
  return "";
}

export function carteDuHaut(etat: EtatConsigne): CarteDuHaut | null {
  const pq = etat.etat === "aucune" ? "" : pourQuoi(etat.portee);
  const pour = pq ? ` ${pq}` : "";
  // « Votre demande pour le poste 6 : … » : la portée dite d'abord quand elle ne vaut pas pour tout le devis.
  const tete = pq ? `Votre demande ${pq} : ` : "";
  const apresLaTete = (t: string) => (tete ? `${tete}${t.charAt(0).toLowerCase()}${t.slice(1)}` : t);
  switch (etat.etat) {
    case "en_cours":
      return { sorte: "travail", texte: `L'IA prépare vos changements${pour}. Rien ne change dans le devis tant que vous n'avez pas dit oui.`, bouton: "Voir où elle en est" };
    case "prete":
      return etat.devisChange
        ? { sorte: "perimee", texte: pq ? `Le devis a changé depuis cette proposition ${pq} : elle ne vaut plus.` : PROPOSITION_PERIMEE, bouton: "Voir" }
        : { sorte: "prete", texte: `L'IA a préparé vos changements${pour} : ${resumeDesChangements(etat.proposition.changements).replace(/\.$/, "")}.`, bouton: "Voir les changements" };
    case "question":
      return { sorte: "question", texte: apresLaTete("L'IA vous pose une question avant de changer le devis."), bouton: "Répondre" };
    case "sans_effet":
      return { sorte: "sans_effet", texte: apresLaTete("L'IA n'a rien trouvé à changer."), bouton: "Voir" };
    case "echec":
      return { sorte: "echec", texte: `L'IA n'a pas pu préparer vos changements${pour}.`, bouton: "Voir" };
    default:
      return null;
  }
}

/** Deux portées identiques (le même poste, par son rang ; l'ajout ; tout le devis). */
export function memePortee(a: Portee, b: Portee): boolean {
  if (a.sorte !== b.sorte) return false;
  return a.sorte !== "poste" || (b.sorte === "poste" && a.rang === b.rang);
}

// ——— Ce que chaque entrée envoie, et ce que l'écran en montre ———
//
// L'écran parle de « vue » : l'entrée d'où vient la demande (« devis », « poste », « ajout »), qui donne le titre, les
// exemples, l'accroche du champ et le lieu (panneau ou colonne). Ce qui part au serveur est la portée : « Ajouter avec l'IA »
// envoie tout le devis, avec l'intention « ajout » (une indication pour l'IA, jamais une limite : le patron du 25.11.2026 y
// avait écrit « je veux tout en zinc et non en inox », et l'IA, enfermée dans les ajouts, n'avait rien pu faire).

/** Ce qui part au serveur pour une vue : « ajout » devient tout le devis avec l'intention « ajout » ; le reste, tel quel. */
export function aEnvoyer(vue: Portee): { portee: Portee; intention: Intention | null } {
  return vue.sorte === "ajout" ? { portee: TOUT_LE_DEVIS, intention: "ajout" } : { portee: vue, intention: null };
}

/** La vue d'une demande donnée : tout le devis venu de « Ajouter avec l'IA » se montre comme cette entrée. */
export function vueDeLaDemande(portee: Portee, intention: Intention | null | undefined): Portee {
  return portee.sorte === "devis" && intention === "ajout" ? { sorte: "ajout" } : portee;
}

/** La vue de l'état ; aucune demande : null. */
export function vueDeLEtat(etat: EtatConsigne): Portee | null {
  return etat.etat === "aucune" ? null : vueDeLaDemande(etat.portee, etat.intention);
}

/**
 * Une entrée touchée (« Ajouter avec l'IA », « Changer ce poste avec l'IA », « Modifier avec l'IA ») alors qu'une autre demande
 * attend : le panneau montre celle qui attend (le serveur refuse deux demandes en même temps), et cette phrase le dit en tête.
 * La même demande (même entrée) : rien à dire. Rien n'attend : null.
 */
export function avisDeLEntree(etat: EtatConsigne, voulue: Portee): string | null {
  if (!attendQuelqueChose(etat) || etat.etat === "aucune") return null;
  if (memePortee(vueDeLaDemande(etat.portee, etat.intention), voulue)) return null;
  switch (etat.etat) {
    case "en_cours":
      return "L'IA prépare déjà une autre demande. Attendez-la ou arrêtez-la d'abord.";
    case "question":
      return "Une question de l'IA attend déjà. Répondez-y ou annulez-la d'abord.";
    case "prete":
      return etat.devisChange ? "Une proposition attend déjà, mais elle ne vaut plus. Refaites-la ou annulez-la d'abord." : "Une proposition attend déjà. Appliquez-la ou annulez-la d'abord.";
    default:
      return null;
  }
}

/**
 * Ce que le patron a demandé, tel qu'il se montre : une demande neuve, ou, après une question de l'IA, la demande de départ
 * puis sa réponse (« Votre demande : … » / « Votre réponse : … »).
 */
export function demandeEtReponse(e: { consigne: string; depart?: string | null }): { demande: string; reponse: string | null } {
  return e.depart ? { demande: e.depart, reponse: e.consigne } : { demande: e.consigne, reponse: null };
}

/** « Changer la demande » : la demande d'avant déjà écrite ; après une question, la demande de départ puis la réponse. */
export function demandeAReecrire(e: { consigne: string; depart?: string | null }): string {
  return e.depart ? avecLExemple(e.depart, e.consigne) : e.consigne;
}

/** Un échec dit au patron : ce qui s'est passé, puis la suite (sans code technique, sans répéter « L'IA »). */
export function phraseDeLEchec(erreur: string): { titre: string; suite: string } {
  if (erreur === IA_NE_REPOND_PAS) return { titre: "L'IA ne répond pas pour le moment.", suite: "Votre demande est gardée : touchez « Réessayer ». Rien n'a été modifié." };
  return { titre: "L'IA n'a pas pu préparer vos changements.", suite: `${erreur} Rien n'a été modifié.` };
}

/** La portée d'un état : le serveur la donne dans chacun (même après un rechargement) ; aucune demande : null. */
export function porteeDeLEtat(etat: EtatConsigne): Portee | null {
  return etat.etat === "aucune" ? null : etat.portee;
}

/**
 * La désignation du poste visé au moment de la demande (portée « un poste ») : celle gardée par le serveur, sinon (tâches
 * d'avant) celle du poste visé dans la proposition ; null : inconnue, ou une autre portée.
 */
export function designationVisee(etat: EtatConsigne): string | null {
  if (etat.etat === "aucune" || etat.portee.sorte !== "poste") return null;
  if (etat.posteVise !== null) return etat.posteVise;
  if (etat.etat !== "prete" && etat.etat !== "appliquee") return null;
  const rang = etat.portee.rang;
  const vise = etat.proposition.changements.find((c) => c.sorte === "modifie" && c.rang === rang && !c.lie);
  return vise?.sorte === "modifie" ? vise.avant.designation : null;
}

/**
 * Le poste d'une demande « un poste » est-il toujours à sa place (même rang, même désignation) ? « Réessayer » et « Changer
 * la demande » ne repartent sur ce poste que si oui ; désignation d'origine inconnue : non (le patron relit sa demande).
 */
export function posteToujoursEnPlace(etat: EtatConsigne, designationAuRang: (rang: number) => string | null): boolean {
  if (etat.etat === "aucune" || etat.portee.sorte !== "poste") return true;
  const attendue = designationVisee(etat);
  // Sans les espaces des bords : le devis s'enregistre avec la désignation nettoyée, l'onglet garde le texte tapé tel quel ;
  // une espace ou un retour à la ligne en fin de texte ne veut pas dire que le poste a changé.
  return attendue !== null && (designationAuRang(etat.portee.rang) ?? "").trim() === attendue.trim() && attendue.trim() !== "";
}

/**
 * Répondre à une question de l'IA sur un poste : seulement si ce poste est toujours à sa place (même rang, même désignation),
 * comme « Réessayer » ; sinon la réponse viserait un autre poste. Rend la phrase du refus, ou null (la réponse peut partir).
 * Le serveur fait le même contrôle (demanderUneProposition).
 */
export function refusDeLaReponse(etat: EtatConsigne, designationAuRang: (rang: number) => string | null): string | null {
  if (etat.etat !== "question") return null;
  return posteToujoursEnPlace(etat, designationAuRang) ? null : POSTE_CHANGE;
}

/** Les réponses à toucher d'une question de l'IA (2 à 4, contrôlées par le serveur) ; aucune : la question se répond librement. */
export function choixDeLaQuestion(etat: EtatConsigne): string[] {
  return etat.etat === "question" ? etat.choix : [];
}

/**
 * La ligne « Revenir au devis d'avant » : ce qui a été appliqué, et quand. « 11 postes changés aujourd'hui à 14 h 32 », « 1 poste
 * changé hier à 9 h 05 », « 2 postes ajoutés le 23 novembre à 8 h » ; sans l'heure (tâches d'avant), le nombre seul.
 */
export function phraseDeLApplication(etat: Extract<EtatConsigne, { etat: "appliquee" }>, today = todayZurich()): string {
  const n = etat.nombre;
  const ajouts = etat.proposition.changements.length > 0 && etat.proposition.changements.every((c) => c.sorte === "ajoute");
  const quoi = `${n} ${pluriel(n, "poste", "postes")} ${ajouts ? pluriel(n, "ajouté", "ajoutés") : pluriel(n, "changé", "changés")}`;
  return etat.appliqueeLe ? `${quoi} ${relativeDateTime(etat.appliqueeLe, today)}` : quoi;
}

/**
 * « Votre demande », « Votre demande pour le poste 6 ». Depuis « Ajouter avec l'IA » aussi « Votre demande » : elle peut
 * changer des postes existants (« je veux tout en zinc »).
 */
export function libelleDeLaDemande(portee: Portee | null): string {
  if (portee?.sorte === "poste") return `Votre demande pour le poste ${portee.rang + 1}`;
  return "Votre demande";
}

/** L'accroche du champ de la saisie : « Ce qui manque » depuis « Ajouter avec l'IA », sinon « Ce qu'il faut changer ». */
export function accrocheDeLaSaisie(portee: Portee): string {
  return portee.sorte === "ajout" ? "Ce qui manque" : "Ce qu'il faut changer";
}

/** Ce que dit l'écran au-dessus de « Le faire sur tout le devis ». */
export const DEPASSE_LE_POSTE = "Votre demande va au-delà de ce poste. L'IA peut la faire sur tout le devis : vous verrez d'abord les changements.";
/** Sous une proposition prête : le geste la remplace, la phrase le dit. */
export const PROPOSITION_REMPLACEE_PAR_TOUT_LE_DEVIS = "Cette proposition sera remplacée.";

/** La phrase au-dessus de « Le faire sur tout le devis » : sur une proposition prête, elle dit que celle-ci sera remplacée. */
export function phraseDuDepassement(etat: EtatConsigne): string {
  return etat.etat === "prete" ? `${DEPASSE_LE_POSTE} ${PROPOSITION_REMPLACEE_PAR_TOUT_LE_DEVIS}` : DEPASSE_LE_POSTE;
}

/**
 * « Le faire sur tout le devis » s'offre : une demande sur un poste dont la réponse dit, par un champ sûr posé par le serveur
 * (depasseLaPortee), qu'elle allait au-delà : rien de fait, ou une proposition (qui vaut encore) dont une partie n'a pas été
 * faite pour cette raison. Jamais pour une demande sur tout le devis, ni pour une tâche d'avant « ajout seulement ».
 */
export function offreToutLeDevis(etat: EtatConsigne): boolean {
  if (etat.etat === "aucune" || etat.portee.sorte !== "poste") return false;
  if (etat.etat === "sans_effet") return etat.depasseLaPortee === true;
  if (etat.etat === "prete") return !etat.devisChange && etat.proposition.depasseLaPortee === true;
  return false;
}

/**
 * « Changer la demande » : l'entrée où la demande se réécrit. Une ancienne demande « ajout seulement » repart sur tout le
 * devis (« Modifier avec l'IA ») : c'est cette limite qui l'avait bloquée. Une demande venue de « Ajouter avec l'IA » (tout
 * le devis, intention « ajout ») garde son entrée. Un poste : null (l'écran vérifie qu'il est toujours à sa place).
 */
export function entreeDeLaReecriture(etat: Exclude<EtatConsigne, { etat: "aucune" }>): "devis" | "ajout" | null {
  if (etat.portee.sorte === "poste") return null;
  if (etat.portee.sorte === "ajout") return "devis";
  return etat.intention === "ajout" ? "ajout" : "devis";
}

/** Le titre du panneau de saisie et son exemple de départ, selon l'entrée. */
export function titreDeLaSaisie(portee: Portee): string {
  if (portee.sorte === "poste") return `Changer le poste ${portee.rang + 1} avec l'IA`;
  if (portee.sorte === "ajout") return "Ajouter avec l'IA";
  return "Modifier avec l'IA";
}

export function introDeLaSaisie(portee: Portee): string {
  if (portee.sorte === "ajout") return "Dites ce qui manque dans le devis, comme à un collègue.";
  if (portee.sorte === "poste") return "Dites ce qu'il faut changer sur ce poste, comme à un collègue.";
  return "Dites ce qu'il faut changer, comme à un collègue.";
}

/**
 * Des débuts de phrase à toucher : ils posent le début dans le champ, le patron finit (aucun exemple qui ne vaudrait que pour un
 * métier : le devis peut être de carrelage comme de charpente).
 */
export function exemplesDeLaSaisie(portee: Portee): string[] {
  if (portee.sorte === "poste") return ["Plutôt en ", "La quantité est de ", "Le mettre en option", "Préciser : "];
  if (portee.sorte === "ajout") return ["Il manque ", "Ajouter aussi ", "Ajouter en option "];
  return ["Remplacer ", "Retirer ", "Il manque ", "Mettre en option "];
}

/** Un exemple touché : posé au début de la demande si elle est vide, sinon ajouté à la suite. */
export function avecLExemple(texte: string, exemple: string): string {
  const t = texte.trimEnd();
  if (!t) return exemple;
  return `${t}${/[.!?]$/.test(t) ? " " : ". "}${exemple}`;
}

export const RAPPEL_SAISIE = "L'IA vous montre d'abord ce qui change. Elle prend vos prix ; sans prix connu, elle met « prix à donner ».";

/**
 * Le bouton de la saisie : « Préparer les changements », ou « le changement » pour un seul poste. Depuis « Ajouter avec l'IA »
 * aussi « Préparer les changements » : la demande peut aussi changer des postes existants.
 */
export function texteDuBoutonPreparer(portee: Portee): string {
  if (portee.sorte === "poste") return "Préparer le changement";
  return "Préparer les changements";
}

// ——— La relecture ———

const pluriel = (n: number, un: string, plusieurs: string) => (n === 1 ? un : plusieurs);

/** « 11 postes changent, 1 s'ajoute. », « 2 postes s'ajoutent. », « 1 poste change, 1 sort du devis. » */
export function resumeDesChangements(changements: readonly LigneChangee[]): string {
  const modifies = changements.filter((c) => c.sorte === "modifie").length;
  const ajoutes = changements.filter((c) => c.sorte === "ajoute").length;
  const retires = changements.filter((c) => c.sorte === "retire").length;
  const morceaux: string[] = [];
  const nom = (n: number) => `${n} ${pluriel(n, "poste", "postes")}`;
  for (const [n, un, plusieurs] of [
    [modifies, "change", "changent"],
    [ajoutes, "s'ajoute", "s'ajoutent"],
    [retires, "sort du devis", "sortent du devis"],
  ] as const) {
    if (n === 0) continue;
    morceaux.push(`${morceaux.length === 0 ? nom(n) : n} ${pluriel(n, un, plusieurs)}`);
  }
  return morceaux.length ? `${morceaux.join(", ")}.` : "Aucun changement.";
}

/** Le titre de la relecture : « Vérifiez les changements », « Vérifiez le changement », « Vérifiez les ajouts ». */
export function titreDeLaRelecture(proposition: Pick<Proposition, "portee" | "changements">): string {
  const n = proposition.changements.length;
  if (proposition.changements.every((c) => c.sorte === "ajoute")) return n === 1 ? "Vérifiez l'ajout" : "Vérifiez les ajouts";
  return n === 1 ? "Vérifiez le changement" : "Vérifiez les changements";
}

/** Le poste visé d'abord, puis les postes liés (portée « un poste ») ; ailleurs, tout dans le premier groupe. */
export function groupesDeLaRelecture(changements: readonly LigneChangee[]): { principaux: { index: number; ligne: LigneChangee }[]; lies: { index: number; ligne: LigneChangee }[] } {
  const tous = changements.map((ligne, index) => ({ index, ligne }));
  const lie = (l: LigneChangee) => l.sorte === "modifie" && l.lie === true;
  return { principaux: tous.filter((x) => !lie(x.ligne)), lies: tous.filter((x) => lie(x.ligne)) };
}

/** Les cases à cocher n'ont de sens qu'avec plusieurs changements : un seul se garde ou s'annule en entier. */
export function avecCases(changements: readonly LigneChangee[]): boolean {
  return changements.length > 1;
}

/**
 * Les prix à donner des changements gardés (tous, sans `choix`), comptés une seule fois pour l'en-tête et le pied : `base`
 * (des postes du devis de base : le total les attend), `options` (des options : une option n'entre jamais dans le total, son
 * prix est à taper avant « Appliquer »). Avec `choix`, un poste décoché ou dont le prix est tapé (valable) ne compte plus.
 */
export function prixEncoreADonner(changements: readonly LigneChangee[], choix?: Choix): { base: number; options: number } {
  const ecartes = new Set(choix?.ecartes ?? []);
  let base = 0;
  let options = 0;
  changements.forEach((c, i) => {
    if (ecartes.has(i) || !prixADonner(c)) return;
    if (choix && typeof prixTape(choix.prix[String(i)]) === "number") return;
    if (prixObligatoire(c)) options++;
    else base++;
  });
  return { base, options };
}

/** « 2 prix à donner », « 2 prix à donner, dont 1 d'option » : un seul compte, l'option dite à part. */
export function texteDesPrixADonner({ base, options }: { base: number; options: number }): string | null {
  const n = base + options;
  if (n === 0) return null;
  if (options === 0) return `${n} prix à donner`;
  return n === options ? `${n} prix d'option à donner` : `${n} prix à donner, dont ${options} d'option`;
}

/** Une option n'entre pas dans le total : la phrase sous le compte, en tête comme au pied. */
export const OPTION_HORS_TOTAL = "Une option n'entre pas dans le total : son prix est à taper avant « Appliquer ».";

/** Les pastilles du haut : les prix (dont ceux d'option) et les quantités à donner de la proposition. */
export function pastillesDeLaRelecture(changements: readonly LigneChangee[]): string[] {
  const prix = texteDesPrixADonner(prixEncoreADonner(changements));
  const quantites = changements.filter((c) => c.sorte === "ajoute" && c.quantite === "a_donner").length;
  const out: string[] = [];
  if (prix) out.push(prix);
  if (quantites) out.push(`${quantites} ${pluriel(quantites, "quantité", "quantités")} à donner`);
  return out;
}

/**
 * Ce que la carte d'un changement dit de l'option : il le devient, il en sort, ou il en est une (et ne compte donc pas dans
 * le total) ; null : un poste du devis de base, ou un retrait.
 */
export function phraseDOption(c: LigneChangee): string | null {
  if (c.sorte === "retire") return null;
  if (c.sorte === "ajoute") return c.poste.option ? "En option : pas compté dans le total." : null;
  if (c.apres.option !== c.avant.option) return c.apres.option ? "Devient une option : pas comptée dans le total." : "Revient dans le devis de base.";
  return c.apres.option ? "En option : pas compté dans le total." : null;
}

/** Ce que le patron a choisi dans la relecture : les numéros décochés, et ce qu'il a tapé (tel quel). */
export type Choix = { ecartes: number[]; quantites: Record<string, string>; prix: Record<string, string> };
export const CHOIX_VIDE: Choix = { ecartes: [], quantites: {}, prix: {} };

/** Une quantité tapée : un nombre plus grand que zéro ; « vide » si rien n'est tapé. */
export function quantiteTapee(texte: string | undefined): number | "vide" | "invalide" {
  const t = (texte ?? "").trim();
  if (!t) return "vide";
  const n = parseSwissNumber(t);
  if (n === null || !Number.isFinite(n) || n <= 0 || n > QUANTITE_MAX) return "invalide";
  return n;
}

/** Un prix tapé (facultatif) : un montant de 0 à 10 000 000 CHF ; « vide » si rien n'est tapé. */
export function prixTape(texte: string | undefined): number | "vide" | "invalide" | "trop" {
  const t = (texte ?? "").trim();
  if (!t) return "vide";
  const n = parseSwissNumber(t);
  if (n === null || !Number.isFinite(n) || n < 0) return "invalide";
  if (n > PRIX_UNITAIRE_MAX) return "trop";
  return n;
}

const court = (t: string, max = 60) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);
const designationDe = (c: LigneChangee) => (c.sorte === "ajoute" ? c.poste.designation : c.sorte === "modifie" ? c.apres.designation : c.avant.designation);

/** Le prix d'un changement peut se taper : un poste « prix à donner » (aucun article de la bibliothèque). */
export function prixADonner(c: LigneChangee): boolean {
  return c.sorte !== "retire" && c.prix === "a_donner";
}

/**
 * Le prix d'un changement doit se taper : un poste « prix à donner » qui reste (ou devient) une option. Une option a toujours un
 * prix (le client la choisit sur son montant) : « Appliquer » attend ce prix, ou que le patron décoche le changement.
 */
export function prixObligatoire(c: LigneChangee): boolean {
  if (!prixADonner(c)) return false;
  return c.sorte === "modifie" ? c.apres.option : c.sorte === "ajoute" ? c.poste.option : false;
}

/** La quantité d'un changement doit se taper : un poste ajouté dont la quantité est inconnue. */
export function quantiteADonner(c: LigneChangee): boolean {
  return c.sorte === "ajoute" && c.quantite === "a_donner";
}

export type EtatDeLaRelecture = {
  gardes: number[];
  /** Ce qui part au serveur (« Appliquer ») : les numéros gardés, les quantités et les prix tapés, tels quels. */
  envoi: { gardes: number[]; quantites: Record<string, string>; prix: Record<string, string> };
  /** Les totaux du devis après les seuls changements gardés (les mêmes que ceux qu'écrira « Appliquer »). */
  totaux: Totaux;
  avant: Totaux;
  bouton: { disponible: boolean; texte: string; raison: string | null };
  /** Les erreurs sous les champs, par numéro de changement. */
  erreurs: Record<string, string>;
};

/** Le texte du bouton : « Appliquer les 11 changements », « Appliquer le changement », « Appliquer les 2 ajouts », « Appliquer ». */
export function texteDuBoutonAppliquer(portee: Portee, gardes: readonly LigneChangee[]): string {
  const k = gardes.length;
  if (k === 0) return "Appliquer";
  if (gardes.every((c) => c.sorte === "ajoute")) return k === 1 ? "Appliquer l'ajout" : `Appliquer les ${k} ajouts`;
  if (k === 1) return portee.sorte === "poste" ? "Appliquer" : "Appliquer le changement";
  return `Appliquer les ${k} changements`;
}

/** Le message après « Appliquer » : avec le mot du geste. */
export function messageApresApplication(gardes: readonly LigneChangee[]): string {
  const k = gardes.length;
  if (gardes.every((c) => c.sorte === "ajoute")) return k === 1 ? "Ajout appliqué au devis." : `${k} ajouts appliqués au devis.`;
  return k === 1 ? "Changement appliqué au devis." : `${k} changements appliqués au devis.`;
}

/**
 * La relecture d'après ce que le patron a coché et tapé : les numéros gardés, le total qui suit (totauxDeLaSelection, la règle
 * du serveur), et le bouton « Appliquer » : indisponible, avec sa raison, tant que rien n'est gardé, qu'un poste ajouté gardé
 * n'a pas sa quantité, qu'une option gardée n'a pas son prix (prixObligatoire), ou qu'un nombre tapé n'est pas valable. Un
 * poste décoché ne bloque rien.
 */
export function etatDeLaRelecture(positions: readonly QuotePosition[], proposition: Pick<Proposition, "portee" | "changements" | "detail" | "remise" | "totaux">, choix: Choix): EtatDeLaRelecture {
  const changements = proposition.changements;
  const ecartes = new Set(choix.ecartes);
  const gardes = changements.map((_, i) => i).filter((i) => !ecartes.has(i));
  const erreurs: Record<string, string> = {};
  const raisons: string[] = [];
  const selection: Selection = { gardes, quantites: {}, prix: {} };
  const envoi = { gardes, quantites: {} as Record<string, string>, prix: {} as Record<string, string> };
  for (const i of gardes) {
    const c = changements[i];
    const cle = String(i);
    if (quantiteADonner(c)) {
      const q = quantiteTapee(choix.quantites[cle]);
      if (q === "vide") raisons.push(`Donnez la quantité de « ${court(designationDe(c), 40)} » ou décochez ce poste.`);
      else if (q === "invalide") {
        erreurs[cle] = "Quantité invalide : indiquez un nombre, par exemple 12.5.";
        raisons.push(`Quantité invalide pour « ${court(designationDe(c), 40)} ».`);
      } else {
        selection.quantites![cle] = q;
        envoi.quantites[cle] = choix.quantites[cle].trim();
      }
    }
    if (prixADonner(c)) {
      const p = prixTape(choix.prix[cle]);
      const obligatoire = prixObligatoire(c);
      if (p === "vide" && obligatoire) raisons.push(`Une option a toujours un prix : donnez celui de « ${court(designationDe(c), 40)} », ou décochez ce changement.`);
      else if (p === "invalide" || p === "trop") {
        erreurs[`prix-${cle}`] = p === "trop" ? `Prix trop élevé : ${PRIX_UNITAIRE_MAX_TEXTE} au plus par unité.` : "Prix invalide : indiquez un montant en CHF, par exemple 45.50.";
        raisons.push(
          obligatoire
            ? `Prix invalide pour « ${court(designationDe(c), 40)} » : corrigez-le.`
            : `Prix invalide pour « ${court(designationDe(c), 40)} » : corrigez-le, ou videz le champ pour le donner plus tard.`,
        );
      } else if (p !== "vide") {
        selection.prix![cle] = p;
        envoi.prix[cle] = choix.prix[cle].trim();
      }
    }
  }
  if (gardes.length === 0) raisons.unshift(RIEN_DE_GARDE);
  const calcul = totauxDeLaSelection(positions, proposition, selection);
  const totaux = "error" in calcul ? proposition.totaux.apres : calcul;
  const gardees = gardes.map((i) => changements[i]);
  return {
    gardes,
    envoi,
    totaux,
    avant: proposition.totaux.avant,
    bouton: { disponible: raisons.length === 0, texte: texteDuBoutonAppliquer(proposition.portee, gardees), raison: raisons[0] ?? null },
    erreurs,
  };
}

/**
 * « sans les 2 prix à donner », « sans le prix à donner », « sans les 2 prix à donner, dont 1 d'option » : ce que le nouveau
 * total ne compte pas encore. Les prix se comptent comme dans l'en-tête (prixEncoreADonner) : ceux du devis de base (le
 * total les attend : `totaux.missing`, qui compte aussi un poste du devis resté sans prix) et ceux d'option (jamais dans le
 * total, dits à part).
 */
export function ceQueLeTotalNeComptePas(totaux: Totaux, quantitesManquantes: number, optionsSansPrix = 0): string | null {
  const morceaux: string[] = [];
  const n = totaux.missing + optionsSansPrix;
  if (n > 0 && optionsSansPrix === 0) morceaux.push(n === 1 ? "le prix à donner" : `les ${n} prix à donner`);
  else if (n > 0 && optionsSansPrix === n) morceaux.push(n === 1 ? "le prix d'option à donner" : `les ${n} prix d'option à donner`);
  else if (n > 0) morceaux.push(`les ${n} prix à donner, dont ${optionsSansPrix} d'option`);
  if (quantitesManquantes > 0) morceaux.push(quantitesManquantes === 1 ? "la quantité à donner" : `les ${quantitesManquantes} quantités à donner`);
  return morceaux.length ? `sans ${morceaux.join(" ni ")}` : null;
}

/** Les postes ajoutés gardés dont la quantité n'est pas encore tapée (comptés pour zéro dans le total). */
export function quantitesEncoreADonner(changements: readonly LigneChangee[], choix: Choix): number {
  const ecartes = new Set(choix.ecartes);
  return changements.filter((c, i) => !ecartes.has(i) && quantiteADonner(c) && typeof quantiteTapee(choix.quantites[String(i)]) !== "number").length;
}

/**
 * Les postes du devis tels que l'écran les a lus (la version de la proposition), sous la forme du serveur, pour le total de la
 * sélection. Seuls la quantité, le prix et l'option comptent pour le total.
 */
export function positionsDeLaPage(postes: readonly PosteServeur[]): QuotePosition[] {
  return postes.map((p) => ({
    cfc: p.cfc,
    designation: p.designation,
    quantity: p.quantity,
    unit: p.unit,
    matched_item_id: null,
    item_label: null,
    unit_price: p.unitPrice,
    total: quoteLineTotal(p.quantity, p.unitPrice),
    confidence: null,
    source: p.source,
    note: p.note,
    ...(p.option ? { option: true } : {}),
  }));
}

// ——— L'avant/après d'une désignation, mot par mot ———

export type Morceau = { texte: string; sorte: "pareil" | "retire" | "ajoute" };

/**
 * Les mots retirés et ajoutés d'une désignation (« Chéneau demi-rond ~~inox~~ **zinc-titane**, … ») : la plus longue suite de
 * mots communs, les morceaux voisins de même sorte réunis. Une désignation très longue (plus de 150 mots) se montre entière :
 * avant barré, après en gras.
 */
export function differenceDeMots(avant: string, apres: string): Morceau[] {
  const a = avant.split(/\s+/).filter(Boolean);
  const b = apres.split(/\s+/).filter(Boolean);
  if (a.join(" ") === b.join(" ")) return b.length ? [{ texte: b.join(" "), sorte: "pareil" }] : [];
  if (a.length > 150 || b.length > 150) return [...(a.length ? [{ texte: a.join(" "), sorte: "retire" as const }] : []), ...(b.length ? [{ texte: b.join(" "), sorte: "ajoute" as const }] : [])];
  // Longueurs de la plus longue suite commune depuis la fin.
  const l: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) l[i][j] = a[i] === b[j] ? l[i + 1][j + 1] + 1 : Math.max(l[i + 1][j], l[i][j + 1]);
  const mots: { mot: string; sorte: Morceau["sorte"] }[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      mots.push({ mot: a[i], sorte: "pareil" });
      i++;
      j++;
    } else if (l[i + 1][j] >= l[i][j + 1]) mots.push({ mot: a[i++], sorte: "retire" });
    else mots.push({ mot: b[j++], sorte: "ajoute" });
  }
  while (i < a.length) mots.push({ mot: a[i++], sorte: "retire" });
  while (j < b.length) mots.push({ mot: b[j++], sorte: "ajoute" });
  const out: Morceau[] = [];
  for (const m of mots) {
    const dernier = out.at(-1);
    if (dernier && dernier.sorte === m.sorte) dernier.texte += ` ${m.mot}`;
    else out.push({ texte: m.mot, sorte: m.sorte });
  }
  return out;
}

// ——— Le devis changé dans un autre onglet ou sur un autre appareil ———

/** Le temps laissé à la page pour se relire (router.refresh) avant de dire qu'elle n'y arrive pas. */
export const RELECTURE_DU_DEVIS_MS = 12_000;
export const DEVIS_RELU_ENCORE_CHANGE = "Le devis vient encore de changer sur un autre onglet ou un autre appareil : il est relu. Touchez de nouveau le bouton.";
export const DEVIS_PAS_RELU = "Le devis a changé ailleurs et n'a pas pu être relu : rechargez la page, puis redonnez votre demande. Rien n'est parti.";
/** Pendant que la page se relit, avant la relance : ce que dit le panneau. */
export const DEVIS_SE_RELIT = "Le devis a changé sur un autre onglet ou un autre appareil : il se relit, puis votre demande part.";

/**
 * Une demande refusée parce que l'écran n'a pas la dernière version du devis (`versionDepassee`, l'action le dit) : la
 * première fois, la page relit le devis, puis la même demande repart sur la version à jour ; refusée encore après cette
 * relance, la phrase le dit (jamais de boucle). Tout autre refus se dit tel quel.
 */
export function suiteDuRefus(r: { error?: string; versionDepassee?: boolean }, apresRelecture: boolean): "relire" | "dire" {
  return r.versionDepassee && !apresRelecture ? "relire" : "dire";
}

/**
 * Pendant la relecture du devis : `relancer` dès que l'écran a pris une version plus récente que celle refusée ; `abandonner`
 * si rien n'est venu au bout de RELECTURE_DU_DEVIS_MS ; sinon `attendre`.
 */
export function suiteDeLaRelecture(o: { versionRefusee: number; versionEcran: number; ecouleMs: number }): "relancer" | "attendre" | "abandonner" {
  if (o.versionEcran > o.versionRefusee) return "relancer";
  return o.ecouleMs >= RELECTURE_DU_DEVIS_MS ? "abandonner" : "attendre";
}

/**
 * La demande ne part pas : le devis de cet onglet n'est pas enregistré (l'enregistrement se fait toujours avant, pour que la
 * relecture n'efface jamais une saisie). La phrase dans le panneau, avec la marche à suivre ; rien n'est parti.
 */
export function refusAvantLaDemande(e: { sorte: string; texte?: string }): string {
  if (e.sorte === "conflit")
    return "Le devis a été changé sur un autre onglet ou un autre appareil, et des changements faits ici ne sont pas encore enregistrés. Fermez ce panneau, touchez « Recharger » en haut du devis (vos derniers changements ici seront perdus), puis redonnez votre demande.";
  if (e.texte) return `${e.texte} Puis touchez de nouveau le bouton : rien n'est parti.`;
  return "Un instant : le devis s'enregistre. Touchez de nouveau le bouton dans un moment.";
}

// ——— Relire l'état pendant que l'IA travaille ———

/** Au-delà, le serveur dit lui-même la préparation interrompue (CONSIGNE_PERIMEE_MS, 16 minutes) : on cesse de relire. */
export const RELECTURE_FIN_MS = 16 * 60_000;
/** Le panneau (ou la carte) fermé depuis plus longtemps : on cesse de relire ; un appui sur la carte relit une fois. */
export const RELECTURE_FERME_MS = 3 * 60_000;

/**
 * Dans combien de temps relire l'état (lireLaConsigne, deux lectures de tables, aucune fonction de la base), ou null pour ne
 * plus relire. Onglet caché : jamais (une relecture au retour). Un rythme calme qui ralentit : toutes les 3 s la première
 * demi-minute, 5 s jusqu'à 2 minutes, 10 s jusqu'à 5 minutes, puis 20 s ; plus rien après 16 minutes, ni quand le panneau est
 * fermé depuis plus de 3 minutes.
 */
export function delaiDeRelecture({ ecouleMs, visible, fermeDepuisMs }: { ecouleMs: number; visible: boolean; fermeDepuisMs: number | null }): number | null {
  if (!visible) return null;
  if (ecouleMs > RELECTURE_FIN_MS) return null;
  if (fermeDepuisMs !== null && fermeDepuisMs > RELECTURE_FERME_MS) return null;
  if (ecouleMs < 30_000) return 3_000;
  if (ecouleMs < 120_000) return 5_000;
  if (ecouleMs < 300_000) return 10_000;
  return 20_000;
}
