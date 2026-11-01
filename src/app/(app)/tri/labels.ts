// Textes partagés par le tri des chantiers, le plateau « Prêts à partir » et la page du message commun (serveur et client).
import type { BadgeTone } from "@/components/ui/badge";
import { shortDate } from "@/lib/format";

export type Channel = "email" | "courrier" | "telephone";

// Formes juridiques retirées du nom court (« Bureau SA » → « Bureau »).
const LEGAL_FORM_RE = /[\s,]+(SA|S\.A\.|Sàrl|Sarl|SàRL|S\.à\s?r\.l\.|AG|GmbH|SNC|Sagl)\.?$/i;

/**
 * Nom court d'une entreprise pour les puces et les listes : sans forme juridique et coupé avant « et »
 * (« FS Chauffage et Sanitaire » → « FS Chauffage »), sauf si le nom deviendrait un seul mot.
 */
export function shortCompanyName(name: string) {
  const base = name.trim().replace(LEGAL_FORM_RE, "");
  const head = base.split(/\s+et\s+/i)[0];
  return head.split(/\s+/).length >= 2 ? head : base;
}

/** Localité de la dernière ligne d'une adresse (« 1510 Moudon » → « Moudon »). */
export function localityOf(addressLines: string[]) {
  const last = addressLines[addressLines.length - 1];
  return last ? last.replace(/^(CH-)?\d{4}\s+/, "").trim() || null : null;
}

/** Première lettre en minuscule, pour une phrase reprise après « : ». */
export function lowerFirst(text: string) {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/** « Courrier à Peter Blatter Architektur AG, Murten », « E-mail à info@bureau.ch », « Appel au 021 312 45 67 ». */
export function recipientPhrase(r: {
  channel: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  addressLines: string[];
  missing?: string | null;
}) {
  if (r.channel === "email" && r.email) return `E-mail à ${r.email}`;
  if (r.channel === "telephone" && r.phone) return `Appel au ${r.phone}${r.name ? `, ${r.name}` : ""}`;
  if (r.channel === "courrier" && r.name) {
    const place = localityOf(r.addressLines);
    return `Courrier à ${r.name}${place ? `, ${place}` : ""}`;
  }
  return `Contact à trouver : ${lowerFirst(r.missing ?? "aucun destinataire n'est connu.")}`;
}

/** Libellé et teinte de l'état d'un message commun. */
export function contactStatusBadge(status: string, sentAt: string | null, today: string): { label: string; tone: BadgeTone; dot?: boolean } {
  switch (status) {
    case "preparation":
      return { label: "En préparation", tone: "neutral", dot: true };
    case "pret":
      return { label: "Prêt", tone: "signal" };
    case "a_imprimer":
      return { label: "Dans le courrier", tone: "accent" };
    case "envoye":
      return { label: sentAt ? `Envoyé le ${shortDate(sentAt, today)}` : "Envoyé", tone: "success" };
    case "erreur":
      return { label: "Échec", tone: "danger" };
    default:
      return { label: "Écarté", tone: "neutral" };
  }
}

/** « 3 chantiers », « 1 chantier ». */
export function count(value: number, one: string, many: string) {
  return `${value} ${value > 1 ? many : one}`;
}

const dayMonth = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", timeZone: "UTC" });
const dayMonthYear = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** « 9 novembre », « 1er décembre », avec l'année si ce n'est pas celle d'aujourd'hui (jour AAAA-MM-JJ). */
export function longDay(day: string, today: string) {
  const date = new Date(`${day.slice(0, 10)}T12:00:00Z`);
  return (day.slice(0, 4) === today.slice(0, 4) ? dayMonth : dayMonthYear).format(date).replace(/^1 /, "1er ");
}

/** « a », « a et b », « a, b et c ». */
export function joinFr(items: string[]) {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} et ${items[items.length - 1]}`;
}

/** « de FS Chauffage », « d'APS Concept Carrelage ». */
export function ofName(name: string) {
  return /^[aeiouyàâéèêîïôû]/i.test(name) ? `d'${name}` : `de ${name}`;
}

/** « Ferme dans 3 jours, architecte joignable par courrier » : les deux raisons du classement en une phrase. */
export function whyText(reasons: string[]) {
  return reasons.map((reason, index) => (index === 0 ? reason : lowerFirst(reason))).join(", ");
}
