// Les mots de l'écran « Voici où iront vos prix » et de l'offre (étape 14) : module pur, testé.

/** Le français d'une liste : « 6 », « 6 et 12 », « 6, 9 et 12 ». */
function liste(n: readonly (string | number)[]): string {
  const t = n.map(String);
  return t.length <= 1 ? (t[0] ?? "") : `${t.slice(0, -1).join(", ")} et ${t[t.length - 1]}`;
}

/**
 * Le bouton du oui quand la feuille a une ligne « Fourniture | Pose » plus bas que l'en-tête (alertesDeuxPrix) : il reprend
 * l'alerte, pour qu'on ne dise pas oui sans l'avoir regardée (« J'ai regardé la ligne 6 : oui, c'est la bonne colonne »).
 */
export function texteOui(lignesAlerte: readonly number[]): string {
  if (lignesAlerte.length === 0) return "Oui, c'est la bonne colonne";
  const l = [...new Set(lignesAlerte)].sort((a, b) => a - b);
  return `J'ai regardé ${l.length > 1 ? "les lignes" : "la ligne"} ${liste(l)} : oui, c'est la bonne colonne`;
}

/** Une série de prix gardée, telle que « Choisir la série » la montre. */
export type SerieVue = { id: string; deposeeLe: string; lisible: boolean; remplissable: boolean; raison: string | null; choisie: boolean; chiffree: boolean };

/**
 * Ce que dit une série sous son nom (étape 14, G1) : « Reçue le 16 nov. · la plus récente · celle du chiffrage affiché » ; et
 * un mot simple pour ce que l'application peut en faire (« Ses prix peuvent être remplis par l'application »), ou sa raison.
 */
export function texteSerie(s: SerieVue, toutes: readonly SerieVue[], dateCourte: (iso: string) => string | null): { quand: string; quoi: string } {
  const lisibles = toutes.filter((x) => x.lisible);
  const plusRecente = lisibles.length > 1 && lisibles.every((x) => x.id === s.id || Date.parse(x.deposeeLe) < Date.parse(s.deposeeLe));
  const quand = [
    dateCourte(s.deposeeLe) ? `Reçue le ${dateCourte(s.deposeeLe)}` : null,
    plusRecente ? "la plus récente" : null,
    // Des mots du patron (vu au navigateur, étape 14 : « celle du chiffrage affiché · choisie pour cette entreprise ») : la
    // série d'où viennent les prix de l'offre, ou celle qu'il a choisie et qui n'est pas encore chiffrée.
    s.chiffree ? "vos prix actuels" : s.choisie ? "choisie, pas encore chiffrée" : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const quoi = !s.lisible
    ? (s.raison ?? "L'application ne peut pas la lire.")
    : s.remplissable
      ? "Ses prix peuvent être remplis par l'application."
      : `L'application la lit, mais ne peut pas y écrire les prix${s.raison ? ` : ${s.raison.replace(/^./, (c) => c.toLowerCase())}` : "."}`;
  return { quand, quoi };
}

/**
 * La relance d'une lettre postée ou d'un appel (étape 14, G3) : les suites proposées sur la lettre, selon ce qu'on sait.
 * « appeler » : un numéro est connu ; « deuxiemeLettre » : seulement quand le serveur sait la préparer (sinon rien de mort).
 */
export function suitesDeRelance(l: { parEmail: boolean; reponse: string | null; telephone: string | null; deuxiemeLettrePossible: boolean }): ("appeler" | "deuxiemeLettre")[] {
  if (l.parEmail) return [];
  // Une réponse notée (sauf « personne n'a répondu ») : plus de relance.
  if (l.reponse && l.reponse !== "pas_joint" && l.reponse !== "en_attente") return [];
  return [...(l.telephone?.trim() ? (["appeler"] as const) : []), ...(l.deuxiemeLettrePossible ? (["deuxiemeLettre"] as const) : [])];
}

/** La barre collée en bas des prix tapés (étape 14, G4) : « 2 prix à enregistrer · Enregistrer ». */
export function texteAEnregistrer(n: number): string {
  return `${n} prix à enregistrer · Enregistrer`;
}

/** La question posée en quittant la page avec des prix tapés et pas enregistrés (étape 14, G4). */
export function texteQuitter(n: number): string {
  return n > 1 ? `${n} prix tapés ne sont pas enregistrés. Quitter la page sans les enregistrer ?` : "1 prix tapé n'est pas enregistré. Quitter la page sans l'enregistrer ?";
}

/** La ligne de l'offre qui mène aux postes à chiffrer (étape 14, G6) : « 30 postes à chiffrer » ; null : aucun. */
export function texteAChiffrer(n: number): string | null {
  return n <= 0 ? null : `${n} ${n > 1 ? "postes" : "poste"} à chiffrer`;
}

/**
 * Le bouton du dépôt de l'offre (étape 14, point 7) : un seul bouton principal à la fois. Tant que le bordereau est à remplir
 * et pas encore téléchargé, c'est « Remplir le bordereau » le principal, et « J'ai déposé l'offre » est secondaire. Vu au
 * navigateur : sur une offre neuve (rien à remplir encore, des choses à faire), il était le seul vert de la page alors que rien
 * n'était prêt ; comme dans la maquette (captures 22 et 23), il reste secondaire tant qu'il reste à faire, et devient le
 * principal une fois le bordereau téléchargé, ou quand plus rien ne manque.
 */
export function boutonDepot(o: { depose: boolean; bordereauARemplir: boolean; telecharge: boolean; resteAFaire: boolean }): { texte: string; principal: boolean } {
  if (o.depose) return { texte: "Corriger le dépôt", principal: false };
  if (o.telecharge) return { texte: "J'ai déposé l'offre", principal: true };
  return { texte: "J'ai déposé l'offre", principal: !o.bordereauARemplir && !o.resteAFaire };
}

/**
 * Le bouton fixe de l'offre (contrôle d'ensemble, G8) : le prochain geste utile, pas le dernier. Tant qu'il manque des pièces,
 * « Compléter les pièces » ; puis les textes ; « J'ai déposé l'offre » reste atteignable dessous (depotDiscret). Le bordereau à
 * remplir garde sa règle (son bouton est dans sa carte) ; une offre déposée, « Corriger le dépôt ». Le délai passé : compléter
 * ne sert plus, il ne reste qu'à dire si elle a été remise.
 */
export function prochainGesteOffre(o: {
  depose: boolean;
  bordereauARemplir: boolean;
  telecharge: boolean;
  piecesManquantes: number;
  passages: number;
  delaiPasse: boolean;
}): { geste: "pieces" | "textes" | "deposer"; texte: string; principal: boolean; depotDiscret: boolean } {
  const depot = boutonDepot({ depose: o.depose, bordereauARemplir: o.bordereauARemplir, telecharge: o.telecharge, resteAFaire: o.piecesManquantes + o.passages > 0 });
  if (o.depose || o.delaiPasse || o.telecharge || o.bordereauARemplir) return { geste: "deposer", texte: depot.texte, principal: o.depose ? false : o.delaiPasse || depot.principal, depotDiscret: false };
  if (o.piecesManquantes > 0) return { geste: "pieces", texte: "Compléter les pièces", principal: true, depotDiscret: true };
  if (o.passages > 0) return { geste: "textes", texte: "Compléter les textes", principal: true, depotDiscret: true };
  return { geste: "deposer", texte: depot.texte, principal: true, depotDiscret: false };
}

/**
 * Le délai de remise passé, dit avec l'échelle du temps (jamais le mot seul, sans durée) : « Le délai de remise est passé depuis
 * hier », « … depuis 5 jours », « … depuis 3 semaines », « … depuis 2 mois » ; le jour même : « … est passé aujourd'hui ».
 */
export function texteDelaiPasse(jours: number): string {
  const j = Math.max(0, Math.floor(jours));
  const depuis =
    j === 0 ? "aujourd'hui" : j === 1 ? "depuis hier" : j < 14 ? `depuis ${j} jours` : j < 60 ? `depuis ${Math.floor(j / 7)} semaines` : `depuis ${Math.floor(j / 30)} mois`;
  return `Le délai de remise est passé ${depuis}.`;
}

/**
 * Le dépôt se propose-t-il encore (la barre du bas au téléphone, la carte à droite sur ordinateur) ? Pas pour une offre
 * écartée, ni pour une offre partie dont le résultat est déjà noté (gagnée ou perdue) : vu au navigateur, une offre gagnée
 * gardait « J'ai déposé l'offre » en bouton principal sous « Début des travaux ». Une offre déposée garde « Corriger le dépôt ».
 */
export function depotPropose(o: { draft: boolean; statut: string | null; depose: boolean; outcome: string | null | undefined }): boolean {
  if (!o.draft || o.statut === "ignore") return false;
  return o.depose || (o.outcome !== "gagne" && o.outcome !== "perdu");
}

/**
 * Un seul nombre par sujet (étape 14, point 8) : depuis le tour du développeur (70e07ed), la prévision et le compte rendu
 * mettent à part les lignes non lues comme des postes (CaseVide.nonLue, PrevisionFeuille.nonLues). L'écran les dit à part :
 * « 2 cases recevront un prix, 29 resteront vides · 1 autre ligne (masquée ou sans quantité) restera vide ».
 */
export function texteAutresLignes(n: number): string | null {
  if (n <= 0) return null;
  return n === 1 ? "1 ligne n'est pas lue comme un poste" : `${n} lignes ne sont pas lues comme des postes`;
}

/**
 * Un mot par sorte de case vide (étape 14) : « sans prix » quand aucun prix n'est connu pour le poste, « laissée vide » quand
 * un prix existe mais ne va pas dans la case (autre unité, case de l'adjudicateur…).
 */
export function motCaseVide(raison: string): "sans prix" | "laissée vide" {
  return /^Sans prix/.test(raison.trim()) ? "sans prix" : "laissée vide";
}

/**
 * Ce qui s'écrit sous le mot d'une case vide, dans l'extrait (vu au navigateur, étape 14) : la raison sans le mot qu'elle
 * répète (« sans prix » puis « Sans prix : à chiffrer par vous. » devient « sans prix » puis « À chiffrer par vous. »).
 */
export function detailCaseVide(raison: string): string {
  const net = raison.trim();
  const reste = net.replace(/^Sans prix\s*:\s*/i, "");
  return reste === net ? net : reste.charAt(0).toUpperCase() + reste.slice(1);
}

/** Les cases laissées vides du compte rendu : celles des postes, et les lignes non lues (nonLue) à part. */
export function separerVides<T extends { nonLue?: true }>(vides: readonly T[]): { postes: T[]; horsPostes: T[] } {
  return { postes: vides.filter((v) => !v.nonLue), horsPostes: vides.filter((v) => v.nonLue) };
}

/** D'où viennent les prix du chiffrage affiché (étape 14, point 9) : jamais « saisis par vous » quand aucun prix n'est là. */
export function origineDesPrix(r: { avecPrix: number; bibliotheque: number }): string {
  if (r.avecPrix === 0) return "Aucun prix pour l'instant";
  if (r.bibliotheque === 0) return "Prix saisis par vous";
  return r.bibliotheque < r.avecPrix ? "Prix de votre bibliothèque et saisis par vous" : "Prix de votre bibliothèque";
}

/** Une phrase et son point final, une seule fois (« … (fiche de l'entreprise). » et jamais « ..»). */
export function avecPoint(t: string): string {
  const net = t.trim().replace(/[.\s]+$/, "");
  return /[…?!]$/.test(net) ? net : `${net}.`;
}

/**
 * Après le téléchargement du bordereau rempli (étape 14, point 10) : la trace sur l'offre et l'étape suivante. Dernier tour du
 * lot 4 : `changeLe`, la dernière écriture du chiffrage (estimates.updated_at, que la note du téléchargement ne change pas) ;
 * plus récente que le téléchargement, le fichier n'a plus les bons prix (perime) : il faut le télécharger de nouveau.
 */
export function apresTelechargement(
  le: string | null,
  dateCourte: (iso: string) => string | null,
  changeLe: string | null = null,
): { trace: string; suite: string; perime: boolean } | null {
  if (!le) return null;
  const quand = dateCourte(le);
  const perime = Boolean(changeLe) && Date.parse(changeLe!) > Date.parse(le);
  return {
    trace: `Bordereau téléchargé${quand ? ` le ${quand}` : ""}`,
    suite: perime ? PRIX_CHANGES_DEPUIS : "Déposez-le chez l'adjudicateur, puis revenez noter : « J'ai déposé l'offre ».",
    perime,
  };
}

export const PRIX_CHANGES_DEPUIS = "Vos prix ont changé depuis ce téléchargement : téléchargez-le de nouveau.";

/** « Relancer le chiffrage » n'est proposé que si une relance peut réussir (echecDuChiffrage du développeur). */
export function proposerRelance(demande: boolean, echec: { relancable: boolean } | null): boolean {
  return demande && (!echec || echec.relancable);
}

/** Ce que dit l'offre au-dessus du dépôt de la série (étape 14) : avec ou sans liste de prix (jamais « cherché dans 0 prix »). */
export function texteDepotSerie(prixBibliotheque: number): string {
  return prixBibliotheque === 0
    ? "Ajoutez la série de prix de l'appel d'offres (Excel ou CSV) : ses postes s'affichent ici, vous tapez vos prix."
    : `Ajoutez la série de prix de l'appel d'offres (Excel ou CSV) : chaque poste est cherché dans votre bibliothèque de prix (${prixBibliotheque} prix). Aucun prix n'est inventé : un poste sans équivalent reste à chiffrer.`;
}

/**
 * Un prix gardé en quittant sa case (dernier tour du lot 4, enregistrerPrix du développeur) : faut-il l'envoyer ? Seulement si
 * le texte a changé depuis le dernier envoi réussi (ou, jamais envoyé, s'il n'est pas vide).
 */
export function doitGarderLePrix(valeur: string, dernierGarde: string | undefined): boolean {
  return valeur.trim() !== (dernierGarde ?? "").trim();
}

/** L'état d'une case de prix, dit sous le champ. */
export type EtatDuPrix =
  | { sorte: "envoi" }
  | { sorte: "garde"; totalLigne: string | null }
  /** `ancien` : le dernier prix accepté de ce poste (celui que le total compte encore) ; null : sans prix. */
  | { sorte: "echec"; raison: string; ancien?: number | null };

/** « Enregistré · CHF 1 250 pour la ligne », « Pas enregistré. <la raison de l'action> », « Enregistrement… ». */
export function texteDuPrix(e: EtatDuPrix): string {
  if (e.sorte === "envoi") return "Enregistrement…";
  if (e.sorte === "garde") return e.totalLigne ? `Enregistré · ${e.totalLigne} pour la ligne` : "Enregistré";
  // La raison de l'action a souvent ses deux-points (« Pas de réseau : réessayez. ») : une phrase à part, jamais deux « : ».
  // Ce que compte le total (relecture finale du lot 4) : l'ancien prix accepté, ou rien pour un poste sans prix.
  const total =
    e.ancien === undefined ? "" : e.ancien === null ? " Le total ne compte pas ce poste." : ` Le total garde l'ancien prix : ${Number.isInteger(e.ancien) ? e.ancien : prixEnTexte(e.ancien)}.`;
  return `Pas enregistré. ${e.raison}${total}`;
}

/** Après un oui sur une feuille du bordereau, un prix changé : le compte rendu est à relire avant de télécharger. */
export const PRIX_CHANGES_APRES_OUI = "Vos prix ont changé après votre oui : relisez le compte rendu.";

/**
 * Le prix tel que la case le montre à l'arrivée (« 2.80 », deux décimales ; un prix plus fin tel quel, jamais arrondi) ; vide
 * sans prix. Le texte de départ de chaque case : le prix ne repart que s'il est changé (doitGarderLePrix).
 */
export function prixEnTexte(prix: number | null): string {
  if (prix === null) return "";
  return Number.isInteger(Math.round(prix * 100 * 1e6) / 1e6) ? prix.toFixed(2) : String(prix);
}

/** « Garder celle-ci » : la série déjà chiffrée reste, ses prix aussi (relecture finale du lot 4). */
export const SERIE_GARDEE = "Série gardée : vos prix restent.";

/**
 * Le message après « Chiffrer celle-ci » ou « Garder celle-ci » (choisirSerie) : le refus tel quel ; pour la série déjà chiffrée,
 * toujours « Série gardée : vos prix restent. » (l'ancienne phrase de l'action, « Série choisie : son chiffrage est déjà fait. »,
 * ne se montre plus) ; sinon le message de l'action.
 */
export function messageDuChoixDeSerie(dejaChiffree: boolean, r: { error?: string; message?: string }): { texte: string; erreur: boolean } {
  if (r.error) return { texte: r.error, erreur: true };
  if (dejaChiffree) return { texte: SERIE_GARDEE, erreur: false };
  return { texte: r.message ?? "Série choisie : le chiffrage part.", erreur: false };
}
