import { hasPlaceholder } from "@/contacts/content";
import { postalLines, type ResolvedRecipient } from "@/contacts/resolve";

// Comment part une lettre par entreprise (accord du patron du 16.11.2026 : « oui pour les lettres par la poste »). Depuis
// « une lettre par entreprise », la lettre porte elle-même son destinataire (migration 20261115230000 : channel,
// recipient_kind, recipient_name, recipient_address, recipient_phone ; recipient_email existait), trouvé à sa création par
// resolveRecipient comme le faisait le message commun : e-mail de l'architecte, sinon son téléphone, sinon courrier à
// l'architecte, sinon courrier au requérant ou au propriétaire. Une lettre d'avant, sans ces colonnes, garde son comportement
// (son e-mail seul). Module pur : textes de l'écran, bloc du destinataire du Word, conditions pour poster.
// Données personnelles d'un tiers : ces noms et adresses ne vont dans aucun journal ni message d'erreur.

export type Canal = "email" | "courrier" | "telephone";

/** Refus d'envoyer par e-mail une lettre qui part par la poste ou par téléphone (canal enregistré, différent de l'e-mail). */
export const PAS_PAR_EMAIL = "Cette lettre ne part pas par e-mail : elle part par la poste ou par téléphone. Rien n'est parti.";

export type DestinataireLettre = {
  channel?: string | null;
  recipient_kind?: string | null;
  recipient_name?: string | null;
  recipient_email?: string | null;
  recipient_phone?: string | null;
  recipient_address?: string | null;
};

/** Les colonnes du destinataire d'une nouvelle lettre, d'après resolveRecipient (rien trouvé : canal nul, nom de l'architecte). */
export function colonnesDestinataire(r: ResolvedRecipient) {
  return {
    channel: r.channel,
    recipient_kind: r.kind,
    recipient_name: r.name,
    recipient_email: r.email,
    recipient_phone: r.phone,
    recipient_address: r.addressLines.join("\n") || null,
  };
}

/** Le canal de la lettre : celui enregistré, sinon l'e-mail s'il est connu (lettre d'avant la v4.0), sinon aucun. */
export function canalDeLaLettre(d: DestinataireLettre): Canal | null {
  if (d.channel === "email" || d.channel === "courrier" || d.channel === "telephone") return d.channel;
  return d.recipient_email?.trim() ? "email" : null;
}

const lignes = (adresse: string | null | undefined) =>
  (adresse ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

/** La ligne « NPA localité » d'une adresse, sinon sa dernière ligne. */
function localite(adresse: string | null | undefined) {
  const l = lignes(adresse);
  return l.find((x) => /^(CH-)?[1-9]\d{3}\s+\S/.test(x)) ?? l.at(-1) ?? null;
}

/**
 * Ce que l'écran dit du départ de la lettre : « Par e-mail à … », « Par courrier à Nom, 1700 Fribourg », « Par téléphone :
 * 079 … » ; null si l'on ne sait pas encore (destinataire à trouver).
 */
export function departDeLaLettre(d: DestinataireLettre): string | null {
  const canal = canalDeLaLettre(d);
  if (canal === "email") return d.recipient_email?.trim() ? `Par e-mail à ${d.recipient_email.trim()}` : null;
  if (canal === "telephone") return d.recipient_phone?.trim() ? `Par téléphone : ${d.recipient_phone.trim()}` : null;
  if (canal === "courrier") {
    const qui = [d.recipient_name?.trim(), localite(d.recipient_address)].filter(Boolean).join(", ");
    return qui ? `Par courrier à ${qui}` : "Par courrier (adresse à compléter)";
  }
  return null;
}

/** Une lettre qui ne part pas par e-mail : aucun bouton d'envoi par e-mail ni de lien vers la messagerie. */
export function partParEmail(d: DestinataireLettre): boolean {
  return canalDeLaLettre(d) === "email";
}

/**
 * Le bloc du destinataire du Word d'une lettre par entreprise : son nom et son adresse quand ils sont connus ; null sinon (le
 * Word garde alors exactement son bloc d'avant : l'architecte de l'avis, ou « À l'attention de l'architecte du projet »).
 */
export function destinataireDuWord(d: DestinataireLettre): string[] | null {
  const nom = d.recipient_name?.trim();
  const adresse = lignes(d.recipient_address);
  if (!nom && adresse.length === 0) return null;
  return [...(nom ? [nom] : []), ...adresse];
}

/**
 * Le bloc du destinataire du Word selon le canal : seulement pour une lettre par la poste (l'accord du patron du 16.11.2026
 * ne vaut que pour elles) ; null pour l'e-mail, le téléphone ou une lettre sans canal : le Word garde exactement son bloc
 * d'avant.
 */
export function destinataireDuWordSelonCanal(d: DestinataireLettre & { kind?: string | null }): string[] | null {
  if (d.kind !== "prise_de_contact" || d.channel !== "courrier") return null;
  return destinataireDuWord(d);
}

/**
 * Ce qui empêche une lettre par entreprise d'aller dans « Courrier à poster » ou d'être notée postée ; null si elle peut :
 * canal courrier, nom et adresse avec un NPA, lettre écrite et sans « [à compléter] ».
 */
export function refusCourrier(d: DestinataireLettre & { cover_letter?: string | null }): string | null {
  if (canalDeLaLettre(d) !== "courrier") return "Cette lettre ne part pas par la poste.";
  if (!d.recipient_name?.trim()) return "Indiquez le nom du destinataire.";
  if (!postalLines(d.recipient_address ?? null)?.some((l) => /^(CH-)?[1-9]\d{3}\s+\S/.test(l))) return "Adresse incomplète : complétez-la.";
  if (!d.cover_letter?.trim()) return "La lettre est vide : écrivez-la d'abord.";
  if (hasPlaceholder(d.cover_letter)) return "Remplacez d'abord les « [à compléter] » de la lettre.";
  return null;
}

/** Les lignes de l'enveloppe d'une lettre qui ne part pas par e-mail : nom et adresse (courrier), nom et numéro (téléphone). */
export function enveloppeHorsEmail(d: DestinataireLettre): string[] | null {
  const canal = canalDeLaLettre(d);
  const nom = d.recipient_name?.trim();
  if (canal === "courrier") return destinataireDuWord(d);
  if (canal === "telephone" && d.recipient_phone?.trim()) return [...(nom ? [nom] : []), d.recipient_phone.trim()];
  return null;
}

/** Le geste d'une lettre qui ne part pas par e-mail (À valider, page de la lettre). */
export type GesteHorsEmail =
  | { type: "courrier"; label: string }
  | { type: "link"; label: string; href: string }
  | { type: "tel"; label: string; href: string };

/**
 * Le geste principal d'une lettre par la poste ou par téléphone, une fois ses trous remplis : « Mettre au courrier à
 * poster » (lettre complète), « Voir le courrier à poster » (déjà dedans), sinon ce qui la débloque ; « Appeler … » pour le
 * téléphone. null pour une lettre par e-mail ou sans canal (le geste d'avant vaut).
 */
export function gesteHorsEmail(d: DestinataireLettre & { status?: string | null; cover_letter?: string | null }, lettre: string): GesteHorsEmail | null {
  const canal = canalDeLaLettre(d);
  if (canal === "telephone") {
    const numero = d.recipient_phone?.trim();
    if (!numero) return { type: "link", label: "Ouvrir la lettre", href: lettre };
    return { type: "tel", label: `Appeler le ${numero}`, href: `tel:${numero.replace(/[^\d+]/g, "")}` };
  }
  if (canal !== "courrier") return null;
  if (d.status === "pret") return { type: "link", label: "Voir les lettres à imprimer", href: "/lettres-a-imprimer" };
  const refus = refusCourrier(d);
  if (!refus) return { type: "courrier", label: "Mettre au courrier à poster" };
  if (!d.cover_letter?.trim() || hasPlaceholder(d.cover_letter)) return { type: "link", label: "Compléter le texte", href: `${lettre}#texte` };
  return { type: "link", label: "Ouvrir la lettre", href: lettre };
}

/**
 * L'état d'une lettre par la poste dit en clair (liste des entreprises de la fiche) : « Postée le … » une fois partie, « Au
 * courrier à poster » quand elle y est ; null pour toute autre lettre (son libellé d'avant vaut).
 */
export function etatLettreParLaPoste(
  d: { kind?: string | null; channel?: string | null; status: string; sent_at?: string | null },
  dateLongue: (iso: string) => string | null,
): { label: string; tone: "success" | "neutral" } | null {
  if (d.kind !== "prise_de_contact" || d.channel !== "courrier") return null;
  if (d.sent_at) return { label: `Postée le ${dateLongue(d.sent_at) ?? ""}`.trim(), tone: "success" };
  if (d.status === "pret") return { label: "Au courrier à poster", tone: "neutral" };
  return null;
}
