import assert from "node:assert/strict";
import { test } from "node:test";
import { digestSubject, sectionFinProche, sectionNouveauxAvis } from "./build";

// Le récapitulatif du matin (lot 13) : les nouveaux avis par entreprise, notés 4 ou 5 d'abord, les autres comptés, jamais écartés.

const link = (path: string) => `https://exemple.invalid${path}`;
const C = { id: "c1", name: "FS Sanitaire et Chauffage" };
const avis = (i: number, note: number | null) => ({
  project_id: `p${i}`,
  sorte: i % 2 ? "appel_offres" : "enquete",
  titre: `[Essai] Chantier ${i}`,
  titre_court: null,
  commune: "Vevey",
  canton: "VD",
  note_tri: note,
  notes: [{ entreprise: "c1", note, raison: note === null ? null : `Raison ${i}.` }],
});

test("par entreprise : les dix premiers notés 4 ou 5, avec note et raison, puis « et N autres » vers Nouveau", () => {
  const lignes = [...Array.from({ length: 12 }, (_, i) => avis(i, i < 6 ? 5 : 4)), ...Array.from({ length: 8 }, (_, i) => avis(20 + i, i % 4))];
  const s = sectionNouveauxAvis([{ company: C, total: 20, lignes }], { nouveaux: 37, forts: 12 }, link);
  assert.equal(s.groups[0].lines[0].text, "37 nouveaux avis ce matin, dont 12 notés 4 ou 5.");
  const g = s.groups[1];
  assert.equal(g.title, "FS Sanitaire et Chauffage : 20 nouveaux avis, dont 12 notés 4 ou 5");
  assert.equal(g.lines.length, 10);
  assert.equal(g.lines[0].text, "5/5 · [Essai] Chantier 0");
  assert.equal(g.lines[0].detail, "Raison 0. · Mise à l'enquête · Vevey, VD");
  assert.equal(g.lines[0].href, "https://exemple.invalid/chantiers/p0");
  assert.deepEqual(g.more, { text: "et 2 autres notés 4 ou 5 et 8 autres notés 3 ou moins, dans Nouveau", href: "https://exemple.invalid/chantiers?etape=nouveau&entreprise=c1" });
});

test("aucun avis fort : rien n'est écarté, tous sont comptés et joignables ; aucun avis : la rubrique le dit", () => {
  const s = sectionNouveauxAvis([{ company: C, total: 3, lignes: [avis(1, 2), avis(2, 0), avis(3, null)] }], { nouveaux: 3, forts: 0 }, link);
  assert.equal(s.groups[1].lines.length, 0);
  assert.equal(s.groups[1].more?.text, "3 avis notés 3 ou moins, dans Nouveau");
  assert.equal(sectionNouveauxAvis([], { nouveaux: 0, forts: 0 }, link).groups[0].lines[0].text, "Aucun nouvel avis depuis la collecte du matin.");
});

test("appels d'offres qui finissent dans 7 jours : note, délai, à décider ou gardé ; l'objet dit les nouveaux avis", () => {
  const s = sectionFinProche([{ ...avis(1, 5), etape: "nouveau", delai_offre_jour: "2026-11-18", delai_offre_heure: "12:00" }, { ...avis(3, 3), etape: "garde" }], link)!;
  assert.equal(s.title, "Appels d'offres : fin dans 7 jours");
  assert.equal(s.groups[0].lines[0].text, "5/5 · [Essai] Chantier 1");
  assert.match(s.groups[0].lines[0].detail ?? "", /^Délai d'offre mercredi 18\.11 12:00 · Pas encore décidé · Vevey, VD$/);
  assert.equal(s.groups[0].lines[0].urgent, true);
  assert.match(s.groups[0].lines[1].detail ?? "", /Gardé/);
  assert.equal(sectionFinProche([], link), null);
  assert.match(digestSubject({ date: "16.11.2026", projects: 37, forts: 12 }), /: 37 nouveaux avis, dont 12 notés 4 ou 5$/);
});
