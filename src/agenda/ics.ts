import { addDays } from "@/documents/status";
import type { AgendaEvent } from "./events";
import { NOM_APPLICATION } from "@/brand/nom";

// Calendrier iCalendar (RFC 5545) pour l'abonnement depuis Apple Calendrier, Infomaniak, Outlook ou Google.

const CRLF = "\r\n";
const MAX_OCTETS = 75;

/** Échappe un texte (virgule, point-virgule, barre oblique inverse, retours à la ligne) ; retire les autres caractères de contrôle. */
export function escapeText(value: string) {
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/** Coupe une ligne à 75 octets (suite précédée d'une espace), sans jamais couper un caractère UTF-8. */
export function foldLine(line: string) {
  const parts: string[] = [];
  let current = "";
  let octets = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char, "utf8");
    // La ligne de suite commence par une espace, qui compte dans les 75 octets.
    const limit = parts.length === 0 ? MAX_OCTETS : MAX_OCTETS - 1;
    if (octets + size > limit) {
      parts.push(current);
      current = "";
      octets = 0;
    }
    current += char;
    octets += size;
  }
  parts.push(current);
  return parts.join(`${CRLF} `);
}

/** Instant UTC au format 20261103T130000Z. */
function utcStamp(iso: string) {
  return new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function dayStamp(day: string) {
  return day.replace(/-/g, "");
}

/** nom : nom court de l'entreprise d'un lien filtré (« MS Charpente »), ajouté au nom du calendrier ; sans lui, celui de toutes. */
export function buildIcs(events: AgendaEvent[], { now = new Date(), appUrl, nom }: { now?: Date; appUrl: string; nom?: string }) {
  const base = appUrl.replace(/\/+$/, "");
  const stamp = utcStamp(now.toISOString());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${NOM_APPLICATION}//Agenda//FR`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    // Échappé comme tout texte : « Erigo\, MS Charpente » (RFC 5545).
    `X-WR-CALNAME:${escapeText(nom ? `${NOM_APPLICATION}, ${nom}` : NOM_APPLICATION)}`,
    "X-WR-CALDESC:Échéances des appels d'offres\\, enquêtes\\, suivis et documents",
    "X-WR-TIMEZONE:Europe/Zurich",
    // Indication aux calendriers abonnés : relire le flux toutes les heures.
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];

  for (const event of events) {
    const summary = `${event.mandatory ? "[Obligatoire] " : ""}${event.title}`;
    const url = `${base}${event.href}`;
    lines.push("BEGIN:VEVENT", `UID:${event.uid}`, `DTSTAMP:${stamp}`);
    if (event.start) {
      lines.push(
        `DTSTART:${utcStamp(event.start)}`,
        `DTEND:${utcStamp(new Date(Date.parse(event.start) + 3_600_000).toISOString())}`,
      );
    } else {
      lines.push(`DTSTART;VALUE=DATE:${dayStamp(event.date)}`, `DTEND;VALUE=DATE:${dayStamp(addDays(event.date, 1))}`);
    }
    lines.push(
      `SUMMARY:${escapeText(summary)}`,
      `DESCRIPTION:${escapeText([event.detail, url].filter(Boolean).join("\n"))}`,
      `URL:${url}`,
      // N'occupe pas l'agenda (disponibilités) : ce sont des rappels.
      "TRANSP:TRANSPARENT",
    );
    if (event.mandatory) {
      lines.push("BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:-P1D", `DESCRIPTION:${escapeText(summary)}`, "END:VALARM");
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join(CRLF) + CRLF;
}
