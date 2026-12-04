// Comment part chaque lettre d'une entreprise, et à qui (module pur) : la lettre porte son canal (email, courrier,
// téléphone) et son destinataire (architecte, requérant, propriétaire), choisis sur l'écran de la lettre. « Qui contacter »
// le dit pour chaque lettre au lieu de « Personne à joindre ». Le nom, l'adresse et le téléphone d'un tiers ne s'affichent
// qu'ici : jamais dans l'adresse de la page, jamais dans un journal.

export type LettreDestinataire = {
  company_id: string;
  status: string;
  channel: string | null;
  recipient_kind: string | null;
  recipient_name: string | null;
  recipient_address: string | null;
  recipient_phone: string | null;
  recipient_email: string | null;
};

export type CommentPart = {
  canal: "courrier" | "email" | "telephone" | "inconnu";
  /** « Par courrier à Jean Dupont », « Par e-mail à bureau@exemple.ch », « Par téléphone : 021 000 00 00 ». */
  texte: string;
  /** Une seconde ligne : l'adresse postale (courrier), ou le nom (téléphone). */
  detail: string | null;
  /** « Requérant », « Architecte », « Propriétaire » ; null s'il n'est pas dit. */
  qui: string | null;
  /** Un tiers (requérant, propriétaire) : ni lien mailto ni tel, rien qui sorte de la page. */
  tiers: boolean;
};

const QUI: Record<string, string> = { architecte: "Architecte", requerant: "Requérant", proprietaire: "Propriétaire" };

const propre = (v: string | null) => (v ?? "").replace(/\s+/g, " ").trim() || null;

/** Ce que dit « Qui contacter » d'une lettre adressée à un architecte marqué « ne plus contacter » (aucune coordonnée). */
export const LETTRE_ARCHITECTE_MARQUE = "Lettre à l'architecte : il a demandé à ne plus être contacté";

/**
 * Comment part la lettre ; null si elle est mise de côté ou n'a encore ni canal ni destinataire. architecteMarque : l'architecte
 * du chantier est marqué « ne plus contacter » ; une lettre (ou un appel) qui va à lui ne montre alors aucune coordonnée.
 */
export function commentPart(l: LettreDestinataire, { architecteMarque = false }: { architecteMarque?: boolean | null } = {}): CommentPart | null {
  if (l.status === "ignore") return null;
  const qui = l.recipient_kind ? (QUI[l.recipient_kind] ?? null) : null;
  const tiers = l.recipient_kind === "requerant" || l.recipient_kind === "proprietaire";
  if (versArchitecteMarque(architecteMarque, l.recipient_kind) && (l.channel || propre(l.recipient_email))) {
    return { canal: l.channel === "courrier" || l.channel === "telephone" || l.channel === "email" ? l.channel : "inconnu", texte: LETTRE_ARCHITECTE_MARQUE, detail: null, qui, tiers: false };
  }
  const nom = propre(l.recipient_name);
  const email = propre(l.recipient_email);
  const tel = propre(l.recipient_phone);
  const adresse = l.recipient_address ? l.recipient_address.split(/\n+/).map((x) => x.trim()).filter(Boolean).join(", ") : null;
  switch (l.channel) {
    case "courrier":
      return { canal: "courrier", texte: nom ? `Par courrier à ${nom}` : "Par courrier", detail: adresse, qui, tiers };
    case "telephone":
      return { canal: "telephone", texte: tel ? `Par téléphone : ${tel}` : "Par téléphone", detail: nom, qui, tiers };
    case "email":
      return { canal: "email", texte: email ? `Par e-mail à ${email}` : "Par e-mail", detail: nom, qui, tiers };
    default:
      // Lettres d'avant le canal : l'e-mail, s'il y en a un.
      return email ? { canal: "email", texte: `Par e-mail à ${email}`, detail: nom, qui, tiers } : null;
  }
}

/** Ce que « Qui contacter » dit d'un architecte qui a demandé à ne plus être contacté. */
export const ARCHITECTE_NE_PLUS_CONTACTER_ECRAN = "A demandé à ne plus être contacté : ni e-mail, ni téléphone, ni courrier.";

/**
 * Les coordonnées que « Qui contacter » montre pour une prise de contact. Architecte marqué « ne plus contacter » : aucune de
 * ses coordonnées (ni de sa fiche, ni de l'avis, ni d'un message commun qui lui est adressé) ; seules restent celles d'un
 * message commun adressé au requérant ou au propriétaire.
 */
export function coordonneesAMontrer(c: {
  marque: boolean;
  message: { recipient_kind?: string | null; recipient_email: string | null; recipient_phone: string | null; recipient_address: string | null } | null;
  email: string | null;
  tel: string | null;
  adresse: string | null;
}): { email: string | null; tel: string | null; adresse: string | null; nePlusContacter: boolean } {
  if (!c.marque) return { email: c.email, tel: c.tel, adresse: c.adresse, nePlusContacter: false };
  const tiers = c.message && (c.message.recipient_kind === "requerant" || c.message.recipient_kind === "proprietaire") ? c.message : null;
  // Le message va au requérant ou au propriétaire : ses coordonnées à lui, et la phrase ne s'attache pas à son nom.
  return { email: tiers?.recipient_email ?? null, tel: tiers?.recipient_phone ?? null, adresse: tiers?.recipient_address ?? null, nePlusContacter: !tiers };
}

/**
 * Une lettre (ou un appel) qui va à l'architecte marqué « ne plus contacter » du chantier : adressée à l'architecte, ou sans
 * sorte connue (une lettre d'avant la v4.0). Ses liens « Appeler » et « Ouvrir dans ma messagerie » ne se montrent pas.
 */
export function versArchitecteMarque(marque: boolean | null | undefined, recipientKind: string | null | undefined): boolean {
  return marque === true && (recipientKind === "architecte" || !recipientKind);
}
