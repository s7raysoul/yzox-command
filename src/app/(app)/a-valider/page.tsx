import { BellRing, Inbox, Send, UserRound } from "lucide-react";
import Link from "next/link";
import { Badge, CountBadge, type BadgeTone } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Deadline } from "@/components/ui/deadline";
import { EmptyState } from "@/components/ui/empty-state";
import { FormMessage } from "@/components/ui/field";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Panel, listClass, panelLinkClass, rowClass } from "@/components/ui/panel";
import { Tag } from "@/components/ui/tag";
import { FOLLOWUP_DAYS } from "@/followups/config";
import { requireUser } from "@/lib/auth";
import { projectHeading, relativeDateTime, shortDate, todayZurich } from "@/lib/format";
import { companiesWithMail } from "@/mail/send";
import type { OfferContent } from "@/offers/draft";
import { signatureBlock } from "@/offers/emails";
import { memberOptions } from "@/team/members";
import { displayName } from "@/team/rules";
import { AssignSelect } from "../assign-select";
import { PageHeader } from "../page-header";
import { loadReadyContacts } from "../tri/load";
import { ReadyTray } from "../tri/ready-tray";
import { DraftActions } from "./draft-actions";
import { FollowUpItem } from "./followup-item";
import { FollowUpsButton } from "./followups-button";
import { PrepareButton } from "./prepare-button";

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
  return [commune, canton].filter(Boolean).join(", ");
}

export default async function ToValidatePage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { mes } = await searchParams;
  const { supabase, user } = await requireUser();
  // « Mes brouillons » : ceux attribués à l'utilisateur, les relances de ces brouillons et celles des devis qu'il a créés
  // (un devis n'est attribué à personne : on retient celui qui l'a créé).
  const mine = mes === "1";
  const withMail = await companiesWithMail();
  const pendingQuery = supabase
    .from("offer_drafts")
    .select(
      "id, kind, status, recipient_email, content, updated_at, project_id, company_id, assigned_to, projects(title, description, nature, commune, canton, offer_deadline, inquiry_end, project_analyses(summary)), companies(name)",
    )
    .in("status", ["brouillon", "pret"]);
  const sentQuery = supabase
    .from("offer_drafts")
    .select("id, kind, recipient_email, sent_at, project_id, company_id, projects(title, description, nature, project_analyses(summary)), companies(name)")
    .eq("status", "envoye")
    // Message commun : une seule ligne, celle de l'entreprise signataire, qui porte le destinataire.
    .eq("group_member", false);
  const followUpsQuery = supabase
    .from("follow_ups")
    .select(
      "id, reason, quote_id, subject, body, recipient_email, send_error, offer_drafts(project_id, company_id, sent_at, assigned_to, profiles(full_name), projects(title, description, nature, commune, decision_on, project_analyses(summary)), companies(name)), quotes(company_id, title, client_name, sent_at, companies(name))",
    )
    .eq("status", "a_valider");
  // Le filtre d'une jointure facultative ne vide que la jointure : on garde ensuite les relances dont l'une reste remplie.
  const relancesQuery = mine
    ? followUpsQuery
        .eq("offer_drafts.assigned_to", user.id)
        .eq("quotes.created_by", user.id)
        .or("offer_drafts.not.is.null,quotes.not.is.null")
    : followUpsQuery;
  const [{ data: pending }, { data: sent }, { data: followUps }, { count: mineCount }, members, contacts] = await Promise.all([
    (mine ? pendingQuery.eq("assigned_to", user.id) : pendingQuery).order("updated_at", { ascending: false }).limit(100),
    (mine ? sentQuery.eq("assigned_to", user.id) : sentQuery).order("sent_at", { ascending: false, nullsFirst: false }).limit(20),
    relancesQuery.order("created_at", { ascending: false }).limit(100),
    supabase
      .from("offer_drafts")
      .select("id", { count: "exact", head: true })
      .in("status", ["brouillon", "pret"])
      .eq("assigned_to", user.id),
    memberOptions(supabase),
    // Messages communs du tri à faire partir (e-mail, courrier ou appel), pour toute l'équipe.
    loadReadyContacts(supabase, withMail),
  ]);
  // Signature de chaque entreprise concernée, montrée à la relecture d'une relance.
  const followUpCompanyIds = [
    ...new Set((followUps ?? []).flatMap((f) => f.offer_drafts?.company_id ?? f.quotes?.company_id ?? [])),
  ];
  const { data: followUpCompanies } = followUpCompanyIds.length
    ? await supabase.from("companies").select("*").in("id", followUpCompanyIds)
    : { data: [] };
  const signatures = new Map((followUpCompanies ?? []).map((c) => [c.id, signatureBlock(c)]));

  const today = todayZurich();
  const drafts = pending ?? [];
  const relances = followUps ?? [];

  return (
    <div className="space-y-8 lg:space-y-10">
      <div className="space-y-5">
        <PageHeader title="À valider" description="Relisez chaque brouillon et chaque relance, puis envoyez : rien ne part sans votre clic." />
        <FilterTabs
          label="Filtrer les brouillons"
          tabs={[
            { href: "/a-valider", label: "Tous", active: !mine },
            { href: "/a-valider?mes=1", label: "Mes brouillons", count: mineCount || null, active: mine },
          ]}
        />
      </div>

      {/* Rien n'est affiché sans message commun ; le plateau gère lui-même le retour de la messagerie ou de l'appel. */}
      <ReadyTray contacts={contacts} variant="panel" title="Messages communs" id="messages-communs" />

      <Panel
        title={
          <span className="flex items-center gap-2">
            Brouillons
            <CountBadge value={drafts.length} label="à relire" />
          </span>
        }
        description="Préparés chaque matin pour les opportunités très pertinentes, ou à la demande."
        action={drafts.length > 0 || mine ? <PrepareButton /> : undefined}
        flush
      >
        {drafts.length > 0 ? (
          <ul className={listClass}>
            {drafts.map((d) => {
              const content = d.content as unknown as OfferContent;
              const missing = content.missing_info?.length ?? 0;
              const title = projectHeading(d.projects, "Projet");
              // depuis=a-valider : le lien de retour du brouillon ramène ici.
              const href = `/projets/${d.project_id}/offre/${d.company_id}?depuis=a-valider`;
              return (
                <li key={d.id} className="flex flex-col gap-3 px-5 py-4 md:flex-row md:items-start md:justify-between md:gap-6 lg:px-6">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Tag>{d.kind === "offre" ? "Offre" : "Prise de contact"}</Tag>
                      {missing > 0 && (
                        <Badge tone="warning" dot>
                          {missing} information{missing > 1 ? "s" : ""} à compléter
                        </Badge>
                      )}
                    </div>
                    <Link href={href} className="line-clamp-2 font-medium text-fg hover:text-accent hover:underline">
                      {title}
                    </Link>
                    <Meta>
                      <MetaItem kind="company">{d.companies?.name}</MetaItem>
                      <MetaItem kind="place">{place(d.projects?.commune, d.projects?.canton)}</MetaItem>
                      <MetaItem kind="email" title="Destinataire">
                        {d.recipient_email}
                      </MetaItem>
                      {d.projects?.offer_deadline ? (
                        <Deadline date={d.projects.offer_deadline} label="Délai d'offre" today={today} showDate />
                      ) : (
                        <Deadline date={d.projects?.inquiry_end} label="Fin d'enquête" today={today} showDate />
                      )}
                    </Meta>
                    <div className="pt-1">
                      <AssignSelect draftId={d.id} assignedTo={d.assigned_to} members={members} />
                    </div>
                  </div>
                  <DraftActions
                    draftId={d.id}
                    href={href}
                    recipient={d.recipient_email}
                    canSend={withMail.has(d.company_id)}
                    companyHref={`/entreprises/${d.company_id}#envoi`}
                  />
                </li>
              );
            })}
          </ul>
        ) : mine ? (
          <EmptyState
            icon={<UserRound aria-hidden />}
            title="Aucun brouillon ne vous est attribué"
            action={
              <ButtonLink href="/a-valider" size="sm">
                Voir tous les brouillons
              </ButtonLink>
            }
          >
            Les brouillons attribués à un membre de l&apos;équipe se trouvent dans « Tous ».
          </EmptyState>
        ) : (
          <EmptyState icon={<Inbox aria-hidden />} title="Rien à valider pour l'instant" action={<PrepareButton variant="primary" size="md" align="start" />}>
            Préparez les brouillons de la semaine pour les projets très pertinents.
          </EmptyState>
        )}
      </Panel>

      <Panel
        id="relances"
        title={
          <span className="flex items-center gap-2">
            Relances
            <CountBadge value={relances.length} label="à valider" />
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
              const badge = reasonBadge(f.reason, draft?.sent_at ?? quote?.sent_at, draft?.projects?.decision_on, !!quote);
              const title = quote ? quote.title : projectHeading(draft?.projects, "Projet");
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
                  signature={(companyId && signatures.get(companyId)) ?? ""}
                  canSend={!!companyId && withMail.has(companyId)}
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
                    <MetaItem kind="company">{draft?.companies?.name ?? quote?.companies?.name}</MetaItem>
                    <MetaItem kind="person">{quote?.client_name}</MetaItem>
                    <MetaItem kind="place">{draft?.projects?.commune}</MetaItem>
                    <MetaItem kind="date">
                      {sentAt && `${quote ? "Devis envoyé" : "Premier e-mail"} le ${shortDate(sentAt, today)}`}
                    </MetaItem>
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

      {sent && sent.length > 0 && (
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
                    <span className="block truncate font-medium text-fg">{projectHeading(d.projects, "Projet")}</span>
                    <Meta className="mt-0.5">
                      <MetaItem kind="company">{d.companies?.name}</MetaItem>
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
  );
}
