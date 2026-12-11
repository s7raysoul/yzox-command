import assert from "node:assert/strict";
import { test } from "node:test";
import { lireRangement, demandeDeRangement } from "./chapitres-ia";
import { comparer, type PosteDuPatron } from "./comparaison";
import { devisDeLaBase, entreeDeLaBase, gestePourLaBase, parIdentifiant, rapprochementsPourLaBase } from "./de-la-base";
import { chargeLue, cheminDuFichier, estRelancable, phraseDEchec, resultatApresEchec, sansDonneesApresReussite, phraseDuResultat, refusDeLaBase, resultatLu, sansDonneesDuDevis } from "./depot";
import type { LectureDevisIA } from "./lecture-devis";
import { demandeDeTranche, recoller, tranchesDe } from "./tranches";

const C = "11111111-1111-4111-8111-111111111111";
const Q = "22222222-2222-4222-8222-222222222222";
const MD5 = "0123456789abcdef0123456789abcdef";

test("la charge d'une tâche : « lire » ou « rapprocher », vérifiée ; sinon rien", () => {
  assert.deepEqual(chargeLue({ md5: MD5.toUpperCase(), ext: "pdf", nom: "C:\\\\dossier\\\\devis.pdf", companyId: C, cible: "prix_poses" }), {
    sorte: "lire", md5: MD5, ext: "pdf", nom: "devis.pdf", companyId: C, cible: "prix_poses", quoteId: null, projectId: null,
  });
  assert.equal(chargeLue({ md5: MD5, ext: "pdf", nom: "x", companyId: C, cible: "devis" }), null, "un devis cible sans son identifiant");
  assert.equal(chargeLue({ md5: MD5, ext: "pdf", nom: "x", companyId: C, cible: "prix_poses", quoteId: Q }), null);
  assert.equal(chargeLue({ md5: MD5, ext: "exe", nom: "x", companyId: C }), null);
  // L'architecte qui a remis le devis : un identifiant, ou rien ; autre chose fait refuser la charge.
  assert.equal((chargeLue({ md5: MD5, ext: "pdf", nom: "x", companyId: C, cible: "prix_poses", architecteId: Q }) as { architecteId?: string }).architecteId, Q);
  assert.ok(!("architecteId" in (chargeLue({ md5: MD5, ext: "pdf", nom: "x", companyId: C, cible: "prix_poses", architecteId: null }) ?? {})));
  assert.equal(chargeLue({ md5: MD5, ext: "pdf", nom: "x", companyId: C, cible: "prix_poses", architecteId: "pas-un-id" }), null);
  assert.deepEqual(chargeLue({ sorte: "rapprocher", comparaisonId: C }), { sorte: "rapprocher", comparaisonId: C });
  assert.equal(chargeLue({ sorte: "rapprocher", comparaisonId: "x" }), null);
  assert.equal(cheminDuFichier({ md5: MD5, ext: "pdf" }), `${MD5}.pdf`);
});

test("le résultat d'une tâche : forme sûre, phrases ; un jour après, ni nom ni lecture brute", () => {
  assert.equal(resultatLu({ issue: "inventé" }), null);
  const r = resultatLu({ issue: "lu", devisId: C, comparaisonId: null, entreprise: "E", date: null, nature: [], elements: 12, totaux: "juste", rapprochement: { trouves: 8, elements: 12, peuSurs: 2 }, lectures: 1, nom: "a/b/c.pdf" });
  assert.equal(r?.nom, "c.pdf");
  assert.deepEqual(phraseDuResultat(r!), { titre: "Lu", detail: "12 lignes lues, les totaux tombent juste. 8 sur 12 rapprochés de vos prix." });
  assert.deepEqual(sansDonneesDuDevis({ md5: MD5, nom: "x.pdf" }, { issue: "lu", nom: "x.pdf", lectures: { md5: MD5 } }), { payload: { md5: MD5 }, result: { issue: "lu" } });
  assert.equal(refusDeLaBase({ code: "42501" }), "Réservé aux administrateurs.");
  assert.equal(refusDeLaBase({ code: "YZ503" }), "La base est occupée : réessayez dans un instant.");
});

const DOC = {
  type_document: "devis" as const, raison_autre: "aucune" as const, entreprise: "", localite: "", numero: "", date: "", nature: [], commune: "", monnaie: "CHF",
  total_lignes: "", rabais: [], arrondi: "", total_ht: "", escompte_pct: "", tva_pct: "", tva_montant: "", total_ttc: "",
};
const ligne = (d: string, m: string) => ({ numero: "", designation: d, complement: "", cotes: "", quantite: "1", unite: "pce", prix_unitaire: m, montant: m, sorte: "poste" as const, hors_total: false });

test("les tranches : découpage, consigne, recollage d'un chapitre coupé, totaux pris là où ils sont", () => {
  assert.deepEqual(tranchesDe(10), [{ de: 1, a: 4 }, { de: 5, a: 8 }, { de: 9, a: 10 }]);
  assert.equal(tranchesDe(200), null);
  assert.match(demandeDeTranche({ de: 5, a: 8 }, 10), /pages 5 à 8 d'un devis qui en compte 10/);
  const t1: LectureDevisIA = { document: { ...DOC, entreprise: "Exemple SA", nature: ["charpente"] }, chapitres: [{ numero: "1", titre: "Charpente", montant: "", pour_information: false, travaux: [], lignes: [ligne("a", "100.00")] }], informations: [], lignes_illisibles: [] };
  const t2: LectureDevisIA = {
    document: { ...DOC, total_ht: "300.00", nature: ["couverture"] },
    chapitres: [
      { numero: "", titre: "", montant: "200.00", pour_information: false, travaux: [], lignes: [ligne("b", "100.00")] },
      { numero: "2", titre: "Couverture", montant: "100.00", pour_information: false, travaux: [], lignes: [ligne("c", "100.00")] },
    ],
    informations: [],
    lignes_illisibles: [],
  };
  const r = recoller([t1, t2])!;
  assert.equal(r.document.entreprise, "Exemple SA");
  assert.equal(r.document.total_ht, "300.00");
  assert.deepEqual(r.document.nature, ["charpente", "couverture"]);
  assert.equal(r.chapitres.length, 2);
  assert.deepEqual(r.chapitres[0].lignes.map((l) => l.designation), ["a", "b"]);
  assert.equal(r.chapitres[0].montant, "200.00");
});

test("le rangement de ses postes sous les chapitres : index contrôlés, « aucun » ne range rien ; les textes sont des données", () => {
  const m = lireRangement({ rangement: [{ poste: 1, chapitre: 2 }, { poste: 2, chapitre: 0 }, { poste: 3, chapitre: 9 }, { poste: 1, chapitre: 1 }, { poste: 9, chapitre: 1 }] }, 3, 2);
  assert.deepEqual([...m], [[0, 1]]);
  assert.deepEqual([...lireRangement(null, 3, 2)], []);
  const texte = demandeDeRangement([{ id: "p", designation: "Chevrons", unite: "m", prix: 10, article: null, quantite: 50 }], [{ designation: "Charpente", travaux: ["Charpente 2 pans"], hors_total: false }]);
  assert.match(texte, /1 \| Charpente \| Charpente 2 pans/);
  assert.match(texte, /1 \| Chevrons \| 50 \| m/);
});

test("de la base au code et retour : la comparaison se refait ; un poste disparu ne compte plus", () => {
  const devis = devisDeLaBase(
    {
      entreprise: "E", localite: null, numero: null, date_devis: null, nature: [], commune: null, monnaie: "CHF", total_lignes: null, rabais_pct: null,
      rabais_montant: null, arrondi: null, total_ht: 200, escompte_pct: null, tva_pct: null, tva_montant: null, total_ttc: null, somme_lignes: 200,
      somme_brute: 200, lignes_ttc: false, facteur_net: 1, verdict_totaux: "juste", controles: [], informations: [], notes: [],
    },
    [{ rang: 0, numero: null, titre: null, montant: null, hors_total: false, forfait: false, controle: null }],
    [0, 1].map((rang) => ({
      rang, niveau: "ligne", chapitre_rang: 0, numero: null, designation: `L${rang}`, complement: null, travaux: [], largeur_mm: null, hauteur_mm: null,
      surface_m2: null, quantite: 10, unite: "m2", prix_unitaire: 10, montant: 100, sorte: "poste", hors_total: false, controle: "juste", explication: null,
    })),
  );
  const P: PosteDuPatron = { id: "a1", designation: "Mon poste", unite: "m2", prix: 11, article: "a1" };
  const connus = parIdentifiant([P]);
  const e = entreeDeLaBase(
    devis,
    [{ rang: 0, origine: "bibliotheque", confiance: "haute", poste_id: "a1", article_id: "a1", postes: null, note: null }, { rang: 1, origine: "bibliotheque", confiance: "haute", poste_id: "efface", article_id: null, postes: null, note: null }],
    [{ rang: 0, sorte: "confirme", prix: null, designation: null, poste_id: null, postes: null, prix_poses: false }],
    connus,
  );
  const c = comparer(e);
  assert.deepEqual(c.lignes.map((l) => l.etat), ["comparee", "sans_prix"]);
  assert.deepEqual(rapprochementsPourLaBase(e.rapprochements!), [{ rang: 0, origine: "bibliotheque", confiance: "haute", poste_id: "a1", article_id: "a1" }]);
  assert.deepEqual(gestePourLaBase({ sorte: "prix", prix: 12, designation: "Mes mots", prixPoses: true }, C), { sorte: "prix", prix: 12, designation: "Mes mots", prix_poses: true, price_item_id: C });
  assert.deepEqual(gestePourLaBase({ sorte: "confirme" }), { sorte: "confirme" });
});

test("deuxième passe de la base : instantané d'un poste de devis, unité choisie, devis effacé", () => {
  const avant: PosteDuPatron = { id: `devis:${Q}:0`, designation: "Charpente 2 pans", unite: "m2", prix: 100, article: null };
  assert.deepEqual(gestePourLaBase({ sorte: "poste", origine: "devis", poste: avant }), { sorte: "poste", poste_id: avant.id, poste_designation: "Charpente 2 pans", poste_prix: 100 });
  assert.deepEqual(gestePourLaBase({ sorte: "prix", prix: 12, designation: "Mes mots", prixPoses: false, unite: "pce" }), { sorte: "prix", prix: 12, designation: "Mes mots", unite: "pce", prix_poses: false });
  assert.deepEqual(rapprochementsPourLaBase(new Map([[0, { origine: "devis" as const, confiance: "haute" as const, postes: [{ poste: avant, quantite: 2 }] }]])), [
    { rang: 0, origine: "devis", confiance: "haute", postes: [{ poste_id: avant.id, poste_designation: "Charpente 2 pans", poste_prix: 100, quantite: 2 }] },
  ]);
  const devis = devisDeLaBase(
    {
      entreprise: "E", localite: null, numero: null, date_devis: null, nature: [], commune: null, monnaie: "CHF", total_lignes: null, rabais_pct: null,
      rabais_montant: null, arrondi: null, total_ht: null, escompte_pct: null, tva_pct: null, tva_montant: null, total_ttc: null, somme_lignes: 100,
      somme_brute: 100, lignes_ttc: false, facteur_net: 1, verdict_totaux: "non lu", controles: [], informations: [], notes: [],
    },
    [{ rang: 0, numero: null, titre: null, montant: null, hors_total: false, forfait: false, controle: null }],
    [{ rang: 0, niveau: "ligne", chapitre_rang: 0, numero: null, designation: "L", complement: null, travaux: [], largeur_mm: null, hauteur_mm: null, surface_m2: null, quantite: 1, unite: "m2", prix_unitaire: 100, montant: 100, sorte: "poste", hors_total: false, controle: "juste", explication: null }],
  );
  // Il a modifié son devis : la même place porte un autre prix. La ligne le dit, sans reprendre le poste.
  const aujourdhui = parIdentifiant([{ ...avant, prix: 120 }]);
  const geste = { rang: 0, sorte: "poste", prix: null, designation: null, poste_id: avant.id, postes: null, prix_poses: false, poste_designation: "Charpente 2 pans", poste_prix: 100 };
  const e = entreeDeLaBase(devis, [], [geste], aujourdhui);
  assert.deepEqual([...(e.postesChanges ?? [])], [0]);
  const c = comparer(e);
  assert.equal(c.lignes[0].etat, "sans_prix");
  assert.match(c.lignes[0].raison!, /Votre devis a changé depuis votre choix/);
  // Le même devis : le poste compte.
  assert.equal(comparer(entreeDeLaBase(devis, [], [geste], parIdentifiant([avant]))).lignes[0].etat, "comparee");
  // L'unité choisie avec un prix saisi revient de la base.
  const prix = { rang: 0, sorte: "prix", prix: 90, designation: "Mes mots", unite: "pce", poste_id: null, postes: null, prix_poses: false };
  assert.equal(entreeDeLaBase(devis, [], [prix], aujourdhui).saisies!.get(0)?.sorte === "prix" && (entreeDeLaBase(devis, [], [prix], aujourdhui).saisies!.get(0) as { unite?: string }).unite, "pce");
  assert.equal(refusDeLaBase({ code: "55000" }), "Votre devis a été effacé : cette comparaison se lit seulement.");
});

test("essai de la chaîne : « en rapprochement » se lit sur la tâche, pas sur l'absence de rapprochements", async () => {
  const { tacheEnCours } = await import("@/app/(app)/_devis-a-comparer/lire");
  assert.equal(tacheEnCours([{ sorte: "rapprocher", comparaisonId: C }], C, MD5), true);
  assert.equal(tacheEnCours([{ sorte: "lire", md5: MD5 }], C, MD5), true);
  assert.equal(tacheEnCours([{ sorte: "rapprocher", comparaisonId: Q }, null], C, MD5), false, "rien en cours : la comparaison est prête, même sans rapprochement trouvé");
});

test("relecture : une tâche réussie ne garde ni nom, ni lecture brute, ni rien du devis ; en échec, seulement les lectures payées", () => {
  const payloadLu = { sorte: "lire", md5: MD5, ext: "pdf", nom: "Dossier client/devis.pdf", companyId: C, cible: "prix_poses" };
  const r = sansDonneesApresReussite(payloadLu, { issue: "lu", devisId: Q, nom: "devis.pdf", lectures: { md5: MD5, premiere: { brut: { texte: "le devis entier" } } }, entreprise: "X SA", date: "2026-03-26", nature: ["stores"], elements: 9 });
  assert.ok(!("nom" in r.payload));
  assert.deepEqual(r.result, { issue: "lu", devisId: Q, elements: 9 });
  assert.equal(r.payload.md5, MD5, "le reste de la charge demeure");
  const lectures = { md5: MD5, premiere: { brut: { x: 1 }, modele: "claude-haiku-5-5", cout_usd: 0.003 } };
  assert.deepEqual(resultatApresEchec({ nom: "devis.pdf", lectures, entreprise: "X" }), { lectures });
  assert.equal(resultatApresEchec({ nom: "devis.pdf" }), null);
  assert.equal(phraseDEchec('La base a refusé : new row violates check. Failing row contains (Jean, 079 000 00 00).'), "La base a refusé : new row violates check.");
  assert.equal(phraseDEchec("x".repeat(500)).length, 300);
});

test("relecture : relançable en échec, coupée en cours, ou restée en file plus de 15 minutes", () => {
  const t0 = Date.parse("2026-12-11T10:00:00Z");
  const il = (min: number) => new Date(t0 - min * 60_000).toISOString();
  assert.ok(estRelancable({ status: "error", created_at: il(1), started_at: il(1) }, t0));
  assert.ok(estRelancable({ status: "queued", created_at: il(16), started_at: null }, t0));
  assert.ok(!estRelancable({ status: "queued", created_at: il(2), started_at: null }, t0));
  assert.ok(estRelancable({ status: "running", created_at: il(30), started_at: il(16) }, t0));
  assert.ok(!estRelancable({ status: "running", created_at: il(30), started_at: il(3) }, t0));
  assert.ok(!estRelancable({ status: "done", created_at: il(30), started_at: il(30) }, t0));
});
