import assert from "node:assert/strict";
import { test } from "node:test";
import type { AgendaEvent } from "@/agenda/events";
import { ailleursAVenir, lieuDuDetail, lotEnClair, semblables, periodeDe, phraseAilleurs, phraseDelais, ranger, texteAutres, titreJour, vueLigne } from "./delais";

// Délais (lot 7a) : les jours rangés par semaine, les titres, ce que dit chaque ligne. Chaque nombre est la longueur d'une
// liste montrée (jamais une autre lecture).

const e = (plus: Partial<AgendaEvent>): AgendaEvent => ({
  uid: plus.uid ?? `u-${Math.random()}`,
  type: "delai_offre",
  date: "2026-11-16",
  title: "Délai d'offre — Deux villas mitoyennes",
  mandatory: false,
  href: "/chantiers/p1",
  ...plus,
});

// Lundi 16 novembre 2026, 8 h à Zurich.
const LUNDI = "2026-11-16";
const MAINTENANT = "2026-11-16T07:00:00.000Z";

test("titre d'un jour : Aujourd'hui, Demain avec la date, puis la date seule ; « 1er » ; l'année si elle change", () => {
  assert.equal(titreJour(LUNDI, LUNDI), "Aujourd'hui");
  assert.equal(titreJour("2026-11-17", LUNDI), "Demain, mardi 17 novembre");
  assert.equal(titreJour("2026-11-20", LUNDI), "Vendredi 20 novembre");
  assert.equal(titreJour("2026-12-01", LUNDI), "Mardi 1er décembre");
  assert.equal(titreJour("2027-01-04", LUNDI), "Lundi 4 janvier 2027");
});

test("cette semaine va jusqu'au dimanche ; la semaine prochaine, du lundi au dimanche suivants", () => {
  assert.equal(periodeDe("2026-11-22", LUNDI), "semaine");
  assert.equal(periodeDe("2026-11-23", LUNDI), "suivante");
  assert.equal(periodeDe("2026-11-29", LUNDI), "suivante");
  assert.equal(periodeDe("2026-11-30", LUNDI), "plus_tard");
  // Un dimanche, la semaine qui commence le lendemain est « la semaine prochaine ».
  assert.equal(periodeDe("2026-11-23", "2026-11-22"), "suivante");
});

test("ranger : aujourd'hui toujours en tête ; aujourd'hui et demain sur l'orangé ; les lots d'un autre métier à part", () => {
  const autre = e({ uid: "autre", date: "2026-11-17", lot: { codes: [{ code: "23", label: "Électricité" }], own: false, ownCode: null, ownCompanyId: null } });
  const sections = ranger([e({ uid: "a", date: "2026-11-17" }), autre, e({ uid: "b", date: "2026-11-25" }), e({ uid: "vieux", date: "2026-11-10" })], LUNDI);
  assert.deepEqual(
    sections.map((s) => [s.periode, s.jours.map((j) => j.jour)]),
    [
      ["semaine", ["2026-11-16", "2026-11-17"]],
      ["suivante", ["2026-11-25"]],
    ],
  );
  const [aujourdhui, demain] = sections[0].jours;
  assert.equal(aujourdhui.lignes.length, 0);
  assert.equal(aujourdhui.presse, false);
  assert.equal(demain.presse, true);
  assert.deepEqual(demain.lignes.map((l) => l.uid), ["a"]);
  assert.deepEqual(demain.autres.map((l) => l.uid), ["autre"]);
  assert.equal(sections[1].jours[0].presse, false);
});

test("la phrase du haut compte ce qui reste à venir en ligne ; les lots d'autres métiers à part ; les heures passées jamais", () => {
  assert.equal(phraseDelais([], MAINTENANT), null);
  assert.equal(phraseDelais([e({}), e({}), e({ type: "fin_enquete" })], MAINTENANT), "2 offres à rendre et 1 fin d'enquête.");
  assert.equal(phraseDelais([e({ type: "action" }), e({ type: "document" }), e({})], MAINTENANT), "1 offre à rendre, 1 chose à faire et 1 attestation à renouveler.");
  const autre = { codes: [{ code: "23", label: "Électricité" }], own: false, ownCode: null, ownCompanyId: null };
  // Deux lots d'un autre métier (dont un passé) et une offre passée : seuls ce qui reste se compte, et les repliés à part.
  assert.equal(
    phraseDelais([e({}), e({ lot: autre }), e({ lot: autre, start: "2026-11-16T06:00:00.000Z" }), e({ start: "2026-11-16T06:00:00.000Z" })], MAINTENANT),
    "1 offre à rendre. Et 1 appel d'offres pour un autre métier, replié.",
  );
  assert.equal(phraseDelais([e({ lot: autre }), e({ lot: autre })], MAINTENANT), "2 appels d'offres pour d'autres métiers, repliés.");
});

test("« Pour d'autres entreprises » ne compte plus les heures passées", () => {
  const r = ailleursAVenir([e({ start: "2026-11-16T06:00:00.000Z" }), e({ start: "2026-11-16T16:00:00.000Z" }), e({ date: "2026-11-18" })], MAINTENANT, LUNDI);
  assert.deepEqual(r, { n: 2, aujourdhui: 1 });
});

test("le lieu se lit dans le détail ; sans canton, rien n'est deviné", () => {
  assert.deepEqual(lieuDuDetail("FS Chauffage, MS Charpente · Bex, VD"), { lieu: "Bex", canton: "VD" });
  assert.deepEqual(lieuDuDetail("La Chaux-de-Fonds, NE"), { lieu: "La Chaux-de-Fonds", canton: "NE" });
  assert.deepEqual(lieuDuDetail("FR"), { lieu: "FR", canton: null });
  assert.equal(lieuDuDetail("FS Chauffage"), null);
  assert.equal(lieuDuDetail(undefined), null);
});

test("une offre à rendre : le lieu en titre, la sorte et l'objet dessous, l'heure à droite, retour vers Délais", () => {
  const v = vueLigne(e({ detail: "FS Chauffage · Bex, VD", start: "2026-11-16T16:00:00.000Z" }), MAINTENANT);
  assert.equal(v.titre, "Bex");
  assert.equal(v.canton, "VD");
  assert.equal(v.sousTitre, "Offre à rendre, deux villas mitoyennes");
  assert.equal(v.heure, "17 h");
  assert.equal(v.href, "/chantiers/p1?depuis=agenda");
});

test("une date de dossier dit son nom et sa note en entier ; une attestation dit l'entreprise et mène à sa fiche sans retour", () => {
  const visite = vueLigne(
    e({ type: "date_cle", title: "Visite obligatoire — Collège de Bex", detail: "Rendez-vous devant l'entrée principale, inscription par e-mail", mandatory: true, href: "/projets/p1?fiche=complete#dossier" }),
    MAINTENANT,
  );
  assert.equal(visite.titre, "Collège de Bex");
  assert.equal(visite.sousTitre, "Visite obligatoire. Rendez-vous devant l'entrée principale, inscription par e-mail");
  assert.equal(visite.sousTitreEntier, true);
  assert.equal(visite.obligatoire, true);
  assert.equal(visite.href, "/projets/p1?fiche=complete&depuis=agenda#dossier");
  // Sans note : le nom de la date seul.
  assert.equal(vueLigne(e({ type: "date_cle", title: "Questions — Collège de Bex" }), MAINTENANT).sousTitre, "Questions");
  const doc = vueLigne(e({ type: "document", title: "Échéance : Attestation AVS — FS Chauffage", detail: "Attestation à renouveler", href: "/entreprises/e1#documents" }), MAINTENANT);
  assert.equal(doc.titre, "Attestation AVS");
  assert.equal(doc.sousTitre, "À renouveler, FS Chauffage");
  assert.equal(doc.sousTitreEntier, false);
  assert.equal(doc.href, "/entreprises/e1#documents");
});

test("le lot d'un appel d'offres en mots : numéro, intitulé, « votre métier » ; il distingue deux offres du même chantier", () => {
  const chauffage = vueLigne(
    e({ lot: { codes: [{ code: "23", label: "Installations électriques" }, { code: "242", label: "Installations de chauffage" }], own: true, ownCode: "242", ownCompanyId: "e1" } }),
    MAINTENANT,
  );
  assert.equal(chauffage.lot, "Lot 242, installations de chauffage (et 1 autre lot)\u00a0: votre métier");
  const charpente = vueLigne(e({ lot: { codes: [{ code: "214", label: "Charpente" }], own: true, ownCode: "214", ownCompanyId: "e2" } }), MAINTENANT);
  assert.notEqual(chauffage.lot, charpente.lot);
  assert.equal(lotEnClair({ codes: [{ code: "23", label: "" }], own: false, ownCode: null, ownCompanyId: null }), "Lot 23\u00a0: autre métier");
  assert.equal(lotEnClair({ codes: [], own: false, ownCode: null, ownCompanyId: null }), null);
  assert.equal(vueLigne(e({ type: "fin_enquete" }), MAINTENANT).lot, null);
});

test("une chose à faire du suivi : l'objet en titre, la note dessous", () => {
  const v = vueLigne(e({ type: "action", title: "Action : MS Charpente — Villa à Bex", detail: "Rappeler l'architecte", href: "/projets/p1/offre/e1" }), MAINTENANT);
  assert.equal(v.titre, "Villa à Bex");
  assert.equal(v.sousTitre, "À faire, rappeler l'architecte");
});

test("textes des replis et d'ailleurs", () => {
  assert.equal(texteAutres(1), "1 appel d'offres pour un autre métier");
  assert.equal(texteAutres(3), "3 appels d'offres pour d'autres métiers");
  assert.equal(phraseAilleurs(0, 0), null);
  assert.equal(phraseAilleurs(12, 2), "Pour d'autres entreprises : 12 délais dans ces 60 jours, dont 2 aujourd'hui.");
  assert.equal(phraseAilleurs(1, 0), "Pour d'autres entreprises : 1 délai dans ces 60 jours.");
});

test("une heure passée aujourd'hui se dit « passé »", () => {
  assert.equal(vueLigne(e({ start: "2026-11-16T06:00:00.000Z" }), MAINTENANT).passe, true);
  assert.equal(vueLigne(e({ start: "2026-11-16T16:00:00.000Z" }), MAINTENANT).passe, false);
  assert.equal(vueLigne(e({}), MAINTENANT).passe, false);
});

test("deux lignes du même jour qui se liraient pareil sont repérées (leur ligne grise se lira en entier)", () => {
  const a = e({ uid: "a", detail: "FS Chauffage · Rossinière, VD", title: "Délai d'offre — Construction de l'EPSM Chanella à Rossinière - Lot 31 Façades" });
  const b = e({ uid: "b", detail: "FS Chauffage · Rossinière, VD", title: "Délai d'offre — Construction de l'EPSM Chanella à Rossinière - Lot 32 Toiture" });
  const c = e({ uid: "c", detail: "FS Chauffage · Rossinière, VD", title: "Délai d'offre — Construction de l'EPSM Chanella à Rossinière - Lot 31 Façades" });
  // Même lieu, même lot (aucun) : coupés à deux lignes, les trois titres se liraient pareil.
  assert.deepEqual([...semblables([a, b, c], MAINTENANT)].sort(), ["a", "b", "c"]);
  // Un lot qui diffère suffit à les distinguer.
  const d = e({ uid: "d", detail: "FS Chauffage · Rossinière, VD", title: a.title, lot: { codes: [{ code: "242", label: "Chauffage" }], own: true, ownCode: "242", ownCompanyId: "e1" } });
  assert.deepEqual([...semblables([a, d], MAINTENANT)], []);
});
