import assert from "node:assert/strict";
import { test } from "node:test";
import { digestSubject, sectionFinProche, sectionNouveauxAvis } from "./build";

// Le récapitulatif du matin (lot 13) : les nouveaux avis pour le groupe puis par entreprise, notés 4 ou 5 d'abord, les autres
// comptés (jamais écartés), chaque nombre pris dans les comptes de la base.

const link = (path: string) => `https://exemple.invalid${path}`;
const C = { id: "c1", name: "FS Carrelage" };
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
const dixForts = Array.from({ length: 10 }, (_, i) => avis(i, i < 6 ? 5 : 4));

test("par entreprise : les dix premiers notés 4 ou 5 (dix lignes lues), les nombres de la base au-delà de ce qui est lu", () => {
  // 545 avis pour elle, dont 420 forts (plus que les 300 lignes qu'on lisait avant) et 25 pas encore notés.
  const s = sectionNouveauxAvis([{ company: C, compte: { total: 545, forts: 420, sansNote: 25 }, lignes: dixForts }], { total: 545, forts: 460, sansNote: 25 }, link);
  assert.equal(s.groups[0].lines[0].text, "Pour le groupe : 545 nouveaux avis ce matin, dont 460 notés 4 ou 5 et 25 pas encore notés pour au moins une entreprise.");
  assert.match(s.groups[0].lines[0].detail ?? "", /ne s'additionnent pas/);
  const g = s.groups[1];
  assert.equal(g.title, "Pour FS Carrelage : 545 nouveaux avis, dont 420 notés 4 ou 5 et 25 pas encore notés");
  assert.equal(g.lines.length, 10);
  assert.equal(g.lines[0].text, "5/5 · [Essai] Chantier 0");
  assert.equal(g.lines[0].detail, "Raison 0. · Mise à l'enquête · Vevey, VD");
  assert.deepEqual(g.more, {
    text: "et 410 autres notés 4 ou 5, 100 autres notés 3 ou moins, 25 avis pas encore notés, dans Nouveau",
    href: "https://exemple.invalid/chantiers?etape=nouveau&entreprise=c1",
  });
});

test("l'IA n'a pas encore lu les avis : « pas encore notés », jamais « notés 3 ou moins »", () => {
  const s = sectionNouveauxAvis([{ company: C, compte: { total: 45, forts: 0, sansNote: 45 }, lignes: [avis(1, null)] }], { total: 45, forts: 0, sansNote: 45 }, link);
  assert.equal(s.groups[0].lines[0].text, "Pour le groupe : 45 nouveaux avis ce matin, pas encore notés.");
  assert.equal(s.groups[1].title, "Pour FS Carrelage : 45 nouveaux avis, pas encore notés");
  assert.equal(s.groups[1].more?.text, "45 avis pas encore notés, dans Nouveau");
  assert.equal(sectionNouveauxAvis([], { total: 0, forts: 0, sansNote: 0 }, link).groups[0].lines[0].text, "Aucun nouvel avis ce matin.");
});

test("appels d'offres qui finissent dans 7 jours : le nombre de la base, le lien vers la liste « fin_proche »", () => {
  const lignes = [{ ...avis(1, 5), etape: "nouveau", delai_offre_jour: "2026-11-18", delai_offre_heure: "12:00" }, { ...avis(3, 3), etape: "garde" }];
  const s = sectionFinProche(lignes, 140, link)!;
  assert.equal(s.title, "Appels d'offres : fin dans 7 jours (140)");
  assert.equal(s.groups[0].lines[0].text, "5/5 · [Essai] Chantier 1");
  assert.match(s.groups[0].lines[0].detail ?? "", /^Délai d'offre mercredi 18\.11 12:00 · Pas encore décidé · Vevey, VD$/);
  assert.equal(s.groups[0].lines[0].urgent, true);
  assert.match(s.groups[0].lines[1].detail ?? "", /Gardé/);
  assert.deepEqual(s.groups[0].more, { text: "et 138 autres", href: "https://exemple.invalid/chantiers?liste=fin_proche" });
  assert.equal(sectionFinProche([], 0, link), null);
});

test("l'objet compte les chantiers du groupe, et le dit", () => {
  assert.match(digestSubject({ date: "16.11.2026", projects: 545, forts: 356 }), /: 545 nouveaux avis pour le groupe, dont 356 notés 4 ou 5$/);
  assert.match(digestSubject({ date: "16.11.2026", projects: 45, forts: 0, sansNote: 45 }), /: 45 nouveaux avis pour le groupe, pas encore notés$/);
});
