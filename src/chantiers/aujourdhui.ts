import { appartient, BLOCAGES, ETAPES, type ChiffresDuJour, type Etape, type Groupe, type LigneChantier, type Manques } from "./rail";
import { phraseLettres, phraseLettresCourte, type Famille } from "@/lettres/vos-lettres";
import type { PageChantiers } from "./lecture";

// Écran Aujourd'hui (module pur) : la phrase du matin et le rangement des lignes d'une seule lecture de chantiers_page (le rail,
// liste nulle). Chaque nombre vient de chiffres ; chaque liste est filtrée sur ce que la base a mis dans la ligne (listes),
// jamais recalculée ici. Aucun mot maison : pas de liasse, de trou, de visa ni de sigle. Une date illisible ne s'affiche pas
// (les fonctions de date rendent null).

// ——— Dates ———

const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** Un jour AAAA-MM-JJ qui existe ; sinon null (un horodatage complet, une chaîne vide ou abîmée ne passent pas). */
function enDate(jour: string | null | undefined): Date | null {
  if (typeof jour !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(jour)) return null;
  const [a, m, j] = jour.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1, j));
  return d.getUTCFullYear() === a && d.getUTCMonth() === m - 1 && d.getUTCDate() === j ? d : null;
}

export function estJour(jour: string | null | undefined): jour is string {
  return enDate(jour) !== null;
}

/** Écart en jours entre deux jours AAAA-MM-JJ (b − a) ; null si l'un est illisible. */
export function ecartJours(a: string, b: string | null | undefined): number | null {
  const da = enDate(a);
  const db = enDate(b);
  return da && db ? Math.round((db.getTime() - da.getTime()) / 86_400_000) : null;
}

/** Le jour n jours plus tard (AAAA-MM-JJ). */
export function ajouterJours(jour: string, n: number) {
  const d = enDate(jour) ?? new Date(NaN);
  d.setUTCDate(d.getUTCDate() + n);
  return Number.isNaN(d.getTime()) ? jour : d.toISOString().slice(0, 10);
}

/** « 1er novembre », « 17 novembre » ; null si le jour est illisible. */
export function jourMois(jour: string | null | undefined) {
  const d = enDate(jour);
  if (!d) return null;
  const n = d.getUTCDate();
  return `${n === 1 ? "1er" : n} ${MOIS[d.getUTCMonth()]}`;
}

/** « dimanche 15 novembre » ; null si le jour est illisible. */
export function jourLong(jour: string | null | undefined) {
  const d = enDate(jour);
  return d ? `${JOURS[d.getUTCDay()]} ${jourMois(jour)}` : null;
}

/** « aujourd'hui », « demain », « après-demain », sinon « mardi 17 novembre » ; null si le jour est illisible. */
export function jourRelatif(jour: string | null | undefined, aujourdhui: string) {
  const ecart = ecartJours(aujourdhui, jour);
  if (ecart === null) return null;
  if (ecart === 0) return "aujourd'hui";
  if (ecart === 1) return "demain";
  if (ecart === 2) return "après-demain";
  return jourLong(jour);
}

/**
 * L'échéance dite de la même façon partout (phrase, lignes, pastilles) : « aujourd'hui », « d'ici demain », « d'ici
 * après-demain », « d'ici mardi 17 novembre » ; null si le jour est illisible.
 */
export function dIci(jour: string | null | undefined, aujourdhui: string) {
  const ecart = ecartJours(aujourdhui, jour);
  if (ecart === null) return null;
  if (ecart <= 0) return "aujourd'hui";
  return `d'ici ${jourRelatif(jour, aujourdhui)}`;
}

const HEURE = new Intl.DateTimeFormat("fr-CH", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/Zurich" });
const JOUR_ZURICH = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Zurich" });

function enInstant(instant: string | null | undefined) {
  if (typeof instant !== "string" || !instant.includes("T")) return null;
  const d = new Date(instant);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Heure de Zurich d'un instant ISO : « 12 h 00 » ; null si l'instant est illisible. */
export function heure(instant: string | null | undefined) {
  const d = enInstant(instant);
  if (!d) return null;
  const parts = HEURE.formatToParts(d);
  const h = parts.find((p) => p.type === "hour")?.value;
  const m = parts.find((p) => p.type === "minute")?.value;
  return h && m ? `${Number(h)} h ${m}` : null;
}

/** Jour de Zurich d'un instant ISO (AAAA-MM-JJ) ; null si l'instant est illisible. */
export function jourZurich(instant: string | null | undefined) {
  const d = enInstant(instant);
  return d ? JOUR_ZURICH.format(d) : null;
}

/** Jour du délai d'offre (delaiOffreJour, rendu par la base à l'heure de Zurich) ; null s'il manque ou est illisible. delaiOffre
 * est un horodatage : il ne se lit jamais comme un jour. */
export function jourDelaiOffre(l: Pick<LigneChantier, "delaiOffreJour">) {
  return estJour(l.delaiOffreJour) ? l.delaiOffreJour : null;
}

/**
 * Heure du délai d'offre (delaiOffreHeure, « 12:00 ») : « 12 h 00 ». Une offre due à minuit pile arrive avec le jour d'avant
 * et « 24:00 » : « avant minuit ». null si l'heure manque ou est illisible.
 */
export function heureDelaiOffre(l: Pick<LigneChantier, "delaiOffreHeure">) {
  if (l.delaiOffreHeure?.startsWith("24:00")) return "avant minuit";
  const m = /^(\d{2}):(\d{2})/.exec(l.delaiOffreHeure ?? "");
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  // « 12 h », jamais « 12 h 00 » : la même écriture partout (lignes, page, phrases).
  return m[2] === "00" ? `${Number(m[1])} h` : `${Number(m[1])} h ${m[2]}`;
}

/** « Demain à 12 h 00 », « Après-demain avant minuit », « Demain » ; null si le jour est illisible. */
export function quandDelaiOffre(l: Pick<LigneChantier, "delaiOffreJour" | "delaiOffreHeure">, aujourdhui: string) {
  const quand = jourRelatif(jourDelaiOffre(l), aujourdhui);
  if (!quand) return null;
  const h = heureDelaiOffre(l);
  return majuscule(!h ? quand : h === "avant minuit" ? `${quand} avant minuit` : `${quand} à ${h}`);
}

// ——— Nombres et mots ———
// Les nombres s'écrivent en chiffres partout (phrase et cartes) : le patron lit le même nombre au même endroit.


export function majuscule(texte: string) {
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

/** « Chauffage », « Chauffage et Charpente », « Chauffage, Plâtrerie et Charpente ». */
export function listeNoms(noms: readonly string[]) {
  if (noms.length <= 1) return noms[0] ?? "";
  return `${noms.slice(0, -1).join(", ")} et ${noms[noms.length - 1]}`;
}

/** Nombre dans la phrase : en chiffres, comme dans les cartes (« 5 appels d'offres », « 1 après-demain »). */
export function nombreEnLettres(n: number, ...[]: [feminin?: boolean]) {
  return String(n);
}

/** Nombre en début de phrase : en chiffres aussi (« 68 nouveaux chantiers », « 1 offre »). */
export function nombreDebut(n: number, ...[]: [feminin?: boolean]) {
  return String(n);
}

/** Lettres, offres, ou les deux, d'après les lignes ; la base compte n chantiers. */
export type Sortes = { lettres: number; offres: number };

/** Sortes des lignes : un appel d'offres donne une offre, le reste une lettre. */
export function sortesDe(lignes: readonly Pick<LigneChantier, "sorte">[]): Sortes {
  const offres = lignes.filter((l) => l.sorte === "appel_offres").length;
  return { offres, lettres: lignes.length - offres };
}

/** « neuf lettres et offres », « une lettre », « deux offres » (sans majuscule). */
export function lettresEtOffres(n: number, sortes: Sortes | null) {
  const nombre = nombreEnLettres(n, true);
  // Sortes lues sur des lignes qui ne font pas le compte (page coupée) : le mot général.
  const sures = sortes && sortes.lettres + sortes.offres === n ? sortes : null;
  if (sures && sures.offres === 0) return `${nombre} lettre${n > 1 ? "s" : ""}`;
  if (sures && sures.lettres === 0) return `${nombre} offre${n > 1 ? "s" : ""}`;
  return n === 1 ? `${nombre} lettre ou offre` : `${nombre} lettres et offres`;
}

/** Nom du client tel qu'il est publié, sans le tiret ou la virgule qui traîne à la fin (« Marie Exemple - »). */
export function nomClient(client: string | null | undefined) {
  const net = (client ?? "").replace(/[\s,;:\-–—]+$/u, "").trim();
  return net || null;
}

/** Ce qui bloque une lettre ou un devis, dit avec les mots de l'écran (les mêmes dans la phrase, les lignes et les tuiles). */
export function motBlocage(l: Pick<LigneChantier, "blocage" | "prixManquants"> & Partial<Pick<LigneChantier, "sorte">>): string | null {
  switch (l.blocage) {
    case null:
      return null;
    // Les mêmes mots que Chantiers : un appel d'offres a une offre à préparer, pas une lettre.
    case "lettre_a_preparer":
      return l.sorte === "appel_offres" ? "Offre à préparer" : "Lettre à préparer";
    case "sans_destinataire":
      return "Il manque à qui écrire";
    case "infos_manquantes":
    case "texte_vide":
      return "Il manque des informations";
    case "fiche_incomplete":
      return "Il manque vos coordonnées";
    case "prix_manquant":
      return ilManquePrix(Math.max(1, l.prixManquants));
    default:
      return BLOCAGES[l.blocage];
  }
}

/** « Il manque 1 prix », « Il manque 3 prix » (lot 5, maquette validée) : les mêmes mots partout (lignes, tuiles, page du devis). */
export function ilManquePrix(n: number) {
  return `Il manque ${n} prix`;
}

/** Le montant d'un devis qui attend encore un prix : « CHF 136.80 HT pour l'instant ». */
export function montantProvisoire(montant: string, aCompleter: boolean) {
  return aCompleter ? `${montant} HT pour l'instant` : `${montant} HT`;
}

/** Les groupes à mettre de côté, avec les mots de l'écran. */
export const MOTS_GROUPE: Record<Exclude<Groupe, "installateur">, { libelle: string; court: string }> = {
  sans_contact: { libelle: "Personne à qui écrire pour l'instant", court: "sans personne à qui écrire" },
  autre_metier: { libelle: "Pas pour vos entreprises", court: "pas pour vos entreprises" },
};

// ——— La phrase du matin ———

/** fort : en gras ; nom : un nom propre (jamais mis en minuscule derrière le nom de l'entreprise). */
export type Morceau = { texte: string; fort?: boolean; nom?: boolean; entreprise?: boolean };
/**
 * Une phrase courte, en morceaux. secondaire : ce qui suit l'essentiel (questions, lettres bloquées, devis, relances), dit plus
 * petit sous les phrases principales (appels d'offres, offres, clients, à trier, à relire).
 */
export type Phrase = Morceau[] & { secondaire?: boolean; urgente?: boolean };

function secondaire(morceaux: Morceau[]): Phrase {
  return Object.assign(morceaux, { secondaire: true as const });
}

/** Les devis dans la phrase du matin (lot 5) : à envoyer, à compléter, à relancer, et les envois à confirmer. */
export type DevisDuMatin = {
  aEnvoyer: number;
  clientAEnvoyer: string | null;
  aCompleter: number;
  completer: { client: string | null; prix: number } | null;
  aRelancer: number;
  aConfirmer: number;
  clientAConfirmer: string | null;
};

export type DonneesPhrase = {
  /** Jour de la lecture (celui de la base). */
  jour: string;
  chiffres: ChiffresDuJour;
  /** Nom court de l'entreprise choisie : la phrase commence par lui. null : toutes. */
  entreprise?: string | null;
  /** Jour du délai de chaque appel d'offres à décider (liste offres_a_decider) ; null s'il est illisible. */
  joursADecider?: readonly (string | null)[];
  /** Jour du délai de chaque offre gardée à rendre (offres_gardees_a_rendre). */
  joursARendre?: readonly (string | null)[];
  /** Sortes des lignes à relire et des lignes bloquées. */
  aRelire: Sortes | null;
  enAttente: Sortes | null;
  /** La seule offre dont les questions sont prêtes : sa commune. */
  communeQuestions?: string | null;
  /** Le devis qui attend d'être envoyé, quand il n'y en a qu'un : son client. */
  clientDevisAEnvoyer?: string | null;
  /** Le devis qui attend un prix, quand il n'y en a qu'un : son client et le nombre de prix qui manquent. */
  devisACompleter?: { client: string | null; prix: number } | null;
  /** Chantiers dont un client attend une réponse (chiffres.messagesClients) ; nom : le client, quand il n'y en a qu'un. */
  clients?: { n: number; nom: string | null } | null;
  /** Ce qui manque aux lettres bloquées, en clair (manquesDesBloquees) ; sinon « à qui écrire ou une information ». */
  manquesBloquees?: string | null;
  /**
   * Lot 4 : les nombres des familles de « Vos lettres et offres » (lettres_et_offres, une seule lecture). Donnés, la phrase des
   * lettres compte avec eux (les lettres prêtes, bloquées et les relances du rail ne sont plus dites à part : deux nombres
   * différents pour les mêmes lettres). null ou absent : la phrase d'avant.
   */
  lettres?: Record<Famille, number> | null;
  /** Parmi les lettres à relire, celles qui sont des appels (étape 10 : « 1 appel et 1 offre à préparer »). */
  appelsARelire?: number;
  /** Parmi « Est-elle partie ? », les relances de devis (étape 10 : jamais comptées comme des lettres). */
  relancesDevisPartie?: number;
  /**
   * Étape 7 : quand « Vos lettres et offres » est lue, les relances du rail qu'elle ne compte pas (devis, messages communs) et
   * les questions des offres qui n'y sont pas déjà : les mêmes lignes que la liste « À relire et envoyer » (vueHorsLettres).
   */
  horsLettres?: { relancesDevis: number; relancesAutres: number; questions: number; questionsProchain: string | null; communeQuestions: string | null } | null;
  /**
   * Lot 5 : les devis, de la lecture des devis par état (celle de « Vos devis » et de l'étape Devis : les mêmes nombres).
   * Donnés, ils remplacent les devis du rail dans la phrase, et ajoutent « Est-il parti ? ». Absent : la phrase d'avant.
   */
  devis?: DevisDuMatin | null;
  /**
   * La phrase courte de l'accueil (étape 4, G14) : ce qui presse aujourd'hui, en deux phrases au plus (deux lignes au
   * téléphone) ; le premier jour seulement pour les délais, la première famille de lettres, et les notes de Nouveau laissées
   * au bloc Nouveau. Mêmes lectures, mêmes nombres.
   */
  court?: boolean;
};

/**
 * « Trois appels d'offres à décider ferment demain, un après-demain » ; « Une offre est à rendre demain, deux après-demain ». Les jours
 * sont lus sur les lignes, le nombre dans les chiffres ; s'ils ne font pas le compte (page coupée, jour illisible), la phrase
 * générale « d'ici après-demain ».
 */
function parJours(
  n: number,
  jours: readonly (string | null)[] | undefined,
  aujourdhui: string,
  mots: { feminin: boolean; un: string; plusieurs: string; verbeUn: string; verbePlusieurs: string },
  premierJourSeul = false,
): Morceau[] {
  const nom = (k: number) => (k > 1 ? mots.plusieurs : mots.un);
  const lisibles = (jours ?? []).filter((j): j is string => estJour(j) && (ecartJours(aujourdhui, j) ?? -1) >= 0);
  if (lisibles.length !== n) {
    return [{ texte: `${nombreDebut(n, mots.feminin)} ${nom(n)}`, fort: true }, { texte: ` ${n > 1 ? mots.verbePlusieurs : mots.verbeUn} d'ici après-demain` }];
  }
  const parJour = new Map<string, number>();
  for (const jour of [...lisibles].sort()) parJour.set(jour, (parJour.get(jour) ?? 0) + 1);
  const [[premier, n1], ...suite] = [...parJour];
  const morceaux: Morceau[] = [
    { texte: `${nombreDebut(n1, mots.feminin)} ${nom(n1)}`, fort: true },
    { texte: ` ${n1 > 1 ? mots.verbePlusieurs : mots.verbeUn} ${jourRelatif(premier, aujourdhui)}` },
  ];
  if (!premierJourSeul) for (const [jour, k] of suite) morceaux.push({ texte: `, ${nombreEnLettres(k, mots.feminin)} ${jourRelatif(jour, aujourdhui)}` });
  return morceaux;
}

/** « , dont 2 bien notés » (notes 4 et 5) ; rien si la base ne donne pas la répartition. */
function bienNotes(n: number, parNote: ChiffresDuJour["offresADeciderParNote"]): Morceau[] {
  if (!parNote) return [];
  const bien = parNote["5"] + parNote["4"];
  if (n === 1) return [{ texte: bien > 0 ? ", bien noté" : ", pas bien noté" }];
  if (bien === 0) return [{ texte: ", aucun bien noté" }];
  if (bien >= n) return [{ texte: ", tous bien notés" }];
  return [{ texte: `, dont ${bien} bien noté${bien > 1 ? "s" : ""}` }];
}

/**
 * La phrase du matin, en phrases courtes, dans l'ordre : les appels d'offres qui ferment (à décider), les offres gardées à
 * rendre, les clients qui attendent une réponse, les nouveaux chantiers à trier, les lettres et offres prêtes ; puis, seulement
 * s'il y en a, les questions à poser, les lettres bloquées, les devis qui attendent d'être envoyés ou un prix, les relances.
 * Pas de phrase pour un zéro ; rien à faire : une phrase calme. Avec une entreprise choisie, la phrase commence par son nom.
 */
export function phraseDuMatin(d: DonneesPhrase): Phrase[] {
  const c = d.chiffres;
  const phrases: Phrase[] = [];

  const court = d.court === true;
  // Avec une entreprise choisie, « dont 2 bien notés » compte TOUS les appels d'offres à décider : la phrase dit donc le total
  // (« 3 appels d'offres ferment d'ici après-demain »), pas seulement ceux du premier jour.
  const avecNotes = c.offresADecider > 0 && Boolean(d.entreprise && c.offresADeciderParNote);
  if (c.offresADecider > 0) {
    const jours = avecNotes && new Set(d.joursADecider ?? []).size > 1 ? undefined : d.joursADecider;
    phrases.push([
      ...parJours(
        c.offresADecider,
        jours,
        d.jour,
        {
          feminin: false,
          un: court ? "appel d'offres" : "appel d'offres à décider",
          plusieurs: court ? "appels d'offres" : "appels d'offres à décider",
          verbeUn: "ferme",
          verbePlusieurs: "ferment",
        },
        court,
      ),
      // Avec une entreprise choisie (étape 10) : combien sont bien notés pour elle (notes 4 et 5), lu dans la base.
      ...(avecNotes ? bienNotes(c.offresADecider, c.offresADeciderParNote) : []),
      { texte: "." },
    ]);
  }

  const aRendre = c.offresGardeesARendre;
  if (aRendre > 0) {
    phrases.push([
      ...parJours(aRendre, d.joursARendre, d.jour, { feminin: true, un: "offre", plusieurs: "offres", verbeUn: "est à rendre", verbePlusieurs: "sont à rendre" }, court),
      { texte: "." },
    ]);
  }

  const clients = d.clients && d.clients.n > 0 ? d.clients : null;
  if (clients) {
    phrases.push(
      clients.n === 1 && clients.nom
        ? [{ texte: clients.nom, fort: true, nom: true }, { texte: " vous a écrit et attend votre réponse." }]
        : clients.n === 1
          ? [{ texte: "1 client", fort: true }, { texte: " vous a écrit et attend votre réponse." }]
          : [{ texte: `${nombreDebut(clients.n)} clients`, fort: true }, { texte: " attendent votre réponse." }],
    );
  }

  // Lot 13 : Nouveau se dit en notes (« Nouveau : 456 notés 5, … ») ; sans nombres par note, comme avant. Les arrivés du matin
  // ne sont pas dits ici : la ligne sous la date les dit, avec la phrase du développeur (phraseNouveautes, une seule source).
  // En phrase courte, les notes de Nouveau restent dans le bloc Nouveau : seulement « N nouveaux chantiers sont à trier ».
  const enNotes = court ? null : phraseNouveauEnNotes({ ...nombresNouveau(c), matin: 0 });
  // Phrase courte (contrôle d'ensemble, G2) : « 1235 nouveaux chantiers sont à trier » ne demande aucun geste quand quelque
  // chose presse déjà ; le nombre de Nouveau est dans son bloc, et « Faire le tour » dit combien sont à décider. Il ne se dit
  // que s'il est seul.
  if (enNotes) phrases.push(enNotes);
  else if (c.aTrier > 0 && !(court && phrases.length > 0)) {
    const n = c.aTrier;
    phrases.push([
      { texte: `${nombreDebut(n)} nouveau${n > 1 ? "x" : ""} chantier${n > 1 ? "s" : ""}`, fort: true },
      { texte: ` ${n > 1 ? "sont" : "est"} à trier.` },
    ]);
  }

  const lettres = d.lettres ? (court ? phraseLettresCourte(d.lettres, d.appelsARelire ?? 0, d.relancesDevisPartie ?? 0) : phraseLettres(d.lettres, d.appelsARelire ?? 0, d.relancesDevisPartie ?? 0)) : null;
  if (lettres) phrases.push([{ texte: lettres.fort, fort: true }, { texte: lettres.suite }]);
  if (!d.lettres && c.aRelire > 0) {
    const n = c.aRelire;
    phrases.push([{ texte: majuscule(lettresEtOffres(n, d.aRelire)), fort: true }, { texte: ` ${n > 1 ? "sont prêtes" : "est prête"} à relire et envoyer.` }]);
  }

  const hl = d.lettres ? (d.horsLettres ?? null) : null;
  const nQuestions = hl ? hl.questions : c.questionsAEnvoyer;
  const prochainQuestions = hl ? hl.questionsProchain : c.questionsProchainDelai;
  if (nQuestions > 0) {
    const n = nQuestions;
    const quand = dIci(prochainQuestions, d.jour);
    const commune = hl ? hl.communeQuestions : d.communeQuestions;
    const qui = n === 1 ? (commune ? `Les questions pour l'offre de ${commune}` : "Les questions d'une offre") : `Les questions de ${n} offres`;
    const suite = !quand ? " sont prêtes à poser." : n === 1 ? ` sont à poser ${quand}.` : ` sont à poser, les premières ${quand}.`;
    const phrase = secondaire([{ texte: qui }, { texte: suite }]);
    phrase.urgente = (ecartJours(d.jour, prochainQuestions) ?? 99) <= 2;
    phrases.push(phrase);
  }

  if (!d.lettres && c.enAttenteInfos > 0) {
    const n = c.enAttenteInfos;
    phrases.push(
      secondaire([
        { texte: `${majuscule(lettresEtOffres(n, d.enAttente))} ${n > 1 ? "sont bloquées" : "est bloquée"} : il manque ${d.manquesBloquees ?? "à qui écrire ou une information"}.` },
      ]),
    );
  }

  // Lot 5 : avec la lecture des devis par état, ses nombres (les mêmes que « Vos devis ») ; sinon ceux du rail.
  const dv = d.devis ?? null;
  // « Est-il parti ? » : un e-mail de devis que la messagerie n'a pas confirmé. Dit même quand il y a l'essentiel (urgente) :
  // tant qu'il n'a pas sa réponse, le devis ne bouge plus.
  if (dv && dv.aConfirmer > 0) {
    const n = dv.aConfirmer;
    const client = n === 1 ? nomClient(dv.clientAConfirmer) : null;
    const phrase = secondaire(
      n > 1
        ? [{ texte: `${nombreDebut(n)} devis`, fort: true }, { texte: " : sont-ils partis ? Confirmez-le." }]
        : client
          ? [{ texte: "Le devis de " }, { texte: client, fort: true, nom: true }, { texte: " est-il parti ? Confirmez-le." }]
          : [{ texte: "1 devis", fort: true }, { texte: " : est-il parti ? Confirmez-le." }],
    );
    phrase.urgente = true;
    phrases.push(phrase);
  }

  const devisAEnvoyer = dv ? dv.aEnvoyer : c.devisAEnvoyer;
  if (devisAEnvoyer > 0) {
    const n = devisAEnvoyer;
    const client = n === 1 ? nomClient(dv ? dv.clientAEnvoyer : d.clientDevisAEnvoyer) : null;
    // Avec la lecture des devis par état, des devis (les nombres de « Vos devis ») ; sans elle, le rail compte des chantiers
    // (lignes) : la phrase dit alors « chantiers », jamais « 3 devis » pour un compte de chantiers.
    phrases.push(
      secondaire(
        n > 1
          ? dv
            ? [{ texte: `${nombreDebut(n)} devis`, fort: true }, { texte: " attendent d'être envoyés." }]
            : [{ texte: `${nombreDebut(n)} chantiers`, fort: true }, { texte: " ont un devis à envoyer." }]
          : client
            ? [{ texte: "Le devis de " }, { texte: client, fort: true, nom: true }, { texte: " attend d'être envoyé." }]
            : dv
              ? [{ texte: "1 devis", fort: true }, { texte: " attend d'être envoyé." }]
              : [{ texte: "1 chantier", fort: true }, { texte: " a un devis à envoyer." }],
      ),
    );
  }

  const devisACompleter = dv ? dv.aCompleter : c.devisACompleter;
  if (devisACompleter > 0) {
    const n = devisACompleter;
    const seul = n === 1 ? (dv ? dv.completer : d.devisACompleter) : null;
    const client = nomClient(seul?.client);
    const prix = Math.max(1, seul?.prix ?? 1);
    // « Il manque 1 prix au devis de Kuntzer. » : les mots de la page du devis et de la liste (lot 5).
    phrases.push(
      secondaire(
        n > 1
          ? dv
            ? [{ texte: "Il manque des prix à " }, { texte: `${n} devis`, fort: true }, { texte: "." }]
            : [{ texte: `${nombreDebut(n)} chantiers`, fort: true }, { texte: " ont un devis où il manque des prix." }]
          : client
            ? [{ texte: `Il manque ${prix} prix au devis de ` }, { texte: client, fort: true, nom: true }, { texte: "." }]
            : dv
              ? [{ texte: `Il manque ${prix} prix à ` }, { texte: "1 devis", fort: true }, { texte: "." }]
              : [{ texte: "1 chantier", fort: true }, { texte: ` a un devis où il manque ${prix} prix.` }],
      ),
    );
  }

  if (!d.lettres && c.relances > 0) {
    const n = c.relances;
    phrases.push(secondaire([{ texte: `${nombreDebut(n, true)} relance${n > 1 ? "s" : ""} ${n > 1 ? "sont" : "est"} à faire.` }]));
  }
  // Les relances que « Vos lettres et offres » ne compte pas (devis, messages communs) restent dites (étape 7).
  const relancesDevis = dv ? dv.aRelancer : (hl?.relancesDevis ?? 0);
  if (relancesDevis > 0) {
    const n = relancesDevis;
    phrases.push(secondaire([{ texte: `${nombreDebut(n)} devis`, fort: true }, { texte: ` ${n > 1 ? "sont" : "est"} à relancer.` }]));
  }
  if (hl && hl.relancesAutres > 0) {
    const n = hl.relancesAutres;
    phrases.push(secondaire([{ texte: `${nombreDebut(n, true)} relance${n > 1 ? "s" : ""} de message commun ${n > 1 ? "sont" : "est"} à faire.` }]));
  }

  // Quand il y a l'essentiel, la suite n'est pas répétée (les cartes juste dessous la disent), sauf ce qui presse vraiment et ne
  // se voit pas dans le premier écran : des questions dont le délai tombe d'ici après-demain.
  const principales = phrases.filter((p) => !p.secondaire);
  if (principales.length > 0 && principales.length < phrases.length) {
    const urgentes = phrases.filter((p) => p.secondaire && p.urgente);
    phrases.splice(0, phrases.length, ...principales, ...urgentes);
  }

  // Phrase courte : deux phrases au plus, ce qui presse d'abord (l'ordre ci-dessus) ; « N nouveaux chantiers » ne passe
  // devant les lettres que s'il n'y a rien d'autre.
  if (court && phrases.length > 2) {
    const sansNouveau = phrases.filter((p) => !p.some((m) => /nouveaux? chantiers?/.test(m.texte)));
    phrases.splice(0, phrases.length, ...(sansNouveau.length >= 2 ? sansNouveau : phrases).slice(0, 2));
  }
  // « …, dont 2 bien notés » allonge la première phrase : au téléphone, deux lignes au plus (environ 64 signes) ; la seconde
  // phrase part si elles n'y tiennent pas ensemble (le bloc dessous la dit).
  if (court && avecNotes && phrases.length === 2 && phrases.flat().reduce((n, m) => n + m.texte.length, 0) + 1 > 64) phrases.splice(1);

  let resultat: Phrase[];
  if (phrases.length > 0) {
    // Rien d'essentiel : la première phrase qui suit devient la principale.
    if (phrases.every((p) => p.secondaire)) phrases[0].secondaire = false;
    resultat = phrases;
  } else if (c.enBloc > 0) {
    const n = c.enBloc;
    resultat = [
      [{ texte: "Rien ne presse aujourd'hui.", fort: true }],
      [{ texte: `${nombreDebut(n)} chantier${n > 1 ? "s peuvent" : " peut"} être mis de côté d'un coup.` }],
    ];
  } else {
    resultat = [[{ texte: "Rien ne presse aujourd'hui.", fort: true }], [{ texte: "Les nouveaux chantiers arriveront avec la prochaine collecte." }]];
  }

  // « Menuiserie : 11 nouveaux chantiers… » : on sait toujours pour qui on lit.
  if (d.entreprise) {
    const [premier, ...reste] = resultat[0];
    const debut = premier.nom ? premier : { ...premier, texte: premier.texte.charAt(0).toLowerCase() + premier.texte.slice(1) };
    resultat[0] = Object.assign([{ texte: `${d.entreprise} : `, entreprise: true }, debut, ...reste], { secondaire: resultat[0].secondaire });
  }
  return resultat;
}

/** La phrase en texte suivi (lecteurs d'écran, tests). */
export function texteDe(phrases: readonly Phrase[]) {
  return phrases.map((p) => p.map((m) => m.texte).join("")).join(" ");
}

// ——— Le rangement des lignes ———

export type VueAujourdhui = {
  /** Appels d'offres qui ferment d'ici après-demain, pas encore décidés (liste offres_a_decider). */
  aDecider: LigneChantier[];
  /** Chantiers dont un client attend une réponse (liste messages_clients). */
  clients: LigneChantier[];
  /** Offres gardées à rendre d'ici après-demain (offres_gardees_a_rendre). */
  aRendre: LigneChantier[];
  /** Devis prêts à envoyer ou qui attendent un prix. */
  devis: LigneChantier[];
  questions: LigneChantier[];
  /** Lettres et offres prêtes à relire. */
  prets: LigneChantier[];
  relances: LigneChantier[];
  enAttente: LigneChantier[];
  /** Chantiers à trier, dans l'ordre de la lecture (le plus pressé d'abord). */
  aTrier: LigneChantier[];
  parEtape: Record<Etape, LigneChantier[]>;
};

/** Range les lignes d'une lecture du rail ; une ligne peut être dans plusieurs listes (questions prêtes, lettre incomplète). */
export function rangerAujourdhui(page: Pick<PageChantiers, "lignes" | "suite">): VueAujourdhui {
  const dans = (liste: Parameters<typeof appartient>[1]) => page.lignes.filter((l) => appartient(l, liste));
  return {
    aDecider: dans("offres_a_decider"),
    clients: dans("messages_clients"),
    aRendre: dans("offres_gardees_a_rendre"),
    devis: page.lignes.filter((l) => appartient(l, "devis_a_envoyer") || appartient(l, "devis_a_completer")),
    questions: dans("questions_a_envoyer"),
    prets: dans("a_relire"),
    relances: dans("relances"),
    enAttente: dans("en_attente_infos"),
    aTrier: dans("a_trier"),
    parEtape: Object.fromEntries(ETAPES.map((e) => [e.code, page.lignes.filter((l) => l.etape === e.code)])) as Record<Etape, LigneChantier[]>,
  };
}

/** Les données de la phrase, tirées des chiffres et des lignes de la même lecture. */
/**
 * Les lignes du rail que « Vos lettres et offres » ne montre pas déjà (étape 7) : les relances des devis et des messages
 * communs (la famille « À relancer » ne compte que les lettres et les offres), et les questions des offres qui ne sont pas
 * dans « Offres à préparer ». Une seule lecture : la liste « À relire et envoyer » et la phrase du haut comptent ces lignes-là.
 */
export function vueHorsLettres(
  vue: Pick<VueAujourdhui, "relances" | "questions">,
  lignes: readonly { famille: string; project_id: string | null }[],
): { relances: LigneChantier[]; questions: LigneChantier[] } {
  const aRelancer = new Set(lignes.filter((l) => l.famille === "a_relancer").map((l) => l.project_id));
  const offres = new Set(lignes.filter((l) => l.famille === "offres_a_preparer").map((l) => l.project_id));
  return {
    // Un devis se relance à part (sa ligne porte quoteId) ; une lettre ou une offre déjà dans « À relancer » n'est pas répétée.
    relances: vue.relances.filter((l) => Boolean(l.quoteId) || !l.projectId || !aRelancer.has(l.projectId)),
    questions: vue.questions.filter((l) => !l.projectId || !offres.has(l.projectId)),
  };
}

export function donneesPhrase(
  jour: string,
  chiffres: ChiffresDuJour,
  vue: VueAujourdhui,
  autres: {
    entreprise?: string | null;
    lettres?: Record<Famille, number> | null;
    lignesLettres?: readonly { famille: string; project_id: string | null; canal?: string | null; relire_sorte?: string | null; partie_sorte?: string | null }[] | null;
  } = {},
): DonneesPhrase {
  const hors = autres.lignesLettres ? vueHorsLettres(vue, autres.lignesLettres) : null;
  const prochain = hors ? (hors.questions.map((l) => l.questions).filter((j): j is string => Boolean(j)).sort()[0] ?? null) : null;
  const aEnvoyer = vue.devis.filter((l) => appartient(l, "devis_a_envoyer"));
  const aCompleter = vue.devis.filter((l) => appartient(l, "devis_a_completer"));
  return {
    jour,
    chiffres,
    entreprise: autres.entreprise ?? null,
    joursADecider: vue.aDecider.map(jourDelaiOffre),
    joursARendre: vue.aRendre.map(jourDelaiOffre),
    aRelire: sortesDe(vue.prets),
    enAttente: sortesDe(vue.enAttente),
    communeQuestions: vue.questions.length === 1 ? vue.questions[0].commune : null,
    clientDevisAEnvoyer: aEnvoyer.length === 1 ? aEnvoyer[0].client : null,
    devisACompleter: aCompleter.length === 1 ? { client: aCompleter[0].client, prix: aCompleter[0].prixManquants } : null,
    clients: chiffres.messagesClients > 0 ? { n: chiffres.messagesClients, nom: vue.clients.length === 1 ? nomClient(vue.clients[0].client) : null } : null,
    manquesBloquees: manquesDesBloquees(vue.enAttente),
    lettres: autres.lettres ?? null,
    appelsARelire: (autres.lignesLettres ?? []).filter((l) => l.famille === "lettres_a_relire" && (l.relire_sorte === "appel" || l.canal === "telephone")).length,
    relancesDevisPartie: (autres.lignesLettres ?? []).filter((l) => l.famille === "est_elle_partie" && l.partie_sorte === "relance_devis").length,
    horsLettres: hors
      ? {
          relancesDevis: hors.relances.filter((l) => l.quoteId).length,
          relancesAutres: hors.relances.filter((l) => !l.quoteId).length,
          questions: hors.questions.length,
          questionsProchain: prochain,
          communeQuestions: hors.questions.length === 1 ? hors.questions[0].commune : null,
        }
      : null,
  };
}

/** Une étape vide : ce qui la remplira, sans reproche (téléphone et ordinateur). */
export const ETAPE_VIDE: Record<Etape, string> = {
  nouveau: "Les nouveaux chantiers arrivent avec chaque collecte.",
  garde: "Gardez un chantier à trier pour le suivre ici.",
  contacte: "Chaque lettre envoyée fait passer son chantier à Contacté.",
  devis: "Un devis sur plans fait passer son chantier à Devis.",
  signe: "Un devis accepté fait passer son chantier à Signé.",
};

/**
 * Les nombres de Nouveau dont parle la phrase du matin, séparés de leur source (ChiffresDuJour aujourd'hui ; les nombres du
 * matin du récapitulatif plus tard) : la phrase se rebranche sans être réécrite.
 */
export type NombresNouveau = {
  total: number;
  parNote: Record<"5" | "4" | "3" | "2" | "1" | "0", number> | null;
  sansNote: number;
  matin: number;
  matinParNote: Record<"5" | "4" | "3" | "2" | "1" | "0", number> | null;
  matinSansNote: number;
};

export function nombresNouveau(
  c: Pick<ChiffresDuJour, "etapes" | "nouveauParNote" | "nouveauSansNote" | "nouveauxDuMatin" | "nouveauxDuMatinParNote" | "nouveauxDuMatinSansNote">,
): NombresNouveau {
  return {
    total: c.etapes.nouveau,
    parNote: c.nouveauParNote,
    sansNote: c.nouveauSansNote,
    matin: c.nouveauxDuMatin,
    matinParNote: c.nouveauxDuMatinParNote,
    matinSansNote: c.nouveauxDuMatinSansNote,
  };
}

/**
 * Nouveau en notes, pour la phrase du matin (lot 13). Les arrivés du matin d'abord : « 12 nouveaux avis notés 4 ou 5 ce matin,
 * 545 en tout. » ; jamais « aucun noté 4 ou 5 » quand ils ne sont pas encore notés (« 15 nouveaux avis ce matin, pas encore
 * notés ; 545 en tout. »). Sinon Nouveau par note, les pas encore notés à part ; jamais « Nouveau : . ». Fonction pure.
 */
export function phraseNouveauEnNotes(n: NombresNouveau): Phrase | null {
  if (!n.parNote || n.total === 0) return null;
  if (n.matin > 0) {
    const m = n.matin;
    const avis = `${nombreDebut(m)} nouveau${m > 1 ? "x" : ""} avis`;
    const forts = n.matinParNote ? n.matinParNote["4"] + n.matinParNote["5"] : 0;
    const sans = Math.min(n.matinSansNote, m);
    const notes = m - sans;
    const pasEncore = sans === 0 ? "" : sans === m ? "pas encore notés" : `${sans} pas encore noté${sans > 1 ? "s" : ""}`;
    if (forts > 0) {
      return [
        { texte: `${nombreDebut(forts)} nouveau${forts > 1 ? "x" : ""} avis noté${forts > 1 ? "s" : ""} 4 ou 5`, fort: true },
        { texte: ` ce matin${sans > 0 ? ` (et ${pasEncore})` : ""}, ${n.total} en tout.` },
      ];
    }
    if (notes === 0) return [{ texte: avis, fort: true }, { texte: ` ce matin, ${m > 1 ? "pas encore notés" : "pas encore noté"} ; ${n.total} en tout.` }];
    return [{ texte: avis, fort: true }, { texte: ` ce matin, aucun noté 4 ou 5${sans > 0 ? `, ${pasEncore}` : ""} ; ${n.total} en tout.` }];
  }
  const enClair = parNoteEnClair(n.parNote, n.sansNote);
  return enClair ? [{ texte: "Nouveau : ", fort: false }, { texte: `${enClair}.`, fort: true }] : null;
}

/** « 1 noté 5 », « 456 notés 5 ». */
export function notes(n: number, note: number) {
  return `${n} noté${n > 1 ? "s" : ""} ${note}`;
}

/** « 456 notés 5, 443 notés 4, 80 notés 3, 338 en dessous, 12 pas encore notés » (les nombres nuls ne sont pas dits). */
export function parNoteEnClair(par: Record<"5" | "4" | "3" | "2" | "1" | "0", number>, sansNote = 0) {
  const dessous = par["2"] + par["1"] + par["0"];
  return [
    par["5"] ? notes(par["5"], 5) : null,
    par["4"] ? notes(par["4"], 4) : null,
    par["3"] ? notes(par["3"], 3) : null,
    dessous ? `${dessous} en dessous` : null,
    sansNote ? `${sansNote} pas encore noté${sansNote > 1 ? "s" : ""}` : null,
  ]
    .filter(Boolean)
    .join(", ");
}

/**
 * « Nouveau 72 : 4 appels d'offres à décider et 68 à trier. » (sans le début quand le nombre de l'étape est déjà affiché à
 * côté, colonne de l'ordinateur) ; null quand il n'y a qu'une sorte de Nouveau.
 */
export function detailNouveau(c: Pick<ChiffresDuJour, "offresADecider" | "aTrier" | "etapes">, avecEtape = true): string | null {
  if (c.offresADecider === 0 || c.aTrier === 0) return null;
  const offres = `${c.offresADecider} appel${c.offresADecider > 1 ? "s" : ""} d'offres à décider`;
  return avecEtape ? `Nouveau ${c.etapes.nouveau} : ${offres}, ${c.aTrier} à trier.` : `${majuscule(offres)}, ${c.aTrier} à trier.`;
}

// ——— Ce que montre une ligne ———

/** Le titre à montrer : le titre court de la base (nul quand il n'a pas de sens), sinon le titre officiel. */
export function titreAffiche(l: Pick<LigneChantier, "titreCourt" | "titre">) {
  return l.titreCourt?.trim() || l.titre;
}

/** Les lots officiels d'un appel d'offres, en une ligne : « Lot 248 Automatismes du bâtiment », « Lots 281.6 Carrelages et 1 autre ». */
export function lotsEnClair(lots: readonly string[]) {
  if (lots.length === 0) return null;
  if (lots.length === 1) return `Lot ${lots[0]}`;
  const autres = lots.length - 1;
  return `Lots ${lots[0]} et ${autres === 1 ? "1 autre" : `${autres} autres`}`;
}

/** Ce qui manque à une lettre ou une offre, dit en clair : « Il manque à qui écrire et des informations dans le texte » (sans nombre : la page et la lettre ne comptent pas pareil). */
export function manquesEnClair(m: Manques | null | undefined) {
  if (!m) return null;
  const parties: string[] = [];
  if (m.destinataire) parties.push("à qui écrire");
  if (m.fiche > 0) parties.push("vos coordonnées");
  // Jamais de nombre : la base compte les « [à compléter] » du texte, l'écran de la lettre liste autre chose (ce que l'IA n'a
  // pas trouvé). Aucun nombre plutôt que deux différents pour la même lettre (G2, lot 3).
  if (m.texte > 0) parties.push("des informations dans le texte");
  if (parties.length === 0) return null;
  return `Il manque ${listeNoms(parties)}`;
}

/** L'adresse qui ouvre directement la lettre ou l'offre de la ligne (message commun, ou brouillon de l'entreprise). */
export function lienLettre(l: Pick<LigneChantier, "projectId" | "lettre" | "entreprises">) {
  if (!l.projectId) return null;
  if (!l.lettre) return `/chantiers/${l.projectId}?depuis=accueil`;
  if (l.lettre.sorte === "message_commun") return `/projets/${l.projectId}/contact`;
  if (!l.entreprises[0]) return `/chantiers/${l.projectId}?depuis=accueil`;
  // Une lettre de prise de contact s'ouvre sur l'écran « La lettre » (lot 4) ; une offre garde l'ancien éditeur pour l'instant.
  if (l.lettre.sorte === "prise_de_contact") return `/chantiers/${l.projectId}/lettre/${l.entreprises[0]}?depuis=accueil`;
  // Lot 4 : une offre d'appel d'offres s'ouvre sur l'écran « L'offre » (l'ancien éditeur reste dans « ⋯ »).
  return `/chantiers/${l.projectId}/offre/${l.entreprises[0]}?depuis=accueil`;
}

/** Entreprises que « Garder » coche d'office : celles que la base coche (cochee), et elle seule en décide. */
export function entreprisesCochees(l: Pick<LigneChantier, "entreprisesChantier">): string[] {
  return l.entreprisesChantier.filter((e) => e.cochee).map((e) => e.id);
}

/**
 * Ce qui manque à un ensemble de lettres bloquées (lettre.manques de chaque ligne), sans « il manque » : « à qui écrire, vos
 * coordonnées ou des informations ». null si aucune ligne ne le dit.
 */
export function manquesDesBloquees(lignes: readonly Pick<LigneChantier, "lettre">[]) {
  const sortes: string[] = [];
  if (lignes.some((l) => l.lettre?.manques.destinataire)) sortes.push("à qui écrire");
  if (lignes.some((l) => (l.lettre?.manques.fiche ?? 0) > 0)) sortes.push("vos coordonnées");
  if (lignes.some((l) => (l.lettre?.manques.texte ?? 0) > 0)) sortes.push("des informations");
  if (sortes.length === 0) return null;
  if (sortes.length === 1) return sortes[0];
  return `${sortes.slice(0, -1).join(", ")} ou ${sortes[sortes.length - 1]}`;
}

/**
 * La phrase sous « 9 lettres et offres bloquées », reliée à la bannière des Gardés (même lecture, même compte) : « Dont 5
 * offres qui attendent vos coordonnées ; il manque aussi à qui écrire ou des informations. » Sans coordonnées en cause :
 * « Il manque à qui écrire ou des informations. »
 */
export function detailBloquees(lignes: readonly Pick<LigneChantier, "lettre" | "sorte">[]) {
  const coordonnees = lignes.filter((l) => (l.lettre?.manques.fiche ?? 0) > 0);
  if (coordonnees.length === 0) return `Il manque ${manquesDesBloquees(lignes) ?? "à qui écrire ou une information"}.`;
  const n = coordonnees.length;
  const offres = coordonnees.filter((l) => l.lettre?.sorte === "offre").length;
  const quoi = offres === n ? `offre${n > 1 ? "s" : ""}` : offres === 0 ? `lettre${n > 1 ? "s" : ""}` : "lettres et offres";
  const autres = [lignes.some((l) => l.lettre?.manques.destinataire) ? "à qui écrire" : null, lignes.some((l) => (l.lettre?.manques.texte ?? 0) > 0) ? "des informations" : null].filter(Boolean);
  const dont = `Dont ${n} ${quoi} qui ${n > 1 ? "attendent" : "attend"} vos coordonnées`;
  return autres.length > 0 ? `${dont} ; il manque aussi ${autres.join(" ou ")}.` : `${dont}.`;
}

/** « de Chauffage », « d'Uniform », « d'APS Concept Carrelage » : la préposition, élidée devant une voyelle ou un h muet. */
export function deNom(nom: string) {
  return `${prepositionDe(nom)}${nom.trim()}`;
}

/**
 * « d' » devant une voyelle ou un h (« d'Uniform », « d'Essai »), sinon « de » : la préposition seule, pour la poser devant un
 * nom mis en gras. La première lettre compte, pas un crochet ni un guillemet de tête (« [Essai] »).
 */
export function prepositionDe(nom: string) {
  const premiere = nom.trim().replace(/^[^\p{L}]+/u, "");
  return /^[aeiouyhàâäéèêëîïôöùûüAEIOUYHÀÂÄÉÈÊËÎÏÔÖÙÛÜ]/u.test(premiere) ? "d'" : "de ";
}

/**
 * Les rappels de l'ancien calcul (plan du jour), dits par l'écran à partir de leur sorte : le libellé est écrit ici, jamais
 * repris de l'ancienne phrase (qui parlait de « feuille » et de « trous »). Les sortes sans mot ancien gardent leur phrase.
 * entreprises : noms des entreprises que le rappel concerne.
 */
export function rappelEnClair(sorte: string, titre: string, detail: string | null, entreprises: readonly string[]): { titre: string; detail: string | null } {
  if (sorte === "mise_en_route") {
    return {
      titre: entreprises.length === 1 ? `Complétez les coordonnées ${deNom(entreprises[0])}` : "Complétez les coordonnées de vos entreprises",
      detail: "Elles servent dans vos lettres et vos offres.",
    };
  }
  // Le rappel d'un devis : la question entière sur une ligne (« … attend depuis un mois : gagné, perdu, ou le laisser ? »).
  if (sorte === "rappel_devis" && detail) return { titre: `${titre} : ${detail.charAt(0).toLowerCase()}${detail.slice(1)}`, detail: null };
  return { titre, detail };
}

/** « Demain 12 h », « Après-demain 16 h 30 », « Demain avant minuit » : le délai d'une offre, court, comme la maquette. */
export function delaiCourt(l: Pick<LigneChantier, "delaiOffreJour" | "delaiOffreHeure">, aujourdhui: string) {
  const jour = jourDelaiOffre(l);
  const relatif = jourRelatif(jour, aujourdhui);
  if (!relatif || !jour) return null;
  // Au-delà d'après-demain, la forme courte (« Sam. 28 nov. ») : elle tient à côté du lieu, même dans une colonne étroite (C1).
  const ecart = ecartJours(aujourdhui, jour);
  const d = new Date(`${jour}T12:00:00Z`);
  const quand = ecart !== null && ecart >= 0 && ecart <= 2 ? majuscule(relatif) : majuscule(`${JOURS_ABREGES[d.getUTCDay()]} ${d.getUTCDate()}\u00a0${MOIS_ABREGES[d.getUTCMonth()]}`);
  if (l.delaiOffreHeure?.startsWith("24:00")) return `${quand} avant minuit`;
  const m = /^(\d{2}):(\d{2})/.exec(l.delaiOffreHeure ?? "");
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return quand;
  // L'heure ne se coupe jamais (« 20 h 57 » reste entier : espaces insécables).
  return `${quand} ${Number(m[1])}\u00a0h${m[2] === "00" ? "" : `\u00a0${m[2]}`}`;
}

/**
 * La fin d'enquête d'une mise à l'enquête, sur sa ligne (« Fin d'enquête ven. 20 nov. », « Fin d'enquête demain ») : le
 * classement par échéance se voit. presse : à 3 jours ou moins (orangé). null pour un appel d'offres, sans date, ou passée.
 */
export function finEnqueteCourte(l: Pick<LigneChantier, "sorte" | "finEnquete">, aujourdhui: string): { texte: string; presse: boolean } | null {
  if (l.sorte !== "enquete" || !l.finEnquete) return null;
  const ecart = ecartJours(aujourdhui, l.finEnquete);
  if (ecart === null || ecart < 0) return null;
  const d = new Date(`${l.finEnquete}T12:00:00Z`);
  const quand = ecart <= 2 ? (jourRelatif(l.finEnquete, aujourdhui) ?? "") : `${JOURS_ABREGES[d.getUTCDay()]} ${d.getUTCDate()}\u00a0${MOIS_ABREGES[d.getUTCMonth()]}`;
  return { texte: `Fin d'enquête ${quand}`, presse: ecart <= 3 };
}

const JOURS_ABREGES = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
const MOIS_ABREGES = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

/** « Pas de nouveaux chantiers depuis 9 jours (dernière collecte le 6 novembre) ». */
export function texteCollecte(derniere: string | null, aujourdhui: string) {
  if (!derniere || !jourMois(derniere)) return "Aucune collecte n'a encore réussi : pas de nouveaux chantiers.";
  const jours = ecartJours(derniere, aujourdhui) ?? 0;
  const depuis = jours <= 1 ? "depuis hier" : `depuis ${jours} jours`;
  return `Pas de nouveaux chantiers ${depuis} (dernière collecte le ${jourMois(derniere)})`;
}

/** « Chauffage et Plâtrerie » ; au-delà de deux : « Menuiserie + 4 autres », l'entreprise choisie à l'écran en premier. */
export function listeCourte(noms: readonly string[], premier?: string | null) {
  const ordre = premier && noms.includes(premier) ? [premier, ...noms.filter((n) => n !== premier)] : [...noms];
  if (ordre.length <= 2) return listeNoms(ordre);
  return `${ordre[0]} + ${ordre.length - 1} autres`;
}
