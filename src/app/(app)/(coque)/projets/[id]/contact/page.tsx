import { MessagesSquare } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Matiere, materialFor } from "@/components/ui/matiere";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Panel } from "@/components/ui/panel";
import { readContactContent } from "@/contacts/content";
import { MESSAGE_COMMUN_DEPUIS_L_APPLICATION } from "@/contacts/send";
import { requireUser } from "@/lib/auth";
import { todayZurich } from "@/lib/format";
import { originHref, originParam } from "@/lib/origins";
import { displayHeading } from "@/lib/sentence-case";
import { UUID_RE } from "@/lib/validation";
import { companiesWithMail } from "@/mail/send";
import { signatureBlock } from "@/offers/emails";
import { PageHeader } from "../../../page-header";
import { contactStatusBadge, shortCompanyName } from "@/app/(app)/tri/labels";
import { ContactEditor, type EditorCompany } from "./contact-editor";

/** Le projet, lu une fois pour le titre de l'onglet et la page (cache de React, une lecture par requête). */
const readProject = cache(async (id: string) => {
  const { supabase } = await requireUser();
  const { data } = await supabase
    .from("projects")
    .select("id, title, description, nature, commune, architect, architect_id, project_analyses(summary)")
    .eq("id", id)
    .maybeSingle();
  return data;
});

// Le titre de (app)/not-found.tsx n'est pas appliqué par Next : un projet inconnu donne lui-même « Page introuvable ».
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  if (!UUID_RE.test(id) || !(await readProject(id))) return { title: "Page introuvable" };
  return { title: "Message commun" };
}

/** Retour vers la fiche du lieu, avec l'origine qu'elle avait (« Tri », la liste de Projets…), comme le retour de la fiche. */
function projectBack(id: string, depuis: unknown, liste: unknown, retour: unknown) {
  const value = typeof depuis === "string" ? depuis : null;
  // Ouvert depuis la page d'un chantier (lot 3) : le retour y ramène, avec l'origine qu'elle avait (Aujourd'hui, Chantiers).
  if (retour === "chantier") return `/chantiers/${id}${value ? `?depuis=${encodeURIComponent(value)}` : ""}`;
  const origin = originHref(value);
  if (!origin) return `/chantiers/${id}`;
  const query = new URLSearchParams({ depuis: originParam(value) ?? origin.origin });
  if (origin.origin === "projets" && typeof liste === "string" && liste) query.set("liste", liste);
  return `/chantiers/${id}?${query.toString()}`;
}

export default async function ContactPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ depuis?: string | string[]; liste?: string | string[]; retour?: string | string[] }>;
}) {
  const [{ id }, { depuis, liste, retour }] = await Promise.all([params, searchParams]);
  if (!UUID_RE.test(id)) notFound();
  const { supabase } = await requireUser();
  const [project, { data: contact }, { data: matches }] = await Promise.all([
    readProject(id),
    supabase.from("project_contacts").select("*").eq("project_id", id).maybeSingle(),
    supabase.from("project_matches").select("company_id, score").eq("project_id", id),
  ]);
  if (!project) notFound();
  const heading = displayHeading(project, { fallback: "Chantier" });
  const back = { href: projectBack(id, depuis, liste, retour), label: "Chantier" };

  if (!contact) {
    return (
      <div className="space-y-8 lg:space-y-10">
        <PageHeader back={back} title="Message commun" description={heading} />
        <Panel>
          <EmptyState
            icon={<MessagesSquare aria-hidden />}
            title="Aucun message commun pour ce chantier"
            action={
              <ButtonLink href={`/chantiers/${id}`} variant="primary">
                Ouvrir le chantier
              </ButtonLink>
            }
          >
            Touchez « Garder » sur la page du chantier : chaque entreprise gardée a sa propre lettre, à son nom.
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
      // Envoi direct des anciens messages communs fermé (lot 4) : la messagerie, la poste ou le téléphone seulement.
      canSend: MESSAGE_COMMUN_DEPUIS_L_APPLICATION && mail.has(c.id),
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
