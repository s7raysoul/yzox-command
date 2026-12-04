import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { resolveRecipient, type ContactChannel, type RecipientKind } from "./resolve";

// « Qui contacter » avant « Garder » (lot 4) : la même lecture que la lettre qui naîtra (resolveRecipient) : e-mail du bureau,
// sinon son téléphone, sinon courrier à l'architecte, sinon courrier au requérant ou au propriétaire (FR, NE). La page du
// chantier peut ainsi dire la vérité avant « Garder » au lieu de « Personne à joindre ». Le nom, l'adresse et le téléphone
// d'un particulier ne sortent que dans le rendu serveur (quiContacter) ; quiContacterSansDonnees ne rend que le canal et la
// sorte de destinataire (sûr pour un écran client). Rien dans un journal.

type Client = SupabaseClient<Database>;

export type QuiContacter = {
  /** Comment la lettre partira : e-mail, poste, téléphone ; null : personne à joindre (manque dit pourquoi). */
  canal: ContactChannel | null;
  /** À qui : architecte, requérant, propriétaire ; null si l'avis ne nomme personne. */
  sorte: RecipientKind | null;
  /** Un particulier (requérant, propriétaire) : ni lien mailto ni tel, rien qui sorte de la page. */
  particulier: boolean;
  nom: string | null;
  adresse: string[];
  telephone: string | null;
  email: string | null;
  /** D'où vient le destinataire (« Avis de la Feuille officielle (FR) », « Fiche de l'architecte ») ; vide sans destinataire. */
  source: string;
  /** Pourquoi personne n'est joignable (canal null). */
  manque: string | null;
};

const COLONNES = "source, architect, architect_contact, applicant, owner, architects(email, phone, address, ne_plus_contacter)";

/** La lecture (module pur) : resolveRecipient sur les colonnes du chantier. */
export function quiContacterDe(p: {
  source: string;
  architect: string | null;
  architect_contact: string | null;
  applicant: string | null;
  owner: string | null;
  architects: { email: string | null; phone: string | null; address: string | null; ne_plus_contacter?: boolean | null } | null;
}): QuiContacter {
  const r = resolveRecipient({
    source: p.source,
    architect: p.architect,
    architectContact: p.architect_contact,
    applicant: p.applicant,
    owner: p.owner,
    architectRecord: p.architects ?? null,
  });
  return {
    canal: r.channel,
    sorte: r.kind,
    particulier: r.kind === "requerant" || r.kind === "proprietaire",
    nom: r.name,
    adresse: r.addressLines,
    telephone: r.phone,
    email: r.email,
    source: r.source,
    manque: r.missing,
  };
}

/** Qui contacter pour ce chantier, avec les coordonnées (rendu serveur seulement) ; null : chantier introuvable ou lecture manquée. */
export async function quiContacter(supabase: Client, projectId: string): Promise<QuiContacter | null> {
  const { data, error } = await supabase.from("projects").select(COLONNES).eq("id", projectId).maybeSingle();
  if (error || !data) return null;
  return quiContacterDe(data as never);
}

/** Le même, sans aucune coordonnée : le canal, la sorte de destinataire et le manque (sûr pour un écran client). */
export async function quiContacterSansDonnees(supabase: Client, projectId: string): Promise<Pick<QuiContacter, "canal" | "sorte" | "particulier" | "manque"> | null> {
  const q = await quiContacter(supabase, projectId);
  return q ? { canal: q.canal, sorte: q.sorte, particulier: q.particulier, manque: q.manque } : null;
}
