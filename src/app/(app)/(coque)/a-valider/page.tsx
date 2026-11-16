import { BellRing, Inbox, Send, UserRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { lotOwnership } from "@/agenda/lots";
import { companyMarksFrom } from "@/brand/company-marks-from";
import { getChoix, getEntrepriseAppareil } from "@/companies/choix-serveur";
import { manquesFiche, manquesTexte, trousDeFiche } from "@/companies/fiche";
import { Badge, CountBadge, type BadgeTone } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FormMessage } from "@/components/ui/field";
import { Meta, MetaItem } from "@/components/ui/meta";
import { PageCartouche, type CartoucheCell } from "@/components/ui/page-cartouche";
import { Panel, listClass, panelLinkClass, rowClass } from "@/components/ui/panel";
import { Revele } from "@/components/ui/revele";
import { contactMailto, placeholderCount } from "@/contacts/content";
import { formatCount } from "@/estimates/numbers";
import { FOLLOWUP_DAYS } from "@/followups/config";
import { requireUser } from "@/lib/auth";
import type { Tables } from "@/lib/database.types";
import { longDate, relativeDateTime, shortDate, todayZurich } from "@/lib/format";
import { displayHeading } from "@/lib/sentence-case";
import { companiesWithMail } from "@/mail/send";
import { canalDeLaLettre, departDeLaLettre, enveloppeHorsEmail, gesteHorsEmail } from "@/offers/canal";
import type { OfferContent, OfferKind } from "@/offers/draft";
import { ecritsDeLaRelance, refusDesCrochets, textesQuiPartent } from "@/offers/crochets";
import { outgoingEmail, signatureBlock } from "@/offers/emails";
import { feuVert, feuilleHref, ficheHref, missingLine, phraseFeuille, phraseWord, trousHref, trousLabel, trousQuiRetiennent, type ReadinessRow } from "@/offers/readiness";
import { sentLabel } from "@/quotes/channel";
import { ACCEPT_LINK_MARKER, fillAcceptLink } from "@/quotes/email";
import { followUpAcceptUrl } from "@/quotes/signals";
import { memberOptions } from "@/team/members";
import { displayName } from "@/team/rules";
import { getDayCounts } from "@/today/request";
import type { DayCountKey } from "@/today/types";
import { LienToutes } from "@/app/(app)/shell/entreprise-choix";
import { ofName } from "@/app/(app)/tri/labels";
import { loadReadyContacts } from "../tri/load";
import { ReadyTray } from "../tri/ready-tray";
import { DraftReturnCheck } from "./draft-return-check";
import { FeuVert } from "./feu-vert";
import { FollowUpItem } from "./followup-item";
import { FollowUpsButton } from "./followups-button";
import { RelanceEnSuspens } from "./followup-suspens";
import { LetterCard, type Letter, type LetterGesture } from "./letter-card";
import { ENVOI_EN_COURS, etatEnvoi, texteEnvoi } from "@/offers/texte-envoi";
import { lienDuDevis } from "@/quotes/lien-du-devis";

export const metadata: Metadata = { title: "À valider" };

const VIEWS = { lettres: "Lettres prêtes", questions: "Questions prêtes", trous: "Trous à remplir", relances: "Relances" } as const;
type View = keyof typeof VIEWS;
// Vues de v3.3, encore dans les liens de l'alerte et du récapitulatif.
const OLD_VIEWS: Record<string, View> = { partir: "lettres", bloques: "trous" };

const NBSP = "\u00a0";

// Adresse postale (un numéro postal) de l'architecte : celle de l'avis, ou celle du bureau si l'avis n'en donne aucune
// (même règle que triage_candidates.has_architect_address au Tri).
const POSTAL_RE = /[1-9]\d{3}/;

function daysSince(value: string | null | undefined) {
  return value ? Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 86_400_000)) : null;
}

/** Motif de la relance, affiché en pastille ; quote : relance d'un devis sur plans. */
function reasonBadge(
  reason: string,
  sentAt: string | null | undefined,
  decisionOn: string | null | undefined,
  quote = false,
): { label: string; tone: BadgeTone } {
  if (reason === "permis_delivre") {
    const label = decisionOn ? `Permis délivré le ${shortDate(decisionOn)}` : "Permis délivré";
    return { label, tone: "success" };
  }
  const days = daysSince(sentAt);
  const prefix = quote ? "Devis sans réponse" : "Sans réponse";
  const label = days === null ? prefix : `${prefix} depuis ${days} jour${days > 1 ? "s" : ""}`;
  return { label, tone: "warning" };
}

function place(commune: string | null | undefined, canton?: string | null) {
  return [commune?.trim(), canton].filter(Boolean).join(", ") || null;
}

/** « 4 brouillons », espace insécable : le nombre ne reste pas seul en fin de ligne d'une sous-ligne de case. */
function count(value: number, one: string, many: string) {
  return `${value}${NBSP}${value > 1 ? many : one}`;
}

/** Rang d'une lettre dans son entreprise : lettres prêtes, puis questions prêtes, puis les autres. */
function rangEtat(row: ReadinessRow) {
  return row.letter_ready ? 0 : row.questions_ready ? 1 : 2;
}

/** Phrase d'une vue filtrée vide, ou d'une section sans rien dedans. */
function Nothing({ children }: { children: React.ReactNode }) {
  return <p className="rounded-panel border border-line bg-surface px-5 py-4 text-muted lg:px-6">{children}</p>;
}

// Lien en fin de phrase d'un en-tête d'entreprise : souligné (une pièce), 44 px au doigt ; les marges négatives rendent à la
// ligne sa hauteur de texte (20 px) : la cible déborde sur l'interligne au lieu de l'ouvrir.
const groupLinkClass =
  "-my-3 inline-flex min-h-11 items-center font-medium text-accent underline underline-offset-[3px] hover:text-accent-hover pointer-fine:my-0 pointer-fine:min-h-0";

// Clés de day_counts qui font la pastille « À valider » : leur différence entre toutes et l'entreprise est la ligne
// « Ailleurs » (exacte, objet par objet : chaque objet de l'entreprise est aussi un objet de toutes).
const PASTILLE: DayCountKey[] = ["drafts_letters_ready", "drafts_questions_ready", "followups_to_validate", "contacts_ready_clean"];

// Lectures filtrées avec une entreprise : les plus récentes, dont on garde celles qui la concernent (règles « relance » et
// « envoi » : le message commun d'un envoi compte pour toutes ses entreprises).
const RELANCES_LUES = 300;
const ENVOYES_LUS = 100;
const RELANCES = 100;
const ENVOYES = 20;

const EMPTY_VIEW: Record<Exclude<View, "relances">, string> = {
  lettres: "Aucune lettre n'est prête pour l'instant.",
  questions: "Aucune offre n'a ses questions prêtes pour l'instant.",
  trous: "Aucun trou à remplir.",
};

export default async function ToValidatePage({ searchParams }: { searchParams: Promise<{ mes?: string; vue?: string }> }) {
  const { mes, vue: rawVue } = await searchParams;
  const asked = rawVue && Object.hasOwn(OLD_VIEWS, rawVue) ? OLD_VIEWS[rawVue] : rawVue;
  const view: View | null = asked && Object.hasOwn(VIEWS, asked) ? (asked as View) : null;
  // Le cookie brut (sans lecture de la base) suffit pour lancer les lectures filtrées en même temps que le choix validé ;
  // elles sont refaites sans entreprise si les deux diffèrent (cookie périmé, rare) : aucune vague de lectures de plus.
  const [{ supabase, user }, appareil] = await Promise.all([requireUser(), getEntrepriseAppareil()]);
  // « Mes brouillons » : ceux attribués à l'utilisateur, les relances de ces brouillons et celles des devis qu'il a créés
  // (un devis n'est attribué à personne : on retient celui qui l'a créé).
  const mine = mes === "1";
  const today = todayZurich();
  const withMailPromise = companiesWithMail();
  // Brouillons ouverts, « Mes brouillons (n) » et messages communs : de l'entreprise choisie seulement.
  const parEntreprise = (e: string | null) => {
    const pendingQuery = supabase
      .from("offer_drafts")
      .select(
        "id, kind, status, channel, recipient_kind, recipient_name, recipient_email, recipient_phone, recipient_address, content, updated_at, project_id, company_id, assigned_to, projects(title, description, nature, commune, canton, kind, offer_deadline, inquiry_end, published_on, contracting_authority, architect, architect_contact, lots_cfc, architects(address), project_analyses(summary))",
      )
      .in("status", ["brouillon", "pret"]);
    const scoped = e ? pendingQuery.eq("company_id", e) : pendingQuery;
    const mineQuery = supabase
      .from("offer_drafts")
      .select("id", { count: "exact", head: true })
      .in("status", ["brouillon", "pret"])
      .eq("assigned_to", user.id);
    return Promise.all([
      (mine ? scoped.eq("assigned_to", user.id) : scoped).order("updated_at", { ascending: false }).limit(300),
      e ? mineQuery.eq("company_id", e) : mineQuery,
      // Messages communs du tri à faire partir (e-mail, courrier ou appel), pour toute l'équipe.
      withMailPromise.then((mail) => loadReadyContacts(supabase, mail, e)),
    ]);
  };
  const envoisQuery = () =>
    supabase
      .from("offer_drafts")
      .select("id, kind, status, recipient_email, recipient_name, sent_via, sent_at, send_error, project_id, company_id, projects(title, description, nature, commune, project_analyses(summary)), project_contacts(company_ids)")
      .eq("status", "envoye")
      // Message commun : une seule ligne, celle de l'entreprise signataire, qui porte le destinataire.
      .eq("group_member", false);
  const sentQuery = envoisQuery();
  // Les envois en cours ou non confirmés, lus à part : un envoi non confirmé ancien reste visible, quels que soient les
  // derniers envois.
  const suspensQuery = envoisQuery().eq("send_error", ENVOI_EN_COURS);
  const SELECT_RELANCE =
    "id, reason, quote_id, subject, body, recipient_email, status, sent_at, send_error, offer_drafts(project_id, company_id, sent_at, assigned_to, profiles(full_name), projects(title, description, nature, commune, decision_on, project_analyses(summary)), project_contacts(company_ids)), quotes(company_id, title, client_name, sent_at, sent_channel)";
  const followUpsQuery = supabase.from("follow_ups").select(SELECT_RELANCE, { count: "exact" }).eq("status", "a_valider");
  // Les relances réservées pour l'envoi mais jamais confirmées (« envoyée » avec la marque) : elles ne sont pas parties, elles
  // ont leur liste, avec « Oui, elle est partie » et « Renvoyer » (lettres et devis).
  const relancesSuspensQuery = supabase.from("follow_ups").select(SELECT_RELANCE).eq("status", "envoye").eq("send_error", ENVOI_EN_COURS);
  // Le filtre d'une jointure facultative ne vide que la jointure : on garde ensuite les relances dont l'une reste remplie.
  const lesMiennes = <Q extends typeof relancesSuspensQuery>(q: Q): Q =>
    mine ? (q.eq("offer_drafts.assigned_to", user.id).eq("quotes.created_by", user.id).or("offer_drafts.not.is.null,quotes.not.is.null") as Q) : q;
  const relancesQuery = mine
    ? followUpsQuery
        .eq("offer_drafts.assigned_to", user.id)
        .eq("quotes.created_by", user.id)
        .or("offer_drafts.not.is.null,quotes.not.is.null")
    : followUpsQuery;
  const [
    { data: readiness, error: readinessError },
    { data: holeRows },
    lusSurAppareil,
    { data: sentRows },
    { data: suspensRows },
    { data: followUpRows, count: followUpCount },
    { data: relancesSuspensRows },
    { data: companyRows },
    members,
    withMail,
    choix,
  ] = await Promise.all([
    // La seule définition des états d'une lettre (pastille, accueil, Tri) : lettre prête, questions prêtes, trous, causes.
    supabase.rpc("draft_readiness", { p_today: today }),
    // Trous de chaque brouillon ouvert : les trous de fiche de chaque entreprise.
    supabase.rpc("draft_holes"),
    parEntreprise(appareil),
    (mine ? sentQuery.eq("assigned_to", user.id) : sentQuery).order("sent_at", { ascending: false, nullsFirst: false }).limit(appareil ? ENVOYES_LUS : ENVOYES),
    (mine ? suspensQuery.eq("assigned_to", user.id) : suspensQuery).order("sent_at", { ascending: true }).limit(200),
    relancesQuery.order("created_at", { ascending: false }).limit(appareil ? RELANCES_LUES : RELANCES),
    lesMiennes(relancesSuspensQuery).order("sent_at", { ascending: true }).limit(200),
    // Entreprises, actives ou non : sceaux (lettres avec voisines), signature du texte qui partirait, manques de la fiche.
    supabase.from("companies").select("*").order("name"),
    memberOptions(supabase),
    withMailPromise,
    // Choix validé de l'appareil (déjà lu par la mise en page) : une entreprise active, sinon toutes.
    getChoix(),
  ]);
  const entreprise = choix?.id ?? null;
  const [{ data: pending }, { count: mineCount }, contacts] = entreprise === appareil ? lusSurAppareil : await parEntreprise(entreprise);
  // Relance d'un envoi : son entreprise ou celles de son message commun ; d'un devis : l'entreprise du devis.
  const deLEntreprise = (f: NonNullable<typeof followUpRows>[number]) =>
    f.quotes
      ? f.quotes.company_id === entreprise
      : f.offer_drafts != null && (f.offer_drafts.company_id === entreprise || (f.offer_drafts.project_contacts?.company_ids.includes(entreprise ?? "") ?? false));
  const followUps = entreprise ? (followUpRows ?? []).filter(deLEntreprise) : (followUpRows ?? []).slice(0, RELANCES);
  const relancesEnSuspens = (relancesSuspensRows ?? []).filter((f) => (f.offer_drafts || f.quotes) && (!entreprise || deLEntreprise(f)));
  const pourEntreprise = <T extends { company_id: string; project_contacts: { company_ids: string[] } | null }>(lignes: T[]) =>
    entreprise ? lignes.filter((d) => d.company_id === entreprise || (d.project_contacts?.company_ids.includes(entreprise) ?? false)) : lignes;
  // « Envoyés récemment » : les envois confirmés seulement ; les envois en suspens ont leur liste (suspensRows, sans limite des 20).
  const sent = pourEntreprise((sentRows ?? []).filter((d) => !etatEnvoi(d))).slice(0, ENVOYES);
  const enSuspens = pourEntreprise(suspensRows ?? []);
  if (readinessError) throw new Error(`À valider : lecture des brouillons impossible : ${readinessError.message}`);

  const companies = companyRows ?? [];
  const companyById = new Map(companies.map((c) => [c.id, c]));
  const marks = companyMarksFrom(companies);
  // Entreprises des groupes de lettres et du « Feu vert » : celle du choix seulement.
  const shownCompanies = entreprise ? companies.filter((c) => c.id === entreprise) : companies;
  const markOf = (id: string | null | undefined) => {
    const mark = id ? marks.get(id) : undefined;
    return mark ? [{ letters: mark.letters, material: mark.material }] : undefined;
  };
  const rows = new Map((readiness ?? []).map((r) => [r.draft_id, r as ReadinessRow]));

  // Trous de fiche de chaque entreprise, dans les lettres qui peuvent encore partir et dont le champ est encore vide sur la
  // fiche : leur somme est day_counts.profile_holes.
  const ficheHoles = trousDeFiche(holeRows ?? [], rows, companyById);

  // Une lettre par brouillon ouvert lu par draft_readiness (un brouillon changé entre les deux lectures attend le rendu suivant).
  const letters = (pending ?? []).flatMap((d): { letter: Letter; row: ReadinessRow; word: string | null; heading: string; end: string | null }[] => {
    const row = rows.get(d.id);
    const project = d.projects;
    const company = companyById.get(d.company_id);
    const mark = marks.get(d.company_id);
    if (!row || !project || !company || !mark) return [];
    const kind = row.kind;
    const offer = project.kind === "appel_offres";
    const title = displayHeading(project, { fallback: "Projet" });
    const href = `/projets/${d.project_id}/offre/${d.company_id}?depuis=a-valider`;
    const end = offer ? project.offer_deadline : project.inquiry_end;
    const endLabel = offer ? "Délai d'offre" : "Fin d'enquête";
    // Cote et échéance seulement pour une fenêtre encore ouverte dont la fin est connue.
    const open = Boolean(end) && !row.window_closed_on;
    const content = d.content as unknown as OfferContent;
    // Une lettre qui ne peut plus partir (fenêtre fermée, message commun) : ni trous, ni enveloppe, ni courrier ; les
    // remplir ne la ferait pas partir (ses trous ne comptent nulle part).
    const vivante = !row.window_closed_on && !row.common_message;
    // Lettre par entreprise par la poste ou par téléphone (accord du 16.11.2026) : son enveloppe porte le nom et l'adresse (ou
    // le numéro), son geste n'est jamais un envoi par e-mail. draft_readiness la dit « sans destinataire » (elle n'a pas
    // d'e-mail) : ce manque ne compte pas pour elle.
    const canal = kind === "prise_de_contact" ? canalDeLaLettre(d) : null;
    const horsEmail = canal === "courrier" || canal === "telephone";
    const lignes = horsEmail ? enveloppeHorsEmail(d) : null;
    // Lettre par la poste : seuls comptent les trous de la lettre (l'e-mail ne partira pas).
    // Les passages qui retiennent le départ (holes_depart) ; sans eux (base d'avant), pour la poste, ceux de la lettre seule.
    const trous = typeof row.holes_depart === "number" ? row.holes_depart : canal === "courrier" ? placeholderCount(content.cover_letter) : row.holes;
    // L'enveloppe d'une lettre vivante sans adresse dit déjà « Destinataire à trouver » : la ligne « Il manque » ne le répète pas.
    const line = missingLine({ ...row, canal }, { projectId: d.project_id, companyId: d.company_id, enveloppe: (vivante && !d.recipient_email?.trim()) || horsEmail });

    // Questions de l'offre ou e-mail de la prise de contact, tels qu'ils partiraient : envoi réglé, sinon la messagerie.
    // outgoingEmail ne lit du projet que son titre et sa description.
    const sendGesture = (labels: { send: string; mailto: string }): LetterGesture => {
      const email =
        kind === "offre" && !Array.isArray(content.questions)
          ? null
          : outgoingEmail(kind as OfferKind, content, { title: project.title, description: project.description } as Tables<"projects">, company);
      // Un crochet resté dans ce qui partirait (« [Téléphone] ») : ni envoi, ni lien de messagerie, le texte d'abord.
      if (!email || refusDesCrochets(textesQuiPartent(kind, "email", content), signatureBlock(company))) return { type: "link", label: "Compléter le texte", href: `${href}#texte` };
      if (withMail.has(d.company_id)) return { type: "send", label: labels.send };
      const link = contactMailto(d.recipient_email, email.subject, email.text);
      return { type: "mailto", label: labels.mailto, href: link.href, copyText: link.full ? null : email.text };
    };

    // Un seul geste principal : la fenêtre fermée ou le message commun d'abord (remplir ne ferait rien partir), puis les
    // trous, puis l'envoi, puis ce qui débloque.
    let principal: Letter["principal"];
    let secondary: LetterGesture | null = null;
    if (row.window_closed_on) principal = { type: "link", label: "Ouvrir le brouillon", href };
    else if (row.common_message) principal = { type: "link", label: "Voir le message", href: `/projets/${d.project_id}/contact?depuis=a-valider` };
    else if (trous > 0) {
      principal = { type: "link", label: "Remplir les trous", href: trousHref(row), icon: "trous" };
      if (row.questions_ready) secondary = sendGesture({ send: "Envoyer les questions", mailto: "Envoyer les questions" });
    } else if (horsEmail) {
      principal = gesteHorsEmail({ ...d, cover_letter: content.cover_letter ?? null }, href) ?? { type: "link", label: "Ouvrir le brouillon", href };
    } else if (row.sendable) {
      principal = sendGesture(
        kind === "offre"
          ? { send: "Valider et envoyer les questions", mailto: "Ouvrir dans ma messagerie" }
          : { send: "Valider et envoyer", mailto: "Ouvrir dans ma messagerie" },
      );
    } else if (row.missing_recipient && (kind === "prise_de_contact" || !row.letter_ready)) principal = { type: "recipient" };
    else if (kind === "offre" && row.fiche_manques > 0) principal = { type: "link", label: "Compléter la fiche", href: ficheHref(d.company_id), icon: "fiche" };
    else if (kind === "offre" && row.letter_ready) principal = { type: "link", label: "Télécharger l'offre (Word)", href: `/api/offres/${d.id}/docx`, download: true };
    else principal = { type: "link", label: "Compléter le texte", href: `${href}#texte` };

    // « À vérifier » : un lot CFC officiel de l'appel d'offres hors des codes de l'entreprise (même lecture que l'Agenda).
    const lots = offer ? (project.lots_cfc ?? []) : [];
    const verifier =
      lots.length > 0 &&
      company.cfc_codes.length > 0 &&
      !lotOwnership(lots.map((code) => ({ code, label: "" })), [{ id: company.id, cfc: company.cfc_codes }]).own
        ? `À vérifier${NBSP}: lot${lots.length > 1 ? "s" : ""} CFC ${lots.join(", ")}, hors de vos codes (${company.cfc_codes.join(", ")}).`
        : null;

    const postal = POSTAL_RE.test(project.architect_contact?.trim() || project.architects?.address || "");
    const questions = row.questions_ready && Array.isArray(content.questions) ? content.questions.filter((q) => typeof q === "string" && q.trim()).length : null;
    const letter: Letter = {
      id: d.id,
      kind,
      company: { short: mark.short, name: company.name, letters: mark.letters, material: mark.material },
      title,
      href,
      place: place(project.commune, project.canton),
      window: open && end ? { start: project.published_on, end, endTime: offer ? end : null, label: endLabel } : null,
      deadline: open && end ? { date: end, label: endLabel } : null,
      windowEnd: end,
      recipient: {
        name: (horsEmail ? d.recipient_name : offer ? project.contracting_authority : project.architect)?.trim() || null,
        email: horsEmail ? null : d.recipient_email?.trim() || null,
        lignes,
      },
      depart: kind === "prise_de_contact" ? departDeLaLettre(d) : null,
      holes: vivante ? trous : 0,
      questions,
      // Lettre par la poste : prête quand sa lettre est écrite et sans trou (l'e-mail ne compte pas).
      ready: canal === "courrier" ? trous === 0 && Boolean(content.cover_letter?.trim()) : row.letter_ready,
      verifier,
      missing: line
        ? {
            text: line.text,
            href: row.window_closed_on || row.common_message ? null : line.href,
            kind: row.window_closed_on ? "fenetre" : row.common_message ? "message_commun" : "lien",
          }
        : null,
      byPost: vivante && kind === "prise_de_contact" && !horsEmail && row.missing_recipient && postal ? `/chantiers/${d.project_id}?depuis=a-valider` : null,
      principal,
      secondary,
      vivante,
      assignedTo: d.assigned_to,
    };
    // Renseignements vides du Word : ils ne dépendent que de la fiche, la ligne est écrite une fois par entreprise.
    const word = kind === "offre" && vivante && row.fiche_manques > 0 ? phraseWord(row.fiche_manques, mark.short) : null;
    // Une lettre par la poste ou par téléphone qui a son destinataire n'en manque pas (feu vert, « Saisir N destinataires »).
    const lue = { ...row, ...(lignes ? { missing_recipient: false } : {}), holes: trous, canal };
    return [{ letter, row: lue, word, heading: displayHeading(project, { max: 60, fallback: "Projet" }), end }];
  });

  const canLeave = (row: ReadinessRow) => !row.window_closed_on && !row.common_message;
  const inView = (row: ReadinessRow) =>
    view === "lettres"
      ? row.letter_ready
      : view === "questions"
        ? row.questions_ready && !row.letter_ready
        : view === "trous"
          ? trousQuiRetiennent(row) > 0 && canLeave(row)
          : view === null;
  const shown = letters.filter((l) => inView(l.row));
  // Lettres groupées par entreprise (entreprises par nom) ; dans chacune, prêtes, puis questions prêtes, puis les autres,
  // l'échéance la plus proche d'abord.
  const groups = shownCompanies
    .map((company) => ({
      company,
      items: shown
        .filter((l) => l.row.company_id === company.id)
        .sort((a, b) => rangEtat(a.row) - rangEtat(b.row) || (a.end ?? "9999").localeCompare(b.end ?? "9999")),
    }))
    .filter((g) => g.items.length > 0);
  const relances = followUps;
  // Avec une entreprise, le nombre de day_counts (celui de la pastille), sauf pour « Mes brouillons » : la liste filtrée.
  const relanceCount = !entreprise
    ? (followUpCount ?? relances.length)
    : mine
      ? relances.length
      : (await getDayCounts()).followups_to_validate;

  // Relances qui partiront depuis la messagerie (envoi non réglé) : texte complet, lien de signature encore valable compris.
  const relanceMailto = new Map(
    await Promise.all(
      relances.flatMap((f) => {
        const companyId = f.offer_drafts?.company_id ?? f.quotes?.company_id;
        const company = companyId ? companyById.get(companyId) : undefined;
        // Un crochet resté dans la relance ou la signature : pas de lien de messagerie (l'envoi est refusé aussi).
        if (!f.recipient_email || !company || withMail.has(company.id) || refusDesCrochets(ecritsDeLaRelance(f.subject, f.body, f.quote_id ? ACCEPT_LINK_MARKER : null), signatureBlock(company))) return [];
        return [
          (async () => {
            const body = f.quote_id ? fillAcceptLink(f.body, await followUpAcceptUrl(f.quote_id)) : f.body;
            const text = `${body}\n\n${signatureBlock(company)}`;
            const link = contactMailto(f.recipient_email, f.subject, text);
            return [f.id, { href: link.href, copyText: link.full ? null : text }] as const;
          })(),
        ];
      }),
    ),
  );

  const base = mine ? "/a-valider?mes=1" : "/a-valider";
  const mineLink = mine
    ? { href: view ? `/a-valider?vue=${view}` : "/a-valider", label: "Tous les brouillons" }
    : { href: `/a-valider?mes=1${view ? `&vue=${view}` : ""}`, label: mineCount ? `Mes brouillons (${mineCount})` : "Mes brouillons" };

  const show = (key: View) => view === null || view === key;
  const nothingOpen = letters.length === 0 && contacts.length === 0;
  // Messages communs : tous sans vue ; ceux sans trou dans « Lettres prêtes », ceux qui en ont dans « Trous à remplir ».
  const trayContacts =
    view === "lettres"
      ? contacts.filter((c) => c.placeholders === 0)
      : view === "trous"
        ? contacts.filter((c) => (c.status === "pret" || c.status === "a_imprimer") && c.placeholders > 0)
        : view === null
          ? contacts
          : [];

  return (
    <Revele>
      <div className="space-y-8 lg:space-y-10">
        {/* En-tête : les nombres de day_counts. Il les attend seul : les lettres se préparent pendant ce temps (la mise en page
            attend déjà day_counts, le premier octet ne prend pas en plus le rendu des lettres). */}
        <EnTeteAValider
          view={view}
          base={base}
          mine={mine}
          mineLink={mineLink}
          rows={letters.map((l) => ({ ...l.row, title: l.heading }))}
          companies={shownCompanies}
          entreprise={choix && { id: choix.id, short: choix.short }}
          withMail={withMail}
          relanceCount={relanceCount}
        />

        {view === null && nothingOpen ? (
          <Panel>
            {mine ? (
              <EmptyState
                icon={<UserRound aria-hidden />}
                title="Aucun brouillon ne vous est attribué"
                action={
                  <ButtonLink href="/a-valider" size="sm">
                    Voir tous les brouillons
                  </ButtonLink>
                }
              >
                Les brouillons attribués à un membre de l&apos;équipe se trouvent dans « Tous les brouillons ».
              </EmptyState>
            ) : (
              <EmptyState
                icon={<Inbox aria-hidden />}
                title={choix ? `Rien à valider pour ${choix.short}` : "Rien à valider pour l'instant"}
                action={choix ? <LienToutes /> : undefined}
              >
                Une lettre se prépare quand vous gardez un chantier, sur sa page ou dans Nouveau.
              </EmptyState>
            )}
          </Panel>
        ) : (
          view !== "relances" && (
            <>
              {/* Rien n'est affiché sans message commun ; le plateau gère lui-même le retour de la messagerie ou de l'appel. Le
                  titre compte ce que le plateau montre : un message en préparation ou en échec y figure aussi. */}
              <ReadyTray contacts={trayContacts} variant="panel" title={`Messages communs (${trayContacts.length})`} id="messages-communs" />

              {groups.length > 0 ? (
                <section aria-label="Lettres par entreprise" id="lettres" className="min-w-0 scroll-mt-24 space-y-6">
                  {groups.map(({ company, items }) => {
                    const manques = manquesFiche(company);
                    const n = ficheHoles.get(company.id)?.trous ?? 0;
                    const word = items.find((l) => l.word)?.word;
                    return (
                      <div key={company.id} className="min-w-0 space-y-3">
                        <div>
                          <h2 className="font-display text-panel text-fg">{company.name}</h2>
                          {/* La feuille (4 champs), puis le Word de ses offres, chacun sa phrase et son lien : la feuille ne
                              couvre que 4 des 11 renseignements du soumissionnaire. */}
                          {manques.length > 0 && (
                            <p className="text-small text-fg-2">
                              Il manque {manquesTexte(manques)}
                              {n > 0 ? `${NBSP}: ${count(n, "trou", "trous")} de fiche dans ses lettres.` : "."}{" "}
                              <Link href={feuilleHref(company.id)} className={groupLinkClass}>
                                Remplir
                              </Link>
                            </p>
                          )}
                          {word && (
                            <p className="text-small text-fg-2">
                              {word}{" "}
                              <Link href={ficheHref(company.id)} className={groupLinkClass}>
                                Compléter la fiche
                              </Link>
                            </p>
                          )}
                        </div>
                        <ul className="space-y-3">
                          {items.map(({ letter }) => (
                            <LetterCard key={letter.id} letter={letter} members={members} today={today} />
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </section>
              ) : (
                view !== null && trayContacts.length === 0 && <Nothing>{EMPTY_VIEW[view]}</Nothing>
              )}
            </>
          )
        )}

        {show("relances") && (
          <Panel
            id="relances"
            title={
              <span className="flex items-center gap-2">
                Relances
                <CountBadge value={relanceCount} label="à valider" />
              </span>
            }
            description={`Envois et devis sans réponse depuis ${FOLLOWUP_DAYS} jours, et permis délivrés.`}
            action={relances.length > 0 || mine ? <FollowUpsButton /> : undefined}
            flush
          >
            {relancesEnSuspens.length > 0 && (
              <div className="border-b border-line">
                <p className="px-5 pt-3 text-small font-medium text-muted lg:px-6">Envois en cours ou non confirmés : pas encore partis</p>
                <ul className={listClass}>
                  {relancesEnSuspens.map((f) => {
                    const draft = f.offer_drafts;
                    const quote = f.quotes;
                    const companyId = draft?.company_id ?? quote?.company_id;
                    const title = quote ? quote.title : draft?.projects ? displayHeading(draft.projects, { fallback: "Projet" }) : "Projet";
                    const href = quote && f.quote_id ? lienDuDevis(f.quote_id, "a-valider") : draft ? `/projets/${draft.project_id}/offre/${draft.company_id}?depuis=a-valider` : "/a-valider";
                    return (
                      <RelanceEnSuspens key={f.id} followUpId={f.id} etat={etatEnvoi(f) ?? "en_cours"} recipient={f.recipient_email}>
                        <Link href={href} className="line-clamp-2 font-medium text-fg hover:text-accent hover:underline">
                          {quote ? `Relance du devis : ${title}` : `Relance : ${title}`}
                        </Link>
                        <Meta>
                          <MetaItem kind="company" marks={markOf(companyId)}>
                            {companyId ? companyById.get(companyId)?.name : null}
                          </MetaItem>
                          <MetaItem kind="email" title="Destinataire">
                            {f.recipient_email}
                          </MetaItem>
                          <MetaItem kind="date">{f.sent_at && `Réservée ${relativeDateTime(f.sent_at, today)}`}</MetaItem>
                        </Meta>
                      </RelanceEnSuspens>
                    );
                  })}
                </ul>
              </div>
            )}
            {relances.length > 0 ? (
              <ul className={listClass}>
                {relances.map((f) => {
                  const draft = f.offer_drafts;
                  const quote = f.quotes;
                  const companyId = draft?.company_id ?? quote?.company_id;
                  const company = companyId ? companyById.get(companyId) : undefined;
                  const badge = reasonBadge(f.reason, draft?.sent_at ?? quote?.sent_at, draft?.projects?.decision_on, !!quote);
                  const title = quote ? quote.title : draft?.projects ? displayHeading(draft.projects, { fallback: "Projet" }) : "Projet";
                  const href = quote && f.quote_id
                    ? lienDuDevis(f.quote_id, "a-valider")
                    : draft
                      ? `/projets/${draft.project_id}/offre/${draft.company_id}?depuis=a-valider`
                      : "/a-valider";
                  const sentAt = draft?.sent_at ?? quote?.sent_at;
                  return (
                    <FollowUpItem
                      key={f.id}
                      followUpId={f.id}
                      recipient={f.recipient_email}
                      subject={f.subject}
                      body={f.body}
                      signature={company ? signatureBlock(company) : ""}
                      canSend={!!companyId && withMail.has(companyId)}
                      mailto={relanceMailto.get(f.id) ?? null}
                      project={title}
                      companyHref={companyId ? `/entreprises/${companyId}#envoi` : undefined}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={badge.tone} dot>
                          {badge.label}
                        </Badge>
                      </div>
                      <Link href={href} className="line-clamp-2 font-medium text-fg hover:text-accent hover:underline">
                        {title}
                      </Link>
                      <Meta>
                        <MetaItem kind="company" marks={markOf(companyId)}>
                          {company?.name}
                        </MetaItem>
                        <MetaItem kind="person">{quote?.client_name}</MetaItem>
                        <MetaItem kind="place">{draft?.projects?.commune}</MetaItem>
                        {/* Devis : le libellé de son canal (« Remis en main propre le 31 oct. »), comme le Suivi. */}
                        <MetaItem kind="date">{quote ? sentLabel(quote, today) : sentAt && `Premier e-mail le ${shortDate(sentAt, today)}`}</MetaItem>
                        <MetaItem kind="person">{draft?.assigned_to && `Attribué à ${displayName(draft.profiles?.full_name)}`}</MetaItem>
                        <MetaItem kind="email" title="Destinataire">
                          {f.recipient_email}
                        </MetaItem>
                      </Meta>
                      <p className="truncate text-small text-fg-2" title={f.subject}>
                        <span className="text-muted">Objet :</span> {f.subject}
                      </p>
                      {f.send_error && <FormMessage>Le dernier envoi a échoué : {f.send_error}</FormMessage>}
                    </FollowUpItem>
                  );
                })}
              </ul>
            ) : view === "relances" ? (
              <p className="px-5 pb-3 text-muted lg:px-6">Aucune relance à valider.</p>
            ) : (
              <EmptyState
                icon={<BellRing aria-hidden />}
                title={mine ? "Aucune relance sur vos brouillons ni vos devis" : "Aucune relance à valider"}
                action={mine ? undefined : <FollowUpsButton align="start" />}
              >
                Elles sont préparées chaque matin. Les permis délivrés ne sont suivis que pour les projets vaudois.
              </EmptyState>
            )}
          </Panel>
        )}

        {/* Les offres réservées pour l'envoi mais pas confirmées ne sont pas « envoyées » : elles ont leur propre liste, au-dessus. */}
        {view === null &&
          [
            { titre: "Envois en cours ou non confirmés", lignes: enSuspens, suivre: false },
            // Les lettres par la poste postées y sont aussi, et le disent (« Postée le … »).
            { titre: sent.some((d) => d.sent_via === "courrier") ? "Envoyés ou postés récemment" : "Envoyés récemment", lignes: sent, suivre: true },
          ].map(
            (liste) =>
              liste.lignes.length > 0 && (
                <Panel
                  key={liste.titre}
                  title={liste.titre}
                  flush
                  action={
                    liste.suivre ? (
                      <Link href="/suivi" className={panelLinkClass}>
                        Suivre les réponses
                      </Link>
                    ) : undefined
                  }
                >
                  <ul className={listClass}>
                    {liste.lignes.map((d) => (
                      <li key={d.id}>
                        <Link href={`/projets/${d.project_id}/offre/${d.company_id}?depuis=a-valider`} className={rowClass}>
                          <Send className="shrink-0 text-faint max-sm:hidden" aria-hidden />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium text-fg">
                              {d.projects ? displayHeading(d.projects, { fallback: "Projet" }) : "Projet"}
                            </span>
                            <Meta className="mt-0.5">
                              <MetaItem kind="company" marks={markOf(d.company_id)}>
                                {companyById.get(d.company_id)?.name}
                              </MetaItem>
                              {d.sent_via === "courrier" ? (
                                <MetaItem kind="person" title="Destinataire">
                                  {d.recipient_name}
                                </MetaItem>
                              ) : (
                                <MetaItem kind="email" title="Destinataire">
                                  {d.recipient_email}
                                </MetaItem>
                              )}
                              {/* Les mots de texte-envoi.ts pour un envoi en suspens ; « Envoyé » seulement pour un envoi confirmé ; une
                                  lettre par la poste : « Postée le … ». */}
                              <MetaItem kind="date">
                                {texteEnvoi(etatEnvoi(d)) ??
                                  (d.sent_at && (d.sent_via === "courrier" ? `Postée le ${longDate(d.sent_at)}` : `Envoyé ${relativeDateTime(d.sent_at, today)}`))}
                              </MetaItem>
                            </Meta>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Panel>
              ),
          )}
      </div>
    </Revele>
  );
}

/**
 * En-tête d'À valider : cartouche (les nombres de day_counts, ceux de la pastille et de l'accueil ; avec « Mes brouillons »,
 * ceux de vos brouillons, les messages communs restant ceux de l'équipe), « Feu vert » et le bloc de la feuille des
 * entreprises. Seul à attendre day_counts (partagé avec la mise en page par le cache de React).
 */
async function EnTeteAValider({
  view,
  base,
  mine,
  mineLink,
  rows,
  companies,
  entreprise,
  withMail,
  relanceCount,
}: {
  view: View | null;
  base: string;
  mine: boolean;
  mineLink: { href: string; label: string };
  /** Lignes de draft_readiness des lettres affichées (vos brouillons avec « Mes brouillons »), avec le titre court du chantier. */
  rows: (ReadinessRow & { title: string })[];
  companies: Tables<"companies">[];
  /** Entreprise du choix de l'appareil (nom court), null : toutes. */
  entreprise: { id: string; short: string } | null;
  withMail: ReadonlySet<string>;
  relanceCount: number;
}) {
  const counts = await getDayCounts();
  const canLeave = (row: ReadinessRow) => !row.window_closed_on && !row.common_message;
  const waiting = rows.filter((r) => !r.letter_ready).length;
  // Avec une entreprise, ses trous de fiche et sa seule feuille, comme le bloc de la feuille plus bas.
  const feuVertItems = feuVert(rows, companies, withMail, { trous: counts.profile_holes, lettres: counts.profile_holes_drafts, entreprise });
  const draftsLettres = mine ? rows.filter((r) => r.letter_ready).length : counts.drafts_letters_ready;
  const draftsQuestions = mine ? rows.filter((r) => r.questions_ready && !r.letter_ready).length : counts.drafts_questions_ready;
  const draftsHoles = mine ? rows.filter(canLeave).reduce((sum, r) => sum + trousQuiRetiennent(r), 0) : counts.drafts_holes;
  const draftsWithHoles = mine ? rows.filter((r) => canLeave(r) && trousQuiRetiennent(r) > 0).length : counts.drafts_with_holes;
  const lettresPretes = draftsLettres + counts.contacts_ready_clean;
  const trous = draftsHoles + counts.contacts_holes;
  const lettresTrouees = draftsWithHoles + counts.contacts_with_holes;
  const actives = counts.companies_active;
  // Ce que le choix cache : à valider pour d'autres entreprises, clé par clé de la pastille.
  const ailleurs = entreprise && counts.toutes ? PASTILLE.reduce((sum, k) => sum + Math.max(0, counts.toutes![k] - counts[k]), 0) : 0;
  const viewHref = (key: View, hash = "") => (view === key ? base : `${base}${mine ? "&" : "?"}vue=${key}${hash}`);
  const cells: CartoucheCell[] = [
    {
      label: "Lettres prêtes",
      value: lettresPretes,
      sub:
        [
          draftsLettres > 0 ? count(draftsLettres, "brouillon", "brouillons") : null,
          counts.contacts_ready_clean > 0 ? count(counts.contacts_ready_clean, "message commun", "messages communs") : null,
        ]
          .filter(Boolean)
          .join(", ") || "Aucune lettre",
      href: viewHref("lettres"),
      active: view === "lettres",
    },
    {
      label: "Questions prêtes",
      value: draftsQuestions,
      sub: draftsQuestions > 0 ? "à l'adjudicateur" : "Aucune offre",
      href: viewHref("questions"),
      active: view === "questions",
    },
    {
      // Des trous : le rouge est permis (décision 3). Une lettre qui ne peut plus partir n'y compte pas.
      label: "Trous à remplir",
      value: trous > 0 ? <span className="text-signal">{trous}</span> : 0,
      sub: trous > 0 ? `dans ${count(lettresTrouees, "lettre", "lettres")}` : "Aucun trou",
      href: viewHref("trous"),
      active: view === "trous",
    },
    {
      label: "Relances",
      value: relanceCount,
      sub: relanceCount > 0 ? "à valider" : "Aucune à valider",
      href: viewHref("relances", "#relances"),
      active: view === "relances",
    },
  ];

  return (
    <>
      <PageCartouche
        title="À valider"
        label="À valider en chiffres"
        meta={
          <>
            <Link
              href={mineLink.href}
              className="inline-flex min-h-(--control-h) items-center text-small font-medium text-accent hover:underline pointer-fine:min-h-0"
            >
              {mineLink.label}
            </Link>
            {waiting > 0 && view !== "relances" && <FeuVert items={feuVertItems} waiting={waiting} />}
          </>
        }
        help="Les brouillons sont préparés chaque matin pour les projets très pertinents. Une lettre n'est prête qu'à zéro trou, Word compris. Rien ne part sans votre geste : un envoi depuis l'application, ou depuis votre messagerie."
        cells={cells}
        view={view ? { label: VIEWS[view], clearHref: base } : undefined}
      />

      {ailleurs > 0 && (
        <p className="-mt-4 text-small text-muted lg:-mt-6">
          Ailleurs{NBSP}: {formatCount(ailleurs)} à valider pour d&apos;autres entreprises.
        </p>
      )}

      <DraftReturnCheck className="-mt-4 lg:-mt-6" />

      {/* Feuille des entreprises : 4 renseignements qui remplissent les trous de fiche de toutes les lettres ; elle porte
          une décision (cadre fort) et le seul bouton principal de sa zone. */}
      {counts.companies_sheet_incomplete > 0 && view !== "relances" && (
        <section aria-labelledby="feuille-titre" className="rounded-panel border border-line-strong bg-surface p-5">
          <div className="flex items-start justify-between gap-3">
            <h2 id="feuille-titre" className="font-display text-panel text-fg">
              {entreprise ? `Feuille ${ofName(entreprise.short)}` : actives > 1 ? `Feuille des ${actives} entreprises` : "Feuille de l'entreprise"}
            </h2>
            {counts.profile_holes > 0 && (
              <Badge tone="signal" className="mt-0.5 shrink-0">
                {trousLabel(counts.profile_holes)}
              </Badge>
            )}
          </div>
          <p className="mt-0.5 text-small text-muted">Signataire, téléphone, e-mail, localité.</p>
          <p className="mt-2 text-fg-2">{phraseFeuille(counts.profile_holes, counts.profile_holes_drafts)}</p>
          <ButtonLink
            href={feuilleHref(entreprise?.id)}
            variant="primary"
            className="mt-4 max-sm:w-full"
          >
            Remplir la feuille
          </ButtonLink>
        </section>
      )}
    </>
  );
}
