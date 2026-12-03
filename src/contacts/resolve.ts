// Destinataire du message commun d'un chantier, tiré de l'avis officiel et de la fiche du bureau : e-mail, téléphone, puis
// courrier à l'architecte ou au requérant. Rien n'est deviné : sans adresse complète, le contact reste « à trouver ».
import { isEmail } from "@/lib/validation";

export type ContactChannel = "email" | "courrier" | "telephone";
export type RecipientKind = "architecte" | "requerant" | "proprietaire";

export type ResolvedRecipient = {
  channel: ContactChannel | null;
  kind: RecipientKind | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  addressLines: string[];
  /** D'où vient le destinataire ; vide quand rien n'a été trouvé. */
  source: string;
  /** Pourquoi personne n'est joignable (channel null). */
  missing: string | null;
};

export type RecipientInput = {
  source: string;
  architect: string | null;
  architectContact: string | null;
  applicant: string | null;
  owner: string | null;
  architectRecord: { email: string | null; phone: string | null; address: string | null; ne_plus_contacter?: boolean | null } | null;
};

/** Ce que dit « Qui contacter » quand l'architecte du chantier a demandé à ne plus être contacté. */
export const ARCHITECTE_NE_PLUS_CONTACTER = "L'architecte a demandé à ne plus être contacté.";

/** Valeurs de project_contacts.recipient_source. */
export const RECIPIENT_SOURCES = {
  fr_fo: "Avis de la Feuille officielle (FR)",
  ne_sitn: "Avis de la Feuille officielle (NE)",
  record: "Fiche de l'architecte",
  manual: "Saisi à la main",
} as const;

// Seules ces deux sources publient le requérant avec son adresse.
const APPLICANT_SOURCES = new Set(["fr_fo", "ne_sitn"]);

const NPA_LINE_RE = /^(CH-)?[1-9]\d{3}\s+\S/;
// Numéro seul après une virgule (« Hauptgasse 49, 51 ») : il appartient à la rue d'avant.
const HOUSE_NUMBER_RE = /^\d+[a-z]?$/i;

function clean(value: string | null | undefined) {
  const text = value?.trim();
  return text ? text : null;
}

/** Lignes d'une adresse postale, NPA et localité sur la dernière ; null si la dernière ligne n'a pas de NPA. */
export function postalLines(text: string | null): string[] | null {
  if (!text) return null;
  const lines: string[] = [];
  for (const part of text.split(/[,\n]/)) {
    const line = part.trim();
    if (!line) continue;
    if (HOUSE_NUMBER_RE.test(line) && lines.length > 0) lines[lines.length - 1] += `, ${line}`;
    else lines.push(line);
  }
  return lines.length > 0 && NPA_LINE_RE.test(lines[lines.length - 1]) ? lines : null;
}

/** Nom et adresse d'un texte « Nom, rue, NPA localité » ; null sans adresse complète après le nom. */
function nameAndAddress(text: string | null) {
  const lines = postalLines(text);
  return lines && lines.length >= 2 ? { name: lines[0], addressLines: lines.slice(1) } : null;
}

function noticeSource(source: string) {
  return source === "fr_fo" || source === "ne_sitn" ? RECIPIENT_SOURCES[source] : "";
}

function missingReason(source: string) {
  if (source === "vd_camac") return "L'avis vaudois ne nomme pas l'architecte.";
  if (source === "ge_sitg") return "Le registre genevois ne publie pas l'architecte.";
  return "L'avis ne donne pas d'adresse complète.";
}

/** Destinataire à joindre, dans l'ordre : e-mail du bureau, téléphone, courrier à l'architecte, courrier au requérant (FR, NE). */
export function resolveRecipient(input: RecipientInput): ResolvedRecipient {
  const record = input.architectRecord;
  // « Ne plus contacter » (20261207100000) : ni e-mail, ni téléphone, ni courrier à l'architecte ; le requérant ou le
  // propriétaire (FR, NE) restent possibles, sinon personne.
  const exclu = record?.ne_plus_contacter === true;
  const architect = clean(input.architect);
  // Neuchâtel publie « Bureau SA, rue 1, 2000 Neuchâtel » dans le nom de l'architecte, sans adresse à part.
  const architectOwn = nameAndAddress(architect);
  const architectName = architectOwn?.name ?? architect;
  // Adresse de l'avis d'abord, puis celle de la fiche du bureau, puis celle écrite dans le nom.
  const contactLines = postalLines(clean(input.architectContact));
  const recordLines = postalLines(clean(record?.address));
  const architectAddress = contactLines ?? recordLines ?? architectOwn?.addressLines ?? null;
  const addressSource = !contactLines && recordLines ? RECIPIENT_SOURCES.record : noticeSource(input.source);
  const base = { kind: "architecte" as const, name: architectName, addressLines: architectAddress ?? [], missing: null };

  const email = exclu ? null : clean(record?.email);
  if (isEmail(email)) {
    return { ...base, channel: "email", email, phone: clean(record?.phone), source: RECIPIENT_SOURCES.record };
  }
  const phone = exclu ? null : clean(record?.phone);
  if (phone) {
    return { ...base, channel: "telephone", email: null, phone, source: RECIPIENT_SOURCES.record };
  }
  if (!exclu && architectName && architectAddress) {
    return { ...base, channel: "courrier", email: null, phone: null, source: addressSource };
  }

  if (APPLICANT_SOURCES.has(input.source)) {
    // Le propriétaire sert quand le requérant manque ou n'a pas d'adresse complète.
    const candidates = [
      { kind: "requerant" as const, text: clean(input.applicant) },
      { kind: "proprietaire" as const, text: clean(input.owner) },
    ];
    for (const { kind, text } of candidates) {
      const found = nameAndAddress(text);
      if (found) {
        return {
          channel: "courrier",
          kind,
          name: found.name,
          email: null,
          phone: null,
          addressLines: found.addressLines,
          source: noticeSource(input.source),
          missing: null,
        };
      }
    }
  }

  return {
    channel: null,
    kind: architectName && !exclu ? "architecte" : null,
    name: exclu ? null : architectName,
    email: null,
    phone: null,
    addressLines: [],
    source: "",
    missing: exclu ? ARCHITECTE_NE_PLUS_CONTACTER : missingReason(input.source),
  };
}
