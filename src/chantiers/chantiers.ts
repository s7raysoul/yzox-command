import {
  deNom,
  ecartJours,
  heureDelaiOffre,
  jourDelaiOffre,
  jourLong,
  jourMois,
  jourRelatif,
  jourZurich,
  majuscule,
  manquesEnClair,
  motBlocage,
  nomClient,
  ilManquePrix,
} from "./aujourdhui";
import { ETAPES, HORS_RAIL, type Etape, type HorsRail, type LigneChantier } from "./rail";
import { lireNoteChantier, lireTypeChantier, parametresFiltres, type FiltresChantiers } from "./type-chantier";
import { lienDuDevis } from "@/quotes/lien-du-devis";

// Liste des chantiers par étape et page d'un chantier (module pur, lot 3) : ce que chaque ligne et chaque page disent, en
// clair, à partir de ce que la base a mis dans la ligne (étape, état hors du rail, sous-état, blocage, lettre, devis). Rien
// n'est recompté ici : chaque nombre vient de chiffres, chaque liste des lignes de la même lecture. Aucun mot maison.

// ——— Les listes ———

/** Une étape du rail, par son code ; null si le texte n'en est pas une. */
export function lireEtape(valeur: unknown): Etape | null {
  return typeof valeur === "string" && ETAPES.some((e) => e.code === valeur) ? (valeur as Etape) : null;
}

/**
 * Les listes hors des étapes, dans l'ordre où l'écran les propose, avec leur nom au pluriel, ce qu'elles contiennent (phrase
 * sous le titre) et ce qu'elles disent vides. reprendre : on peut remettre un de leurs chantiers à trier (il porte une
 * décision : plus tard, mis de côté, écarté). toujours : la liste est proposée même vide (les textes d'Aujourd'hui y
 * renvoient : « Les retrouver : Chantiers › Mis de côté »).
 */
export const AUTRES_LISTES: readonly {
  code: Exclude<HorsRail, "en_bloc"> | "fin_proche" | "nouveaux_du_matin";
  titre: string;
  explication: string;
  vide: string;
  reprendre: boolean;
  toujours: boolean;
}[] = [
  {
    // Lot 13 : ouverte depuis la phrase des nouveautés d'Aujourd'hui (« 37 nouveaux avis ce matin… »).
    code: "nouveaux_du_matin",
    titre: "Arrivés ce matin",
    explication: "Avis entrés depuis la collecte de ce matin, les mieux notés d'abord.",
    vide: "Aucun avis n'est arrivé depuis la collecte de ce matin.",
    reprendre: false,
    toujours: false,
  },
  {
    // Lot 13 : le lien du récapitulatif du matin (« 29 finissent dans 7 jours ») ouvre cette liste, pas Nouveau.
    code: "fin_proche",
    titre: "Appels d'offres : fin dans 7 jours",
    explication: "Appels d'offres à trier ou déjà gardés dont le délai tombe dans les 7 jours.",
    vide: "Aucun appel d'offres à trier ou déjà gardé ne finit dans les 7 jours.",
    reprendre: false,
    toujours: false,
  },
  {
    code: "plus_tard",
    titre: "Plus tard",
    explication: "Mis à plus tard un par un : chacun revient à trier le jour choisi.",
    vide: "Rien n'est reporté. « Plus tard », au moment de trier, range un chantier ici.",
    reprendre: true,
    toujours: true,
  },
  {
    code: "mis_de_cote",
    titre: "Mis de côté",
    explication: "Rangés d'un coup avec d'autres, sans décision un par un : ceux sans personne à qui écrire reviendront à trier plus tard ; ceux d'un autre métier sont écartés.",
    vide: "Rien n'est mis de côté. « Mettre de côté », sous les chantiers à trier, range ici ceux qui ne demandent pas de décision un par un.",
    reprendre: true,
    toujours: true,
  },
  {
    code: "ecarte",
    titre: "Écartés",
    explication: "Écartés au moment de trier, avec leur raison.",
    vide: "Aucun chantier écarté.",
    reprendre: true,
    toujours: true,
  },
  {
    code: "delai_passe",
    titre: "Délai manqué",
    explication: "Gardés, mais le délai est passé avant l'envoi.",
    vide: "Aucun délai passé.",
    reprendre: false,
    toujours: false,
  },
  {
    code: "clos",
    titre: "Fermés sans décision",
    explication: "L'enquête ou l'appel d'offres s'est terminé avant qu'on décide.",
    vide: "Aucun chantier fermé sans décision.",
    reprendre: false,
    toujours: false,
  },
  {
    code: "perdu",
    titre: "Perdus",
    explication: "Devis ou offres qui n'ont pas été retenus.",
    vide: "Aucun chantier perdu.",
    reprendre: false,
    toujours: false,
  },
  {
    code: "hors_metier",
    titre: "Lot d'une autre entreprise",
    explication: "Appels d'offres dont aucun lot n'est du métier de l'entreprise choisie.",
    vide: "Aucun.",
    reprendre: false,
    toujours: false,
  },
];

export type AutreListe = (typeof AUTRES_LISTES)[number]["code"];

/** Une liste hors des étapes, par son code (et les anciennes adresses de la liste des projets) ; null sinon. */
export function lireAutreListe(valeur: unknown): AutreListe | null {
  return typeof valeur === "string" && AUTRES_LISTES.some((l) => l.code === valeur) ? (valeur as AutreListe) : null;
}

/** Anciens filtres de la liste des projets (`?etat=`), menés à la liste qui fait ce travail aujourd'hui. */
export function depuisAncienFiltre(etat: unknown): { etape: Etape } | { liste: AutreListe } | null {
  switch (etat) {
    case "a_trier":
      return { etape: "nouveau" };
    case "gardes":
      return { etape: "garde" };
    case "plus_tard":
      return { liste: "plus_tard" };
    case "ecartes":
      return { liste: "ecarte" };
    case "fermes_sans_decision":
      return { liste: "clos" };
    default:
      return null;
  }
}

/** Les listes proposées sous le rail : toujours les trois qui portent une décision, les autres seulement quand elles comptent. */
export function autresProposees(c: { horsRail: Record<HorsRail, number>; finProche: number; nouveauxDuMatin?: number }, choisie: AutreListe | null) {
  return AUTRES_LISTES.filter((l) => l.toujours || nombreAutre(c, l.code) > 0 || l.code === choisie).map((l) => ({ ...l, nombre: nombreAutre(c, l.code) }));
}

/** Le nombre d'une liste hors des étapes : « Finissent dans 7 jours » se compte à part (chiffres.fin_proche). */
export function nombreAutre(c: { horsRail: Record<HorsRail, number>; finProche: number; nouveauxDuMatin?: number }, code: AutreListe): number {
  return code === "fin_proche" ? c.finProche : code === "nouveaux_du_matin" ? (c.nouveauxDuMatin ?? 0) : c.horsRail[code];
}

/**
 * Adresse d'une étape ou d'une liste. entreprise : le ?entreprise= de la liste (lien d'un récapitulatif), gardé tel quel d'une
 * étape à l'autre ; n : le nombre de lignes à lire (« Voir la suite »).
 */
export function lienListe(cible: ({ etape: Etape } | { liste: AutreListe }) & Partial<FiltresChantiers>, entreprise?: string | null, n?: number) {
  const q = new URLSearchParams({ ...("etape" in cible ? { etape: cible.etape } : { liste: cible.liste }), ...parametresFiltres(cible) });
  if (n) q.set("n", String(n));
  if (entreprise) q.set("entreprise", entreprise);
  return `/chantiers?${q.toString()}`;
}

/** Suite de Gardé à Signé. La clé de la colonne vaut pour cette étape, ce type et ces entreprises, sans seuil de note. */
export function lienSuiteEtape(
  etape: Exclude<Etape, "nouveau">,
  selection: FiltresChantiers & { entreprise: string | null },
  cle: string | null | undefined,
  position: number | null,
  suivis = false,
): string | null {
  if (!cle) return null;
  const debut = lienListe({ etape, ...selection }, selection.entreprise);
  const suite = new URLSearchParams({ apres: cle });
  if (position) suite.set("p", String(position));
  if (suivis && etape === "devis" && !selection.type) suite.set("suivis", "1");
  return `${debut}&${suite}`;
}

/**
 * Un ancien lien de la liste des projets (`?etat=gardes`, renvoyé de /projets) : l'adresse de la liste qui fait ce travail
 * aujourd'hui, pour que l'adresse dise l'étape ; null si l'adresse n'en porte pas (ou dit déjà l'étape ou la liste).
 */
export function adresseDepuisAncienFiltre(recherche: { etat?: unknown; etape?: unknown; liste?: unknown; type?: unknown; note?: unknown }, entreprise?: string | null): string | null {
  if (recherche.etape !== undefined || recherche.liste !== undefined) return null;
  const cible = depuisAncienFiltre(recherche.etat);
  return cible ? lienListe({ ...cible, type: lireTypeChantier(recherche.type), note: lireNoteChantier(recherche.note) }, entreprise) : null;
}

/** Une étape vide : ce qui la remplira, sans reproche, et le geste qui y mène. */
export const VIDE_ETAPE: Record<Etape, { titre: string; texte: string }> = {
  nouveau: { titre: "Tout est trié", texte: "Les nouveaux chantiers arrivent avec chaque collecte." },
  garde: { titre: "Aucun chantier gardé", texte: "Gardez un chantier à trier pour le suivre ici." },
  contacte: { titre: "Rien n'est encore parti", texte: "Une lettre envoyée attend ici sa réponse." },
  devis: { titre: "Aucun devis en cours", texte: "Un devis sur plans fait passer son chantier à Devis." },
  signe: { titre: "Pas encore de chantier signé", texte: "Un devis accepté fait passer son chantier à Signé." },
};

/**
 * Le nom d'un devis, une seule forme partout (accueil, liste, colonnes, page) : le lieu, puis « devis n° 2026-001 », puis le
 * client (« Corcelles - Cormondrèche », « devis n° 2026-001, Jean-Pierre Kuntzer »). Sans lieu, le client prend sa place.
 */
export function nomDevis(l: Pick<LigneChantier, "commune" | "client" | "titre" | "devis">): { lieu: string; numero: string; client: string | null; suite: string } {
  const client = nomClient(l.client);
  // Le lieu, toujours sans canton (comme en tête de page et sur Aujourd'hui).
  const lieu = l.commune ?? client ?? l.titre ?? "Devis";
  // « n° 2026-001 » ne se coupe jamais (espace insécable, tiret collé par des liants invisibles).
  const numero = l.devis?.numero ? `devis n°\u00a0${l.devis.numero.replace(/-/g, "\u2060-\u2060")}` : "devis";
  const apres = l.commune ? client : null;
  return { lieu, numero, client: apres, suite: [numero, apres].filter(Boolean).join(", ") };
}

/** Sous le lieu d'un devis : le numéro, puis le client sur sa propre ligne (jamais tronqué derrière le numéro). */
export function lignesDevis(l: Pick<LigneChantier, "commune" | "client" | "titre" | "devis">): string[] {
  const d = nomDevis(l);
  return [majuscule(d.numero), d.client].filter((x): x is string => Boolean(x));
}

/** Signé vide : ce qui en est le plus proche, dit pareil sur l'accueil et sur Chantiers (« le devis de Corcelles, Kuntzer »). */
export function texteSigneVide(devis: readonly Pick<LigneChantier, "commune" | "client">[]): string {
  const proche = devis[0];
  const client = nomClient(proche?.client);
  const qui = [proche?.commune, client].filter(Boolean).join(", ");
  return qui ? `Le plus proche : le devis de ${qui}.` : VIDE_ETAPE.signe.texte;
}

// ——— Écritures propres ———

/** Une commune telle qu'on l'écrit : sans espace de trop ni canton recopié entre parenthèses (« Morrens (VD) » → « Morrens »). */
export function communePropre(commune: string | null | undefined): string | null {
  const c = (commune ?? "").replace(/\s+/g, " ").replace(/\s*\((VD|GE|FR|NE|VS|JU|BE)\)\s*$/i, "").replace(/\s+,/g, ",").trim();
  return c || null;
}

/**
 * La commune figure-t-elle déjà dans l'adresse ? Seulement comme un nom entier, en fin d'adresse (« …, Marly ») ou après un
 * code postal (« 1723 Marly ») : « Jaunpassstrasse 26 » ne contient pas « Jaun », « Chemin de Marly 3 » ne dit pas où il est.
 */
function communeDansAdresse(adresse: string, commune: string) {
  const nom = commune.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const mot = `(?<![\\p{L}\\d-])${nom}(?![\\p{L}\\d-])`;
  return new RegExp(`${mot}\\s*$`, "iu").test(adresse) || new RegExp(`\\d{4}\\s+${mot}`, "iu").test(adresse);
}

/** « Route de Bourguillon 4, Marly, FR », sans répéter la commune quand l'adresse la contient déjà. */
export function adresseEtLieu(adresse: string | null | undefined, commune: string | null | undefined, canton: string | null | undefined) {
  const brute = (adresse ?? "").replace(/\s+/g, " ").replace(/\s+,/g, ",").trim();
  // « route de la Maladière 38 » s'écrit avec une majuscule en tête de ligne.
  const a = brute.charAt(0).toLocaleUpperCase("fr-CH") + brute.slice(1);
  const c = communePropre(commune);
  const avecCommune = c && communeDansAdresse(a, c) ? null : c;
  return [a || null, avecCommune, canton || null].filter(Boolean).join(", ") || null;
}

/** Un numéro suisse lisible : « +41223627948 » → « +41 22 362 79 48 », « 0223627948 » → « 022 362 79 48 » ; sinon tel quel. */
export function telephoneLisible(tel: string): string {
  const brut = tel.replace(/[\s./-]/g, "");
  let m = /^(?:\+|00)41(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(brut);
  if (m) return `+41 ${m[1]} ${m[2]} ${m[3]} ${m[4]}`;
  m = /^0(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(brut);
  if (m) return `0${m[1]} ${m[2]} ${m[3]} ${m[4]}`;
  return tel.trim();
}

// ——— La promesse : le nombre d'une étape est le nombre de ses lignes ———

/** Les lignes d'une étape, dans l'ordre de la lecture : celles que la page montre sous le nombre de l'étape. */
export function lignesDeLEtape(page: { lignes: readonly LigneChantier[] }, etape: Etape): LigneChantier[] {
  return page.lignes.filter((l) => l.etape === etape);
}

/**
 * Nouveau, partagé comme à l'écran : les appels d'offres à décider, puis tout le reste à trier. Chaque ligne de Nouveau est
 * montrée une fois et une seule, même si la base en mettait une dans aucune des deux listes ou dans les deux.
 */
export function partagerNouveau(lignes: readonly LigneChantier[]) {
  const aDecider = lignes.filter((l) => l.listes.includes("offres_a_decider"));
  const decider = new Set(aDecider.map((l) => l.cle));
  return { aDecider, aTrier: lignes.filter((l) => !decider.has(l.cle)) };
}

/**
 * Le rangement de la page Chantiers, d'une lecture du rail : les lignes de chaque étape (dans l'ordre de la lecture) et Nouveau
 * partagé en « à décider » et « à trier ». C'est ce que la page montre, au téléphone comme dans les colonnes.
 */
export function rangerChantiers(page: { lignes: readonly LigneChantier[] }) {
  const parEtape = Object.fromEntries(ETAPES.map((e) => [e.code, lignesDeLEtape(page, e.code)])) as Record<Etape, LigneChantier[]>;
  return { parEtape, nouveau: partagerNouveau(parEtape.nouveau) };
}

/**
 * Les étapes dont le nombre (chiffres.etapes) diffère des lignes montrées, pour une lecture entière du rail (suite fausse) ;
 * vide si tout concorde. Une lecture coupée ne se juge pas (la page le dit à l'écran).
 */
export function ecartsEtapes(page: { suite: boolean; lignes: readonly LigneChantier[]; chiffres: { etapes: Record<Etape, number> }; totalSuivisDevis?: number }): { etape: Etape; nombre: number; lignes: number }[] {
  if (page.suite) return [];
  const rangement = rangerChantiers(page);
  return ETAPES.flatMap((e) => {
    const lignes = rangement.parEtape[e.code].length;
    const nombre = e.code === "devis" ? page.totalSuivisDevis ?? page.chiffres.etapes.devis : page.chiffres.etapes[e.code];
    return lignes === nombre ? [] : [{ etape: e.code, nombre, lignes }];
  });
}

// ——— Ce que dit une ligne ———

const JOURS_COURTS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];

/** « demain », « après-demain », sinon « mar. 17 nov. » ; null si le jour est illisible. */
export function jourCourt(jour: string | null | undefined, aujourdhui: string) {
  const ecart = ecartJours(aujourdhui, jour);
  if (ecart === null || !jour) return null;
  if (ecart >= 0 && ecart <= 2) return jourRelatif(jour, aujourdhui);
  const d = new Date(`${jour}T12:00:00Z`);
  return `${JOURS_COURTS[d.getUTCDay()]} ${d.getUTCDate()} ${MOIS_COURTS[d.getUTCMonth()]}`;
}

/**
 * La prochaine échéance réelle d'une ligne, celle qui la range dans la liste (la base trie sur elle) : « Questions d'ici mar.
 * 17 nov. », « Offre à rendre le mar. 8 déc. à 12 h », « Fin d'enquête le mer. 25 nov. », « Relancer le … ». presse : d'ici
 * après-demain (ou passée). null sans échéance lisible (ces lignes viennent à la fin).
 */
export function echeanceLigne(l: Pick<LigneChantier, "echeance" | "delaiOffreJour" | "delaiOffreHeure">, aujourdhui: string): { texte: string; presse: boolean } | null {
  const e = l.echeance;
  if (!e) return null;
  const ecart = ecartJours(aujourdhui, e.jour);
  const quand = jourCourt(e.jour, aujourdhui);
  if (ecart === null || !quand) return null;
  const presse = ecart <= 2;
  const relatif = ecart >= 0 && ecart <= 2;
  const le = relatif ? quand : `le ${quand}`;
  switch (e.type) {
    case "questions":
      return { texte: `Questions d'ici ${quand}`, presse };
    case "offre": {
      const h = heureDelaiOffre(l);
      return { texte: `Offre à rendre ${le}${h ? (h === "avant minuit" ? " avant minuit" : ` à ${h.replace(/ 00$/, "")}`) : ""}`, presse };
    }
    case "fin_enquete":
      return { texte: `Fin d'enquête ${le}`, presse };
    case "relance":
      return { texte: `Relancer ${le}`, presse };
    default:
      return null;
  }
}

/**
 * Gardé : l'action à faire, en ton neutre (« Lettre à compléter », « Trouver à qui écrire », « Offre à préparer ») ; « prêt »
 * en vert quand il n'y a plus qu'à relire ; l'orange seulement quand l'échéance de la ligne presse (d'ici après-demain) ou que
 * le délai est passé. La cause commune (« vos coordonnées ») est dite une fois, en tête de liste (bannieresGarde).
 */
export function actionGarde(l: LigneChantier, aujourdhui: string): { texte: string; ton: Ton } {
  const offre = l.sorte === "appel_offres";
  const quoi = offre ? "Offre" : "Lettre";
  const presse = echeanceLigne(l, aujourdhui)?.presse ?? false;
  const neutre = (texte: string): { texte: string; ton: Ton } => ({ texte, ton: presse ? "presse" : "neutre" });
  if (l.blocage === "delai_passe") return { texte: "Délai manqué", ton: "presse" };
  // « Personne n'a répondu » (migration 20261116190000) : un rappel à faire, à sa date ; jamais « à relire ».
  if (l.sousEtat === "a_rappeler") return texteARappeler(l, aujourdhui);
  if (l.sousEtat === "a_poster") return { texte: "Lettre imprimée, à poster", ton: "pret" };
  const poste = lettreParLaPoste(l);
  if (poste) return { texte: MOTS_POSTE[poste], ton: "pret" };
  if (pretARelire(l)) return { texte: `${quoi} prête à relire`, ton: "pret" };
  const m = l.lettre?.manques;
  if (m?.destinataire) return neutre("Trouver à qui écrire");
  if (m && (m.fiche > 0 || m.texte > 0)) return neutre(`${quoi} à compléter`);
  switch (l.blocage) {
    case "en_redaction":
      // Un seul mot pour une rédaction en file ou en cours, partout : « se rédige ».
      return neutre(`${offre ? "L'offre" : "La lettre"} se rédige`);
    case "erreur_redaction":
      return neutre("La rédaction a échoué : à relancer");
    case "sans_destinataire":
      return neutre("Trouver à qui écrire");
    case "fiche_incomplete":
    case "infos_manquantes":
    case "texte_vide":
      return neutre(`${quoi} à compléter`);
    default:
      break;
  }
  if (l.questionsAEnvoyer) return { texte: "Questions prêtes à poser", ton: "pret" };
  return neutre(`${quoi} à préparer`);
}

/**
 * Les causes communes des gardés, dites une fois en tête de liste : une entreprise dont les coordonnées manquent à plusieurs
 * lettres ou offres (« Complétez une fois les coordonnées de Menuiserie : 2 offres en ont besoin »). L'entreprise est celle de
 * la lettre qui donne son étape à la ligne (entreprisesDesLettres : identifiant de la lettre → entreprise) ; inconnue, la ligne
 * ne compte que si elle ne concerne qu'une entreprise. offres : combien sont des offres (le mot juste : « offres »,
 * « lettres », « lettres et offres »). debloque : c'est tout ce qui leur manque. Dans l'ordre des lignes.
 */
export function bannieresGarde(
  lignes: readonly LigneChantier[],
  entreprisesDesLettres: Readonly<Record<string, string>> = {},
): { companyId: string; n: number; offres: number; debloque: boolean }[] {
  const parEntreprise = new Map<string, { n: number; offres: number; debloque: boolean }>();
  for (const l of lignes) {
    const m = l.lettre?.manques;
    if (!m || m.fiche <= 0) continue;
    const c = entreprisesDesLettres[l.lettre!.id] ?? (l.entreprises.length === 1 ? l.entreprises[0] : null);
    if (!c) continue;
    const seule = !m.destinataire && m.texte === 0;
    const b = parEntreprise.get(c) ?? { n: 0, offres: 0, debloque: true };
    parEntreprise.set(c, { n: b.n + 1, offres: b.offres + (l.lettre!.sorte === "offre" ? 1 : 0), debloque: b.debloque && seule });
  }
  return [...parEntreprise].map(([companyId, b]) => ({ companyId, ...b }));
}

/**
 * « 1 offre se débloque », « 3 lettres en ont besoin », « 2 lettres et offres en ont besoin » : le mot juste selon ce qui
 * attend les coordonnées (offres : combien de ces n sont des offres).
 */
export function besoinFiche(n: number, offres: number, debloque: boolean, entreprise?: string | null) {
  const mot = offres === n ? "offre" : offres === 0 ? "lettre" : null;
  const quoi = mot ? `${n} ${mot}${n > 1 ? "s" : ""}` : `${n} lettres et offres`;
  // Les mêmes mots qu'Aujourd'hui (« Dont 5 offres qui attendent vos coordonnées ») ; deux lignes au plus dans une colonne.
  const qui = entreprise ? `les coordonnées ${deNom(entreprise)}` : "vos coordonnées";
  return `${quoi} ${n > 1 ? "attendent" : "attend"} ${qui}${debloque ? ", rien d'autre" : ""}`;
}

/**
 * « Prête à relire » seulement pour la lettre qui donne son étape à la ligne (l.lettre) : la base met a_relire dès qu'une
 * lettre du chantier est prête, même si celle de la ligne (une autre entreprise) attend encore quelque chose (B7).
 */
export function pretARelire(l: Pick<LigneChantier, "aRelire" | "lettre">) {
  const m = l.lettre?.manques;
  return l.aRelire && !(m && (m.destinataire || m.fiche > 0 || m.texte > 0));
}

/**
 * Une lettre par la poste (canal courrier, celle qui donne son étape à la ligne) : « a_mettre » quand elle est complète et pas
 * encore au courrier (« Mettre au courrier à poster », sur la page de la lettre), « a_poster » quand elle est dans le courrier
 * à poster (prête). null : pas par la poste, ou il lui manque encore quelque chose (les textes d'avant le disent).
 */
export function lettreParLaPoste(l: Pick<LigneChantier, "lettre" | "brouillons">): "a_mettre" | "a_poster" | null {
  const b = l.lettre ? l.brouillons.find((x) => x.id === l.lettre!.id) : undefined;
  if (!b || b.canal !== "courrier" || b.statut === "envoye" || b.statut === "ignore") return null;
  if (b.statut === "pret") return "a_poster";
  const m = l.lettre?.manques;
  return m && (m.destinataire || m.fiche > 0 || m.texte > 0) ? null : "a_mettre";
}

/**
 * « À rappeler le vendredi 20 novembre » : un appel où personne n'a répondu (sous-état a_rappeler du rail), à
 * sa date de rappel (relance_on) ; orange quand elle est passée ou que c'est aujourd'hui ; sans date : « À rappeler ».
 */
export function texteARappeler(l: Pick<LigneChantier, "relance">, aujourdhui: string): { texte: string; ton: Ton } {
  const ecart = ecartJours(aujourdhui, l.relance);
  if (ecart !== null && ecart < 0) return { texte: "À rappeler, la date est passée", ton: "presse" };
  // Partout la même forme (étape 9, N7) : le jour et la date, jamais « demain » ici et « dans 2 jours » là.
  const le = l.relance ? jourLong(l.relance) : null;
  return { texte: le ? `À rappeler le ${le}` : "À rappeler", ton: ecart === 0 ? "presse" : "neutre" };
}

/** Les mots d'une lettre par la poste : jamais « Envoyer » ni « Relire » pour une lettre qui part par le courrier. */
export const MOTS_POSTE = { a_mettre: "Mettre au courrier à poster", a_poster: "À poster" } as const;

export type Ton = "pret" | "presse" | "bloque" | "neutre";

/** « vendredi 20 novembre » dit court : « aujourd'hui », « demain », « après-demain », sinon « le 20 novembre ». */
export function quandCourt(jour: string | null | undefined, aujourdhui: string) {
  const ecart = ecartJours(aujourdhui, jour);
  if (ecart === null) return null;
  if (ecart >= 0 && ecart <= 2) return jourRelatif(jour, aujourdhui);
  const m = jourMois(jour);
  return m ? `le ${m}` : null;
}

const MOIS_COURTS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

/** Le délai d'une offre, très court, pour la droite d'une ligne : « Demain 12 h », « 8 déc. 12 h », « 2 déc. 23 h 59 ». */
export function delaiTresCourt(l: Pick<LigneChantier, "delaiOffreJour" | "delaiOffreHeure">, aujourdhui: string) {
  const jour = jourDelaiOffre(l);
  const ecart = ecartJours(aujourdhui, jour);
  if (!jour || ecart === null) return null;
  const quand = ecart >= 0 && ecart <= 2 ? majuscule(jourRelatif(jour, aujourdhui) ?? "") : `${Number(jour.slice(8, 10))} ${MOIS_COURTS[Number(jour.slice(5, 7)) - 1]}`;
  if (l.delaiOffreHeure?.startsWith("24:00")) return `${quand} minuit`;
  const m = /^(\d{2}):(\d{2})/.exec(l.delaiOffreHeure ?? "");
  if (!m) return quand;
  return `${quand} ${Number(m[1])} h${m[2] === "00" ? "" : ` ${m[2]}`}`;
}

/** « à rendre demain à 12 h 00 », « à rendre le 20 novembre avant minuit » ; null sans délai lisible. */
export function aRendre(l: Pick<LigneChantier, "delaiOffreJour" | "delaiOffreHeure">, aujourdhui: string) {
  const quand = quandCourt(jourDelaiOffre(l), aujourdhui);
  if (!quand) return null;
  const h = heureDelaiOffre(l);
  return `à rendre ${quand}${h ? (h === "avant minuit" ? " avant minuit" : ` à ${h}`) : ""}`;
}

/**
 * Ce qui est prêt ou ce qui bloque un chantier gardé, en clair : « Lettre prête », « Il manque à qui écrire », « Il manque vos
 * coordonnées », « Offre à préparer, à rendre vendredi », « Délai passé », « Lettre en rédaction ». Le blocage vient de la
 * base (une ligne n'en porte qu'un) ; ce qui manque à la lettre, de la base aussi (lettre.manques).
 */
export function etatGarde(l: LigneChantier, aujourdhui: string, avecDelai = true, court = false): { texte: string; ton: Ton } {
  const offre = l.sorte === "appel_offres";
  // Le délai est dit à côté (liste : à droite ; page : sa ligne « quand ça ferme ») : on ne le répète pas.
  const rendre = offre && avecDelai ? aRendre(l, aujourdhui) : null;
  const ecart = offre ? ecartJours(aujourdhui, jourDelaiOffre(l)) : null;
  const pressant = ecart !== null && ecart <= 2;
  if (l.blocage === "delai_passe") return { texte: "Délai manqué", ton: "bloque" };
  if (l.sousEtat === "a_rappeler") return texteARappeler(l, aujourdhui);
  const poste = lettreParLaPoste(l);
  if (poste) return { texte: MOTS_POSTE[poste], ton: "pret" };
  if (pretARelire(l)) return { texte: offre ? `Offre prête${rendre ? `, ${rendre}` : ""}` : "Lettre prête à relire", ton: "pret" };
  // Lettre imprimée pour la poste : elle attend d'être postée (« C'est posté »), quoi que dise son destinataire.
  if (l.sousEtat === "a_poster") return { texte: "Lettre imprimée, à poster", ton: "pret" };
  // court : la forme des colonnes étroites de l'ordinateur (deux lignes au plus) : « Manque : coordonnées, informations ».
  const manque = court ? manquesCourt(l.lettre?.manques) : manquesEnClair(l.lettre?.manques);
  if (manque) return { texte: rendre ? `${manque}, ${rendre}` : manque, ton: pressant ? "presse" : "bloque" };
  switch (l.blocage) {
    case "en_redaction":
      return { texte: offre ? "L'offre se rédige" : "La lettre se rédige", ton: "neutre" };
    case "erreur_redaction":
      return { texte: "La rédaction a échoué : à relancer", ton: "bloque" };
    case "lettre_a_preparer":
      return { texte: offre ? `Offre à préparer${rendre ? `, ${rendre}` : ""}` : "Lettre à préparer", ton: pressant ? "presse" : "neutre" };
    case null:
      break;
    default: {
      const mot = motBlocage(l);
      if (mot) return { texte: rendre ? `${mot}, ${rendre}` : mot, ton: pressant ? "presse" : "bloque" };
    }
  }
  if (l.questionsAEnvoyer) return { texte: "Questions prêtes à poser", ton: "pret" };
  return { texte: offre ? `Offre à préparer${rendre ? `, ${rendre}` : ""}` : "Lettre à préparer", ton: pressant ? "presse" : "neutre" };
}

/** Ce qui manque à une lettre, en peu de mots (colonnes étroites) : « Manque : à qui écrire, coordonnées, informations » ; null si rien. */
export function manquesCourt(m: { destinataire: boolean; fiche: number; texte: number } | null | undefined) {
  if (!m) return null;
  const parties = [m.destinataire ? "à qui écrire" : null, m.fiche > 0 ? "coordonnées" : null, m.texte > 0 ? "informations" : null].filter(
    Boolean,
  );
  return parties.length > 0 ? `Manque : ${parties.join(", ")}` : null;
}

/**
 * Comment c'est parti : « Lettre postée », « Lettre envoyée par e-mail », « Appel passé » ; pour un appel d'offres, ce qui part
 * est la liste des questions à l'adjudicateur (« Questions envoyées par e-mail »).
 */
function commentParti(envoiPar: string | null, offre = false) {
  if (offre && envoiPar !== "telephone") return envoiPar === "courrier" ? "Questions postées" : envoiPar ? "Questions envoyées par e-mail" : "Questions envoyées";
  switch (envoiPar) {
    case "courrier":
      return "Lettre postée";
    case "telephone":
      return "Appel passé";
    case "app":
    case "messagerie":
    case "email":
      return "Lettre envoyée par e-mail";
    default:
      return "Lettre envoyée";
  }
}

/**
 * Un chantier contacté : ce qui est parti et quand (« Lettre postée le 12 novembre à P18 architecture »), et la relance
 * (« Relance à faire » en couleur, sinon « Relancer le 1er décembre »).
 */
export function etatContacte(l: LigneChantier, aujourdhui: string): { parti: string; relance: { texte: string; ton: Ton } | null } {
  const quand = quandCourt(jourZurich(l.entreLe), aujourdhui);
  const a = l.architecte?.trim();
  const parti = [commentParti(l.envoiPar, l.sorte === "appel_offres"), quand, a ? `à ${a}` : null].filter(Boolean).join(" ");
  if (l.sousEtat === "reponse") return { parti, relance: { texte: "A répondu", ton: "pret" } };
  if (l.sousEtat === "visite") return { parti, relance: { texte: "Visite prévue", ton: "pret" } };
  if (l.relanceAFaire || l.blocage === "relance_due") return { parti, relance: { texte: "Relance à faire", ton: "presse" } };
  const r = quandCourt(l.relance, aujourdhui);
  if (r) return { parti, relance: { texte: `Relancer ${r}`, ton: "neutre" } };
  return { parti, relance: l.blocage === "relance_a_dater" ? { texte: "Pas de date de relance", ton: "bloque" } : null };
}

/** Un devis : son état en clair (« Prêt à envoyer », « Il manque 1 prix », « Envoyé le 12 novembre », « Ouvert par le client »). */
export function etatDevis(l: LigneChantier, aujourdhui: string): { texte: string; ton: Ton } {
  const d = l.devis;
  // Un devis abandonné peut rester joint à un dépôt ou à un devis déclaré depuis la lettre.
  const statut = l.sousEtat === "offre_deposee" || l.sousEtat === "devis_note" ? l.sousEtat : d?.statut ?? l.sousEtat;
  const quand = quandCourt(jourZurich(l.entreLe), aujourdhui);
  switch (statut) {
    // Migration 20261117510000 : les plans se préparent avant la lecture (neutre), ou leur préparation a échoué (bloquant) ;
    // les mots de la page du devis (lectureDuDevis).
    case "preparation":
      return { texte: "Les plans se préparent", ton: "neutre" };
    case "erreur_preparation":
      return { texte: "La préparation des plans a échoué", ton: "bloque" };
    case "lecture":
      return { texte: "Lecture des plans en cours", ton: "neutre" };
    case "erreur_lecture":
      return { texte: "La lecture des plans a échoué", ton: "bloque" };
    case "a_completer":
      return { texte: ilManquePrix(Math.max(1, d?.prixManquants ?? l.prixManquants)), ton: "presse" };
    case "pret":
      return { texte: "Prêt à envoyer", ton: "presse" };
    // Migration 20261117210000 : corrigé depuis l'envoi (le lien du client ne vaut plus), ou e-mail pas encore confirmé.
    case "a_renvoyer":
      return { texte: "Corrigé, à renvoyer", ton: "presse" };
    case "envoi_en_suspens":
      return { texte: "Envoi à confirmer", ton: "presse" };
    case "envoye":
      return { texte: quand ? `Envoyé ${quand}` : "Envoyé", ton: "neutre" };
    case "lu":
      return { texte: "Ouvert par le client", ton: "pret" };
    case "signe":
      return { texte: quand ? `Signé ${quand}` : "Signé", ton: "pret" };
    // Lot 8 : une offre gagnée ou une lettre notée « C'est signé » (sans devis) : sous_etat « gagne » de la base.
    case "gagne":
      return { texte: `${l.sorte === "appel_offres" ? "Offre gagnée" : "Signé"}${quand ? ` ${quand}` : ""}`, ton: "pret" };
    case "perdu":
      return { texte: "Perdu", ton: "neutre" };
    case "devis_note":
      return { texte: "Devis signalé comme envoyé", ton: "neutre" };
    // Lot 4 : une offre d'appel d'offres déposée (offre_deposer) range le chantier en Devis : on attend la décision.
    case "offre_deposee":
      return { texte: `Offre déposée${quand ? ` ${quand}` : ""}, en attente de la décision`, ton: "neutre" };
    default:
      return { texte: motBlocage(l) ?? "Devis en cours", ton: "neutre" };
  }
}

/** Le nom d'une ligne : la commune, sinon le client, sinon le titre. */
export function nomLigne(l: Pick<LigneChantier, "commune" | "client" | "titre" | "sorte">) {
  // Le lieu d'abord, partout (devis compris) ; le client vient ensuite, sur la ligne grise.
  return l.commune ?? nomClient(l.client) ?? l.titre ?? (l.sorte === "devis_plans" ? "Devis" : "Chantier");
}

/** Adresse de la page d'un chantier ; une ligne de devis sans chantier ouvre son devis (page v4, lot 5). */
export function lienChantier(
  l: Pick<LigneChantier, "projectId" | "quoteId" | "entreprises">,
  depuis?: string | null,
  entreprise?: string | null,
  filtres?: Partial<FiltresChantiers>,
) {
  if (l.projectId) return avecEntreprise(`/chantiers/${l.projectId}${depuis ? `?depuis=${depuis}` : ""}`, entreprise, filtres);
  if (l.quoteId) return lienDuDevis(l.quoteId, depuis);
  return null;
}

/**
 * L'adresse d'un chantier ouvert depuis une liste montrée par un lien ?entreprise= (récapitulatif) : le lien suit, pour que la
 * page du chantier montre la même entreprise que la liste (une seule vérité par écran, § 2.9 : sans changer le choix de
 * l'appareil). Le type et la note permettent de revenir à la sélection sans historique.
 */
export function avecEntreprise(href: string, entreprise: string | null | undefined, filtres: Partial<FiltresChantiers> = {}): string {
  if (!href.startsWith("/chantiers/") || (!entreprise && !filtres.type && !filtres.note)) return href;
  const params = new URLSearchParams(parametresFiltres(filtres));
  if (entreprise) params.set("entreprise", entreprise);
  return `${href}${href.includes("?") ? "&" : "?"}${params}`;
}

// ——— La page d'un chantier ———

/** Sorte d'un chantier dite au début de la phrase d'état. */
function sorteEnClair(l: Pick<LigneChantier, "sorte">) {
  return l.sorte === "appel_offres" ? "Appel d'offres" : l.sorte === "devis_plans" ? "Devis sur plans" : "Mise à l'enquête";
}

/** Ce qu'on sait de la décision enregistrée (project_triage), pour la phrase d'un chantier hors des étapes. */
export type DecisionLue = { decision: string; raison: string | null; jusqua: string | null; permis: boolean } | null;

/**
 * La phrase qui dit l'état du chantier, en haut de sa page : « Appel d'offres, ferme demain à 12 h 00, pas encore décidé »,
 * « Gardé pour Charpente, lettre prête à relire », « Lettre postée le 12 novembre, relance à faire », « Écarté : trop loin ».
 * noms : les noms courts des entreprises de la ligne.
 */
export function phraseEtat(
  l: LigneChantier,
  aujourdhui: string,
  noms: string,
  decision: DecisionLue = null,
  raison: (code: string) => string | null = () => null,
  /** Le délai est déjà dit en pastille juste dessous : la phrase ne le répète pas (une fois en haut, une fois dans le détail). */
  sansDelai = false,
): string {
  const offre = l.sorte === "appel_offres";
  if (l.etape === "nouveau") {
    // Encore dans Nouveau alors qu'une entreprise a décidé (« Toutes ») : c'est pour les autres qu'il reste à trier.
    const pasEncore = (mot: string) => (decision ? `${mot} pour les autres entreprises` : mot);
    if (sansDelai) return [sorteEnClair(l), pasEncore(offre ? "pas encore décidé" : "pas encore trié")].filter(Boolean).join(", ");
    if (offre) {
      const quand = quandCourt(jourDelaiOffre(l), aujourdhui);
      const h = heureDelaiOffre(l);
      const ferme = quand ? `ferme ${quand}${h ? (h === "avant minuit" ? " avant minuit" : ` à ${h}`) : ""}` : null;
      return [sorteEnClair(l), ferme, pasEncore("pas encore décidé")].filter(Boolean).join(", ");
    }
    const fin = quandCourt(l.finEnquete, aujourdhui);
    return [sorteEnClair(l), fin ? `fin de l'enquête ${fin}` : null, pasEncore("pas encore trié")].filter(Boolean).join(", ");
  }
  if (l.etape === "garde") {
    const etat = etatGarde(l, aujourdhui, false).texte;
    return `Gardé${noms ? ` pour ${noms}` : ""}, ${etat.charAt(0).toLowerCase()}${etat.slice(1)}`;
  }
  if (l.etape === "contacte") {
    const c = etatContacte(l, aujourdhui);
    return c.relance ? `${c.parti}, ${c.relance.texte.charAt(0).toLowerCase()}${c.relance.texte.slice(1)}` : c.parti;
  }
  if (l.etape === "devis") return `${majuscule(nomDevis(l).suite)} : ${etatDevis(l, aujourdhui).texte.toLowerCase()}`;
  if (l.etape === "signe") return `Signé${noms ? ` par ${noms}` : ""}`;
  switch (l.horsRail) {
    case "plus_tard": {
      const quand = decision?.jusqua ? quandCourt(decision.jusqua, aujourdhui) : null;
      return decision?.permis ? "Mis à plus tard : revient à trier quand le permis est délivré" : quand ? `Mis à plus tard : revient à trier ${quand}` : "Mis à plus tard";
    }
    case "mis_de_cote":
      // Le groupe « autre métier » est enregistré écarté, le groupe « sans personne à qui écrire » reporté : la phrase suit la
      // décision réellement enregistrée.
      if (decision?.decision === "ecarter") return "Écarté avec d'autres chantiers : pas notre métier";
      return decision?.permis
        ? "Mis de côté avec d'autres chantiers : il reviendra à trier quand le permis sera délivré"
        : decision?.jusqua
          ? `Mis de côté avec d'autres chantiers : il reviendra à trier ${quandCourt(decision.jusqua, aujourdhui) ?? "plus tard"}`
          : "Mis de côté avec d'autres chantiers";
    case "ecarte": {
      const r = decision?.raison ? raison(decision.raison) : null;
      return r ? `Écarté : ${r.toLowerCase()}` : "Écarté";
    }
    case "reserve":
      return `${sorteEnClair(l)}, pas encore à trier : le délai est encore loin`;
    case "delai_passe":
      return "Délai manqué : rien n'est parti à temps";
    case "clos":
      return offre ? "Appel d'offres fermé sans décision" : "Enquête terminée sans décision";
    case "perdu":
      return "Pas retenu";
    case "en_bloc":
      return `${sorteEnClair(l)}, à mettre de côté avec d'autres`;
    case "hors_metier":
      return "Appel d'offres : aucun lot du métier de l'entreprise choisie";
    default:
      return sorteEnClair(l);
  }
}

/**
 * Étape atteinte pour la progression (0 à 4), son arrêt éventuel (« Écarté », « Délai passé », « Perdu »), et les étapes
 * sautées : une étape franchie qui n'a pas eu lieu (un devis sans chantier gardé ni contacté) ne s'affiche jamais comme faite.
 * faits : ce qui a eu lieu (gardé : une décision « garder », une lettre ou une offre ; contacté : quelque chose est parti) ;
 * inconnus, rien n'est dit sauté.
 */
export function progression(
  l: Pick<LigneChantier, "etape" | "horsRail">,
  decision: DecisionLue = null,
  faits?: { garde: boolean; contacte: boolean },
): { etape: number; arret?: string; sautees: number[] } {
  const rang = ETAPES.findIndex((e) => e.code === l.etape);
  const sautees = (atteinte: number) => (faits ? [faits.garde ? null : 1, faits.contacte ? null : 2].filter((i): i is number => i !== null && i < atteinte) : []);
  if (rang >= 0) return { etape: rang, sautees: sautees(rang) };
  switch (l.horsRail) {
    case "ecarte":
      return { etape: 0, arret: "Écarté", sautees: [] };
    case "delai_passe":
      return { etape: 1, arret: "Délai manqué", sautees: [] };
    case "perdu":
      return { etape: 3, arret: "Perdu", sautees: sautees(3) };
    case "clos":
      return { etape: 0, arret: "Fermé", sautees: [] };
    case "plus_tard":
    case "mis_de_cote":
      return { etape: 0, arret: decision?.decision === "ecarter" ? "Écarté" : "Plus tard", sautees: [] };
    default:
      return { etape: 0, sautees: [] };
  }
}

/** Le titre court de l'en-tête d'une page de chantier : « Nouveau », « Gardé, Charpente », « Mis de côté ». */
export function titreEtat(l: Pick<LigneChantier, "etape" | "horsRail">, noms: string) {
  const etape = ETAPES.find((e) => e.code === l.etape);
  if (etape) return etape.code !== "nouveau" && noms ? `${etape.libelle}, ${noms}` : etape.libelle;
  return l.horsRail ? HORS_RAIL[l.horsRail] : "Chantier";
}

/**
 * Le délai qui compte, en pastille sous le titre quand il presse : la prochaine échéance réelle de la ligne (« Questions d'ici
 * demain », « Offre à rendre demain à 12 h », « Fin d'enquête demain »), la même que sur la ligne de la liste.
 */
export function delaiEnClair(l: LigneChantier, aujourdhui: string): { texte: string; presse: boolean } | null {
  const e = echeanceLigne(l, aujourdhui);
  if (!e || (ecartJours(aujourdhui, l.echeance?.jour) ?? -1) < 0) return null;
  return e;
}


/** Les raisons d'un écartement, avec les mots de l'écran (mêmes valeurs que le panneau « Écarter ? »). */
export const RAISONS_ECART: Record<string, string> = {
  trop_petit: "Trop petit",
  trop_loin: "Trop loin",
  pas_notre_metier: "Pas notre métier",
  deja_attribue: "Déjà attribué",
  carnet_plein: "Carnet de commandes plein",
  delai_trop_court: "Délai trop court",
};

/** Le geste principal de la page d'un chantier, en bas : celui qui fait l'étape suivante, avec les mots d'Aujourd'hui. */
export type ActionSuivante =
  | { sorte: "decider" }
  | { sorte: "ouvrir"; libelle: string; href: string; icone: "lettre" | "offre" | "relance" | "devis" | "appel" }
  | { sorte: "preparer"; libelle: string; companyId: string; href: string }
  | { sorte: "poste"; contactId: string }
  | { sorte: "redaction"; libelle: string }
  | { sorte: "reprendre" }
  | null;

/**
 * Le geste principal, d'après la ligne : Nouveau (ou pas encore décidé) : garder ou écarter ; gardé : relire, compléter ou
 * préparer la lettre ou l'offre, ou « C'est posté » ; contacté : préparer la relance ou ouvrir le suivi ; devis et signé :
 * ouvrir le devis ; mis à plus tard, de côté ou écarté : le remettre à trier ; délai passé, fermé, perdu : rien.
 * lettre : l'adresse de la lettre ou de l'offre à ouvrir ; preparer : l'entreprise dont on prépare la lettre (et son adresse).
 */
export function actionSuivante(
  l: LigneChantier,
  o: {
    lettre: string | null;
    devis: string | null;
    aPoster: string | null;
    preparer: { companyId: string; href: string } | null;
    /** Le serveur a jugé « Remettre à trier » possible (une décision du Tri, rien de parti). */
    reprise?: boolean;
    /** La lettre ou l'offre d'une entreprise de ce chantier se rédige (tâche lancée par « Garder » ou par un appui). */
    enRedaction?: boolean;
    /** La dernière rédaction de l'entreprise à préparer n'a pas abouti (panne) : le bouton propose de réessayer. */
    redactionEchouee?: boolean;
  },
): ActionSuivante {
  const offre = l.sorte === "appel_offres";
  if (l.etape === "nouveau") return { sorte: "decider" };
  if (l.horsRail === "reserve" || l.horsRail === "hors_metier" || l.horsRail === "en_bloc") return { sorte: "decider" };
  // Un chantier écarté sans décision du Tri (seulement une lettre mise de côté) n'a rien à défaire : pas de geste.
  if (l.horsRail === "plus_tard" || l.horsRail === "mis_de_cote" || l.horsRail === "ecarte") return o.reprise ? { sorte: "reprendre" } : null;
  if (l.etape === "garde") {
    if (l.sousEtat === "a_poster" && o.aPoster) return { sorte: "poste", contactId: o.aPoster };
    const icone = offre ? "offre" : "lettre";
    // Lettre par la poste : « Mettre au courrier à poster » se fait sur la page de la lettre ; une fois au courrier, la liste
    // du courrier à poster (le geste « Oui, postée » est là). Jamais « Envoyer » ni « Relire ».
    const poste = lettreParLaPoste(l);
    if (poste === "a_poster") return { sorte: "ouvrir", libelle: "Voir les lettres à imprimer", href: "/lettres-a-imprimer", icone: "lettre" };
    if (poste === "a_mettre" && o.lettre) return { sorte: "ouvrir", libelle: MOTS_POSTE.a_mettre, href: o.lettre, icone: "lettre" };
    if (pretARelire(l) && o.lettre) return { sorte: "ouvrir", libelle: offre ? "Relire l'offre" : "Relire la lettre", href: o.lettre, icone };
    if (l.lettre && o.lettre) {
      const enCours = l.blocage === "en_redaction" || l.blocage === "erreur_redaction";
      return { sorte: "ouvrir", libelle: enCours ? (offre ? "Ouvrir l'offre" : "Ouvrir la lettre") : offre ? "Compléter l'offre" : "Compléter la lettre", href: o.lettre, icone };
    }
    // Après une panne de la rédaction, le même geste, dit comme ce qu'il est : réessayer (l'avis de la barre dit la panne).
    if (o.preparer) {
      const libelle = o.redactionEchouee ? (offre ? "Réessayer l'offre" : "Réessayer la lettre") : offre ? "Préparer l'offre" : "Préparer la lettre";
      return { sorte: "preparer", libelle, ...o.preparer };
    }
    // Jamais « Préparer la lettre » pendant que l'IA l'écrit : le bouton le dit, et la page se relit jusqu'à la fin.
    if (o.enRedaction) return { sorte: "redaction", libelle: offre ? "L'offre se rédige…" : "La lettre se rédige…" };
    if (o.lettre) return { sorte: "ouvrir", libelle: offre ? "Ouvrir l'offre" : "Ouvrir la lettre", href: o.lettre, icone };
    return null;
  }
  if (l.etape === "contacte") {
    if (!o.lettre) return null;
    return l.relanceAFaire || l.blocage === "relance_due"
      ? { sorte: "ouvrir", libelle: "Préparer la relance", href: o.lettre, icone: "relance" }
      : { sorte: "ouvrir", libelle: "Ouvrir le suivi", href: o.lettre, icone: "lettre" };
  }
  if ((l.etape === "devis" || l.etape === "signe") && o.devis) return { sorte: "ouvrir", libelle: "Ouvrir le devis", href: o.devis, icone: "devis" };
  return null;
}
