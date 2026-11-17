import { Document, Font, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { Tables } from "@/lib/database.types";
import { ADDRESS_WINDOW, mm } from "@/lib/envelope";
import type { Logo } from "@/quotes/logo";
import { appliquerFormule, decouperLettre, regleDeLaLettre } from "./mise-en-page";

export { ADDRESS_WINDOW } from "@/lib/envelope";

// Lettres du courrier à poster (A4), une par message commun : en-tête de l'entreprise qui signe, adresse du destinataire
// placée pour une enveloppe C5/6 à fenêtre à droite, lieu et date, texte de la lettre (« Objet » en gras) et signature.
// N'importer que depuis la route /api/courrier (serveur).

// Polices intégrées au PDF (Helvetica) : elles ne couvrent que le jeu WinAnsi. Les autres caractères sont remplacés,
// comme dans les devis (src/quotes/pdf.tsx).
const WIN_ANSI_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
const REPLACEMENTS: Record<string, string> = {
  "≈": "~",
  "≤": "<=",
  "≥": ">=",
  "→": "->",
  "−": "-",
  "′": "'",
  "″": '"',
  "\t": " ",
  " ": " ",
  " ": " ",
  "‑": "-",
};

function pdfText(text: string) {
  return Array.from(text.normalize("NFC"), (ch) => {
    const code = ch.codePointAt(0) ?? 0;
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || ch === "\n" || WIN_ANSI_EXTRA.includes(ch)) return ch;
    return REPLACEMENTS[ch] ?? "?";
  }).join("");
}

// Pas de coupure des mots : la césure par défaut suit les règles de l'anglais.
Font.registerHyphenationCallback((word) => [word]);

const MARGIN = { top: 15, left: 22, right: 18, bottom: 20 };
// Le texte commence sous la fenêtre, à la même hauteur sur toutes les lettres.
const BODY_TOP = ADDRESS_WINDOW.top + ADDRESS_WINDOW.height + 8;
// Marge intérieure de l'adresse : le papier bouge un peu dans l'enveloppe.
const WINDOW_INSET = 4;

const styles = StyleSheet.create({
  // L'interligne est calculé avec la taille de police du même style (sinon 18 pt par défaut) : les deux vont ensemble,
  // et jamais sur la page.
  page: {
    paddingTop: mm(MARGIN.top),
    paddingBottom: mm(MARGIN.bottom),
    paddingLeft: mm(MARGIN.left),
    paddingRight: mm(MARGIN.right),
    fontFamily: "Helvetica",
    fontSize: 10,
    color: "#1f2328",
  },
  sender: { position: "absolute", top: mm(MARGIN.top), left: mm(MARGIN.left), width: mm(ADDRESS_WINDOW.left - MARGIN.left - 8) },
  // Calé à gauche, au-dessus du nom de l'entreprise (centré par défaut dans sa boîte).
  logo: { maxWidth: mm(40), maxHeight: mm(16), objectFit: "contain", objectPositionX: 0, marginBottom: 8 },
  companyName: { fontFamily: "Helvetica-Bold", fontSize: 10.5, lineHeight: 1.3 },
  companyLine: { fontSize: 8.5, lineHeight: 1.35, color: "#57606a" },
  window: {
    position: "absolute",
    top: mm(ADDRESS_WINDOW.top),
    left: mm(ADDRESS_WINDOW.left),
    width: mm(ADDRESS_WINDOW.width),
    height: mm(ADDRESS_WINDOW.height),
    paddingTop: mm(2),
    paddingHorizontal: mm(WINDOW_INSET),
  },
  // Ligne d'expéditeur au-dessus de l'adresse, visible dans la fenêtre : retour à l'envoyeur si la lettre ne peut être remise.
  returnAddress: {
    fontSize: 6.5,
    lineHeight: 1.2,
    color: "#57606a",
    borderBottomWidth: 0.5,
    borderBottomColor: "#57606a",
    paddingBottom: 1.5,
    marginBottom: 3,
    maxLines: 1,
    textOverflow: "ellipsis",
  },
  recipient: { fontSize: 10, lineHeight: 1.25 },
  bodyStart: { height: mm(BODY_TOP - MARGIN.top) },
  place: { fontSize: 10, lineHeight: 1.4, marginLeft: mm(ADDRESS_WINDOW.left + WINDOW_INSET - MARGIN.left), marginBottom: mm(9) },
  subject: { fontFamily: "Helvetica-Bold", fontSize: 10, lineHeight: 1.4, marginBottom: mm(6) },
  paragraph: { fontSize: 10, lineHeight: 1.45, marginBottom: 9 },
  signature: { marginTop: mm(4) },
  // Place de la signature manuscrite.
  signatureSpace: { height: mm(16) },
  signatureLine: { fontSize: 10, lineHeight: 1.4 },
});

export type LetterDocument = {
  logo: Logo | null;
  companyName: string;
  companyLines: string[];
  returnAddress: string;
  recipientLines: string[];
  place: string;
  /** Ligne « Objet : … » de la lettre ; null si la lettre n'en a pas. */
  subject: string | null;
  paragraphs: string[];
  /** Signataire, fonction, raison sociale. */
  signature: string[];
};

type LetterCompany = Pick<
  Tables<"companies">,
  "name" | "legal_name" | "address" | "phone" | "email" | "base_locality" | "signatory_name" | "signatory_role"
>;

const longDate = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Zurich" });
const NPA_LOCALITY_RE = /^(?:CH-)?[1-9]\d{3}\s+(.+)$/;
// Au-delà, l'adresse déborderait de la fenêtre.
const MAX_RECIPIENT_LINES = 6;

/** Contenu d'une lettre : en-tête de l'entreprise qui signe, destinataire, lieu et date du jour, texte et signature. */
export function letterDocument(
  company: LetterCompany,
  recipient: { name: string | null; address: string | null; civilite?: string | null; communes?: string[]; partie?: boolean; /** La formule gardée au départ (depart_appel). */ formule?: string | null },
  coverLetter: string,
  logo: Logo | null,
  date: Date,
): LetterDocument {
  const companyName = company.legal_name ?? company.name;
  const addressLines = (company.address ?? "")
    .split(/\r?\n|,\s*(?=\d{4}\b)/)
    .map((l) => l.trim())
    .filter(Boolean);
  // Localité de base, sinon celle de l'adresse (ligne « NPA localité »).
  const locality =
    company.base_locality?.trim() ||
    addressLines
      .map((l) => l.match(NPA_LOCALITY_RE)?.[1])
      .filter(Boolean)
      .pop();
  const day = longDate.format(date).replace(/^1 /, "1er ");

  // Objet et paragraphes (src/contacts/mise-en-page.ts) : une lettre écrite d'un seul tenant se découpe au rendu, le texte
  // enregistré ne change pas ; « Madame, Monsieur, » devient « Monsieur Dupont, » quand la civilité (enregistrée, sinon lue dans
  // le nom) et le nom du destinataire sont sûrs.
  const { subject, paragraphs: decoupes } = decouperLettre(coverLetter);
  // La civilité choisie par le patron vaut (formule d'appel et politesse) ; une lettre partie se réimprime telle qu'elle est
  // partie : la formule gardée à son départ, sinon (partie avant ce code) la règle d'avant (regleDeLaLettre).
  const paragraphs = appliquerFormule(decoupes, recipient.name, recipient.civilite, recipient.communes, regleDeLaLettre({ partie: Boolean(recipient.partie), departAppel: recipient.formule }));

  return {
    logo,
    companyName,
    companyLines: [...addressLines, company.phone ? `Tél. ${company.phone}` : "", company.email ?? ""].filter(Boolean),
    returnAddress: [companyName, ...addressLines].join(", "),
    recipientLines: [recipient.name ?? "", ...(recipient.address ?? "").split("\n")]
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, MAX_RECIPIENT_LINES),
    place: locality ? `${locality}, le ${day}` : `Le ${day}`,
    subject,
    paragraphs,
    signature: [company.signatory_name, company.signatory_role, companyName].filter((l): l is string => Boolean(l?.trim())),
  };
}

function Letter({ letter }: { letter: LetterDocument }) {
  return (
    <Page size="A4" style={styles.page}>
      <View style={styles.sender}>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- image d'un PDF, pas d'une page web */}
        {letter.logo && <Image src={{ data: letter.logo.data, format: letter.logo.format }} style={styles.logo} />}
        <Text style={styles.companyName}>{pdfText(letter.companyName)}</Text>
        {letter.companyLines.map((line, i) => (
          <Text key={i} style={styles.companyLine}>
            {pdfText(line)}
          </Text>
        ))}
      </View>

      <View style={styles.window}>
        <Text style={styles.returnAddress}>{pdfText(letter.returnAddress)}</Text>
        {letter.recipientLines.map((line, i) => (
          <Text key={i} style={styles.recipient}>
            {pdfText(line)}
          </Text>
        ))}
      </View>

      <View style={styles.bodyStart} />
      <Text style={styles.place}>{pdfText(letter.place)}</Text>
      {letter.subject && <Text style={styles.subject}>{pdfText(letter.subject)}</Text>}
      {letter.paragraphs.map((paragraph, i) => (
        <Text key={i} style={styles.paragraph}>
          {pdfText(paragraph)}
        </Text>
      ))}

      <View style={styles.signature} wrap={false}>
        <View style={styles.signatureSpace} />
        {letter.signature.map((line, i) => (
          <Text key={i} style={styles.signatureLine}>
            {pdfText(line)}
          </Text>
        ))}
      </View>
    </Page>
  );
}

/** PDF de plusieurs lettres, chacune sur sa page (ou ses pages). */
export function buildLettersPdf(letters: LetterDocument[], title: string) {
  const company = pdfText(letters[0]?.companyName ?? "");
  return renderToBuffer(
    <Document title={pdfText(title)} author={company} creator={company} producer={company}>
      {letters.map((letter, i) => (
        <Letter key={i} letter={letter} />
      ))}
    </Document>,
  );
}
