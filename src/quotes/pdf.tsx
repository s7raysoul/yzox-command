import { Document, Font, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { formatAmount, formatQuantity } from "@/estimates/numbers";
import { uniteDuClient } from "./ecriture";
import { ligneEscompte, ligneRabaisOptions, lignesDesTotaux, montantEcrit } from "./lignes-totaux";
import { titreDuPdf, type QuoteDocument } from "./document";
import { CLIENT_BLOCK, PAGE_PADDING_TOP, PAGE_PADDING_X } from "./pdf-layout";

// Devis en PDF (A4) : en-tête de l'entreprise avec son logo, client, numéro, chantier et validité, postes, totaux,
// conditions de paiement et signataire (avec sa signature d'avance si le devis est signé à l'envoi).
// N'importer que depuis les routes de téléchargement et l'envoi au client (serveur) : la tâche de fond n'a pas besoin du rendu PDF.

// Polices intégrées au PDF (Helvetica) : elles ne couvrent que le jeu WinAnsi. Les autres caractères sont remplacés.
const WIN_ANSI_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
const REPLACEMENTS: Record<string, string> = {
  "≈": "~",
  "≤": "<=",
  "≥": ">=",
  "→": "->",
  "−": "-",
  "⌀": "Ø",
  "∅": "Ø",
  "′": "'",
  "″": '"',
  "\t": " ",
  "\u202f": " ",
  "\u2009": " ",
  "\u2011": "-",
};

function pdfText(text: string) {
  return Array.from(text.normalize("NFC"), (ch) => {
    const code = ch.codePointAt(0) ?? 0;
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || ch === "\n" || WIN_ANSI_EXTRA.includes(ch)) return ch;
    return REPLACEMENTS[ch] ?? "?";
  }).join("");
}

// Pas de coupure des mots : la césure par défaut suit les règles de l'anglais (« em-boîtement »).
Font.registerHyphenationCallback((word) => [word]);

const styles = StyleSheet.create({
  // L'interligne est calculé avec la taille de police du même style (sinon 18 pt par défaut) : les deux vont ensemble,
  // et jamais sur la page, où il empêche l'affichage du numéro de page.
  page: { paddingTop: PAGE_PADDING_TOP, paddingBottom: 56, paddingHorizontal: PAGE_PADDING_X, fontFamily: "Helvetica", fontSize: 9, color: "#1f2328" },
  header: { flexDirection: "row", justifyContent: "space-between", gap: 24 },
  company: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  // Calé à gauche, au-dessus du nom de l'entreprise (centré par défaut dans sa boîte).
  logo: { maxWidth: 170, maxHeight: 56, objectFit: "contain", objectPositionX: 0, marginBottom: 10 },
  companyName: { fontFamily: "Helvetica-Bold", fontSize: 11, marginBottom: 2 },
  line: { fontSize: 9, lineHeight: 1.35 },
  muted: { fontSize: 9, lineHeight: 1.35, color: "#57606a" },
  // Adresse dans la fenêtre d'une enveloppe C5/6 (pdf-layout.ts) : jamais rétrécie par le nom de l'entreprise à gauche.
  client: { width: CLIENT_BLOCK.width, marginTop: CLIENT_BLOCK.marginTop, minHeight: CLIENT_BLOCK.minHeight, flexShrink: 0 },
  place: { marginTop: 28, textAlign: "right" },
  title: { fontFamily: "Helvetica-Bold", fontSize: 16, marginTop: 18 },
  subtitle: { fontSize: 10.5, marginTop: 4 },
  validity: { fontSize: 9, lineHeight: 1.35, color: "#57606a", marginTop: 2, marginBottom: 14 },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: "#d0d7de", paddingVertical: 4 },
  head: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#1f2328", paddingVertical: 4, fontFamily: "Helvetica-Bold" },
  cfc: { width: 42, paddingRight: 4 },
  // Largeur de départ nulle : la désignation prend la place restante et passe à la ligne au lieu de déborder.
  designation: { flexGrow: 1, flexShrink: 1, flexBasis: 0, paddingRight: 6, fontSize: 9, lineHeight: 1.35 },
  quantity: { width: 52, textAlign: "right", paddingRight: 4 },
  unit: { width: 34, paddingLeft: 4 },
  price: { width: 70, textAlign: "right" },
  total: { width: 74, textAlign: "right" },
  missing: { color: "#9a3412" },
  totals: { marginTop: 10, marginLeft: "auto", width: 230 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
  grand: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 4, marginTop: 2, borderTopWidth: 1, borderTopColor: "#1f2328", fontFamily: "Helvetica-Bold", fontSize: 10.5 },
  note: { marginTop: 6, textAlign: "right", color: "#9a3412" },
  options: { marginTop: 22 },
  optionsHead: { marginBottom: 6 },
  optionsTitle: { fontFamily: "Helvetica-Bold", fontSize: 11, marginBottom: 2 },
  optionsTotal: { marginLeft: "auto", width: 230, marginTop: 4 },
  terms: { marginTop: 16, fontSize: 9, lineHeight: 1.35 },
  // Deuxième vague : introduction au-dessus des postes, escompte sous le total, conditions du devis sous celles de la fiche.
  intro: { fontSize: 9, lineHeight: 1.35, marginBottom: 12 },
  escompte: { marginTop: 6, textAlign: "right" },
  termsMore: { marginTop: 2, fontSize: 9, lineHeight: 1.35 },
  signature: { marginTop: 36, marginLeft: "auto", width: 230 },
  // Calée à gauche sous « Pour {entreprise} », comme le logo au-dessus du nom.
  presign: { maxWidth: 180, maxHeight: 40, objectFit: "contain", objectPositionX: 0, marginTop: 6, marginBottom: 4 },
  footerLeft: { position: "absolute", bottom: 26, left: 44, fontSize: 7.5, color: "#57606a" },
  // Toute la largeur, alignée à droite.
  footerRight: { position: "absolute", bottom: 26, left: 44, right: 44, textAlign: "right", fontSize: 7.5, color: "#57606a" },
});

function QuotePdf({ doc }: { doc: QuoteDocument }) {
  const { totals } = doc;
  return (
    <Document title={pdfText(titreDuPdf(doc.number, doc.chantier))} author={pdfText(doc.companyName)} creator={pdfText(doc.companyName)} producer={pdfText(doc.companyName)}>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View style={styles.company}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- image d'un PDF, pas d'une page web */}
            {doc.logo && <Image src={{ data: doc.logo.data, format: doc.logo.format }} style={styles.logo} />}
            <Text style={styles.companyName}>{pdfText(doc.companyName)}</Text>
            {doc.companyLines.map((line, i) => (
              <Text key={i} style={styles.muted}>
                {pdfText(line)}
              </Text>
            ))}
          </View>
          {doc.clientLines.length > 0 && (
            <View style={styles.client}>
              {doc.clientLines.map((line, i) => (
                <Text key={i} style={styles.line}>
                  {pdfText(line)}
                </Text>
              ))}
            </View>
          )}
        </View>

        <Text style={styles.place}>{pdfText(doc.place)}</Text>
        <Text style={styles.title}>Devis n° {doc.number}</Text>
        {/* Sans chantier indiqué (le titre ne redit que le client), pas de ligne « Chantier » (décision du patron, 17.11.2026). */}
        {doc.chantier && <Text style={styles.subtitle}>Chantier : {pdfText(doc.chantier)}</Text>}
        <Text style={styles.validity}>{pdfText(doc.validUntil)}</Text>
        {doc.intro && <Text style={styles.intro}>{pdfText(doc.intro)}</Text>}

        <View style={styles.head}>
          <Text style={styles.cfc}>CFC</Text>
          <Text style={styles.designation}>Désignation</Text>
          <Text style={styles.quantity}>Quantité</Text>
          <Text style={styles.unit}>Unité</Text>
          <Text style={styles.price}>Prix unitaire</Text>
          <Text style={styles.total}>Total CHF</Text>
        </View>
        {doc.positions.map((p, i) => (
          <View key={i} style={styles.row} wrap={false}>
            <Text style={styles.cfc}>{pdfText(p.cfc ?? "")}</Text>
            <Text style={styles.designation}>{pdfText(p.designation)}</Text>
            <Text style={styles.quantity}>{formatQuantity(p.quantity)}</Text>
            <Text style={styles.unit}>{pdfText(uniteDuClient(p.unit))}</Text>
            {p.unit_price === null ? (
              <Text style={[styles.price, styles.missing]}>Prix manquant</Text>
            ) : (
              <Text style={styles.price}>{formatAmount(p.unit_price)}</Text>
            )}
            <Text style={styles.total}>{p.total === null ? "" : formatAmount(p.total)}</Text>
          </View>
        ))}

        <View style={styles.totals} wrap={false}>
          {lignesDesTotaux(totals, doc.remise).map((l) => (
            <View key={l.libelle} style={styles.totalRow}>
              <Text>{pdfText(l.libelle)}</Text>
              <Text>{pdfText(montantEcrit(l.montant))}</Text>
            </View>
          ))}
          <View style={styles.grand}>
            <Text>{doc.options.length > 0 ? "Total sans option, TVA comprise CHF" : "Total TVA comprise CHF"}</Text>
            <Text>{formatAmount(totals.gross)}</Text>
          </View>
        </View>
        {ligneEscompte(totals) && <Text style={styles.escompte}>{pdfText(ligneEscompte(totals)!)}</Text>}
        {ligneRabaisOptions(doc.remise, doc.options.length) && <Text style={styles.escompte}>{pdfText(ligneRabaisOptions(doc.remise, doc.options.length)!)}</Text>}
        {totals.missing > 0 && (
          <Text style={styles.note}>
            Total sans {totals.missing === 1 ? "le poste" : `les ${totals.missing} postes`} au prix manquant.
          </Text>
        )}
        {doc.options.length > 0 && (
          <View style={styles.options}>
            <View style={styles.optionsHead} wrap={false} minPresenceAhead={40}>
              <Text style={styles.optionsTitle}>Options proposées</Text>
              <Text style={styles.muted}>
                Non comprises dans le total ci-dessus. Choisissez celles qui vous intéressent en acceptant le devis : le total
                s&apos;ajuste.
              </Text>
            </View>
            {doc.options.map((p, i) => (
              <View key={i} style={styles.row} wrap={false}>
                <Text style={styles.cfc}>{pdfText(p.cfc ?? "")}</Text>
                <Text style={styles.designation}>Option : {pdfText(p.designation)}</Text>
                <Text style={styles.quantity}>{formatQuantity(p.quantity)}</Text>
                <Text style={styles.unit}>{pdfText(uniteDuClient(p.unit))}</Text>
                <Text style={styles.price}>{p.unit_price === null ? "" : formatAmount(p.unit_price)}</Text>
                <Text style={styles.total}>{p.total === null ? "" : formatAmount(p.total)}</Text>
              </View>
            ))}
            <View style={[styles.totalRow, styles.optionsTotal]} wrap={false}>
              <Text>Total des options hors TVA</Text>
              <Text>{formatAmount(doc.optionsNet)}</Text>
            </View>
          </View>
        )}
        {doc.paymentTerms && <Text style={styles.terms}>{pdfText(doc.paymentTerms)}</Text>}
        {doc.terms && <Text style={doc.paymentTerms ? styles.termsMore : styles.terms}>{pdfText(doc.terms)}</Text>}

        {doc.signatory.length > 0 && (
          <View style={styles.signature} wrap={false}>
            <Text>Pour {pdfText(doc.companyName)}</Text>
            {doc.presign ? (
              <>
                {/* eslint-disable-next-line jsx-a11y/alt-text -- image d'un PDF, pas d'une page web */}
                <Image src={{ data: doc.presign.png, format: "png" }} style={styles.presign} />
                <Text>{pdfText(doc.signatory.join(", "))}</Text>
              </>
            ) : (
              <Text style={{ marginTop: 28 }}>{pdfText(doc.signatory.join(", "))}</Text>
            )}
          </View>
        )}

        <Text style={styles.footerLeft} fixed>
          {pdfText(doc.companyName)}
        </Text>
        <Text style={styles.footerRight} fixed render={({ pageNumber, totalPages }) => `Page ${pageNumber} sur ${totalPages}`} />
      </Page>
    </Document>
  );
}

export function buildQuotePdf(doc: QuoteDocument) {
  return renderToBuffer(<QuotePdf doc={doc} />);
}
