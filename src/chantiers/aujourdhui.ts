import { appartient, ETAPES, type ChiffresDuJour, type Etape, type LigneChantier } from "./rail";
import type { PageChantiers } from "./lecture";

// Écran Aujourd'hui (module pur) : la phrase du matin et le rangement des lignes d'une seule lecture de chantiers_page (le rail,
// liste nulle). Chaque nombre vient de chiffres ; chaque liste est filtrée sur ce que la base a mis dans la ligne (listes),
// jamais recalculée ici. Aucun mot maison : pas de liasse, de trou, de visa ni de sigle.

// ——— Dates ———

const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

function enDate(jour: string) {
  const [a, m, j] = jour.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, j));
}

/** Écart en jours entre deux jours AAAA-MM-JJ (b − a). */
export function ecartJours(a: string, b: string) {
  return Math.round((enDate(b).getTime() - enDate(a).getTime()) / 86_400_000);
}

/** Le jour n jours plus tard (AAAA-MM-JJ). */
export function ajouterJours(jour: string, n: number) {
  const d = enDate(jour);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** « 1er novembre », « 17 novembre ». */
export function jourMois(jour: string) {
  const d = enDate(jour);
  const n = d.getUTCDate();
  return `${n === 1 ? "1er" : n} ${MOIS[d.getUTCMonth()]}`;
}

/** « dimanche 15 novembre ». */
export function jourLong(jour: string) {
  return `${JOURS[enDate(jour).getUTCDay()]} ${jourMois(jour)}`;
}

/** « aujourd'hui », « demain », « après-demain », sinon « mardi 17 novembre » (« hier » et les jours passés : la date). */
export function jourRelatif(jour: string, aujourdhui: string) {
  const ecart = ecartJours(aujourdhui, jour);
  if (ecart === 0) return "aujourd'hui";
  if (ecart === 1) return "demain";
  if (ecart === 2) return "après-demain";
  return jourLong(jour);
}

const HEURE = new Intl.DateTimeFormat("fr-CH", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/Zurich" });

/** Heure de Zurich d'un instant ISO : « 12 h 00 ». */
export function heure(instant: string) {
  const parts = HEURE.formatToParts(new Date(instant));
  const h = parts.find((p) => p.type === "hour")?.value ?? "";
  const m = parts.find((p) => p.type === "minute")?.value ?? "";
  return `${Number(h)} h ${m}`;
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

/** Nombre en début de phrase : en toutes lettres jusqu'à dix (« Trois », « Une »), en chiffres au-delà. */
export function nombreDebut(n: number, feminin = false) {
  if (n > 10) return String(n);
  return majuscule(n === 1 && feminin ? "une" : NOMBRES[n]);
}

/** Lettres, offres, ou les deux, d'après les lignes ; la base compte n chantiers. */
export type Sortes = { lettres: number; offres: number };

/** Sortes des lignes : un appel d'offres donne une offre, le reste une lettre. */
export function sortesDe(lignes: readonly Pick<LigneChantier, "sorte">[]): Sortes {
  const offres = lignes.filter((l) => l.sorte === "appel_offres").length;
  return { offres, lettres: lignes.length - offres };
}

/** « Neuf lettres et offres », « Une lettre », « Deux offres » ; feminin : tous ces mots le sont. */
function lettresEtOffres(n: number, sortes: Sortes | null) {
  const nombre = nombreDebut(n, true);
  // Sortes lues sur des lignes qui ne font pas le compte (page coupée) : le mot général.
  const sures = sortes && sortes.lettres + sortes.offres === n ? sortes : null;
  if (sures && sures.offres === 0) return `${nombre} lettre${n > 1 ? "s" : ""}`;
  if (sures && sures.lettres === 0) return `${nombre} offre${n > 1 ? "s" : ""}`;
  return n === 1 ? `${nombre} lettre ou offre` : `${nombre} lettres et offres`;
}

/** Nom du client tel qu'il est publié, sans le tiret ou la virgule qui traîne à la fin (« Jean-Pierre Kuntzer - »). */
export function nomClient(client: string | null | undefined) {
  const net = (client ?? "").replace(/[\s,;:\-–—]+$/u, "").trim();
  return net || null;
}

// ——— La phrase du matin ———

export type Morceau = { texte: string; fort?: boolean };
/**
 * Une phrase courte, en morceaux (les morceaux forts sont en gras). secondaire : ce qui suit l'essentiel (questions, lettres
 * qui attendent, devis, relances), dit plus petit sous les phrases principales (offres, à trier, à relire).
 */
export type Phrase = Morceau[] & { secondaire?: boolean };

function secondaire(morceaux: Morceau[]): Phrase {
  return Object.assign(morceaux, { secondaire: true as const });
}

export type DonneesPhrase = {
  /** Jour de la lecture (celui de la base). */
  jour: string;
  chiffres: ChiffresDuJour;
  /** Jour du délai de chaque offre à rendre (lignes de la liste offres_a_rendre). */
  joursOffres: readonly string[];
  /** Sortes des lignes à relire et de celles qui attendent des informations. */
  aRelire: Sortes | null;
  enAttente: Sortes | null;
  /** Le devis qui attend d'être envoyé, quand il n'y en a qu'un : son client. */
  clientDevisAEnvoyer?: string | null;
  /** Le devis qui attend un prix, quand il n'y en a qu'un : son client et le nombre de prix qui manquent. */
  devisACompleter?: { client: string | null; prix: number } | null;
};

/** « Trois offres sont à rendre demain, une après-demain. » ; jours lus sur les lignes, nombre lu dans les chiffres. */
function phraseOffres(n: number, jours: readonly string[], aujourdhui: string): Phrase {
  // Les jours ne font pas le compte (page coupée) : la phrase générale, avec le nombre de la base.
  if (jours.length !== n) {
    return [{ texte: `${nombreDebut(n, true)} offre${n > 1 ? "s" : ""}`, fort: true }, { texte: ` ${n > 1 ? "sont" : "est"} à rendre d'ici après-demain.` }];
  }
  const parJour = new Map<string, number>();
  for (const jour of [...jours].sort()) parJour.set(jour, (parJour.get(jour) ?? 0) + 1);
  const [[premier, n1], ...suite] = [...parJour];
  const morceaux: Phrase = [
    { texte: `${nombreDebut(n1, true)} offre${n1 > 1 ? "s" : ""}`, fort: true },
    { texte: ` ${n1 > 1 ? "sont" : "est"} à rendre ${jourRelatif(premier, aujourdhui)}` },
  ];
  for (const [jour, k] of suite) morceaux.push({ texte: `, ${k === 1 ? "une" : k} ${jourRelatif(jour, aujourdhui)}` });
  morceaux.push({ texte: "." });
  return morceaux;
}

/** « d'ici demain », « aujourd'hui », « d'ici mardi 17 novembre ». */
function dIci(jour: string, aujourdhui: string) {
  const ecart = ecartJours(aujourdhui, jour);
  if (ecart <= 0) return "aujourd'hui";
  if (ecart === 1) return "d'ici demain";
  return `d'ici ${jourLong(jour)}`;
}

/**
 * La phrase du matin, en phrases courtes, dans l'ordre : ce qui presse (offres à rendre), les nouveaux chantiers à trier, les
 * lettres et offres prêtes à relire ; puis, seulement s'il y en a, les questions à envoyer, les lettres qui attendent des
 * informations, les devis qui attendent d'être envoyés ou un prix, les relances. Pas de phrase pour un zéro ; rien à faire :
 * une phrase calme qui le dit. Chaque nombre vient de chiffres.
 */
export function phraseDuMatin(d: DonneesPhrase): Phrase[] {
  const c = d.chiffres;
  const phrases: Phrase[] = [];

  if (c.offresARendre > 0) phrases.push(phraseOffres(c.offresARendre, d.joursOffres, d.jour));

  if (c.aTrier > 0) {
    const n = c.aTrier;
    phrases.push([
      { texte: `${nombreDebut(n)} nouveau${n > 1 ? "x" : ""} chantier${n > 1 ? "s" : ""}`, fort: true },
      { texte: ` ${n > 1 ? "sont" : "est"} à trier.` },
    ]);
  }

  if (c.aRelire > 0) {
    const n = c.aRelire;
    phrases.push([{ texte: lettresEtOffres(n, d.aRelire), fort: true }, { texte: ` ${n > 1 ? "sont prêtes" : "est prête"} à relire et envoyer.` }]);
  }

  if (c.questionsAEnvoyer > 0) {
    const n = c.questionsAEnvoyer;
    const delai = c.questionsProchainDelai;
    const suite = !delai ? " sont prêtes à envoyer." : n === 1 ? ` sont à envoyer ${dIci(delai, d.jour)}.` : ` sont à envoyer, les premières ${dIci(delai, d.jour)}.`;
    phrases.push(secondaire([{ texte: n === 1 ? "Les questions d'une offre" : `Les questions de ${n} offres` }, { texte: suite }]));
  }

  if (c.enAttenteInfos > 0) {
    const n = c.enAttenteInfos;
    phrases.push(secondaire([{ texte: `${lettresEtOffres(n, d.enAttente)} ${n > 1 ? "attendent" : "attend"} des informations.` }]));
  }

  if (c.devisAEnvoyer > 0) {
    const n = c.devisAEnvoyer;
    const client = n === 1 ? nomClient(d.clientDevisAEnvoyer) : null;
    phrases.push(
      secondaire(
        n > 1
          ? [{ texte: `${nombreDebut(n)} devis`, fort: true }, { texte: " attendent d'être envoyés." }]
          : [{ texte: client ? `Le devis de ${client}` : "Un devis", fort: true }, { texte: " attend d'être envoyé." }],
      ),
    );
  }

  if (c.devisACompleter > 0) {
    const n = c.devisACompleter;
    const seul = n === 1 ? d.devisACompleter : null;
    const client = nomClient(seul?.client);
    const prix = seul && seul.prix > 1 ? `${seul.prix} prix` : "un prix";
    phrases.push(
      secondaire(
        n > 1
          ? [{ texte: `${nombreDebut(n)} devis`, fort: true }, { texte: " attendent des prix." }]
          : [{ texte: client ? `Le devis de ${client}` : "Un devis", fort: true }, { texte: ` attend ${prix}.` }],
      ),
    );
  }

  if (c.relances > 0) {
    const n = c.relances;
    phrases.push(secondaire([{ texte: `${nombreDebut(n, true)} relance${n > 1 ? "s" : ""} ${n > 1 ? "sont" : "est"} à faire.` }]));
  }

  // Rien d'essentiel : la première phrase qui suit devient la principale.
  if (phrases.length > 0 && phrases.every((p) => p.secondaire)) phrases[0].secondaire = false;
  if (phrases.length > 0) return phrases;
  // Rien à faire un par un.
  if (c.enBloc > 0) {
    const n = c.enBloc;
    return [
      [{ texte: "Rien ne presse aujourd'hui.", fort: true }],
      [{ texte: `${nombreDebut(n)} chantier${n > 1 ? "s peuvent" : " peut"} être mis de côté d'un coup.` }],
    ];
  }
  return [[{ texte: "Rien ne presse aujourd'hui.", fort: true }], [{ texte: "Les nouveaux chantiers arriveront avec la prochaine collecte." }]];
}

/** La phrase en texte suivi (lecteurs d'écran, tests). */
export function texteDe(phrases: readonly Phrase[]) {
  return phrases.map((p) => p.map((m) => m.texte).join("")).join(" ");
}

// ——— Le rangement des lignes ———

export type VueAujourdhui = {
  /** Les offres à rendre d'ici après-demain, la plus proche d'abord. */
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
    aRendre: dans("offres_a_rendre"),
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

/** Les données de la phrase, tirées des chiffres et des lignes de la même lecture. */
export function donneesPhrase(jour: string, chiffres: ChiffresDuJour, vue: VueAujourdhui): DonneesPhrase {
  const aEnvoyer = vue.devis.filter((l) => appartient(l, "devis_a_envoyer"));
  const aCompleter = vue.devis.filter((l) => appartient(l, "devis_a_completer"));
  return {
    jour,
    chiffres,
    joursOffres: vue.aRendre.flatMap((l) => (l.echeance?.type === "offre" ? [l.echeance.jour] : l.delaiOffre ? [l.delaiOffre] : [])),
    aRelire: sortesDe(vue.prets),
    enAttente: sortesDe(vue.enAttente),
    clientDevisAEnvoyer: aEnvoyer.length === 1 ? aEnvoyer[0].client : null,
    devisACompleter: aCompleter.length === 1 ? { client: aCompleter[0].client, prix: aCompleter[0].prixManquants } : null,
  };
}

/** Une étape vide : ce qui la remplira, sans reproche. */
export const ETAPE_VIDE: Record<Etape, string> = {
  nouveau: "Les nouveaux chantiers arrivent avec chaque collecte.",
  garde: "Gardez un chantier à trier pour le suivre ici.",
  contacte: "Chaque lettre envoyée fait passer son chantier à Contacté.",
  devis: "Un devis sur plans fait passer son chantier à Devis.",
  signe: "Un devis accepté fait passer son chantier à Signé.",
};

/**
 * « Nouveau 72 : 4 offres à rendre et 68 à trier. » (sans le début quand le nombre de l'étape est déjà affiché à côté, colonne
 * de l'ordinateur) ; null quand il n'y a qu'une sorte de Nouveau.
 */
export function detailNouveau(c: Pick<ChiffresDuJour, "offresADecider" | "aTrier" | "etapes">, avecEtape = true): string | null {
  if (c.offresADecider === 0 || c.aTrier === 0) return null;
  const offres = `${c.offresADecider} offre${c.offresADecider > 1 ? "s" : ""} à rendre`;
  return avecEtape ? `Nouveau ${c.etapes.nouveau} : ${offres} et ${c.aTrier} à trier.` : `${majuscule(offres)} et ${c.aTrier} à trier.`;
}
