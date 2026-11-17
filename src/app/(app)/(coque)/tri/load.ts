import type { SupabaseClient } from "@supabase/supabase-js";
import { materialFor, type Material } from "@/components/ui/matiere";
import { contactEmail, contactMailto, placeholderCount, readContactContent, sentTexts } from "@/contacts/content";
import type { SendVia } from "@/contacts/next-action";
import { MESSAGE_COMMUN_DEPUIS_L_APPLICATION } from "@/contacts/send";
import { crochetsRestants, refusDesCrochets } from "@/offers/crochets";
import { signatureBlock } from "@/offers/emails";
import type { Database } from "@/lib/database.types";
import { projectHeading } from "@/lib/format";
import { officialReference, vaudFaoNumber } from "@/lib/references";
import { companiesWithMail } from "@/mail/send";
import { recipientPhrase, shortCompanyName, type Channel } from "@/app/(app)/tri/labels";

// Les messages communs prêts à partir, pour « À valider » (loadReadyContacts). La lecture de l'ancien écran /tri (la file, ses
// liasses, les décisions du jour, les appels d'offres gardés) est partie avec la page (lot 8, ménage). Avec une entreprise
// choisie, seuls les messages communs qui la comptent parmi leurs entreprises.

type Client = SupabaseClient<Database>;

// Messages communs encore à faire partir (ou à reprendre après un échec).
const OPEN_STATUSES = ["preparation", "pret", "a_imprimer", "erreur"] as const;
const READY_SHOWN = 100;

export type ReadyContact = {
  id: string;
  projectId: string;
  status: (typeof OPEN_STATUSES)[number];
  heading: string;
  companies: { id: string; shortName: string; name: string; material: Material }[];
  channel: Channel | null;
  recipientName: string | null;
  recipientEmail: string | null;
  recipientPhone: string | null;
  /** Phrase du destinataire (« Courrier à …, Moudon »). */
  recipient: string;
  /** Envoi configuré pour l'entreprise qui signe : l'e-mail peut partir de l'application. */
  canSend: boolean;
  /** Lien « Ouvrir dans ma messagerie » (destinataire, objet, texte et signature), calculé ici. */
  mailto: string | null;
  /** Texte complet à copier quand le lien mailto ne garde que l'objet (trop long). */
  copyText: string | null;
  callScript: string;
  /** « [à compléter] » restant dans le texte qui partirait par ce moyen. */
  placeholders: number;
  error: string | null;
  /** N° à copier pour retrouver l'avis (« n° FAO P-132-86-3-2026-ME »). */
  reference: { label: string; value: string } | null;
  officialUrl: string | null;
};

/**
 * Messages communs à faire partir (plateau « Prêts à partir », et « Messages communs » dans À valider). entreprise : seulement
 * ceux qui la comptent parmi leurs entreprises (règle « message commun »).
 */
export async function loadReadyContacts(supabase: Client, mail?: Set<string>, entreprise?: string | null): Promise<ReadyContact[]> {
  let query = supabase
    .from("project_contacts")
    .select(
      "id, project_id, status, channel, recipient_name, recipient_email, recipient_phone, recipient_address, content, error, lead_company_id, company_ids, projects(title, description, nature, source, source_ref, raw, official_url, project_analyses(summary))",
    )
    .in("status", [...OPEN_STATUSES]);
  if (entreprise) query = query.contains("company_ids", [entreprise]);
  const [{ data: contacts }, { data: companies }, withMail] = await Promise.all([
    query.order("created_at", { ascending: false }).limit(READY_SHOWN),
    supabase.from("companies").select("id, name, cfc_codes, signature, signatory_name, signatory_role, legal_name, phone, website"),
    mail ? Promise.resolve(mail) : companiesWithMail(),
  ]);
  const companyById = new Map((companies ?? []).map((c) => [c.id, c]));

  return (contacts ?? []).map((c) => {
    const content = readContactContent(c.content);
    const channel = c.channel === "email" || c.channel === "courrier" || c.channel === "telephone" ? c.channel : null;
    const via: SendVia = channel === "courrier" ? "courrier" : channel === "telephone" ? "telephone" : "messagerie";
    const lead = companyById.get(c.lead_company_id);
    const addressLines = (c.recipient_address ?? "").split("\n").filter(Boolean);

    let mailto: string | null = null;
    let copyText: string | null = null;
    // Refus de dernier recours : tout crochet resté dans ce qui partirait (texte, signature de la fiche) : pas de lien.
    const crochets = refusDesCrochets(sentTexts(via, content), channel === "email" && lead ? signatureBlock(lead) : null);
    if (channel === "email" && lead && !crochets) {
      const email = contactEmail(content, lead);
      const link = contactMailto(c.recipient_email, email.subject, email.text);
      mailto = link.href;
      if (!link.full) copyText = email.text;
    }

    const p = c.projects;
    const fao = p?.source === "vd_camac" ? vaudFaoNumber(p.raw) : null;
    const ref = p ? officialReference(p) : null;
    const reference = fao
      ? { label: "n° FAO", value: fao }
      : ref
        ? { label: ref.label === "N° de dossier" ? "n° de dossier" : ref.label.replace(/^N°/, "n°"), value: ref.value }
        : null;

    return {
      id: c.id,
      projectId: c.project_id,
      status: c.status as ReadyContact["status"],
      heading: projectHeading(p, "Chantier"),
      companies: c.company_ids.flatMap((id) => {
        const company = companyById.get(id);
        return company ? [{ id, name: company.name, shortName: shortCompanyName(company.name), material: materialFor(company.cfc_codes) }] : [];
      }),
      channel,
      recipientName: c.recipient_name,
      recipientEmail: c.recipient_email,
      recipientPhone: c.recipient_phone,
      recipient: recipientPhrase({
        channel,
        name: c.recipient_name,
        email: c.recipient_email,
        phone: c.recipient_phone,
        addressLines,
        missing: "aucun destinataire n'est connu.",
      }),
      // Envoi direct des anciens messages communs fermé (lot 4) : jamais de bouton « Envoyer l'e-mail » sans issue.
      canSend: MESSAGE_COMMUN_DEPUIS_L_APPLICATION && withMail.has(c.lead_company_id),
      mailto,
      copyText,
      callScript: content.call_script,
      // Les « [à compléter] », et tout autre crochet resté (« [Nom du signataire] ») : à compléter avant l'envoi.
      placeholders: Math.max(placeholderCount(...sentTexts(via, content)), crochetsRestants(...sentTexts(via, content)).length, crochets ? 1 : 0),
      error: c.error,
      reference,
      officialUrl: p?.official_url ?? null,
    };
  });
}
