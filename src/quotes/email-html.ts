import { formatAmount } from "@/estimates/numbers";
import { escapeHtml } from "@/lib/escape-html";
import { ACCEPT_LINK_MARKER } from "./email";

// Version HTML de l'e-mail d'envoi d'un devis : le message relu par l'utilisateur, mis en forme, et à la place du repère
// du lien un encadré avec le montant, la validité et un vrai bouton. Mise en page en tableaux et styles en ligne : seule
// forme que les messageries affichent partout. La version texte reste envoyée à côté.

/**
 * options : nombre d'options proposées au choix du client (le montant est alors celui sans option). title : le chantier tel que
 * le client le lit (chantierEcrit, QuoteDocument.chantier) ; null sans chantier indiqué (décision du patron du 17.11.2026).
 */
type Card = { url: string; number: string; title: string | null; gross: number; validUntil: string; options?: number };

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const ACCENT = "#1f4fd8";

function paragraph(text: string) {
  const lines = text.split("\n").map((l) => escapeHtml(l));
  return `<p style="margin:0 0 16px">${lines.join("<br>")}</p>`;
}

function card({ url, number, title, gross, validUntil, options = 0 }: Card) {
  const href = escapeHtml(url);
  const optionsLine =
    options > 0
      ? `<p style="margin:4px 0 0;color:${ACCENT};font-size:13px;font-weight:600">+ ${options === 1 ? "1 option" : `${options} options`} à choisir en ligne</p>`
      : "";
  return [
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 20px;border:1px solid #dfe3ec;border-radius:10px;background:#f6f8fc">',
    '<tr><td style="padding:20px 20px 22px">',
    // Sans chantier indiqué, le titre en gras est « Devis n° … », comme l'objet : jamais le client redit comme chantier ; la
    // petite ligne du numéro, qui le redirait, disparaît.
    title
      ? `<p style="margin:0;color:#5b6474;font-size:13px">Devis n° ${escapeHtml(number)}</p><p style="margin:2px 0 0;color:#1f2937;font-size:15px;font-weight:600">${escapeHtml(title)}</p>`
      : `<p style="margin:0;color:#1f2937;font-size:15px;font-weight:600">Devis n° ${escapeHtml(number)}</p>`,
    `<p style="margin:12px 0 0;color:#111827;font-size:24px;font-weight:700;line-height:1.2">CHF ${escapeHtml(formatAmount(gross))} <span style="font-size:14px;font-weight:600;color:#5b6474">${options > 0 ? "TTC sans option" : "TTC"}</span></p>`,
    optionsLine,
    `<p style="margin:4px 0 18px;color:#5b6474;font-size:13px">${escapeHtml(validUntil)}</p>`,
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>',
    `<td bgcolor="${ACCENT}" style="border-radius:8px">`,
    `<a href="${href}" target="_blank" style="display:inline-block;padding:13px 22px;font-family:${FONT};font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px">${options > 0 ? "Choisir les options et accepter" : "Consulter et accepter le devis"}</a>`,
    "</td></tr></table>",
    `<p style="margin:14px 0 0;color:#5b6474;font-size:12px;line-height:1.5">Si le bouton ne s'ouvre pas, copiez ce lien dans votre navigateur :<br><a href="${href}" style="color:${ACCENT};word-break:break-all">${href}</a></p>`,
    "</td></tr></table>",
  ].join("");
}

/**
 * HTML de l'e-mail du devis à partir du message (avec le repère du lien, avant son remplacement). Un message dont le
 * repère a été retiré est seulement mis en forme, sans bouton.
 */
export function quoteEmailHtml(body: string, info: Card & { companyName: string }) {
  const blocks = body
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      if (!block.includes(ACCEPT_LINK_MARKER)) return paragraph(block);
      return block
        .split(ACCEPT_LINK_MARKER)
        .map((part, i) => (i === 0 ? "" : card(info)) + (part.trim() ? paragraph(part.trim()) : ""))
        .join("");
    });
  const preheader = `Devis n° ${info.number} de ${info.companyName} : CHF ${formatAmount(info.gross)} TTC. ${info.validUntil}.`;
  return [
    '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(`Devis n° ${info.number}`)}</title></head>`,
    `<body style="margin:0;padding:0;background:#f1f3f7;color:#1f2937;font-family:${FONT};font-size:15px;line-height:1.55">`,
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader)}</div>`,
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f1f3f7"><tr><td align="center" style="padding:24px 12px">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#ffffff;border:1px solid #e3e6ed;border-radius:12px">',
    `<tr><td style="padding:28px 24px 12px;font-family:${FONT};font-size:15px;line-height:1.55;color:#1f2937">`,
    ...blocks,
    "</td></tr></table>",
    "</td></tr></table>",
    "</body></html>",
  ].join("\n");
}
