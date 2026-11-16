import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NoteChiffre, ResumeNotes, notesTriees, resumeNotes, tonNote, type NoteVue } from "./notes";

// Lot 13 : la note de chaque entreprise, en chiffres (jamais par la seule couleur), les mieux notées d'abord.

const n = (nomCourt: string, note: number | null): NoteVue => ({ entreprise: nomCourt.toLowerCase(), nomCourt, note, raison: null });
const cinq = [n("Carrelage", 1), n("Charpente", 3), n("Chauffage", 5), n("Menuiserie", 3), n("Plâtrerie", 4)];

test("notes : les mieux notées d'abord, puis l'ordre des noms ; une note absente en dernier", () => {
  assert.deepEqual(notesTriees([...cinq, n("Aucune", null)]).map((x) => x.nomCourt), ["Chauffage", "Plâtrerie", "Charpente", "Menuiserie", "Carrelage", "Aucune"]);
  assert.equal(tonNote(5), "forte");
  assert.equal(tonNote(3), "possible");
  assert.equal(tonNote(0), "faible");
  assert.equal(tonNote(null), "absente");
});

test("« Toutes » : trois entreprises notées 3 ou plus au plus, puis « +N » ; aucune : on le dit", () => {
  const r = resumeNotes(cinq);
  assert.deepEqual(r.montrees.map((x) => x.nomCourt), ["Chauffage", "Plâtrerie", "Charpente"]);
  assert.equal(r.autres, 1);
  assert.equal(r.aucune, false);
  assert.equal(resumeNotes([n("Carrelage", 2), n("Chauffage", 0)]).aucune, true);
  const html = renderToStaticMarkup(createElement(ResumeNotes, { notes: cinq }));
  assert.match(html, /Chauffage <b[^>]*>5<\/b>/);
  assert.match(html, /· \+1/);
  assert.match(renderToStaticMarkup(createElement(ResumeNotes, { notes: [n("Carrelage", 1)] })), /Aucune entreprise notée 3 ou plus/);
  assert.equal(renderToStaticMarkup(createElement(ResumeNotes, { notes: [] })), "");
});

test("la note se lit « 4/5 », et « pas notée » sans note", () => {
  assert.match(renderToStaticMarkup(createElement(NoteChiffre, { note: 4 })), /4\/5<span class="sr-only"> \(note sur 5\)<\/span>/);
  assert.match(renderToStaticMarkup(createElement(NoteChiffre, { note: null })), /pas notée/);
});

test("une raison se coupe entre deux mots, jamais au milieu d'un mot", async () => {
  const { couperAuMot } = await import("./notes");
  const longue = "Lot 281.4 Revêtements de sol en pierre naturelle et artificielle, chapes et isolations phoniques pour tout le bâtiment.";
  const c = couperAuMot(longue);
  assert.ok(c.length <= 91, c);
  assert.match(c, /…$/);
  assert.ok(longue.startsWith(c.slice(0, -1)), "le début du texte, tel quel");
  assert.ok(/\s/.test(longue.charAt(c.length - 1)) || /[,;:.]/.test(longue.charAt(c.length - 1)), `coupé à la fin d'un mot : « ${c} »`);
  assert.equal(couperAuMot("Lot 281.6 Carrelages : c'est votre métier."), "Lot 281.6 Carrelages : c'est votre métier.");
  assert.equal(couperAuMot("Un deux, trois quatre", 10), "Un deux…");
});
