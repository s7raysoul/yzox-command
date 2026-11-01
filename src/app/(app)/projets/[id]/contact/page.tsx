import { MessagesSquare } from "lucide-react";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Matiere, materialFor } from "@/components/ui/matiere";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Panel } from "@/components/ui/panel";
import { readContactContent } from "@/contacts/content";
import { requireUser } from "@/lib/auth";
import { projectHeading, todayZurich } from "@/lib/format";
import { UUID_RE } from "@/lib/validation";
import { companiesWithMail } from "@/mail/send";
import { signatureBlock } from "@/offers/emails";
import { PageHeader } from "../../../page-header";
import { contactStatusBadge, shortCompanyName } from "../../../tri/labels";
import { ContactEditor, type EditorCompany } from "./contact-editor";

export default async function ContactPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const { supabase } = await requireUser();
  const [{ data: project }, { data: contact }, { data: matches }] = await Promise.all([
    supabase.from("projects").select("id, title, description, nature, commune, architect, architect_id, project_analyses(summary)").eq("id", id).maybeSingle(),
    supabase.from("project_contacts").select("*").eq("project_id", id).maybeSingle(),
    supabase.from("project_matches").select("company_id, score").eq("project_id", id),
  ]);
  if (!project) notFound();
  const heading = projectHeading(project, "Chantier");
  const back = { href: `/projets/${id}`, label: "Projet" };

  if (!contact) {
    return (
      <div className="space-y-8 lg:space-y-10">
        <PageHeader back={back} title="Message commun" description={heading} />
        <Panel>
          <EmptyState
            icon={<MessagesSquare aria-hidden />}
            title="Aucun message commun pour ce chantier"
            action={
              <ButtonLink href="/tri" variant="primary">
                Ouvrir le tri
              </ButtonLink>
            }
          >
            Touchez « On y va » sur sa carte dans le tri : le message est préparé au nom des entreprises cochées.
          </EmptyState>
        </Panel>
      </div>
    );
  }

  // Entreprises proposées : celles du message, puis celles que le projet concerne (pertinentes ou très pertinentes).
  const scores = new Map((matches ?? []).map((m) => [m.company_id, m.score ?? 0]));
  const candidateIds = [...new Set([...contact.company_ids, ...(matches ?? []).filter((m) => (m.score ?? 0) >= 2).map((m) => m.company_id!)])];
  const [{ data: companies }, mail, architect, sent] = await Promise.all([
    supabase.from("companies").select("*").in("id", candidateIds),
    companiesWithMail(),
    project.architect_id ? supabase.from("architects").select("id, name").eq("id", project.architect_id).maybeSingle() : Promise.resolve({ data: null }),
    contact.status === "envoye"
      ? supabase.from("offer_drafts").select("next_action_on").eq("contact_id", contact.id).eq("group_member", false).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const editorCompanies: EditorCompany[] = (companies ?? [])
    .filter((c) => c.is_active || contact.company_ids.includes(c.id))
    .map((c) => ({
      id: c.id,
      name: c.name,
      shortName: shortCompanyName(c.name),
      material: materialFor(c.cfc_codes),
      score: scores.get(c.id) ?? 0,
      canSend: mail.has(c.id),
      signature: signatureBlock(c),
    }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "fr"));

  const today = todayZurich();
  const badge = contactStatusBadge(contact.status, contact.sent_at, today);
  const chosen = contact.company_ids.flatMap((companyId) => editorCompanies.find((c) => c.id === companyId) ?? []);

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageHeader
        back={back}
        title="Message commun"
        description={
          <div className="space-y-2">
            <p className="line-clamp-2 text-fg-2">{heading}</p>
            <Meta>
              {chosen.map((c) => (
                <MetaItem key={c.id} icon={<Matiere kind={c.material} />} title={c.name}>
                  {c.shortName}
                </MetaItem>
              ))}
              <Badge tone={badge.tone} dot={badge.dot}>
                {badge.label}
              </Badge>
            </Meta>
          </div>
        }
      />
      <ContactEditor
        // Rédaction terminée, envoi ou mise de côté : l'éditeur repart des valeurs enregistrées ; entre « pret », « a_imprimer » et
        // « erreur », il garde la saisie, la case de la fiche de l'architecte et le message de résultat.
        key={["pret", "a_imprimer", "erreur"].includes(contact.status) ? "modifiable" : contact.status}
        heading={heading}
        today={today}
        contact={{
          id: contact.id,
          status: contact.status,
          channel: contact.channel === "email" || contact.channel === "courrier" || contact.channel === "telephone" ? contact.channel : null,
          recipientKind: contact.recipient_kind,
          recipientName: contact.recipient_name ?? "",
          recipientEmail: contact.recipient_email ?? "",
          recipientPhone: contact.recipient_phone ?? "",
          recipientAddress: contact.recipient_address ?? "",
          recipientSource: contact.recipient_source,
          leadCompanyId: contact.lead_company_id,
          companyIds: contact.company_ids,
          content: readContactContent(contact.content),
          error: contact.error,
          sentAt: contact.sent_at,
          sentVia: contact.sent_via,
          nextActionOn: sent.data?.next_action_on ?? null,
        }}
        companies={editorCompanies}
        architect={architect.data ? { id: architect.data.id, name: architect.data.name } : null}
      />
    </div>
  );
}
