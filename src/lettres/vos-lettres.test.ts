import assert from "node:assert/strict";
import { test } from "node:test";
import { detailFamille, lienFamille, lienLigne, nombresParFamille, parFamille, phraseLettres, texteAttestation, titreFamille, type LigneLettres } from "./vos-lettres";

const ligne = (famille: string, rang: number, extra: Partial<LigneLettres> = {}): LigneLettres => ({
  famille,
  famille_ordre: 0,
  rang,
  draft_id: `d${rang}`,
  project_id: `p${rang}`,
  company_id: "c1",
  nom_court: "Carrelage",
  commune: `Commune ${rang}`,
  titre_court: null,
  kind: famille === "offres_a_preparer" ? "offre" : "prise_de_contact",
  canal: "email",
  manque: [],
  ouverte_le: null,
  envoi_non_confirme: false,
  remise: null,
  prix_sans_valeur: 0,
  pieces_manquantes: 0,
  envoye_le: null,
  depose_le: null,
  relance_le: null,
  relance_proposee: false,
  pieces: null,
  passages_lettre: null,
  bordereau: null,
  bordereau_raison: null,
  relire_sorte: famille === "lettres_a_relire" ? "lettre" : null,
  partie_sorte: null,
  ...extra,
});

test("le nombre d'une famille est le nombre de ses lignes ; une famille vide ne s'affiche pas", () => {
  const lignes = [ligne("lettres_a_relire", 2), ligne("lettres_a_relire", 1), ligne("lettres_a_imprimer", 1)];
  const n = nombresParFamille(lignes);
  assert.equal(n.lettres_a_relire, 2);
  assert.equal(n.offres_a_preparer, 0);
  const g = parFamille(lignes);
  assert.deepEqual(g.map((x) => x.famille), ["lettres_a_relire", "lettres_a_imprimer"]);
  assert.deepEqual(g[0].lignes.map((l) => l.rang), [1, 2]);
});

test("la phrase du haut compte avec les mêmes nombres", () => {
  const n = nombresParFamille([ligne("lettres_a_relire", 1), ligne("lettres_a_relire", 2), ligne("offres_a_preparer", 1), ligne("a_relancer", 1)]);
  assert.deepEqual(phraseLettres(n), { fort: "2 lettres à relire", suite: ", 1 offre à préparer et 1 relance." });
  assert.equal(phraseLettres(nombresParFamille([])), null);
});

test("une seule ligne : droit sur elle ; plusieurs : la liste courte", () => {
  assert.equal(lienFamille("lettres_a_relire", [ligne("lettres_a_relire", 1)]), "/chantiers/p1/lettre/c1?depuis=accueil");
  assert.equal(lienFamille("lettres_a_relire", [ligne("lettres_a_relire", 1), ligne("lettres_a_relire", 2)]), "/lettres-et-offres?famille=lettres_a_relire");
  assert.equal(lienLigne(ligne("est_elle_partie", 1)), "/chantiers/p1/lettre/c1?depuis=accueil&partie=1");
  assert.equal(lienLigne(ligne("offres_a_preparer", 1)), "/chantiers/p1/offre/c1?depuis=accueil");
  assert.equal(lienFamille("lettres_a_imprimer", [ligne("lettres_a_imprimer", 1), ligne("lettres_a_imprimer", 2)]), "/lettres-a-imprimer");
});

test("ce que dit chaque famille, avec les colonnes de la lecture", () => {
  const relire = [ligne("lettres_a_relire", 1, { manque: ["trous"] }), ligne("lettres_a_relire", 2)];
  assert.equal(detailFamille("lettres_a_relire", relire, "2026-11-16"), "Commune 1 · Commune 2 · 1 à compléter");
  const offre = [ligne("offres_a_preparer", 1, { remise: "2026-12-15T11:00:00Z", prix_sans_valeur: 5, pieces_manquantes: 2 })];
  assert.equal(titreFamille("offres_a_preparer", offre), "Offre à préparer : Commune 1");
  assert.match(detailFamille("offres_a_preparer", offre, "2026-11-16"), /^Carrelage · remise le 15 déc\.? · 5 prix à compléter · 2 pièces à fournir$/);
});

test("l'attestation qui expire, dite en une ligne", () => {
  assert.match(texteAttestation({ libelle: "Attestation des impôts", nom_court: "Carrelage", valable_jusquau: "2026-11-30", raison: "dans_30_jours" }, "2026-11-16"), /^Attestation des impôts de Carrelage expire le 30 nov/);
  assert.match(texteAttestation({ libelle: "Assurance RC", nom_court: "Uniform", valable_jusquau: "2026-11-01", raison: "expiree" }, "2026-11-16"), /^Assurance RC d'Uniform : expirée depuis le 1/);
});

test("comment part une lettre à relire (G15), et un appel ne s'appelle pas « Lettre à relire »", async () => {
  const { commentPart, titreFamille, detailFamille } = await import("./vos-lettres");
  assert.deepEqual(commentPart("telephone"), { mot: "À appeler", sorte: "telephone" });
  assert.deepEqual(commentPart("courrier"), { mot: "À poster", sorte: "courrier" });
  assert.deepEqual(commentPart(null), { mot: "À envoyer", sorte: "email" });
  const appel = { famille: "lettres_a_relire", canal: "telephone", relire_sorte: "appel", commune: "Essai", manque: [] } as unknown as Parameters<typeof titreFamille>[1][number];
  assert.equal(titreFamille("lettres_a_relire", [appel]), "Appel à préparer");
  assert.equal(detailFamille("lettres_a_relire", [appel], "2026-11-16"), "Essai · appel à préparer");
});

test("étape 6 : « Appel à préparer » d'après la base, et les passages de la lettre d'une offre", async () => {
  const { titreFamille, detailFamille } = await import("./vos-lettres");
  const appel = { famille: "lettres_a_relire", canal: "email", relire_sorte: "appel", commune: "Essai", manque: [] } as unknown as Parameters<typeof titreFamille>[1][number];
  assert.equal(titreFamille("lettres_a_relire", [appel]), "Appel à préparer");
  const offre = { famille: "offres_a_preparer", commune: "Essai", nom_court: "Essai Offres", remise: null, prix_sans_valeur: 0, pieces_manquantes: 0, passages_lettre: 1 } as unknown as Parameters<typeof titreFamille>[1][number];
  assert.equal(detailFamille("offres_a_preparer", [offre], "2026-11-16"), "Essai Offres · 1 passage dans la lettre");
});

test("étape 7 : la phrase courte dit aussi l'offre à préparer", async () => {
  const { phraseLettresCourte } = await import("./vos-lettres");
  const n = { lettres_a_relire: 2, est_elle_partie: 0, offres_a_preparer: 1, lettres_a_imprimer: 0, a_relancer: 0 };
  assert.deepEqual(phraseLettresCourte(n), { fort: "2 lettres", suite: " et 1 offre à préparer." });
  assert.deepEqual(phraseLettresCourte({ ...n, lettres_a_relire: 0 }), { fort: "1 offre à préparer", suite: "." });
});

test("étape 8 : une relance dans « Est-elle partie ? »", async () => {
  const { titreFamille, detailFamille, lienLigne } = await import("./vos-lettres");
  const l = { famille: "est_elle_partie", partie_sorte: "relance", kind: "prise_de_contact", project_id: "p", company_id: "c", commune: "Essai" } as unknown as Parameters<typeof titreFamille>[1][number];
  assert.equal(titreFamille("est_elle_partie", [l]), "Relance : est-elle partie ?");
  assert.equal(detailFamille("est_elle_partie", [l], "2026-11-16"), "Essai · relance, envoi non confirmé");
  assert.equal(lienLigne(l), "/chantiers/p/lettre/c?depuis=accueil");
});

test("étape 10 : un seul appel et une offre se disent « 1 appel et 1 offre à préparer »", async () => {
  const { phraseLettresCourte, phraseLettres } = await import("./vos-lettres");
  const n = { lettres_a_relire: 1, est_elle_partie: 0, offres_a_preparer: 1, lettres_a_imprimer: 0, a_relancer: 0 };
  assert.deepEqual(phraseLettresCourte(n, 1), { fort: "1 appel", suite: " et 1 offre à préparer." });
  assert.deepEqual(phraseLettresCourte(n, 0), { fort: "1 lettre", suite: " et 1 offre à préparer." });
  assert.equal(phraseLettres({ ...n, offres_a_preparer: 0 }, 1)?.fort, "1 appel à préparer");
  assert.deepEqual(phraseLettresCourte({ ...n, lettres_a_relire: 2 }, 1), { fort: "2 lettres", suite: " et 1 offre à préparer." });
});

test("étape 10 : la relance d'un devis dans « Est-elle partie ? » n'est pas une lettre", async () => {
  const { titreFamille, detailFamille, lienLigne, lienFamille, phraseLettres, cleLigne } = await import("./vos-lettres");
  const l = ligne("est_elle_partie", 1, { partie_sorte: "relance_devis", draft_id: null, project_id: null, kind: "devis", quote_id: "q1", devis_numero: "2026-001", nom_court: "Essai", commune: null });
  assert.equal(titreFamille("est_elle_partie", [l]), "Relance du devis n° 2026-001 : est-elle partie ?");
  assert.equal(titreFamille("est_elle_partie", [{ ...l, devis_numero: null }]), "Relance du devis : est-elle partie ?");
  assert.equal(detailFamille("est_elle_partie", [l], "2026-11-16"), "Essai · relance du devis, envoi non confirmé");
  // Jamais vers une lettre qui n'existe pas : là où la relance se confirme.
  assert.equal(lienLigne(l), "/chantiers/devis/q1?relance=1&depuis=accueil");
  assert.equal(lienFamille("est_elle_partie", [l]), "/chantiers/devis/q1?relance=1&depuis=accueil");
  assert.equal(cleLigne(l), "est_elle_partie:devis-q1");
  // La phrase ne la compte pas comme une lettre.
  const n = { lettres_a_relire: 0, est_elle_partie: 2, offres_a_preparer: 0, lettres_a_imprimer: 0, a_relancer: 0 };
  assert.deepEqual(phraseLettres(n, 0, 1), { fort: "1 lettre peut-être partie", suite: " et 1 relance de devis peut-être partie." });
  assert.deepEqual(phraseLettres({ ...n, est_elle_partie: 1 }, 0, 1), { fort: "1 relance de devis peut-être partie", suite: "." });
});

test("étape 11 : une lettre retenue par la carte de l'entreprise le dit", async () => {
  const { detailFamille } = await import("./vos-lettres");
  const l = ligne("lettres_a_relire", 1, { manque: ["carte"], carte_manques: ["l'adresse"] });
  assert.equal(detailFamille("lettres_a_relire", [l], "2026-11-16"), "Commune 1 · carte de l'entreprise à compléter");
});

test("étape 11 : le dernier chiffrage a échoué, la raison de la base telle quelle", async () => {
  const { detailFamille, estDernierEchec } = await import("./vos-lettres");
  const raison = "Le dernier chiffrage a échoué : délai dépassé. Le chiffrage affiché est celui de « série.xlsx ».";
  const l = ligne("offres_a_preparer", 1, { bordereau: "dernier_echec", bordereau_raison: raison, nom_court: "Essai" });
  assert.ok(estDernierEchec(l));
  assert.equal(detailFamille("offres_a_preparer", [l], "2026-11-16"), `Essai · ${raison}`);
  assert.ok(!estDernierEchec(ligne("offres_a_preparer", 1, { bordereau: "chiffre" })));
});

// Dernier tour du lot 4 : la deuxième lettre par la poste dans « Vos lettres et offres » (lignes simulées, comme la base les
// rendra avec la migration 20261117330000 : relance_postale_id, relance_sorte et partie_sorte « relance_postale »).
test("lot 4 : une deuxième lettre mène à son écran ; à imprimer, avec les autres lettres", async () => {
  const { cleLigne } = await import("./vos-lettres");
  const rp = { relance_postale_id: "r1", canal: "courrier", envoye_le: "2026-11-05T09:00:00Z" };
  const aCompleter = ligne("a_relancer", 1, { ...rp, relance_sorte: "relance_postale" });
  const aImprimer = ligne("lettres_a_imprimer", 1, rp);
  const imprimee = ligne("est_elle_partie", 1, { ...rp, partie_sorte: "relance_postale", envoi_non_confirme: true });
  assert.equal(lienLigne(aCompleter), "/chantiers/p1/lettre/c1/relance/r1");
  assert.equal(lienLigne(imprimee), "/chantiers/p1/lettre/c1/relance/r1");
  assert.equal(lienLigne(aImprimer), "/lettres-a-imprimer");
  assert.equal(titreFamille("est_elle_partie", [imprimee]), "Deuxième lettre : est-elle postée ?");
  assert.equal(titreFamille("lettres_a_imprimer", [aImprimer]), "Deuxième lettre à imprimer");
  assert.equal(detailFamille("a_relancer", [aCompleter], "2026-11-17"), "Commune 1 · deuxième lettre à compléter");
  assert.equal(detailFamille("est_elle_partie", [imprimee], "2026-11-17"), "Commune 1 · deuxième lettre imprimée, pas encore dite postée");
  // La lettre et sa deuxième lettre ne se confondent jamais dans une liste.
  assert.notEqual(cleLigne(aCompleter), cleLigne(ligne("a_relancer", 1)));
  // Sans la colonne (la base d'avant) : la ligne reste celle de la lettre.
  assert.equal(lienLigne(ligne("a_relancer", 1)), "/chantiers/p1/lettre/c1?depuis=accueil");
});

// Relecture finale du lot 4 (point 7) : une troisième lettre ne s'appelle pas « Deuxième lettre » (numéro rendu par la base).
test("lot 4 : la lettre de relance porte son numéro sur l'accueil", () => {
  const rp = (n: number | null, famille: string) => ligne(famille, 1, { relance_postale_id: "r3", relance_postale_numero: n, canal: "courrier" });
  assert.equal(titreFamille("lettres_a_imprimer", [rp(3, "lettres_a_imprimer")]), "Troisième lettre à imprimer");
  assert.equal(titreFamille("est_elle_partie", [rp(4, "est_elle_partie")]), "Lettre de relance n° 4 : est-elle postée ?");
  assert.equal(detailFamille("a_relancer", [rp(3, "a_relancer")], "2026-11-17"), "Commune 1 · troisième lettre à compléter");
  // Sans le numéro (la base d'avant) : la deuxième lettre.
  assert.equal(titreFamille("lettres_a_imprimer", [rp(null, "lettres_a_imprimer")]), "Deuxième lettre à imprimer");
});

test("lot 8 : la relance d'une offre s'ouvre sur l'écran de l'offre, plus par À valider", async () => {
  const { lienLigne, lienFamille } = await import("./vos-lettres");
  const offre = ligne("a_relancer", 1, { kind: "offre" });
  assert.equal(lienLigne(offre), "/chantiers/p1/offre/c1?depuis=accueil");
  assert.equal(lienFamille("a_relancer", [offre]), "/chantiers/p1/offre/c1?depuis=accueil");
  assert.equal(lienFamille("a_relancer", [offre, ligne("a_relancer", 2)]), "/lettres-et-offres?famille=a_relancer");
  // Une relance d'offre pas encore confirmée : son écran pose « La relance : est-elle partie ? ».
  assert.equal(lienLigne(ligne("est_elle_partie", 1, { kind: "offre", partie_sorte: "relance" })), "/chantiers/p1/offre/c1?depuis=accueil");
});

test("20261117460000 : une offre à préparer dont la relance est due, dans les deux familles, compte une fois dans le total", async () => {
  const { nombreDeLettresEtOffres, lienLigne, lienFamille } = await import("./vos-lettres");
  // La même offre (même draft_id) : « Offres à préparer » et « À relancer ».
  const aPreparer = ligne("offres_a_preparer", 1, { relance_le: "2026-11-17", relance_proposee: true });
  const aRelancer = ligne("a_relancer", 1, { kind: "offre", relance_le: "2026-11-17", relance_proposee: true });
  const lignes = [aPreparer, aRelancer, ligne("lettres_a_relire", 2)];
  // Chaque famille garde sa ligne (son nombre reste ses lignes) ; les deux mènent à l'écran de l'offre.
  assert.deepEqual(parFamille(lignes).map((f) => [f.famille, f.lignes.length]), [["lettres_a_relire", 1], ["offres_a_preparer", 1], ["a_relancer", 1]]);
  const n = nombresParFamille(lignes);
  assert.equal(n.offres_a_preparer, 1);
  assert.equal(n.a_relancer, 1);
  assert.equal(lienLigne(aPreparer), "/chantiers/p1/offre/c1?depuis=accueil");
  assert.equal(lienFamille("a_relancer", [aRelancer]), "/chantiers/p1/offre/c1?depuis=accueil");
  // La phrase dit deux choses à faire, pas deux offres : « 1 lettre à relire, 1 offre à préparer et 1 relance. »
  assert.deepEqual(phraseLettres(n), { fort: "1 lettre à relire", suite: ", 1 offre à préparer et 1 relance." });
  // Le total : deux lettres et offres (l'offre une fois), pas trois.
  assert.equal(lignes.length, 3);
  assert.equal(nombreDeLettresEtOffres(lignes), 2);
  // Une deuxième lettre par la poste et la relance d'un devis gardent leur place dans le total.
  const deuxieme = ligne("lettres_a_imprimer", 3, { draft_id: "d2", relance_postale_id: "r1" } as Partial<LigneLettres>);
  const devis = ligne("est_elle_partie", 4, { draft_id: null, quote_id: "q1", partie_sorte: "relance_devis" } as Partial<LigneLettres>);
  assert.equal(nombreDeLettresEtOffres([...lignes, deuxieme, devis]), 4);
});

test("petites gênes (2) : ouvert depuis « Vos lettres et offres », le retour ramène à la liste, à la famille d'où l'on vient", async () => {
  const { lienFamilleDepuisLaListe, lienLigneDansLaFamille } = await import("./vos-lettres");
  const { retourDeLaFamille } = await import("./retour");
  const { retourDuDevis } = await import("../app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/cle");
  const a = ligne("a_relancer", 1);
  const b = ligne("a_relancer", 2);
  // Une famille de plusieurs lignes : sa liste, qui sait d'où l'on vient ; son retour mène à la liste entière.
  assert.equal(lienFamilleDepuisLaListe("a_relancer", [a, b]), "/lettres-et-offres?famille=a_relancer&depuis=liste");
  assert.deepEqual(retourDeLaFamille("liste"), { href: "/lettres-et-offres", label: "Vos lettres et offres" });
  assert.deepEqual(retourDeLaFamille(undefined), { href: "/", label: "Aujourd'hui" });
  // Une famille d'une seule ligne : la lettre, avec le retour vers la liste entière (plus vers le chantier).
  assert.equal(lienFamilleDepuisLaListe("a_relancer", [a]), "/chantiers/p1/lettre/c1?depuis=accueil&retour=%2Flettres-et-offres");
  assert.equal(lienFamilleDepuisLaListe("lettres_a_imprimer", [ligne("lettres_a_imprimer", 1)]), "/lettres-a-imprimer");
  // Dans une famille : la lettre ramène à cette famille, qui garde son propre retour.
  assert.equal(lienLigneDansLaFamille(a, "a_relancer", "liste"), "/chantiers/p1/lettre/c1?depuis=accueil&retour=%2Flettres-et-offres%3Ffamille%3Da_relancer%26depuis%3Dliste");
  assert.equal(lienLigneDansLaFamille(a, "a_relancer", null), "/chantiers/p1/lettre/c1?depuis=accueil&retour=%2Flettres-et-offres%3Ffamille%3Da_relancer");
  // La relance d'un devis : sa page lit « depuis » ; elle ramène à la famille, plus à Aujourd'hui.
  const devis = ligne("est_elle_partie", 3, { partie_sorte: "relance_devis", draft_id: null, project_id: null, kind: "devis", quote_id: "q1" } as Partial<LigneLettres>);
  const lien = lienLigneDansLaFamille(devis, "est_elle_partie", null);
  assert.equal(lien, "/chantiers/devis/q1?relance=1&depuis=%2Flettres-et-offres%3Ffamille%3Dest_elle_partie");
  const depuis = new URLSearchParams(lien.split("?")[1]).get("depuis");
  assert.deepEqual(retourDuDevis(depuis, null), { href: "/lettres-et-offres?famille=est_elle_partie", label: "la liste", arriere: true });
  assert.equal(new URLSearchParams(lienFamilleDepuisLaListe("est_elle_partie", [devis]).split("?")[1]).get("depuis"), "/lettres-et-offres");
  // Jamais une autre adresse, ni un autre écran de l'application, par « depuis ».
  assert.equal(retourDuDevis("https://exemple.ch", null).href, "/chantiers?etape=devis");
  assert.equal(retourDuDevis("/chantiers/p1", null).href, "/chantiers?etape=devis");
});
