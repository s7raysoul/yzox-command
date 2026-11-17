import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ACCEPT_LINK_MARKER } from "./email";
import { avecLeLien, lienManquant, sansLeLien } from "./lien-reserve";

// Le lien du client n'est pas gardé en clair dans la réservation d'un e-mail : le message y est gardé avec le repère, et le
// lien est remis au renvoi. Aucune donnée réelle, aucun envoi.

const LIEN = "https://app.exemple.ch/devis/accepter/" + "A".repeat(43);

test("réservation : le message est gardé sans le lien du client, et le renvoi le remet à l'identique", () => {
  const texte = `Bonjour,\n\nVoici le devis : ${LIEN}\n\nÀ signer en ligne : ${LIEN}`;
  const html = `<p>Voici le devis</p><a href="${LIEN}">Ouvrir le devis</a><p>${LIEN}</p>`;
  const garde = sansLeLien(texte, LIEN);
  const gardeHtml = sansLeLien(html, LIEN);
  assert.ok(!garde.includes(LIEN) && !gardeHtml.includes(LIEN));
  assert.ok(garde.includes(ACCEPT_LINK_MARKER) && gardeHtml.includes(ACCEPT_LINK_MARKER));
  assert.equal(avecLeLien(garde, LIEN), texte);
  assert.equal(avecLeLien(gardeHtml, LIEN), html);
  assert.equal(lienManquant(avecLeLien(garde, LIEN), avecLeLien(gardeHtml, LIEN)), false);
  // Lien impossible à refaire : le repère reste, le message ne part pas.
  assert.equal(lienManquant(garde, html), true);
  // Sans lien connu (ancienne réservation), le message reste tel quel.
  assert.equal(sansLeLien(texte, undefined), texte);
});

test("l'envoi garde le message sans le lien, la lecture le remet ; le renvoi refuse un message où il manque", () => {
  const send = readFileSync(join(process.cwd(), "src/quotes/send.ts"), "utf8");
  assert.match(send, /p_text_body: sansLeLien\(p\.text, p\.lien\)/);
  assert.match(send, /p_html_body: sansLeLien\(p\.html, p\.lien\)/);
  assert.match(send, /return reservationDeLaLigne\(data, lien\);/);
  const lue = readFileSync(join(process.cwd(), "src/quotes/reservation-lue.ts"), "utf8");
  assert.match(lue, /text: lien \? avecLeLien\(text_body, lien\) : text_body/);
  assert.match(send, /lien: url,/);
  const reserve = readFileSync(join(process.cwd(), "src/quotes/envoi-reserve.ts"), "utf8");
  const renvoi = reserve.slice(reserve.indexOf("export async function renvoyerEnvoi("));
  assert.ok(renvoi.indexOf("lienManquant(r.text, r.html)") < renvoi.indexOf("depot.renouveler("));
});
