import assert from "node:assert/strict";
import { test } from "node:test";
import type { Tables } from "@/lib/database.types";
import { ACCEPT_LINK_MARKER } from "./email";
import { confirmerEnvoi, ENVOI_INCOMPLET, renvoyerEnvoi, type Depot, type Reservation } from "./envoi-reserve";
import { reservationDeLaLigne } from "./reservation-lue";

// La ligne de réservation lue depuis la base, colonnes facultatives hors e-mail (20261117230000) : aucune valeur inventée.

const LIEN = "https://app.exemple.ch/devis/accepter/" + "A".repeat(43);
const AVANT = new Date(Date.now() - 10 * 60_000).toISOString();
const email = (plus: Partial<Tables<"quote_send_reservations">> = {}): Tables<"quote_send_reservations"> => ({
  quote_id: "q1", reserved_at: AVANT, dated_at: "2026-11-15T09:00:00Z", version: 3, channel: "email", recipient: "client@example.invalid",
  subject: "Devis n° 2026-001", text_body: `Voici le devis : ${ACCEPT_LINK_MARKER}`, html_body: `<a href="${ACCEPT_LINK_MARKER}">Ouvrir</a>`,
  accept_token_hash: "empreinte", token_encrypted: "chiffre", accept_until: "2026-12-15", pdf: "\\x255044", file_name: "devis.pdf",
  presign_png: null, presign_name: null, presign_role: null, presign_at: null, ...plus,
});

test("réservation d'un e-mail complet : tout est lu, le lien du client remis dans le message, la date de l'envoi gardée", () => {
  const r = reservationDeLaLigne(email(), LIEN);
  assert.equal(r.canal, "email");
  assert.equal(r.incomplet, undefined);
  assert.equal(r.recipient, "client@example.invalid");
  assert.equal(r.text, `Voici le devis : ${LIEN}`);
  assert.equal(r.html, `<a href="${LIEN}">Ouvrir</a>`);
  assert.equal(r.datedAt, "2026-11-15T09:00:00Z");
  assert.deepEqual([...r.pdf], [0x25, 0x50, 0x44]);
});

test("verrou d'un lien à partager ou d'une remise en main propre : lu comme un verrou, sans adresse ni message", () => {
  for (const canal of ["lien", "main_propre"] as const) {
    const verrou: Tables<"quote_send_reservations"> = {
      ...email(), channel: canal, recipient: null, subject: null, text_body: null, html_body: null, accept_token_hash: null,
      token_encrypted: null, accept_until: null, pdf: null, file_name: null,
    };
    const r = reservationDeLaLigne(verrou, null);
    assert.deepEqual([r.canal, r.incomplet, r.recipient, r.text, r.pdf.length, r.version], [canal, undefined, "", "", 0, 3]);
  }
});

test("e-mail réservé lu sans ce qui devait partir : un verrou « incomplet », qui ne se confirme ni ne se renvoie", async () => {
  for (const manque of ["recipient", "subject", "text_body", "html_body", "accept_token_hash", "token_encrypted", "accept_until", "pdf", "file_name"] as const) {
    const r = reservationDeLaLigne(email({ [manque]: null }), LIEN);
    assert.deepEqual([r.canal, r.incomplet, r.recipient, r.text], ["email", true, "", ""], manque);
  }
  const lue: Reservation = reservationDeLaLigne(email({ pdf: null }), LIEN);
  let ecrit = 0;
  let envois = 0;
  const depot: Depot = {
    lire: async () => lue,
    reserver: async () => ({ error: { message: "inutile" } }),
    liberer: async () => true,
    renouveler: async () => (ecrit++, true),
    noterEchec: async () => void ecrit++,
    enregistrer: async () => (ecrit++, null),
  };
  assert.deepEqual(await confirmerEnvoi(depot, "q1"), { error: ENVOI_INCOMPLET });
  assert.deepEqual(await renvoyerEnvoi(depot, async () => (envois++, "id"), "q1", "c1"), { error: ENVOI_INCOMPLET });
  assert.deepEqual([ecrit, envois], [0, 0]);
});

test("« Envoi à confirmer » dit par quelle voie l'envoi est en suspens, sans jamais une adresse vide", async () => {
  const { texteEnvoiEnSuspens } = await import("./envoi-reserve");
  const mail = texteEnvoiEnSuspens({ etat: "non_confirme", canal: "email", recipient: "client@example.invalid" });
  assert.equal(mail.phrase, "Envoi par e-mail non confirmé à client@example.invalid : vérifiez la copie dans votre boîte d'envoi.");
  assert.deepEqual(mail.gestes, ["confirmer", "renvoyer", "abandonner"]);
  const lien = texteEnvoiEnSuspens({ etat: "non_confirme", canal: "lien", recipient: null });
  assert.match(lien.phrase, /^La préparation du lien à partager a été interrompue/);
  assert.deepEqual(lien.gestes, ["abandonner"]);
  const main = texteEnvoiEnSuspens({ etat: "non_confirme", canal: "main_propre", recipient: null });
  assert.match(main.phrase, /^« Remis en main propre » a été interrompu/);
  assert.deepEqual(main.gestes, ["abandonner"]);
  assert.deepEqual(texteEnvoiEnSuspens({ etat: "non_confirme", canal: "email", recipient: null, incomplet: true }), { phrase: ENVOI_INCOMPLET, gestes: ["abandonner"] });
  for (const canal of ["email", "lien", "main_propre"] as const) {
    const enCours = texteEnvoiEnSuspens({ etat: "en_cours", canal, recipient: null });
    assert.deepEqual(enCours.gestes, [], canal);
    assert.doesNotMatch(enCours.phrase, / à \s*…| à …|à $/, canal);
  }
  assert.equal(texteEnvoiEnSuspens({ etat: "en_cours", canal: "email", recipient: null }).phrase, "Envoi par e-mail en cours… Rechargez la page dans quelques minutes.");
  // quoteSendPending ne rend l'adresse que pour un e-mail complet.
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const send = readFileSync(join(process.cwd(), "src/quotes/send.ts"), "utf8");
  assert.match(send, /const recipient = canal === "email" && !r\.incomplet && r\.recipient \? r\.recipient : null;/);
});
