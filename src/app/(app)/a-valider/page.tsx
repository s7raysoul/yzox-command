import { BellRing, Inbox, Send, UserRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { companyMarksFrom } from "@/brand/company-marks-from";
import { Badge, CountBadge, type BadgeTone } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FormMessage } from "@/components/ui/field";
import { Meta, MetaItem } from "@/components/ui/meta";
import { PageCartouche, type CartoucheCell } from "@/components/ui/page-cartouche";
import { Panel, listClass, panelLinkClass, rowClass } from "@/components/ui/panel";
import { Revele } from "@/components/ui/revele";
import { contactMailto } from "@/contacts/content";
import { FOLLOWUP_DAYS } from "@/followups/config";
import { requireUser } from "@/lib/auth";
import type { Tables } from "@/lib/database.types";
import { relativeDateTime, shortDate, todayZurich } from "@/lib/format";
import { displayHeading } from "@/lib/sentence-case";
import { companiesWithMail } from "@/mail/send";
import type { OfferContent, OfferKind } from "@/offers/draft";
import { outgoingEmail, signatureBlock } from "@/offers/emails";
import { feuVert, missingLine, primaryBlocker, type DraftBlocker, type ReadinessRow } from "@/offers/readiness";
import { sentLabel } from "@/quotes/channel";
import { fillAcceptLink } from "@/quotes/email";
import { followUpAcceptUrl } from "@/quotes/signals";
import { memberOptions } from "@/team/members";
import { displayName } from "@/team/rules";
import { loadReadyContacts } from "../tri/load";
import { ReadyTray } from "../tri/ready-tray";
import { DraftReturnCheck } from "./draft-return-check";
import { FeuVert } from "./feu-vert";
import { FollowUpItem } from "./followup-item";
import { FollowUpsButton } from "./followups-button";
import { LetterCard, type Letter, type LetterGesture } from "./letter-card";
import { PrepareButton } from "./prepare-button";

export const metadata: Metadata = { title: "À valider" };

const VIEWS = { partir: "Peuvent partir", bloques: "Bloqués", relances: "Relances" } as const;
type View = keyof typeof VIEWS;

/** Groupes de « Bloqués », dans cet ordre : la cause principale de chaque brouillon (primaryBlocker). */
const BLOCKED_GROUPS: { cause: DraftBlocker["cause"]; title: string; sub: [string, string] }[] = [
  { cause: "destinataire", title: "Destinataire à trouver", sub: ["sans destinataire", "sans destinataire"] },
  { cause: "texte", title: "Texte à compléter", sub: ["texte à compléter", "textes à compléter"] },
  { cause: "message_commun", title: "Un message commun part déjà", sub: ["déjà couvert par un message commun", "déjà couverts par un message commun"] },
  { cause: "fenetre", title: "Fenêtre fermée", sub: ["fenêtre fermée", "fenêtres fermées"] },
];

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
  return `${value}\u00a0${value > 1 ? many : one}`;
}

/** Manques de la fiche d'une entreprise qui mettent des « [à compléter] » dans les textes (même règle que feuVert). */
function profileGaps(company: Pick<Tables<"companies">, "signatory_name" | "phone" | "email"> | undefined) {
  const gaps: ("signataire" | "téléphone" | "e-mail")[] = [];
  if (!company) return gaps;
  if (!company.signatory_name?.trim()) gaps.push("signataire");
  if (!company.phone?.trim()) gaps.push("téléphone");
  if (!company.email?.trim()) gaps.push("e-mail");
  return gaps;
}

/** Section de la pile de lettres (« Peuvent partir », « Bloqués ») : un titre, une action facultative, puis les groupes. */
function LetterSection({ id, title, action, children }: { id: string; title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`${id}-titre`} className="min-w-0 scroll-mt-24 space-y-4" id={id}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id={`${id}-titre`} className="font-display text-panel text-fg">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function GroupTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="font-medium text-fg-2">{children}</h3>;
}

/** Phrase d'une vue filtrée vide, ou d'une section sans rien dedans. */
function Nothing({ children }: { children: React.ReactNode }) {
  return <p className="rounded-panel border border-line bg-surface px-5 py-4 text-muted lg:px-6">{children}</p>;
}

export default async function ToValidatePage({ searchParams }: { searchParams: Promise<{ mes?: string; vue?: string }> }) {
  const { mes, vue: rawVue } = await searchParams;
  const view: View | null = rawVue && Object.hasOwn(VIEWS, rawVue) ? (rawVue as View) : null;
  const { supabase, user } = await requireUser();
  // « Mes brouillons » : ceux attribués à l'utilisateur, les relances de ces brouillons et celles des devis qu'il a créés
  // (un devis n'est attribué à personne : on retient celui qui l'a créé).
  const mine = mes === "1";
  const today = todayZurich();
  const withMailPromise = companiesWithMail();
  const pendingQuery = supabase
    .from("offer_drafts")
    .select(
      "id, kind, recipient_email, content, updated_at, project_id, company_id, assigned_to, projects(title, description, nature, commune, canton, kind, offer_deadline, inquiry_end, published_on, contracting_authority, architect, architect_contact, architects(address), project_analyses(summary))",
    )
    .in("status", ["brouillon", "pret"]);
  const sentQuery = supabase
    .from("offer_drafts")
    .select("id, kind, recipient_email, sent_at, project_id, company_id, projects(title, description, nature, commune, project_analyses(summary))")
    .eq("status", "envoye")
    // Message commun : une seule ligne, celle de l'entreprise signataire, qui porte le destinataire.
    .eq("group_member", false);
  const followUpsQuery = supabase
    .from("follow_ups")
    .select(
      "id, reason, quote_id, subject, body, recipient_email, send_error, offer_drafts(project_id, company_id, sent_at, assigned_to, profiles(full_name), projects(title, description, nature, commune, decision_on, project_analyses(summary))), quotes(company_id, title, client_name, sent_at, sent_channel)",
      { count: "exact" },
    )
    .eq("status", "a_valider");
  // Le filtre d'une jointure facultative ne vide que la jointure : on garde ensuite les relances dont l'une reste remplie.
  const relancesQuery = mine
    ? followUpsQuery
        .eq("offer_drafts.assigned_to", user.id)
        .eq("quotes.created_by", user.id)
        .or("offer_drafts.not.is.null,quotes.not.is.null")
    : followUpsQuery;
  const [
    { data: readiness, error: readinessError },
    { data: pending },
    { data: sent },
    { data: followUps, count: followUpCount },
    { count: mineCount },
    { data: companyRows },
    members,
    contacts,
    withMail,
  ] = await Promise.all([
    // La seule définition de « peut partir » (pastille, accueil, Tri) : les causes de chaque brouillon ouvert.
    supabase.rpc("draft_readiness", { p_today: today }),
    (mine ? pendingQuery.eq("assigned_to", user.id) : pendingQuery).order("updated_at", { ascending: false }).limit(300),
    (mine ? sentQuery.eq("assigned_to", user.id) : sentQuery).order("sent_at", { ascending: false, nullsFirst: false }).limit(20),
    relancesQuery.order("created_at", { ascending: false }).limit(100),
    supabase
      .from("offer_drafts")
      .select("id", { count: "exact", head: true })
      .in("status", ["brouillon", "pret"])
      .eq("assigned_to", user.id),
    // Toutes les entreprises : sceaux (lettres avec voisines), signature du texte qui partirait, manques de la fiche.
    supabase.from("companies").select("*").order("name"),
    memberOptions(supabase),
    // Messages communs du tri à faire partir (e-mail, courrier ou appel), pour toute l'équipe.
    withMailPromise.then((mail) => loadReadyContacts(supabase, mail)),
    withMailPromise,
  ]);
  if (readinessError) throw new Error(`À valider : lecture des brouillons impossible : ${readinessError.message}`);

  const companies = companyRows ?? [];
  const companyById = new Map(companies.map((c) => [c.id, c]));
  const marks = companyMarksFrom(companies);
  const markOf = (id: string | null | undefined) => {
    const mark = id ? marks.get(id) : undefined;
    return mark ? [{ letters: mark.letters, material: mark.material }] : undefined;
  };
  const rows = new Map((readiness ?? []).map((r) => [r.draft_id, r as ReadinessRow]));

  // Une lettre par brouillon ouvert lu par draft_readiness (un brouillon changé entre les deux lectures attend le rendu suivant).
  const letters = (pending ?? []).flatMap((d): { letter: Letter; row: ReadinessRow; heading: string }[] => {
    const row = rows.get(d.id);
    const project = d.projects;
    const company = companyById.get(d.company_id);
    const mark = marks.get(d.company_id);
    if (!row || !project || !company || !mark) return [];
    const kind = row.kind;
    const offer = project.kind === "appel_offres";
    const title = displayHeading(project, { fallback: "Projet" });
    const href = `/projets/${d.project_id}/offre/${d.company_id}?depuis=a-valider`;
    const first = primaryBlocker(row);
    const end = offer ? project.offer_deadline : project.inquiry_end;
    const endLabel = offer ? "Délai d'offre" : "Fin d'enquête";
    // Cote et échéance seulement pour une fenêtre encore ouverte dont la fin est connue.
    const open = Boolean(end) && !row.window_closed_on;
    const line = missingLine(row, { projectId: d.project_id, companyId: d.company_id, companyShort: mark.short, profileGaps: profileGaps(company) });

    let gesture: LetterGesture = { type: "none" };
    if (row.sendable && withMail.has(d.company_id)) gesture = { type: "send" };
    else if (row.sendable) {
      const content = d.content as unknown as OfferContent;
      // outgoingEmail ne lit du projet que son titre et sa description (objet et texte des questions d'une offre).
      const email =
        kind === "offre" && !Array.isArray(content.questions)
          ? null
          : outgoingEmail(kind as OfferKind, content, { title: project.title, description: project.description } as Tables<"projects">, company);
      if (email) {
        const link = contactMailto(d.recipient_email, email.subject, email.text);
        gesture = { type: "mailto", href: link.href, copyText: link.full ? null : email.text };
      } else gesture = { type: "complete", label: "Compléter le texte", href: `${href}#texte` };
    } else if (first?.cause === "texte" && line) {
      gesture = { type: "complete", label: line.href.startsWith("/entreprises/") ? "Compléter la fiche" : "Compléter le texte", href: line.href };
    }

    const postal = POSTAL_RE.test(project.architect_contact?.trim() || project.architects?.address || "");
    const letter: Letter = {
      id: d.id,
      kind,
      company: { short: mark.short, name: company.name, letters: mark.letters, material: mark.material },
      title,
      href,
      place: place(project.commune, project.canton),
      window: open && end ? { start: project.published_on, end, endTime: offer ? end : null, label: endLabel } : null,
      deadline: open && end ? { date: end, label: endLabel } : null,
      recipient: {
        name: (offer ? project.contracting_authority : project.architect)?.trim() || null,
        email: d.recipient_email?.trim() || null,
      },
      missing:
        line && first
          ? {
              text: line.text,
              href: first.cause === "fenetre" ? null : line.href,
              kind: first.cause === "fenetre" ? "fenetre" : first.cause === "message_commun" ? "message_commun" : "lien",
            }
          : null,
      byPost:
        kind === "prise_de_contact" && first?.cause === "destinataire" && postal ? `/projets/${d.project_id}?depuis=a-valider#offres` : null,
      gesture,
      closed: first?.cause === "fenetre",
      assignedTo: d.assigned_to,
    };
    return [{ letter, row, heading: displayHeading(project, { max: 60, fallback: "Projet" }) }];
  });
  const ready = letters.filter((l) => l.row.sendable);
  const blocked = letters.filter((l) => !l.row.sendable);
  const groups = BLOCKED_GROUPS.map((group) => ({
    ...group,
    items: blocked.filter((l) => primaryBlocker(l.row)?.cause === group.cause),
  })).filter((group) => group.items.length > 0);
  const feuVertItems = feuVert(
    letters.map((l) => ({ ...l.row, title: l.heading })),
    companies,
    withMail,
  );

  // Messages communs prêts (ou au courrier) : comptés comme day_counts.ready_contacts, la pastille du menu.
  const readyContacts = contacts.filter((c) => c.status === "pret" || c.status === "a_imprimer").length;
  const relances = followUps ?? [];
  const relanceCount = followUpCount ?? relances.length;
  const canGo = ready.length + readyContacts;

  // Relances qui partiront depuis la messagerie (envoi non réglé) : texte complet, lien de signature encore valable compris.
  const relanceMailto = new Map(
    await Promise.all(
      relances.flatMap((f) => {
        const companyId = f.offer_drafts?.company_id ?? f.quotes?.company_id;
        const company = companyId ? companyById.get(companyId) : undefined;
        if (!f.recipient_email || !company || withMail.has(company.id)) return [];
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
  const viewHref = (key: View, hash = "") => (view === key ? base : `${base}${mine ? "&" : "?"}vue=${key}${hash}`);
  const blockedCauses = BLOCKED_GROUPS.map((g) => ({ g, n: groups.find((x) => x.cause === g.cause)?.items.length ?? 0 }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 2)
    .map(({ g, n }) => `${n}\u00a0${n > 1 ? g.sub[1] : g.sub[0]}`);
  const cells: CartoucheCell[] = [
    {
      label: "Peuvent partir",
      value: canGo,
      sub:
        [ready.length > 0 ? count(ready.length, "brouillon", "brouillons") : null, readyContacts > 0 ? count(readyContacts, "message commun", "messages communs") : null]
          .filter(Boolean)
          .join(", ") || "Aucun brouillon",
      href: viewHref("partir"),
      active: view === "partir",
    },
    {
      label: "Bloqués",
      value: blocked.length,
      sub: blockedCauses.length > 0 ? blockedCauses.join(", ") : "Aucun brouillon",
      href: viewHref("bloques"),
      active: view === "bloques",
    },
    {
      label: "Relances",
      value: relanceCount,
      sub: relanceCount > 0 ? "à valider" : "Aucune à valider",
      href: viewHref("relances", "#relances"),
      active: view === "relances",
    },
  ];
  const mineLink = mine
    ? { href: view ? `/a-valider?vue=${view}` : "/a-valider", label: "Tous les brouillons" }
    : { href: `/a-valider?mes=1${view ? `&vue=${view}` : ""}`, label: mineCount ? `Mes brouillons (${mineCount})` : "Mes brouillons" };

  const show = (key: View) => view === null || view === key;
  const nothingOpen = letters.length === 0 && contacts.length === 0;

  const partir = (
    <LetterSection id="peuvent-partir" title="Peuvent partir">
      {/* Rien n'est affiché sans message commun ; le plateau gère lui-même le retour de la messagerie ou de l'appel. Le titre
          compte ce que le plateau montre : un message en préparation ou en échec y figure aussi, sans compter dans la case. */}
      <ReadyTray contacts={contacts} variant="panel" title={`Messages communs (${contacts.length})`} id="messages-communs" />
      {ready.length > 0 ? (
        <div className="space-y-3">
          <GroupTitle>Brouillons ({ready.length})</GroupTitle>
          <ul className="space-y-3">
            {ready.map(({ letter }) => (
              <LetterCard key={letter.id} letter={letter} members={members} today={today} />
            ))}
          </ul>
        </div>
      ) : (
        contacts.length === 0 && <Nothing>Aucun brouillon ne peut partir pour l&apos;instant.</Nothing>
      )}
    </LetterSection>
  );

  const bloques = (
    <LetterSection id="bloques" title="Bloqués" action={blocked.length > 0 ? <FeuVert items={feuVertItems} blocked={blocked.length} /> : undefined}>
      {groups.length > 0 ? (
        groups.map((group) => (
          <div key={group.cause} className="space-y-3">
            <GroupTitle>
              {group.title} ({group.items.length})
            </GroupTitle>
            <ul className="space-y-3">
              {group.items.map(({ letter }) => (
                <LetterCard key={letter.id} letter={letter} members={members} today={today} />
              ))}
            </ul>
          </div>
        ))
      ) : (
        <Nothing>Aucun brouillon bloqué.</Nothing>
      )}
    </LetterSection>
  );

  return (
    <Revele>
      <div className="space-y-8 lg:space-y-10">
        <PageCartouche
          title="À valider"
          label="À valider en chiffres"
          columns="3"
          actionsInline
          // Au téléphone, le message de la tâche passe à la ligne sous le bouton au lieu d'élargir la rangée du titre.
          actions={
            <div className="max-sm:w-min">
              <PrepareButton />
            </div>
          }
          meta={
            <Link
              href={mineLink.href}
              className="inline-flex min-h-(--control-h) items-center text-small font-medium text-accent hover:underline pointer-fine:min-h-0"
            >
              {mineLink.label}
            </Link>
          }
          help="Les brouillons sont préparés chaque matin pour les projets très pertinents. Rien ne part sans votre geste : un envoi depuis l'application, ou depuis votre messagerie."
          cells={cells}
          view={view ? { label: VIEWS[view], clearHref: base } : undefined}
        />

        <DraftReturnCheck className="-mt-4 lg:-mt-6" />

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
              <EmptyState icon={<Inbox aria-hidden />} title="Rien à valider pour l'instant">
                « Préparer les brouillons » rédige ceux de la semaine pour les projets très pertinents.
              </EmptyState>
            )}
          </Panel>
        ) : (
          <>
            {show("partir") && (view === "partir" || ready.length > 0 || contacts.length > 0 || blocked.length > 0) && partir}
            {show("bloques") && (view === "bloques" || blocked.length > 0) && bloques}
          </>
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
            {relances.length > 0 ? (
              <ul className={listClass}>
                {relances.map((f) => {
                  const draft = f.offer_drafts;
                  const quote = f.quotes;
                  const companyId = draft?.company_id ?? quote?.company_id;
                  const company = companyId ? companyById.get(companyId) : undefined;
                  const badge = reasonBadge(f.reason, draft?.sent_at ?? quote?.sent_at, draft?.projects?.decision_on, !!quote);
                  const title = quote ? quote.title : draft?.projects ? displayHeading(draft.projects, { fallback: "Projet" }) : "Projet";
                  const href = quote
                    ? `/entreprises/${quote.company_id}/devis/${f.quote_id}`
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

        {view === null && sent && sent.length > 0 && (
          <Panel
            title="Envoyés récemment"
            flush
            action={
              <Link href="/suivi" className={panelLinkClass}>
                Suivre les réponses
              </Link>
            }
          >
            <ul className={listClass}>
              {sent.map((d) => (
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
                        <MetaItem kind="email" title="Destinataire">
                          {d.recipient_email}
                        </MetaItem>
                        <MetaItem kind="date">{d.sent_at && `Envoyé ${relativeDateTime(d.sent_at, today)}`}</MetaItem>
                      </Meta>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>
    </Revele>
  );
}

