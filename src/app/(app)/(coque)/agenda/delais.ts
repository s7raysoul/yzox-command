import type { AgendaEvent, AgendaEventType } from "@/agenda/events";
import { autreMetier } from "@/agenda/lots";
import { zurichTime } from "@/agenda/time";
import { addDays } from "@/documents/status";
import { clockLabel } from "@/lib/format";
import { withOrigin } from "@/lib/origins";

// Délais (lot 7a) : ce que l'écran fait des échéances (src/agenda/events.ts, la même source que le calendrier abonné). Module
// pur : les jours rangés par semaine, le titre de chaque jour, ce que dit chaque ligne, la phrase du haut. Chaque nombre est
// la longueur d'une liste rendue à l'écran (jamais une autre lecture).

const NB = " ";

const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

function midi(jour: string) {
  return new Date(`${jour}T12:00:00Z`);
}

/** « vendredi 20 novembre », « lundi 1er décembre » ; l'année seulement quand elle n'est pas celle d'aujourd'hui. */
export function jourEnClair(jour: string, aujourdhui: string): string {
  const d = midi(jour);
  const date = d.getUTCDate();
  const annee = jour.slice(0, 4) !== aujourdhui.slice(0, 4) ? ` ${jour.slice(0, 4)}` : "";
  return `${JOURS[d.getUTCDay()]} ${date === 1 ? "1er" : date} ${MOIS[d.getUTCMonth()]}${annee}`;
}

function majuscule(texte: string) {
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

/** Titre d'un jour : « Aujourd'hui », « Demain, mardi 17 novembre », « Vendredi 20 novembre ». */
export function titreJour(jour: string, aujourdhui: string): string {
  if (jour === aujourdhui) return "Aujourd'hui";
  if (jour === addDays(aujourdhui, 1)) return `Demain, ${jourEnClair(jour, aujourdhui)}`;
  return majuscule(jourEnClair(jour, aujourdhui));
}

/** Dimanche qui clôt la semaine d'un jour (lundi à dimanche). */
function finDeSemaine(jour: string) {
  const j = midi(jour).getUTCDay();
  return addDays(jour, j === 0 ? 0 : 7 - j);
}

export type Periode = "semaine" | "suivante" | "plus_tard";

export const TITRES_PERIODE: Record<Periode, string> = {
  semaine: "Cette semaine",
  suivante: "La semaine prochaine",
  plus_tard: "Plus tard",
};

/** La période d'un jour : cette semaine (jusqu'à dimanche), la semaine prochaine, plus tard. */
export function periodeDe(jour: string, aujourdhui: string): Periode {
  const fin = finDeSemaine(aujourdhui);
  if (jour <= fin) return "semaine";
  if (jour <= addDays(fin, 7)) return "suivante";
  return "plus_tard";
}

export type Jour = {
  jour: string;
  titre: string;
  /** Aujourd'hui ou demain : la carte orangée (ce qui ne peut pas attendre). */
  presse: boolean;
  /** Les échéances montrées en lignes. */
  lignes: AgendaEvent[];
  /** Les délais d'offre d'un lot d'un autre métier, repliés en bas du jour. */
  autres: AgendaEvent[];
};

export type Section = { periode: Periode; titre: string; jours: Jour[] };

/**
 * Les échéances rangées : par période, puis par jour, dans l'ordre reçu (jour, heure, titre). Aujourd'hui reste en tête même
 * sans échéance (repère), avec une liste vide.
 */
export function ranger(events: readonly AgendaEvent[], aujourdhui: string): Section[] {
  const parJour = new Map<string, AgendaEvent[]>();
  for (const e of events) {
    if (e.date < aujourdhui) continue;
    parJour.set(e.date, [...(parJour.get(e.date) ?? []), e]);
  }
  if (!parJour.has(aujourdhui)) parJour.set(aujourdhui, []);
  const jours = [...parJour.keys()].sort();
  const sections = new Map<Periode, Jour[]>();
  for (const jour of jours) {
    const items = parJour.get(jour)!;
    const periode = periodeDe(jour, aujourdhui);
    sections.set(periode, [
      ...(sections.get(periode) ?? []),
      {
        jour,
        titre: titreJour(jour, aujourdhui),
        presse: jour <= addDays(aujourdhui, 1) && items.length > 0,
        lignes: items.filter((e) => !autreMetier(e)),
        autres: items.filter(autreMetier),
      },
    ]);
  }
  return (["semaine", "suivante", "plus_tard"] as const).flatMap((periode) =>
    sections.has(periode) ? [{ periode, titre: TITRES_PERIODE[periode], jours: sections.get(periode)! }] : [],
  );
}

/** Les mots de chaque sorte d'échéance, au singulier et au pluriel, pour la ligne et la phrase du haut. */
export const SORTES: Record<AgendaEventType, { ligne: string; un: string; plusieurs: string }> = {
  delai_offre: { ligne: "Offre à rendre", un: "offre à rendre", plusieurs: "offres à rendre" },
  fin_enquete: { ligne: "Fin d'enquête", un: "fin d'enquête", plusieurs: "fins d'enquête" },
  date_cle: { ligne: "Date du dossier", un: "date d'un dossier", plusieurs: "dates de dossiers" },
  action: { ligne: "À faire", un: "chose à faire", plusieurs: "choses à faire" },
  document: { ligne: "Attestation à renouveler", un: "attestation à renouveler", plusieurs: "attestations à renouveler" },
  chantier: { ligne: "Début des travaux", un: "début de travaux", plusieurs: "débuts de travaux" },
};

const ORDRE: AgendaEventType[] = ["delai_offre", "fin_enquete", "date_cle", "action", "document", "chantier"];

/**
 * La phrase du haut, sur ce qui reste à venir (une heure passée aujourd'hui n'y est plus) : « 12 offres à rendre, 4 fins
 * d'enquête et 1 chose à faire. », puis les appels d'offres d'autres métiers, repliés au bas de leur jour, dits à part
 * (« Et 9 appels d'offres pour d'autres métiers, repliés. »). null sans rien à venir.
 */
export function phraseDelais(events: readonly AgendaEvent[], maintenant: string): string | null {
  const aVenir = events.filter((e) => !estPassee(e, maintenant));
  const enLigne = aVenir.filter((e) => !autreMetier(e));
  const replies = aVenir.length - enLigne.length;
  const n = new Map<AgendaEventType, number>();
  for (const e of enLigne) n.set(e.type, (n.get(e.type) ?? 0) + 1);
  const parties = ORDRE.filter((t) => n.has(t)).map((t) => {
    const k = n.get(t)!;
    return `${k} ${k > 1 ? SORTES[t].plusieurs : SORTES[t].un}`;
  });
  const liste = parties.length > 1 ? `${parties.slice(0, -1).join(", ")} et ${parties.at(-1)}` : (parties[0] ?? null);
  const autres = replies > 0 ? `${replies > 1 ? `${replies} appels d'offres pour d'autres métiers, repliés` : "1 appel d'offres pour un autre métier, replié"}.` : null;
  if (!liste) return autres ? majuscule(autres) : null;
  return `${majuscule(liste)}.${autres ? ` Et ${autres}` : ""}`;
}

/** « Pour d'autres entreprises » : leurs échéances encore à venir (une heure passée n'est plus comptée). */
export function ailleursAVenir(ailleurs: readonly AgendaEvent[], maintenant: string, aujourdhui: string): { n: number; aujourdhui: number } {
  const restent = ailleurs.filter((e) => !estPassee(e, maintenant));
  return { n: restent.length, aujourdhui: restent.filter((e) => e.date === aujourdhui).length };
}

/** Commune et canton d'un détail « Chauffage, Charpente · Bex, VD » ; null si le détail n'en porte pas. */
export function lieuDuDetail(detail: string | undefined): { lieu: string; canton: string | null } | null {
  if (!detail) return null;
  const partie = detail.split(" · ").find((p) => /(^|, )[A-Z]{2}$/.test(p.trim()));
  if (!partie) return null;
  const m = /^(.*?)(?:,\s*)?([A-Z]{2})$/.exec(partie.trim());
  if (!m) return null;
  const lieu = m[1].trim();
  return lieu ? { lieu, canton: m[2] } : { lieu: m[2], canton: null };
}

/** Ce qui suit « — » dans le titre (« Délai d'offre — Deux villas à Bex » : « Deux villas à Bex ») ; sinon le titre. */
export function objetDuTitre(titre: string): string {
  const i = titre.indexOf(" — ");
  return i < 0 ? titre : titre.slice(i + 3);
}

/** Ce qui précède « — » (« Visite obligatoire », « Action : MS Charpente ») ; null sans tiret. */
function debutDuTitre(titre: string): string | null {
  const i = titre.indexOf(" — ");
  return i < 0 ? null : titre.slice(0, i).trim();
}

export type VueLigne = {
  /** Le lieu (commune) quand l'échéance en a un, sinon ce dont il s'agit. */
  titre: string;
  canton: string | null;
  /** « Offre à rendre, deux villas mitoyennes » ; « Visite obligatoire. Rendez-vous devant l'entrée principale ». */
  sousTitre: string;
  /** La ligne grise se lit en entier (une note de date de dossier : lieu du rendez-vous, inscription demandée). */
  sousTitreEntier: boolean;
  /** Le lot officiel d'un appel d'offres, en mots (« Lot 242, installations de chauffage : votre métier ») ; null sans lot. */
  lot: string | null;
  /** « 17 h » quand l'heure est connue. */
  heure: string | null;
  obligatoire: boolean;
  /** L'heure est passée (une offre d'aujourd'hui à 12 h, vue à 19 h) : la ligne le dit, la phrase du haut ne la compte plus. */
  passe: boolean;
  href: string;
};

/** L'échéance a une heure, et elle est passée à cet instant. */
export function estPassee(e: Pick<AgendaEvent, "start">, maintenant: string): boolean {
  return Boolean(e.start) && e.start! < maintenant;
}

/** Ce que dit la ligne d'une échéance. */
export function vueLigne(e: AgendaEvent, maintenant: string): VueLigne {
  const lieu = e.type === "delai_offre" || e.type === "fin_enquete" ? lieuDuDetail(e.detail) : null;
  const objet = objetDuTitre(e.title);
  const debut = debutDuTitre(e.title);
  let titre = lieu ? lieu.lieu : objet;
  let sorte: string = SORTES[e.type].ligne;
  let suite: string | null = lieu ? objet : null;
  if (e.type === "date_cle" && debut) sorte = debut;
  // La note d'une date de dossier (lieu du rendez-vous, inscription demandée…) se lit en entier, après le nom de la date.
  const note = e.type === "date_cle" ? e.detail?.trim() || null : null;
  if (e.type === "action") suite = e.detail ?? null;
  if (e.type === "chantier") suite = e.detail ?? null;
  if (e.type === "document") {
    // « Échéance : Attestation AVS — FS Chauffage » : l'attestation en titre, l'entreprise dessous.
    titre = debut?.replace(/^Échéance\s*:\s*/, "") || "Attestation";
    sorte = "À renouveler";
    suite = objet;
  }
  return {
    titre,
    canton: lieu?.canton ?? null,
    sousTitre: note ? `${sorte}. ${note}` : suite ? `${sorte}, ${minusculeDouce(suite)}` : sorte,
    sousTitreEntier: Boolean(note),
    lot: e.type === "delai_offre" && e.lot ? lotEnClair(e.lot) : null,
    heure: e.start ? clockLabel(zurichTime(e.start)) : null,
    obligatoire: e.mandatory,
    passe: estPassee(e, maintenant),
    // Une attestation mène à la fiche de l'entreprise, qui ne lit pas d'où l'on vient : un lien nu.
    href: e.type === "document" ? e.href : withOrigin(e.href, "agenda"),
  };
}

/** Première lettre en minuscule après une virgule, sauf un sigle ou un nom d'entreprise (deux majuscules de suite, « FS »). */
function minusculeDouce(texte: string): string {
  if (/^[A-ZÀ-Ý]{2}/.test(texte) || /^[A-ZÀ-Ý]\S*\s+[A-ZÀ-Ý]/.test(texte)) return texte;
  return texte.charAt(0).toLowerCase() + texte.slice(1);
}

/**
 * Le lot officiel d'un appel d'offres, en mots : son numéro avec son intitulé, et « votre métier » quand il l'est (le lot qui
 * correspond à l'entreprise), « autre métier » sinon. « Lot 242, installations de chauffage : votre métier » ; « Lot 23,
 * installations électriques : autre métier » ; « Lots 271 et 272, plâtrerie… » ; sans intitulé, le numéro seul avec « Lot ». null sans code.
 */
export function lotEnClair(lot: NonNullable<AgendaEvent["lot"]>): string | null {
  if (lot.codes.length === 0) return null;
  const principal = (lot.own && lot.ownCode ? lot.codes.find((c) => c.code.includes(lot.ownCode!)) : null) ?? lot.codes[0];
  const autres = lot.codes.length - 1;
  const intitule = principal.label.trim();
  const nom = `Lot ${principal.code}${intitule ? `, ${intitule.charAt(0).toLowerCase()}${intitule.slice(1)}` : ""}`;
  const suite = autres > 0 ? ` (et ${autres} ${autres > 1 ? "autres lots" : "autre lot"})` : "";
  // Ouvert sous « 1 appel d’offres pour un autre métier », un lot qui n’est pas le vôtre le dit aussi sur sa ligne.
  return `${nom}${suite}\u00a0: ${lot.own ? "votre métier" : "autre métier"}`;
}

/**
 * Les échéances d'un jour qui se liraient pareil (même sorte, même lieu, même lot) : leur ligne grise se lit alors
 * en entier, pour que la fin du titre (le lot, « … - Lot 31 Façades ») les distingue.
 */
export function semblables(events: readonly AgendaEvent[], maintenant: string): Set<string> {
  const parCle = new Map<string, string[]>();
  for (const e of events) {
    const v = vueLigne(e, maintenant);
    // Même lieu et même lot : coupées à deux lignes, leurs lignes grises se ressembleraient (le titre ne diffère qu'à la fin).
    const cle = `${e.type}|${v.titre}|${v.canton}|${v.lot}`;
    parCle.set(cle, [...(parCle.get(cle) ?? []), e.uid]);
  }
  return new Set([...parCle.values()].filter((uids) => uids.length > 1).flat());
}

/** « 3 appels d'offres pour d'autres métiers » : le pied repliable d'un jour. */
export function texteAutres(n: number): string {
  return n > 1 ? `${n} appels d'offres pour d'autres métiers` : `1 appel d'offres pour un autre métier`;
}

/** Lignes montrées d'un jour avant « Voir les N autres ». */
export const LIGNES_PAR_JOUR = 5;

/** Pour l'entreprise choisie : « Pour d'autres entreprises : 12 délais dans ces 60 jours, dont 2 aujourd'hui. » ; null sans. */
export function phraseAilleurs(n: number, aujourdhui: number): string | null {
  if (n <= 0) return null;
  const delais = `${n}${NB}${n > 1 ? "délais" : "délai"}`;
  return `Pour d'autres entreprises${NB}: ${delais} dans ces 60 jours${aujourdhui > 0 ? `, dont ${aujourdhui} aujourd'hui` : ""}.`;
}
