import type { SupabaseClient } from "@supabase/supabase-js";
import { buildAgendaEvents } from "@/agenda/events";
import { zurichTime } from "@/agenda/time";
import { expiringDocuments } from "@/documents/expiring";
import { addDays, statusLabel } from "@/documents/status";
import { docTypeShort } from "@/documents/types";
import type { Database } from "@/lib/database.types";
import { escapeHtml } from "@/lib/escape-html";
import { formatDate, todayZurich } from "@/lib/format";
import { NOM_APPLICATION } from "@/brand/nom";
import { collectionHealth, sourcesPartiellesDuJour } from "@/collectors/health";
import { lireCollecteDuMatin } from "@/jobs/collecte-du-matin";
import { computeDayCounts } from "@/today/plan";
import { derniereReussie, etatVuDeLaCollecte, phraseCollectePartielle, phrasePanneDuRecap } from "@/today/collecte-vue";
import {
  DEPUIS_LA_COLLECTE_DU_MATIN,
  detailDesNotes,
  libelleDepuis,
  lireChiffres,
  lireNombresEtFinProche,
  NOTE_FORTE,
  type Depuis,
  type EtatCollecte,
} from "@/today/nombres-du-matin";
import { lienDuDevis } from "@/quotes/lien-du-devis";
import { lienDeLaLettre } from "@/lettres/lien-de-la-lettre";
import { lireLesDevisParEtat } from "@/quotes/par-etat";

// Récapitulatif du matin : contenu de l'e-mail interne (texte et HTML simple), construit avec le client admin.

type Admin = SupabaseClient<Database>;

const DEADLINE_DAYS = 7;
const MAX_DEADLINES = 15;
const MAX_DOCUMENTS = 10;
const MAX_ACTIONS = 10;

export type DigestLine = { text: string; detail?: string; href?: string; urgent?: boolean };
export type DigestGroup = { title?: string; lines: DigestLine[]; more?: { text: string; href?: string } };
export type DigestSection = { title: string; groups: DigestGroup[] };

export type DigestCounts = {
  /** Nouveaux avis du matin, toutes entreprises (le nombre de l'alerte). */
  projects: number;
  /** Dont notés 4 ou 5. */
  forts: number;
  /** Appels d'offres qui finissent dans 7 jours. */
  finProche: number;
  drafts: number;
  /** Lettres par la poste au courrier à poster (comptées à part des brouillons à relire). */
  courrier: number;
  /**
   * Le nombre de la ligne des relances de lettres et d'offres : les lignes de la famille « à relancer » que le lien ouvre
   * (nombreARelancer) ; si cette lecture manque, les relances préparées (follow_ups « à valider » d'un envoi ; celles des devis
   * sont à part), avec l'ancienne phrase.
   */
  followUps: number;
  /** Devis à relancer : la liste « À relancer » de Chantiers › Devis (lireLesDevisParEtat), le même nombre que ses lignes. */
  devisARelancer: number;
  /** Devis rappelés un mois après « Ne pas relancer » (day_counts.g_rappel_devis, toutes entreprises) ; 0 si non lu. */
  rappelsDevis: number;
  deadlines: number;
  documents: number;
  actions: number;
};

/** collecte : l'état de la collecte de ce matin lu par la base (null : inconnu), gardé dans le résultat de la tâche. */
export type Digest = { subject: string; text: string; html: string; isEmpty: boolean; counts: DigestCounts; collecte: EtatCollecte | null };

const dayHeading = new Intl.DateTimeFormat("fr-CH", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/Zurich",
});
const weekday = new Intl.DateTimeFormat("fr-CH", { weekday: "long", timeZone: "Europe/Zurich" });

function clip(text: string, max: number) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function plural(n: number, singular: string, pluralForm = `${singular}s`) {
  return `${n} ${n > 1 ? pluralForm : singular}`;
}

function fail(what: string, error: { message: string } | null) {
  if (error) throw new Error(`Lecture ${what} impossible : ${error.message}`);
}

/** « lundi 02.11 » pour un jour AAAA-MM-JJ. */
function shortDay(day: string) {
  return `${weekday.format(new Date(`${day}T12:00:00Z`))} ${day.slice(8, 10)}.${day.slice(5, 7)}`;
}

/** Liens absolus vers l'application, seulement si l'adresse du site est en http(s) ; sinon pas de lien. */
function linker(appUrl: string) {
  let base: string | null = null;
  try {
    const url = new URL(appUrl);
    if (url.protocol === "http:" || url.protocol === "https:") base = appUrl.replace(/\/+$/, "");
  } catch {
    base = null;
  }
  return (path: string) => (base ? `${base}${path}` : undefined);
}

type Link = ReturnType<typeof linker>;

/** Une ligne de chantiers_page telle que le récapitulatif la lit. */
type LignePage = {
  project_id?: string | null;
  etape?: string | null;
  sorte?: string;
  titre?: string | null;
  titre_court?: string | null;
  commune?: string | null;
  canton?: string | null;
  note_tri?: number | null;
  delai_offre_jour?: string | null;
  delai_offre_heure?: string | null;
  notes?: { entreprise: string; note: number | null; raison: string | null }[];
};

/** Ce qu'on compte d'un ensemble d'avis (nombres de la base, jamais la longueur d'une liste lue en partie). */
export type CompteAvis = { total: number; forts: number; sansNote: number };

/** Les nouveaux avis d'une entreprise : ses nombres (chantiers_page, ses chiffres) et ses dix premiers, par note. */
export type NouveauxDeLEntreprise = { company: { id: string; name: string }; compte: CompteAvis; lignes: LignePage[] };

const sorteDe = (l: LignePage) => (l.sorte === "appel_offres" ? "Appel d'offres" : "Mise à l'enquête");
const lieuDe = (l: LignePage) => [l.commune?.trim(), l.canton].filter(Boolean).join(", ");
const titreDe = (l: LignePage) => clip(l.titre_court ?? l.titre ?? "Chantier sans titre", 140);
export const MAX_PAR_ENTREPRISE = 10;

/** La liste « fin dans 7 jours » de l'écran des chantiers. */
const LIEN_FIN_PROCHE = "/chantiers?liste=fin_proche";

/**
 * (1) Nouveaux avis, pour le groupe puis pour chaque entreprise (module pur). Les nombres disent ce qu'ils comptent : le groupe
 * compte les chantiers (un avis noté 4 ou 5 pour au moins une entreprise est fort pour le groupe), chaque entreprise compte les
 * siens, avec sa propre note ; ils ne s'additionnent pas. Pour chaque entreprise, les dix premiers notés 4 ou 5 (note et raison
 * en mots simples), puis « et N autres » vers Nouveau ; un avis pas encore lu par l'IA est dit « pas encore noté », jamais
 * « noté 3 ou moins ». Aucun avis n'est écarté par un seuil : ceux qui ne sont pas listés sont comptés, et joignables.
 */
export function sectionNouveauxAvis(parEntreprise: readonly NouveauxDeLEntreprise[], groupe: CompteAvis, link: Link, depuis: Depuis = DEPUIS_LA_COLLECTE_DU_MATIN): DigestSection {
  const title = `Nouveaux avis ${libelleDepuis(depuis)}`;
  if (groupe.total === 0) return { title, groups: [{ lines: [{ text: `Aucun nouvel avis ${libelleDepuis(depuis)}.` }] }] };
  const groups: DigestGroup[] = [
    {
      lines: [
        {
          text: `Pour le groupe : ${plural(groupe.total, "nouvel avis", "nouveaux avis")} ${libelleDepuis(depuis)}, ${detailDesNotes(groupe.total, groupe.forts, groupe.sansNote)}${groupe.forts > 0 ? " pour au moins une entreprise" : ""}.`,
          detail: "Chaque entreprise les voit tous, avec sa propre note : ses nombres ci-dessous ne s'additionnent pas.",
        },
      ],
    },
  ];
  for (const { company, compte, lignes } of parEntreprise) {
    if (compte.total === 0) continue;
    const note = (l: LignePage) => l.notes?.find((x) => x.entreprise === company.id) ?? null;
    const montres = lignes.filter((l) => (note(l)?.note ?? -1) >= NOTE_FORTE).slice(0, MAX_PAR_ENTREPRISE);
    const autresForts = Math.max(0, compte.forts - montres.length);
    const faibles = Math.max(0, compte.total - compte.forts - compte.sansNote);
    const autre = montres.length > 0;
    const reste = [
      autresForts > 0 ? plural(autresForts, "autre noté 4 ou 5", "autres notés 4 ou 5") : null,
      faibles > 0 ? plural(faibles, autre ? "autre noté 3 ou moins" : "avis noté 3 ou moins", autre ? "autres notés 3 ou moins" : "avis notés 3 ou moins") : null,
      compte.sansNote > 0 ? plural(compte.sansNote, "avis pas encore noté", "avis pas encore notés") : null,
    ].filter(Boolean);
    groups.push({
      title: `Pour ${company.name} : ${plural(compte.total, "nouvel avis", "nouveaux avis")}, ${detailDesNotes(compte.total, compte.forts, compte.sansNote)}`,
      lines: montres.map((l) => {
        const nt = note(l);
        return {
          text: `${nt?.note}/5 · ${titreDe(l)}`,
          detail: [nt?.raison ? clip(nt.raison, 160) : null, sorteDe(l), lieuDe(l)].filter(Boolean).join(" · "),
          href: l.project_id ? link(`/chantiers/${l.project_id}`) : undefined,
        };
      }),
      more:
        reste.length > 0
          ? { text: `${autre ? "et " : ""}${reste.join(", ")}, dans Nouveau`, href: link(`/chantiers?etape=nouveau&entreprise=${company.id}`) }
          : undefined,
    });
  }
  return { title, groups };
}

const MAX_FIN_PROCHE = 15;

/**
 * (2) Appels d'offres qui se terminent dans 7 jours (liste « fin_proche » de la base : encore à trier ou gardés, toutes notes),
 * les mieux notés d'abord (ordre de la base) ; total : le nombre de la base. null s'il n'y en a aucun.
 */
export function sectionFinProche(lignes: readonly LignePage[], total: number, link: Link): DigestSection | null {
  if (total === 0) return null;
  const montres = lignes.slice(0, MAX_FIN_PROCHE);
  return {
    title: `Appels d'offres : fin dans 7 jours (${total})`,
    groups: [
      {
        lines: montres.map((l) => ({
          text: `${typeof l.note_tri === "number" ? `${l.note_tri}/5 · ` : ""}${titreDe(l)}`,
          detail: [
            l.delai_offre_jour ? `Délai d'offre ${shortDay(l.delai_offre_jour)}${l.delai_offre_heure ? ` ${l.delai_offre_heure}` : ""}` : null,
            l.etape === "garde" ? "Gardé" : l.etape === "nouveau" ? "Pas encore décidé" : null,
            lieuDe(l),
          ]
            .filter(Boolean)
            .join(" · "),
          href: l.project_id ? link(`/chantiers/${l.project_id}`) : undefined,
          urgent: l.etape === "nouveau" && (l.note_tri ?? 0) >= NOTE_FORTE,
        })),
        more: total > montres.length ? { text: `et ${plural(total - montres.length, "autre")}`, href: link(LIEN_FIN_PROCHE) } : undefined,
      },
    ],
  };
}

/** Lit une page de chantiers_page (clé de service), ses nombres compris ; une erreur lève. */
async function page(admin: Admin, args: { entreprises: string[] | null; liste: string; limite: number; depuis: Depuis }) {
  const { data, error } = await admin.rpc("chantiers_page", {
    ...(args.entreprises ? { p_companies: args.entreprises } : {}),
    // Le même « depuis » que les nombres du groupe : chaque entreprise compte la même période.
    ...(args.depuis.sorte === "instant" ? { p_depuis: args.depuis.instant } : {}),
    p_liste: args.liste,
    p_limite: args.limite,
    p_chiffres: true,
  });
  fail(`de la liste ${args.liste}`, error);
  const p = (data ?? {}) as { lignes?: LignePage[]; chiffres?: unknown };
  return { lignes: p.lignes ?? [], chiffres: lireChiffres(p.chiffres) };
}

/**
 * Les nouveaux avis : les nombres du groupe et la liste « fin_proche » (nombres-du-matin.ts, comme l'alerte et la pastille),
 * puis, pour chaque entreprise, ses nombres et ses dix premiers (dix lignes lues, pas plus).
 */
async function nouveauxAvis(admin: Admin, link: Link, depuis: Depuis) {
  const [{ nombres, finProche }, { data: companies, error }] = await Promise.all([
    lireNombresEtFinProche(admin, null, depuis),
    admin.from("companies").select("id, name").eq("is_active", true).order("name"),
  ]);
  fail("des entreprises", error);
  const parEntreprise: NouveauxDeLEntreprise[] =
    nombres.nouveauxDuMatin === 0
      ? []
      : await Promise.all(
          (companies ?? []).map(async (company) => {
            const p = await page(admin, { entreprises: [company.id], liste: "nouveaux_du_matin", limite: MAX_PAR_ENTREPRISE, depuis });
            return {
              company,
              compte: { total: p.chiffres.nouveauxDuMatin, forts: p.chiffres.nouveauxDuMatinForts, sansNote: p.chiffres.nouveauxDuMatinSansNote },
              lignes: p.lignes,
            };
          }),
        );
  const groupe = { total: nombres.nouveauxDuMatin, forts: nombres.nouveauxDuMatinForts, sansNote: nombres.nouveauxDuMatinSansNote };
  return {
    nombres,
    section: sectionNouveauxAvis(parEntreprise, groupe, link, depuis),
    finProche: {
      count: nombres.finProche,
      section: sectionFinProche(finProche as LignePage[], nombres.finProche, link),
      projets: new Set(finProche.flatMap((l) => (typeof l.project_id === "string" ? [l.project_id] : []))),
    },
  };
}

/**
 * (3) Brouillons et relances qui attendent une relecture ; les lettres par la poste déjà au courrier à poster (prêtes, par
 * courrier) sont comptées à part : elles attendent d'être imprimées, pas relues.
 */
async function toValidateSection(admin: Admin, link: Link, now: Date) {
  const [drafts, auCourrier, followUps, devis, aRelancer, rappelsDevis] = await Promise.all([
    admin.from("offer_drafts").select("id", { count: "exact", head: true }).in("status", ["brouillon", "pret"]),
    admin
      .from("offer_drafts")
      .select("id", { count: "exact", head: true })
      .eq("kind", "prise_de_contact")
      .eq("channel", "courrier")
      .eq("status", "pret")
      .is("sent_at", null),
    // Les relances d'une lettre ou d'une offre seulement : celles d'un devis se comptent par la liste des devis (ci-dessous).
    admin.from("follow_ups").select("id", { count: "exact", head: true }).eq("status", "a_valider").is("quote_id", null),
    lireLesDevisParEtat(admin),
    nombreARelancer(admin),
    nombreDeRappelsDevis(admin, now),
  ]);
  fail("des lettres et offres à relire", drafts.error);
  fail("des lettres à imprimer", auCourrier.error);
  fail("des relances", followUps.error);
  fail("des devis à relancer", devis.erreur ? { message: devis.erreur } : null);
  const courrier = auCourrier.count ?? 0;
  // Un seul nombre pour ce sujet : celui de la liste ouverte ; lecture manquée, les relances préparées (et l'ancienne phrase).
  const counts = {
    drafts: Math.max(0, (drafts.count ?? 0) - courrier),
    courrier,
    followUps: aRelancer ?? followUps.count ?? 0,
    devisARelancer: devis.nombres.a_relancer,
    rappelsDevis: rappelsDevis ?? 0,
  };
  return { counts, section: sectionLettresEtOffres({ ...counts, aRelancer, rappelsDevis }, link) };
}

/**
 * Les devis rappelés un mois après « Ne pas relancer », toutes entreprises : g_rappel_devis de day_counts, lu par la fonction
 * du plan du jour (computeDayCounts, le même nombre que l'accueil). Une lecture manquée : null, pas de ligne, le récapitulatif
 * part quand même.
 */
async function nombreDeRappelsDevis(admin: Admin, now: Date): Promise<number | null> {
  try {
    return (await computeDayCounts(admin, now)).g_rappel_devis;
  } catch (e) {
    console.error("Récapitulatif : rappels des devis non lus, pas de ligne", { classe: (e as Error)?.name ?? null });
    return null;
  }
}

/**
 * Les lettres et offres à relancer, toutes entreprises actives : le nombre de lignes de la famille « à relancer » de « Vos
 * lettres et offres », lu par lettres_et_offres_comptes (20261117520000) avec la clé de service, le même que l'écran. Une
 * lecture manquée rend null, jamais un zéro : le récapitulatif part quand même, avec la ligne d'avant (les relances préparées,
 * un nombre vrai, dans la phrase déjà validée) au lieu d'affirmer « rien à relancer ».
 */
export async function nombreARelancer(admin: Admin): Promise<number | null> {
  try {
    const { data, error } = await admin.rpc("lettres_et_offres_comptes", {});
    const ligne = error ? undefined : (data ?? []).find((l) => l.famille === "a_relancer");
    const nombre = ligne?.nombre == null ? Number.NaN : Number(ligne.nombre);
    if (!ligne || !Number.isInteger(nombre) || nombre < 0) {
      console.error("Récapitulatif : lettres à relancer non lues, la ligne des relances préparées reste", { code: error?.code ?? null });
      return null;
    }
    return nombre;
  } catch (e) {
    console.error("Récapitulatif : lettres à relancer non lues, la ligne des relances préparées reste", { classe: (e as Error)?.name ?? null });
    return null;
  }
}

/**
 * La rubrique « Vos lettres et offres » (module pur) : un nombre par sujet, chacun avec la liste qu'il ouvre. Les relances de
 * lettres et d'offres mènent à leur famille « à relancer » ; les devis à relancer (devisARelancer : les lignes de la liste
 * « À relancer » de Chantiers › Devis) à Chantiers › Devis. Une ligne à zéro n'est pas écrite ; rien à dire : null.
 */
export function sectionLettresEtOffres(
  counts: {
    drafts: number;
    courrier: number;
    followUps: number;
    devisARelancer: number;
    /** Les lignes de la famille « à relancer » (nombreARelancer) ; donné, il remplace les relances préparées (un seul nombre). */
    aRelancer?: number | null;
    /** Les devis rappelés un mois après « Ne pas relancer » (day_counts.g_rappel_devis) ; absent ou nul : pas de ligne. */
    rappelsDevis?: number | null;
  },
  link: Link,
): DigestSection | null {
  const lines: DigestLine[] = [];
  if (counts.drafts > 0) {
    lines.push({ text: `${plural(counts.drafts, "lettre ou offre", "lettres et offres")} à relire`, href: link("/lettres-et-offres") });
  }
  if (counts.courrier > 0) {
    lines.push({ text: `${plural(counts.courrier, "lettre")} à imprimer, pour la poste`, href: link("/lettres-a-imprimer") });
  }
  if (typeof counts.aRelancer === "number") {
    // Le nombre de lignes de la liste que le lien ouvre : relances préparées, dates de relance arrivées, rappels, relances par la poste.
    if (counts.aRelancer > 0) lines.push({ text: `${plural(counts.aRelancer, "lettre ou offre", "lettres et offres")} à relancer`, href: link("/lettres-et-offres?famille=a_relancer") });
  } else if (counts.followUps > 0) {
    lines.push({ text: `${plural(counts.followUps, "relance")} de lettres et d'offres à relire`, href: link("/lettres-et-offres?famille=a_relancer") });
  }
  // La liste « À relancer » de Chantiers › Devis : le même nombre que ses lignes.
  if (counts.devisARelancer > 0) lines.push({ text: `${plural(counts.devisARelancer, "devis", "devis")} à relancer`, href: link("/chantiers?etape=devis") });
  // Le rappel d'un mois (accord du patron du 18.11.2026), vers Aujourd'hui, où se trouvent ses quatre issues. Un devis rappelé
  // n'a ni date de relance ni relance à valider (day_gestures) : il n'est ni « à relancer » ni dans les actions du suivi.
  const rappels = counts.rappelsDevis ?? 0;
  if (rappels > 0) {
    lines.push({ text: `${rappels} devis ${rappels > 1 ? "attendent" : "attend"} une réponse depuis un mois : gagné, perdu, ou le laisser ?`, href: link("/") });
  }
  return lines.length > 0 ? { title: "Vos lettres et offres", groups: [{ lines }] } : null;
}

/**
 * (4) Délai d'offre de chaque appel d'offres, dates clés (dont la date de remise lue dans un dossier) et fins d'enquête des 7 jours,
 * dates obligatoires d'abord ; sans les délais d'offre déjà donnés par la rubrique « fin dans 7 jours » (dejaDits).
 */
async function deadlinesSection(admin: Admin, today: string, now: Date, link: Link, dejaDits: ReadonlySet<string>) {
  const events = (await buildAgendaEvents(admin, { from: today, to: addDays(today, DEADLINE_DAYS) })).filter(
    // Actions et documents ont leur propre rubrique, un début de travaux n'est pas une échéance (récapitulatif inchangé en v3.2) ;
    // une heure déjà passée aujourd'hui n'est plus une échéance. Le délai d'offre d'un appel d'offres déjà dans la rubrique
    // « fin dans 7 jours » n'est pas répété ; celui d'un appel d'offres plus loin (Contacté, Devis) reste ici.
    (e) =>
      e.type !== "action" &&
      e.type !== "document" &&
      e.type !== "chantier" &&
      !(e.type === "delai_offre" && e.projectId && dejaDits.has(e.projectId)) &&
      !(e.start && new Date(e.start) < now),
  );
  if (events.length === 0) return { count: 0, section: null };
  const picked = new Set([...events.filter((e) => e.mandatory), ...events.filter((e) => !e.mandatory)].slice(0, MAX_DEADLINES));
  const lines = events
    .filter((e) => picked.has(e))
    .map((e) => ({
      text: `${shortDay(e.date)}${e.start ? ` ${zurichTime(e.start)}` : ""} — ${e.mandatory ? "[Obligatoire] " : ""}${e.title}`,
      detail: e.detail,
      href: link(e.href),
      urgent: e.mandatory,
    }));
  return {
    count: events.length,
    section: {
      title: `Échéances des ${DEADLINE_DAYS} prochains jours`,
      groups: [
        {
          lines,
          more: events.length > MAX_DEADLINES ? { text: `et ${plural(events.length - MAX_DEADLINES, "autre")} dans l'agenda`, href: link("/agenda") } : undefined,
        },
      ],
    },
  };
}

/** (5) Attestations expirées ou qui expirent dans les 30 jours. */
async function documentsSection(admin: Admin, link: Link) {
  const documents = await expiringDocuments(admin, 30);
  if (documents.length === 0) return { count: 0, section: null };
  const lines = documents.slice(0, MAX_DOCUMENTS).map((d) => ({
    text: `${clip(d.label ?? docTypeShort(d.doc_type), 80)} — ${d.company_name ?? "Entreprise"}`,
    detail: d.status.kind === "expire" ? `Expiré le ${formatDate(d.expires_on)}` : `${statusLabel(d.status)} (${formatDate(d.expires_on)})`,
    href: link(`/entreprises/${d.company_id}#documents`),
    urgent: d.status.kind === "expire",
  }));
  return {
    count: documents.length,
    section: {
      title: "Documents à renouveler",
      groups: [{ lines, more: documents.length > MAX_DOCUMENTS ? { text: `et ${plural(documents.length - MAX_DOCUMENTS, "autre")}` } : undefined }],
    },
  };
}

/** (6) Actions du suivi prévues aujourd'hui ou en retard, sur les affaires encore ouvertes (offres et devis sur plans). */
async function actionsSection(admin: Admin, today: string, link: Link) {
  const [offers, quotes] = await Promise.all([
    admin
      .from("offer_drafts")
      .select("id, kind, project_id, company_id, next_action_on, outcome_note, sent_via, projects(title, description), companies(name)", { count: "exact" })
      .eq("status", "envoye")
      .lte("next_action_on", today)
      .or("outcome.is.null,outcome.not.in.(gagne,perdu)")
      .order("next_action_on")
      .order("id")
      .limit(MAX_ACTIONS),
    admin
      .from("quotes")
      .select("id, company_id, title, client_name, next_action_on, outcome_note, companies(name)", { count: "exact" })
      .not("sent_at", "is", null)
      .lte("next_action_on", today)
      .or("outcome.is.null,outcome.not.in.(gagne,perdu)")
      .order("next_action_on")
      .order("id")
      .limit(MAX_ACTIONS),
  ]);
  fail("du suivi", offers.error);
  fail("du suivi des devis", quotes.error);
  const total = (offers.count ?? 0) + (quotes.count ?? 0);
  if (total === 0) return { count: 0, section: null };
  const rows = [
    ...(offers.data ?? []).map((a) => ({
      day: a.next_action_on ?? today,
      text: `${a.companies?.name ?? "Entreprise"} — ${clip(a.projects?.title ?? a.projects?.description ?? "Projet", 140)}`,
      // Une lettre postée se relance par courrier ou par téléphone (aucune relance par e-mail n'est préparée pour elle).
      note: [a.sent_via === "courrier" ? "Relancer par courrier ou par téléphone" : null, a.outcome_note].filter(Boolean).join(" · ") || null,
      href: lienDeLaLettre(a),
    })),
    ...(quotes.data ?? []).map((q) => ({
      day: q.next_action_on ?? today,
      text: `${q.companies?.name ?? "Entreprise"} — ${clip(q.title, 140)} (devis sur plans${q.client_name ? `, ${clip(q.client_name, 80)}` : ""})`,
      note: q.outcome_note,
      href: lienDuDevis(q.id),
    })),
  ]
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
    .slice(0, MAX_ACTIONS);
  const lines = rows.map((a) => {
    const late = a.day < today;
    return {
      text: a.text,
      detail: [`Prévue le ${formatDate(a.day)}${late ? " (en retard)" : ""}`, a.note ? clip(a.note, 140) : ""].filter(Boolean).join(" · "),
      href: link(a.href),
      urgent: late,
    };
  });
  return {
    count: total,
    section: {
      title: "Actions du suivi à faire",
      groups: [{ lines, more: total > MAX_ACTIONS ? { text: `et ${plural(total - MAX_ACTIONS, "autre")} dans vos chantiers`, href: link("/chantiers?etape=contacte") } : undefined }],
    },
  };
}

/**
 * Collecte du matin arrêtée : le récapitulatif le dit, en tête (avant les avis d'une collecte lancée à la main, s'il y en a),
 * et où la remettre ; jamais « aucun nouvel avis ce matin », qui ferait croire à une collecte faite.
 */
export function sectionCollecteArretee(link: (path: string) => string | undefined): DigestSection {
  return {
    title: "Collecte automatique arrêtée",
    groups: [
      {
        lines: [
          {
            text: "Aucune recherche de nouveaux projets ce matin : la collecte automatique est arrêtée. Pour la remettre en route : écran Réglages.",
            href: link("/parametres#collecte-du-matin"),
          },
        ],
      },
    ],
  };
}

/**
 * La collecte de ce matin a échoué, n'a pas encore eu lieu ou n'est pas terminée (un état inconnu se dit comme elle) : le
 * récapitulatif le dit, en tête. null : faite ou arrêtée (qui a sa rubrique). panne : la collecte du matin n'a pas tourné alors
 * qu'elle aurait dû (la règle de l'accueil, etatVuDeLaCollecte : « en_panne ») ; elle se dit alors « en panne », depuis quand
 * (accord du patron du 18.11.2026). Sans panne, les mots d'avant.
 */
export function sectionCollecteManquee(
  etat: EtatCollecte | null,
  link: (path: string) => string | undefined,
  panne: { derniereReussie: string | null; maintenant: number } | null = null,
): DigestSection | null {
  if (etat === "faite" || etat === "arretee") return null;
  if (etat === "en_cours" || etat === null) {
    return {
      title: "La collecte de ce matin n'est pas terminée",
      groups: [
        {
          lines: [
            {
              text: "Des sources sont encore lues : ce récapitulatif donne ce qui est déjà arrivé, la suite sera dans le prochain.",
              href: link("/parametres#collecte-du-matin"),
            },
          ],
        },
      ],
    };
  }
  if (etat === "en_erreur") {
    return {
      title: "Collecte du matin en erreur",
      groups: [
        {
          lines: [
            {
              text: "Pas de collecte ce matin : elle a échoué, aucun nouvel avis n'a été cherché. Pour la relancer : écran Réglages.",
              href: link("/parametres#collecte-du-matin"),
              urgent: true,
            },
          ],
        },
      ],
    };
  }
  if (etat === "pas_encore" && panne) {
    return {
      title: "Collecte du matin en panne",
      groups: [{ lines: [{ text: phrasePanneDuRecap(panne.derniereReussie, panne.maintenant), href: link("/parametres#collecte-du-matin"), urgent: true }] }],
    };
  }
  if (etat === "pas_encore") {
    return {
      title: "Pas de collecte ce matin",
      groups: [
        {
          lines: [
            {
              text: "La collecte de ce matin n'a pas encore eu lieu (ou n'est pas finie) : les avis qu'elle trouvera seront dans le prochain récapitulatif.",
              href: link("/parametres#collecte-du-matin"),
            },
          ],
        },
      ],
    };
  }
  return null;
}

const ETAT_DANS_L_OBJET: Partial<Record<EtatCollecte, string>> = {
  arretee: "collecte automatique arrêtée",
  en_erreur: "collecte du matin en erreur",
  pas_encore: "pas de collecte ce matin",
  en_cours: "collecte du matin pas terminée",
};

/**
 * Objet de l'e-mail : les nouveaux avis pour le groupe (dont notés 4 ou 5, pas encore notés) ; une collecte de ce matin qui
 * n'est pas faite y est dite (« collecte automatique arrêtée », « collecte du matin en erreur », « pas de collecte ce matin »),
 * seule s'il n'y a aucun nouvel avis.
 */
export function digestSubject({
  date,
  projects,
  forts = 0,
  sansNote = 0,
  collecte,
}: {
  date: string | null;
  projects: number;
  forts?: number;
  sansNote?: number;
  collecte?: EtatCollecte | null;
}) {
  const etat = collecte === undefined ? null : collecte === null ? "collecte du matin pas terminée" : (ETAT_DANS_L_OBJET[collecte] ?? null);
  // Le groupe compte des chantiers : « pour le groupe », pour ne pas le confondre avec les nombres de chaque entreprise.
  const quoi =
    projects > 0
      ? `${plural(projects, "nouvel avis", "nouveaux avis")} pour le groupe, ${detailDesNotes(projects, forts, sansNote)}${etat ? ` ; ${etat}` : ""}`
      : (etat ?? "aucun nouvel avis");
  return `${NOM_APPLICATION} — récapitulatif du ${date} : ${quoi}`;
}

/** « depuis le dernier récapitulatif » : ce que dit le récapitulatif quand il ne compte pas seulement la collecte du matin. */
export const DEPUIS_LE_DERNIER_RECAP = "depuis le dernier récapitulatif";

/**
 * Depuis quand le récapitulatif compte (module pur) : toujours depuis le récapitulatif précédent (`since`), aucun avis oublié
 * ni annoncé deux fois. Il dit « ce matin » quand ce n'est que la collecte de ce matin (faite, commencée après `since`, aucun
 * avis entré avant elle depuis `since`) ; c'est vrai aussi quand le lot du matin a échoué et qu'une collecte relancée à la
 * main a réussi (la base rend alors son début) ; sinon « depuis le dernier récapitulatif ».
 */
export function depuisDuRecap({
  since,
  collecte,
  debutDuMatin,
  avisAvant,
  sansPrecedent = false,
  plafonne = false,
}: {
  since: Date;
  collecte: EtatCollecte | null;
  debutDuMatin: string | null;
  /**
   * Avis entrés entre since et le début de la collecte de ce matin (la base : nouveaux depuis since, moins nouveaux du
   * matin) : une collecte lancée à la main la veille, un matin d'avant. 0 : seule la collecte de ce matin compte.
   */
  avisAvant: number;
  /** Pas de récapitulatif précédent (le premier, ou un envoi de test) : since est 24 heures plus tôt. */
  sansPrecedent?: boolean;
  /** Le récapitulatif précédent est plus vieux qu'une semaine : since est le plafond de 7 jours. */
  plafonne?: boolean;
}): Extract<Depuis, { sorte: "instant" }> {
  const seulementLeMatin = collecte === "faite" && debutDuMatin !== null && new Date(debutDuMatin) >= since && avisAvant === 0;
  return {
    sorte: "instant",
    instant: since.toISOString(),
    libelle: seulementLeMatin ? "ce matin" : sansPrecedent ? "depuis 24 heures" : plafonne ? "depuis 7 jours" : DEPUIS_LE_DERNIER_RECAP,
  };
}

/** Texte brut et HTML d'un récapitulatif. Tout le texte est échappé dans le HTML ; seuls les liens http(s) sont gardés. */
export function renderDigest({ heading, sections, footer }: { heading: string; sections: DigestSection[]; footer: DigestLine }) {
  const safeHref = (href?: string) => (href && /^https?:\/\//i.test(href) ? href : undefined);

  const text: string[] = [heading, ""];
  for (const section of sections) {
    text.push(section.title.toUpperCase(), "");
    for (const group of section.groups) {
      if (group.title) text.push(group.title);
      for (const line of group.lines) {
        text.push(`- ${line.text}`);
        if (line.detail) text.push(`  ${line.detail}`);
        const href = safeHref(line.href);
        if (href) text.push(`  ${href}`);
      }
      if (group.more) {
        const href = safeHref(group.more.href);
        text.push(`  ${group.more.text}${href ? ` : ${href}` : ""}`);
      }
      text.push("");
    }
  }
  const footerHref = safeHref(footer.href);
  text.push("--", footer.text, ...(footerHref ? [footerHref] : []));

  const link = (label: string, href?: string) => {
    const url = safeHref(href);
    return url ? `<a href="${escapeHtml(url)}" style="color:#2a4fd6;text-decoration:none">${escapeHtml(label)}</a>` : escapeHtml(label);
  };
  const html: string[] = [
    '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(heading)}</title></head>`,
    '<body style="margin:0;padding:24px 16px;background:#ffffff;color:#1f2937;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5">',
    '<div style="max-width:640px;margin:0 auto">',
    `<p style="margin:0;color:#2a4fd6;font-size:13px;font-weight:600">${NOM_APPLICATION}</p>`,
    `<h1 style="margin:4px 0 8px;font-size:22px;line-height:1.3">${escapeHtml(heading)}</h1>`,
  ];
  for (const section of sections) {
    html.push(
      `<h2 style="margin:28px 0 8px;padding-bottom:4px;border-bottom:1px solid #e5e7eb;font-size:17px">${escapeHtml(section.title)}</h2>`,
    );
    for (const group of section.groups) {
      if (group.title) html.push(`<p style="margin:14px 0 6px;font-weight:600">${escapeHtml(group.title)}</p>`);
      html.push('<ul style="margin:0;padding-left:20px">');
      for (const line of group.lines) {
        const detail = line.detail
          ? `<br><span style="color:${line.urgent ? "#b91c1c" : "#6b7280"};font-size:13px">${escapeHtml(line.detail)}</span>`
          : "";
        html.push(`<li style="margin:0 0 8px">${link(line.text, line.href)}${detail}</li>`);
      }
      html.push("</ul>");
      if (group.more) html.push(`<p style="margin:4px 0 0 20px;font-size:13px;color:#6b7280">${link(group.more.text, group.more.href)}</p>`);
    }
  }
  html.push(`<p style="margin:32px 0 0;color:#6b7280;font-size:12px">${link(footer.text, footer.href)}</p>`, "</div></body></html>");

  return { text: text.join("\n"), html: html.join("\n") };
}

/**
 * Une collecte faite dont une source est partielle ce matin (sourcesPartiellesDuJour) : une ligne, la même phrase que l'accueil
 * (« Collecte partielle pour Vaud : la suite sera reprise à la prochaine collecte. »). Elle ne fait jamais partir le
 * récapitulatif à elle seule (recapVide ne la compte pas : tous les avis lus sont là, la suite se fait d'elle-même). null : aucune.
 */
export function sectionCollectePartielle(codes: readonly string[], link: (path: string) => string | undefined): DigestSection | null {
  const phrase = phraseCollectePartielle(codes);
  if (!phrase) return null;
  return { title: "Collecte du matin", groups: [{ lines: [{ text: phrase, href: link("/parametres#collecte") }] }] };
}

/** Les sources partielles de ce matin, pour une collecte faite ; une lecture manquée : aucune (les mots d'avant). */
async function partiellesDuMatin(admin: Admin, now: Date): Promise<string[]> {
  try {
    const sante = await collectionHealth(admin, now.getTime());
    return sourcesPartiellesDuJour(sante.lastRuns.values(), now.getTime());
  } catch (e) {
    console.error("Récapitulatif : passages partiels non lus", { classe: (e as Error)?.name ?? null });
    return [];
  }
}

/**
 * Rien à signaler ce matin : aucun nombre (« dont notés 4 ou 5 » est une partie des nouveaux avis : il ne fait pas, seul, un
 * récapitulatif), et la collecte faite ou arrêtée. Une collecte en erreur, pas encore faite ou en panne, si : le patron doit le
 * savoir. Un devis rappelé (rappelsDevis) fait partir le récapitulatif à lui seul, comme les autres nombres.
 */
export function recapVide(counts: DigestCounts, collecte: EtatCollecte | null): boolean {
  return Object.entries(counts).every(([k, n]) => k === "forts" || n === 0) && (collecte === "faite" || collecte === "arretee");
}

/**
 * La collecte du matin en panne ? La règle de l'accueil (etatVuDeLaCollecte, collecteEnPanne : une seule source), avec ce que
 * l'accueil lit : l'interrupteur des Réglages et sa dernière remise en marche, la dernière collecte réussie (celle du matin ou
 * des sources). Une lecture manquée : pas de panne, les mots d'avant.
 */
async function panneDuMatin(admin: Admin, derniereCollecte: string | null, now: Date): Promise<{ derniereReussie: string | null; maintenant: number } | null> {
  try {
    const [reglage, sante] = await Promise.all([lireCollecteDuMatin(admin), collectionHealth(admin, now.getTime()).catch(() => null)]);
    const derniere = derniereReussie(derniereCollecte, sante?.lastSuccessAt);
    const vu = etatVuDeLaCollecte("pas_encore", { active: reglage.active, derniereReussie: derniere, maintenant: now.getTime(), changeeLe: reglage.changeeLe });
    return vu === "en_panne" ? { derniereReussie: derniere, maintenant: now.getTime() } : null;
  } catch (e) {
    console.error("Récapitulatif : panne de la collecte non lue, les mots d'avant", { classe: (e as Error)?.name ?? null });
    return null;
  }
}

/**
 * Récapitulatif du matin : l'état de la collecte de ce matin quand elle n'est pas faite (arrêtée, en erreur, pas encore), les
 * nouveaux avis par entreprise (les notés 4 ou 5 d'abord, les autres comptés), appels d'offres qui finissent dans 7 jours,
 * puis les rappels (à valider, dates clés et fins d'enquête, documents, suivi). `isEmpty` si rien à signaler (une collecte
 * arrêtée seule ne fait pas un récapitulatif ; une collecte en erreur ou pas encore faite, si). `depuis` : depuis quand
 * comptent les nouveaux avis (depuisDuRecap : le récapitulatif précédent) ; sans lui, la collecte de ce matin si elle est faite.
 */
export async function buildDigest(
  admin: Admin,
  { appUrl, now = new Date(), depuis = DEPUIS_LA_COLLECTE_DU_MATIN }: { appUrl: string; now?: Date; depuis?: Depuis },
): Promise<Digest> {
  const link = linker(appUrl);
  const today = todayZurich(now);
  // Les nouveaux avis d'abord lancés : la rubrique des échéances en a besoin pour ne pas répéter un délai d'offre.
  const avisLus = nouveauxAvis(admin, link, depuis);
  const [avis, toValidate, deadlines, documents, actions] = await Promise.all([
    avisLus,
    toValidateSection(admin, link, now),
    avisLus.then((a) => deadlinesSection(admin, today, now, link, a.finProche.projets)),
    documentsSection(admin, link),
    actionsSection(admin, today, link),
  ]);

  const counts: DigestCounts = {
    projects: avis.nombres.nouveauxDuMatin,
    forts: avis.nombres.nouveauxDuMatinForts,
    finProche: avis.finProche.count,
    drafts: toValidate.counts.drafts,
    courrier: toValidate.counts.courrier,
    followUps: toValidate.counts.followUps,
    devisARelancer: toValidate.counts.devisARelancer,
    rappelsDevis: toValidate.counts.rappelsDevis,
    deadlines: deadlines.count,
    documents: documents.count,
    actions: actions.count,
  };
  const collecte = avis.nombres.collecte;
  const panne = collecte === "pas_encore" ? await panneDuMatin(admin, avis.nombres.derniereCollecte, now) : null;
  const etatSection = collecte === "arretee" ? sectionCollecteArretee(link) : sectionCollecteManquee(collecte, link, panne);
  // Collecte faite, une source partielle : une ligne en tête (les nouveaux avis restent dits, même aucun).
  const partielleSection = collecte === "faite" ? sectionCollectePartielle(await partiellesDuMatin(admin, now), link) : null;
  const isEmpty = recapVide(counts, collecte);
  // Collecte pas faite et aucun nouvel avis : sa rubrique suffit (pas de « Aucun nouvel avis », qui ferait croire à une
  // collecte) ; pas terminée : ce qui est déjà arrivé est dit, même rien.
  const enCours = collecte === "en_cours" || collecte === null;
  const projectsSection = etatSection && counts.projects === 0 && !enCours ? null : avis.section;
  const sections = [etatSection, partielleSection, projectsSection, avis.finProche.section, toValidate.section, deadlines.section, documents.section, actions.section].filter(
    (s): s is DigestSection => s !== null,
  );
  const date = formatDate(now.toISOString());
  const heading = `Récapitulatif du ${dayHeading.format(now).replace(",", "")}`;
  const subject = digestSubject({ date, projects: counts.projects, forts: counts.forts, sansNote: avis.nombres.nouveauxDuMatinSansNote, collecte });
  const { text, html } = renderDigest({
    heading,
    sections,
    footer: { text: `E-mail interne à l'équipe, envoyé chaque matin par ${NOM_APPLICATION}. Destinataires : écran Réglages.`, href: link("/parametres") },
  });
  return { subject, text, html, isEmpty, counts, collecte };
}
