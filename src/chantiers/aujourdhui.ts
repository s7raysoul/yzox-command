import { appartient, BLOCAGES, ETAPES, type ChiffresDuJour, type Etape, type Groupe, type LigneChantier } from "./rail";
import type { PageChantiers } from "./lecture";

// Écran Aujourd'hui (module pur) : la phrase du matin et le rangement des lignes d'une seule lecture de chantiers_page (le rail,
// liste nulle). Chaque nombre vient de chiffres ; chaque liste est filtrée sur ce que la base a mis dans la ligne (listes),
// jamais recalculée ici. Seule exception, provisoire et dite : offresGardeesARendre (voir plus bas). Aucun mot maison : pas de
// liasse, de trou, de visa ni de sigle. Une date illisible ne s'affiche pas (les fonctions de date rendent null).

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

/**
 * Jour du délai d'offre d'une ligne, à l'heure de Zurich. La prochaine échéance d'une offre peut être sa date de questions :
 * le délai d'offre se lit alors dans delaiOffre, un horodatage complet (jamais un jour). En attendant que la base rende le jour
 * du délai d'offre elle-même.
 */
export function jourDelaiOffre(l: Pick<LigneChantier, "echeance" | "delaiOffre">) {
  if (l.echeance?.type === "offre" && estJour(l.echeance.jour)) return l.echeance.jour;
  return jourZurich(l.delaiOffre);
}

/** Instant du délai d'offre (pour l'heure), même règle ; null s'il est illisible. */
export function instantDelaiOffre(l: Pick<LigneChantier, "echeance" | "delaiOffre">) {
  if (l.echeance?.type === "offre" && enInstant(l.echeance.instant)) return l.echeance.instant;
  return enInstant(l.delaiOffre) ? l.delaiOffre : null;
}

// ——— Nombres et mots ———

const NOMBRES = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix"];

export function majuscule(texte: string) {
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

/** « Chauffage », « Chauffage et Charpente », « Chauffage, Plâtrerie et Charpente ». */
export function listeNoms(noms: readonly string[]) {
  if (noms.length <= 1) return noms[0] ?? "";
  return `${noms.slice(0, -1).join(", ")} et ${noms[noms.length - 1]}`;
}

/** Nombre dans la phrase : en toutes lettres jusqu'à dix (« trois », « une »), en chiffres au-delà. */
export function nombreEnLettres(n: number, feminin = false) {
  if (n > 10 || n < 0 || !Number.isInteger(n)) return String(n);
  return n === 1 && feminin ? "une" : NOMBRES[n];
}

/** Nombre en début de phrase : « Trois », « Une », « 68 ». */
export function nombreDebut(n: number, feminin = false) {
  return majuscule(nombreEnLettres(n, feminin));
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
export function motBlocage(l: Pick<LigneChantier, "blocage" | "prixManquants">): string | null {
  switch (l.blocage) {
    case null:
      return null;
    case "sans_destinataire":
      return "Il manque à qui écrire";
    case "infos_manquantes":
    case "texte_vide":
      return "Il manque une information";
    case "fiche_incomplete":
      return "Il manque vos coordonnées";
    case "prix_manquant":
      return l.prixManquants > 1 ? `Attend ${l.prixManquants} prix` : "Attend un prix";
    default:
      return BLOCAGES[l.blocage];
  }
}

/** Les groupes à mettre de côté, avec les mots de l'écran. */
export const MOTS_GROUPE: Record<Exclude<Groupe, "installateur">, { libelle: string; court: string }> = {
  sans_contact: { libelle: "Personne à qui écrire pour l'instant", court: "sans personne à qui écrire" },
  autre_metier: { libelle: "Pas pour vos entreprises", court: "pas pour vos entreprises" },
};

// ——— Les offres : à décider ou à rendre ———

/**
 * Offres gardées à rendre d'ici après-demain. PROVISOIRE : la base rend offres_a_rendre (gardées et pas encore décidées) et
 * offres_a_decider (pas encore décidées) ; la différence est la seule soustraction de l'écran, en attendant que
 * chantiers_page rende ce nombre lui-même. Les lignes, elles, sont lues dans les listes (offres_a_rendre sans offres_a_decider).
 */
export function offresGardeesARendre(c: Pick<ChiffresDuJour, "offresARendre" | "offresADecider">) {
  return Math.max(0, c.offresARendre - c.offresADecider);
}

// ——— La phrase du matin ———

/** fort : en gras ; nom : un nom propre (jamais mis en minuscule derrière le nom de l'entreprise). */
export type Morceau = { texte: string; fort?: boolean; nom?: boolean; entreprise?: boolean };
/**
 * Une phrase courte, en morceaux. secondaire : ce qui suit l'essentiel (questions, lettres bloquées, devis, relances), dit plus
 * petit sous les phrases principales (appels d'offres, offres, clients, à trier, à relire).
 */
export type Phrase = Morceau[] & { secondaire?: boolean };

function secondaire(morceaux: Morceau[]): Phrase {
  return Object.assign(morceaux, { secondaire: true as const });
}

export type DonneesPhrase = {
  /** Jour de la lecture (celui de la base). */
  jour: string;
  chiffres: ChiffresDuJour;
  /** Nom court de l'entreprise choisie : la phrase commence par lui. null : toutes. */
  entreprise?: string | null;
  /** Jour du délai de chaque appel d'offres à décider (liste offres_a_decider) ; null s'il est illisible. */
  joursADecider?: readonly (string | null)[];
  /** Jour du délai de chaque offre gardée à rendre (offres_a_rendre sans offres_a_decider). */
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
  /**
   * Clients qui ont écrit depuis la page de leur devis, sans réponse : AUTRE SOURCE (plan du jour, computeDayPlan), jamais
   * mêlée aux nombres du rail. nom : le client, quand il n'y en a qu'un.
   */
  clients?: { n: number; nom: string | null } | null;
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
  for (const [jour, k] of suite) morceaux.push({ texte: `, ${nombreEnLettres(k, mots.feminin)} ${jourRelatif(jour, aujourdhui)}` });
  return morceaux;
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

  if (c.offresADecider > 0) {
    phrases.push([
      ...parJours(c.offresADecider, d.joursADecider, d.jour, {
        feminin: false,
        un: "appel d'offres à décider",
        plusieurs: "appels d'offres à décider",
        verbeUn: "ferme",
        verbePlusieurs: "ferment",
      }),
      { texte: "." },
    ]);
  }

  const aRendre = offresGardeesARendre(c);
  if (aRendre > 0) {
    phrases.push([
      ...parJours(aRendre, d.joursARendre, d.jour, { feminin: true, un: "offre", plusieurs: "offres", verbeUn: "est à rendre", verbePlusieurs: "sont à rendre" }),
      { texte: "." },
    ]);
  }

  const clients = d.clients && d.clients.n > 0 ? d.clients : null;
  if (clients) {
    phrases.push(
      clients.n === 1 && clients.nom
        ? [{ texte: clients.nom, fort: true, nom: true }, { texte: " vous a écrit et attend votre réponse." }]
        : clients.n === 1
          ? [{ texte: "Un client", fort: true }, { texte: " vous a écrit et attend votre réponse." }]
          : [{ texte: `${nombreDebut(clients.n)} clients`, fort: true }, { texte: " attendent votre réponse." }],
    );
  }

  if (c.aTrier > 0) {
    const n = c.aTrier;
    phrases.push([
      { texte: `${nombreDebut(n)} nouveau${n > 1 ? "x" : ""} chantier${n > 1 ? "s" : ""}`, fort: true },
      { texte: ` ${n > 1 ? "sont" : "est"} à trier.` },
    ]);
  }

  if (c.aRelire > 0) {
    const n = c.aRelire;
    phrases.push([{ texte: majuscule(lettresEtOffres(n, d.aRelire)), fort: true }, { texte: ` ${n > 1 ? "sont prêtes" : "est prête"} à relire et envoyer.` }]);
  }

  if (c.questionsAEnvoyer > 0) {
    const n = c.questionsAEnvoyer;
    const quand = dIci(c.questionsProchainDelai, d.jour);
    const qui = n === 1 ? (d.communeQuestions ? `Les questions pour l'offre de ${d.communeQuestions}` : "Les questions d'une offre") : `Les questions de ${nombreEnLettres(n, true)} offres`;
    const suite = !quand ? " sont prêtes à poser." : n === 1 ? ` sont à poser ${quand}.` : ` sont à poser, les premières ${quand}.`;
    phrases.push(secondaire([{ texte: qui }, { texte: suite }]));
  }

  if (c.enAttenteInfos > 0) {
    const n = c.enAttenteInfos;
    phrases.push(
      secondaire([{ texte: `${majuscule(lettresEtOffres(n, d.enAttente))} ${n > 1 ? "sont bloquées" : "est bloquée"} : il manque à qui écrire ou une information.` }]),
    );
  }

  if (c.devisAEnvoyer > 0) {
    const n = c.devisAEnvoyer;
    const client = n === 1 ? nomClient(d.clientDevisAEnvoyer) : null;
    phrases.push(
      secondaire(
        n > 1
          ? [{ texte: `${nombreDebut(n)} devis`, fort: true }, { texte: " attendent d'être envoyés." }]
          : client
            ? [{ texte: "Le devis de " }, { texte: client, fort: true, nom: true }, { texte: " attend d'être envoyé." }]
            : [{ texte: "Un devis", fort: true }, { texte: " attend d'être envoyé." }],
      ),
    );
  }

  if (c.devisACompleter > 0) {
    const n = c.devisACompleter;
    const seul = n === 1 ? d.devisACompleter : null;
    const client = nomClient(seul?.client);
    const prix = seul && seul.prix > 1 ? `${nombreEnLettres(seul.prix)} prix` : "un prix";
    phrases.push(
      secondaire(
        n > 1
          ? [{ texte: `${nombreDebut(n)} devis`, fort: true }, { texte: " attendent des prix." }]
          : client
            ? [{ texte: "Le devis de " }, { texte: client, fort: true, nom: true }, { texte: ` attend ${prix}.` }]
            : [{ texte: "Un devis", fort: true }, { texte: ` attend ${prix}.` }],
      ),
    );
  }

  if (c.relances > 0) {
    const n = c.relances;
    phrases.push(secondaire([{ texte: `${nombreDebut(n, true)} relance${n > 1 ? "s" : ""} ${n > 1 ? "sont" : "est"} à faire.` }]));
  }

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
  /** Offres gardées à rendre d'ici après-demain (offres_a_rendre sans offres_a_decider). */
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
  /** Toutes les lignes du rail sont dans la lecture (pas de page suivante). */
  complete: boolean;
};

/** Range les lignes d'une lecture du rail ; une ligne peut être dans plusieurs listes (questions prêtes, lettre incomplète). */
export function rangerAujourdhui(page: Pick<PageChantiers, "lignes" | "suite">): VueAujourdhui {
  const dans = (liste: Parameters<typeof appartient>[1]) => page.lignes.filter((l) => appartient(l, liste));
  return {
    aDecider: dans("offres_a_decider"),
    aRendre: page.lignes.filter((l) => appartient(l, "offres_a_rendre") && !appartient(l, "offres_a_decider")),
    devis: page.lignes.filter((l) => appartient(l, "devis_a_envoyer") || appartient(l, "devis_a_completer")),
    questions: dans("questions_a_envoyer"),
    prets: dans("a_relire"),
    relances: dans("relances"),
    enAttente: dans("en_attente_infos"),
    aTrier: dans("a_trier"),
    parEtape: Object.fromEntries(ETAPES.map((e) => [e.code, page.lignes.filter((l) => l.etape === e.code)])) as Record<Etape, LigneChantier[]>,
    complete: !page.suite,
  };
}

/** Les données de la phrase, tirées des chiffres et des lignes de la même lecture (et des clients, autre source, à part). */
export function donneesPhrase(
  jour: string,
  chiffres: ChiffresDuJour,
  vue: VueAujourdhui,
  autres: { entreprise?: string | null; clients?: DonneesPhrase["clients"] } = {},
): DonneesPhrase {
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
    clients: autres.clients ?? null,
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
 * « Nouveau 72 : 4 appels d'offres à décider et 68 à trier. » (sans le début quand le nombre de l'étape est déjà affiché à
 * côté, colonne de l'ordinateur) ; null quand il n'y a qu'une sorte de Nouveau.
 */
export function detailNouveau(c: Pick<ChiffresDuJour, "offresADecider" | "aTrier" | "etapes">, avecEtape = true): string | null {
  if (c.offresADecider === 0 || c.aTrier === 0) return null;
  const offres = `${c.offresADecider} appel${c.offresADecider > 1 ? "s" : ""} d'offres à décider`;
  return avecEtape ? `Nouveau ${c.etapes.nouveau} : ${offres} et ${c.aTrier} à trier.` : `${majuscule(offres)} et ${c.aTrier} à trier.`;
}
