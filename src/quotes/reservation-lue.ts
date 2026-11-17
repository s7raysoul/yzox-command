import type { Tables } from "@/lib/database.types";
import type { Reservation } from "./envoi-reserve";
import { avecLeLien } from "./lien-reserve";

// La ligne de quote_send_reservations telle que le code la lit (module pur, testé sans base). Depuis 20261117230000, la
// réservation sert trois voies (formes-base.md q) : un e-mail (tout ce qui part y est, la base l'exige), le lien à
// partager et « Remis en main propre » (le verrou seul : pas de destinataire, pas de message, pas de PDF). Une valeur qui
// manque n'est jamais remplacée par une valeur inventée : la réservation est lue comme un verrou, et marquée `incomplet`
// quand c'est un e-mail qui devait tout porter ; ni « Oui, il est parti » ni « Renvoyer » ne s'en servent, seul « Non, il
// n'est pas parti » la retire.

type Ligne = Tables<"quote_send_reservations">;

/** Octets d'une colonne bytea, renvoyée par l'API en hexadécimal (« \\x2550… »). */
export function octets(hex: string) {
  return Buffer.from(hex.replace(/^\\x/, ""), "hex");
}

function canalDe(valeur: string | null | undefined): NonNullable<Reservation["canal"]> {
  return valeur === "lien" || valeur === "main_propre" ? valeur : "email";
}

/** Le verrou seul : rien d'un e-mail à relire ou à renvoyer. */
function verrou(data: Ligne, canal: NonNullable<Reservation["canal"]>, incomplet: boolean): Reservation {
  return {
    canal,
    ...(incomplet ? { incomplet: true } : {}),
    reservedAt: data.reserved_at,
    datedAt: data.dated_at ?? data.reserved_at,
    version: data.version,
    recipient: "",
    subject: "",
    text: "",
    html: "",
    acceptTokenHash: "",
    tokenEncrypted: "",
    acceptUntil: "",
    pdf: Buffer.alloc(0),
    fileName: "",
    presign: null,
  };
}

/**
 * La réservation lue. `lien` : le lien du client refait depuis le jeton chiffré (null s'il n'a pas pu l'être : le repère
 * reste dans le message et « Renvoyer » refuse de partir).
 */
export function reservationDeLaLigne(data: Ligne, lien: string | null): Reservation {
  const canal = canalDe(data.channel);
  if (canal !== "email") return verrou(data, canal, false);
  const { recipient, subject, text_body, html_body, accept_token_hash, token_encrypted, accept_until, pdf, file_name } = data;
  if (!recipient || !subject || text_body === null || html_body === null || !accept_token_hash || !token_encrypted || !accept_until || !pdf || !file_name) {
    return verrou(data, "email", true);
  }
  return {
    canal,
    reservedAt: data.reserved_at,
    datedAt: data.dated_at ?? data.reserved_at,
    version: data.version,
    recipient,
    subject,
    text: lien ? avecLeLien(text_body, lien) : text_body,
    html: lien ? avecLeLien(html_body, lien) : html_body,
    acceptTokenHash: accept_token_hash,
    tokenEncrypted: token_encrypted,
    acceptUntil: accept_until,
    pdf: octets(pdf),
    fileName: file_name,
    presign:
      data.presign_png && data.presign_name && data.presign_at
        ? { png: octets(data.presign_png), name: data.presign_name, role: data.presign_role, at: data.presign_at }
        : null,
  };
}
