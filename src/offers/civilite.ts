import { avecLaCivilite } from "@/contacts/mise-en-page";
import type { OfferContent } from "./draft";

// L'e-mail d'une lettre selon la civilité choisie du destinataire (tour 13, 3) : « Madame, Monsieur, » devient « Madame
// Dupont, » et la politesse suit, à la mise en page seulement (le texte gardé ne change pas). Seulement la formule générique de
// l'IA : une première ligne retouchée par le patron reste. Une offre (ses questions) n'a pas de destinataire nommé : inchangée.

export function emailSelonLaCivilite(d: {
  kind: string;
  content: unknown;
  recipient_name?: string | null;
  recipient_civilite?: string | null;
  projects?: { commune?: string | null } | null;
}): OfferContent {
  const content = d.content as OfferContent;
  if (d.kind !== "prise_de_contact" || typeof content?.email_body !== "string") return content;
  const communes = d.projects?.commune ? [d.projects.commune] : [];
  return { ...content, email_body: avecLaCivilite(content.email_body, d.recipient_name ?? null, d.recipient_civilite ?? null, communes) };
}
