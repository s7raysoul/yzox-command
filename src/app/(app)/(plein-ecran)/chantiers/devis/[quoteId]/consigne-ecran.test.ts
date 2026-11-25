import assert from "node:assert/strict";
import { test } from "node:test";
import { calculerLaProposition, IA_NE_REPOND_PAS, lireLaReponse, POSTE_CHANGE, type Portee, type Proposition } from "@/quotes/consigne";
import type { EtatConsigne } from "@/quotes/consigne-serveur";
import type { PriceItem } from "@/estimates/library";
import {
  avecCases,
  avecLExemple,
  avisDeLEntree,
  carteDuHaut,
  ceQueLeTotalNeComptePas,
  choixDeLaQuestion,
  CHOIX_VIDE,
  delaiDeRelecture,
  demandeAReecrire,
  demandeEtReponse,
  designationVisee,
  DEVIS_PAS_RELU,
  DEVIS_RELU_ENCORE_CHANGE,
  differenceDeMots,
  disponibiliteIA,
  etatDeLaRelecture,
  groupesDeLaRelecture,
  libelleDeLaDemande,
  memePortee,
  messageApresApplication,
  pastillesDeLaRelecture,
  phaseDeLaConsigne,
  phraseDeLApplication,
  phraseDeLEchec,
  phraseDOption,
  porteeDeLEtat,
  positionsDeLaPage,
  posteToujoursEnPlace,
  pourQuoi,
  prixEncoreADonner,
  prixObligatoire,
  PROPOSITION_PERIMEE,
  quantitesEncoreADonner,
  RELECTURE_DU_DEVIS_MS,
  refusAvantLaDemande,
  refusDeLaReponse,
  RAISON_ENVOI,
  RAISON_LECTURE,
  resumeDesChangements,
  suiteDeLaRelecture,
  suiteDuRefus,
  texteDesPrixADonner,
  texteDuBoutonAppliquer,
  titreDeLaRelecture,
} from "./consigne-ecran";
import type { PosteServeur } from "./types";

// « Modifier avec l'IA » : ce que montre l'écran pour chaque état, le bouton « Appliquer » et sa raison, le total qui suit les
// cases. Les propositions sont faites par les fonctions du serveur (lireLaReponse, calculerLaProposition), jamais à la main.

const posteServeur = (plus: Partial<PosteServeur>): PosteServeur => ({
  cfc: "281.6", designation: "Carrelage balcon", quantity: 20, unit: "m2", unitPrice: 50, option: false, ia: false, confiance: null, source: null, note: null, modifie: false, lie: false, prixBibliotheque: null, question: null, ...plus,
});
const postes = [
  posteServeur({ designation: "Carrelage de balcon en grès cérame, fourni et posé", quantity: 20, unit: "m2", unitPrice: 50 }),
  posteServeur({ designation: "Plinthe carrelée moyenne gamme", quantity: 8, unit: "m", unitPrice: 17.1 }),
];
const positions = positionsDeLaPage(postes);
const article = (id: string, designation: string, unit: string, unit_price: number): PriceItem => ({ id, cfc: "281.6", designation, unit, unit_price }) as PriceItem;
const bibliotheque = [article("a1", "Carrelage extérieur, pose seule", "m2", 61.7), article("a2", "Plinthe gamme supérieure", "m", 19.7), article("a3", "Étanchéité liquide", "m2", 40.25)];
const vide = { designation: "", quantite: 0, quantite_vient_de: "aucune", unite: "", cfc: "", article: "", option: "inchange" };
/** Ce que porte chaque état (la portée, le poste visé) : une demande sur tout le devis. */
const D = { portee: { sorte: "devis" } as Portee, posteVise: null };

function proposer(changements: unknown[], portee: Portee = { sorte: "devis" }): Proposition {
  const lue = lireLaReponse({ resume: "r", question: "", non_fait: [], changements }, positions, bibliotheque, portee);
  if ("error" in lue) throw new Error(lue.error);
  const issue = calculerLaProposition({ positions, version: 3, empreinte: "e", consigne: "En pose seule", portee }, lue);
  if (issue.etat !== "prete") throw new Error(issue.etat);
  return issue.proposition;
}

const quatre = proposer([
  { ...vide, action: "modifier", poste: 1, designation: "Carrelage extérieur, pose seule", article: "P1", raison: "Pose seule." },
  { ...vide, action: "modifier", poste: 2, article: "P2", raison: "Gamme supérieure." },
  { ...vide, action: "ajouter", poste: 1, designation: "Étanchéité liquide", quantite: 20, quantite_vient_de: "postes", unite: "m2", article: "P3", option: "non", raison: "Même surface." },
  { ...vide, action: "ajouter", poste: 2, designation: "Profilé de bord", quantite: 0, quantite_vient_de: "aucune", unite: "m", article: "aucun", option: "non", raison: "Longueur inconnue." },
]);

test("disponibilité : absent pour un devis signé, perdu, en échec ou vide ; grisé avec sa raison pendant une lecture ou un envoi en suspens", () => {
  const base = { etat: "a_finir" as const, signe: false, status: "done" as const, enSuspens: false, nombrePostes: 2 };
  assert.deepEqual(disponibiliteIA(base), { sorte: "prete" });
  assert.deepEqual(disponibiliteIA({ ...base, etat: "signe" }), { sorte: "absente" });
  assert.deepEqual(disponibiliteIA({ ...base, signe: true }), { sorte: "absente" });
  assert.deepEqual(disponibiliteIA({ ...base, etat: "perdu" }), { sorte: "absente" });
  assert.deepEqual(disponibiliteIA({ ...base, status: "error" }), { sorte: "absente" });
  assert.deepEqual(disponibiliteIA({ ...base, nombrePostes: 0 }), { sorte: "absente" });
  assert.deepEqual(disponibiliteIA({ ...base, status: "processing" }), { sorte: "grisee", raison: RAISON_LECTURE });
  assert.deepEqual(disponibiliteIA({ ...base, enSuspens: true }), { sorte: "grisee", raison: RAISON_ENVOI });
  // Envoyé (pas signé) : se modifie encore, le serveur demande « Corriger, puis le renvoyer » à l'application.
  assert.deepEqual(disponibiliteIA({ ...base, etat: "envoye" }), { sorte: "prete" });
});

test("quel panneau pour quel état : travail, question, relecture, devis changé ; une entrée touchée ouvre la saisie sauf si quelque chose attend", () => {
  const prete: EtatConsigne = { etat: "prete", jobId: "j", ...D, consigne: "x", proposition: quatre, devisChange: false };
  assert.equal(phaseDeLaConsigne({ etat: "aucune" }, true), "saisie");
  assert.equal(phaseDeLaConsigne({ etat: "en_cours", jobId: "j", ...D, consigne: "x", depuis: "" }, true), "travail");
  assert.equal(phaseDeLaConsigne({ etat: "question", jobId: "j", ...D, consigne: "x", question: "?", choix: [], resume: "", nonFait: [] }, true), "question");
  assert.equal(phaseDeLaConsigne(prete, true), "relecture");
  assert.equal(phaseDeLaConsigne({ ...prete, devisChange: true }, false), "perimee");
  assert.equal(phaseDeLaConsigne({ etat: "sans_effet", jobId: "j", ...D, consigne: "x", resume: "", nonFait: [] }, false), "sans_effet");
  assert.equal(phaseDeLaConsigne({ etat: "sans_effet", jobId: "j", ...D, consigne: "x", resume: "", nonFait: [] }, true), "saisie");
  assert.equal(phaseDeLaConsigne({ etat: "echec", jobId: "j", ...D, consigne: "x", erreur: "e" }, false), "echec");
  assert.equal(phaseDeLaConsigne({ etat: "appliquee", jobId: "j", ...D, consigne: "x", proposition: quatre, version: 4, defaisable: true, appliqueeLe: null, nombre: 3 }, false), "saisie");
  assert.equal(phaseDeLaConsigne({ etat: "annulee", jobId: "j", ...D, consigne: "x" }, false), "saisie");
});

test("la carte du haut : ce qui attend le patron ; un échec ou « rien à changer » fermés (annulés chez le serveur) ne reviennent pas", () => {
  assert.equal(carteDuHaut({ etat: "aucune" }), null);
  assert.equal(carteDuHaut({ etat: "en_cours", jobId: "j", ...D, consigne: "x", depuis: "" })?.sorte, "travail");
  const prete = carteDuHaut({ etat: "prete", jobId: "j", ...D, consigne: "x", proposition: quatre, devisChange: false });
  assert.equal(prete?.texte, "L'IA a préparé vos changements : 2 postes changent, 2 s'ajoutent.");
  assert.equal(prete?.bouton, "Voir les changements");
  assert.equal(carteDuHaut({ etat: "prete", jobId: "j", ...D, consigne: "x", proposition: quatre, devisChange: true })?.sorte, "perimee");
  assert.equal(carteDuHaut({ etat: "question", jobId: "j", ...D, consigne: "x", question: "?", choix: [], resume: "", nonFait: [] })?.bouton, "Répondre");
  assert.equal(carteDuHaut({ etat: "echec", jobId: "j", ...D, consigne: "x", erreur: "e" })?.sorte, "echec");
  assert.equal(carteDuHaut({ etat: "sans_effet", jobId: "j", ...D, consigne: "x", resume: "", nonFait: [] })?.sorte, "sans_effet");
  // Fermés : le serveur les rend « annulée » (sur cet appareil comme sur les autres) ; plus de carte.
  assert.equal(carteDuHaut({ etat: "annulee", jobId: "j", ...D, consigne: "x" }), null);
  assert.equal(carteDuHaut({ etat: "appliquee", jobId: "j", ...D, consigne: "x", proposition: quatre, version: 4, defaisable: true, appliqueeLe: null, nombre: 3 }), null);
});

test("les mots : résumé, titre, demande, boutons et message après « Appliquer »", () => {
  assert.equal(resumeDesChangements(quatre.changements), "2 postes changent, 2 s'ajoutent.");
  const ajouts = quatre.changements.filter((c) => c.sorte === "ajoute");
  assert.equal(resumeDesChangements(ajouts), "2 postes s'ajoutent.");
  assert.equal(resumeDesChangements([quatre.changements[0]]), "1 poste change.");
  assert.equal(titreDeLaRelecture(quatre), "Vérifiez les changements");
  assert.equal(titreDeLaRelecture({ portee: { sorte: "ajout" }, changements: ajouts }), "Vérifiez les ajouts");
  assert.equal(titreDeLaRelecture({ portee: { sorte: "poste", rang: 0 }, changements: [quatre.changements[0]] }), "Vérifiez le changement");
  assert.equal(libelleDeLaDemande({ sorte: "poste", rang: 5 }), "Votre demande pour le poste 6");
  assert.equal(libelleDeLaDemande(null), "Votre demande");
  assert.equal(texteDuBoutonAppliquer({ sorte: "devis" }, quatre.changements), "Appliquer les 4 changements");
  assert.equal(texteDuBoutonAppliquer({ sorte: "devis" }, [quatre.changements[0]]), "Appliquer le changement");
  assert.equal(texteDuBoutonAppliquer({ sorte: "poste", rang: 0 }, [quatre.changements[0]]), "Appliquer");
  assert.equal(texteDuBoutonAppliquer({ sorte: "ajout" }, ajouts), "Appliquer les 2 ajouts");
  assert.equal(texteDuBoutonAppliquer({ sorte: "ajout" }, [ajouts[0]]), "Appliquer l'ajout");
  assert.equal(messageApresApplication(quatre.changements), "4 changements appliqués au devis.");
  assert.equal(messageApresApplication([ajouts[0]]), "Ajout appliqué au devis.");
  assert.deepEqual(pastillesDeLaRelecture(quatre.changements), ["1 prix à donner", "1 quantité à donner"]);
  assert.equal(avecLExemple("", "Il manque "), "Il manque ");
  assert.equal(avecLExemple("Plus de zinc", "Retirer "), "Plus de zinc. Retirer ");
});

test("« Appliquer » indisponible tant qu'un poste ajouté gardé n'a pas sa quantité ; décoché, le blocage tombe ; le total suit les cases", () => {
  // Le poste « Profilé de bord » (numéro 3 dans la proposition) : quantité et prix à donner.
  const iProfile = quatre.changements.findIndex((c) => c.sorte === "ajoute" && c.poste.designation === "Profilé de bord");
  const tout = etatDeLaRelecture(positions, quatre, CHOIX_VIDE);
  assert.equal(tout.bouton.disponible, false);
  assert.equal(tout.bouton.raison, "Donnez la quantité de « Profilé de bord » ou décochez ce poste.");
  assert.equal(tout.bouton.texte, "Appliquer les 4 changements");
  assert.equal(quantitesEncoreADonner(quatre.changements, CHOIX_VIDE), 1);

  // La quantité tapée (« 12,5 ») : le bouton se libère, la quantité part telle quelle au serveur.
  const avecQuantite = etatDeLaRelecture(positions, quatre, { ...CHOIX_VIDE, quantites: { [iProfile]: "12,5" } });
  assert.equal(avecQuantite.bouton.disponible, true);
  assert.deepEqual(avecQuantite.envoi.quantites, { [iProfile]: "12,5" });
  // Prix à donner : le total ne le compte pas encore.
  assert.equal(ceQueLeTotalNeComptePas(avecQuantite.totaux, 0), "sans le prix à donner");
  // Son prix tapé (facultatif) : compté dans le total, envoyé tel quel.
  const avecPrix = etatDeLaRelecture(positions, quatre, { ...CHOIX_VIDE, quantites: { [iProfile]: "12.5" }, prix: { [iProfile]: "10" } });
  assert.equal(avecPrix.totaux.missing, 0);
  assert.ok(avecPrix.totaux.gross > avecQuantite.totaux.gross);
  assert.deepEqual(avecPrix.envoi.prix, { [iProfile]: "10" });

  // Décoché : plus de blocage, et la quantité ou le prix tapés ne partent pas (le serveur les refuserait).
  const decoche = etatDeLaRelecture(positions, quatre, { ecartes: [iProfile], quantites: { [iProfile]: "abc" }, prix: { [iProfile]: "-3" } });
  assert.equal(decoche.bouton.disponible, true);
  assert.equal(decoche.bouton.texte, "Appliquer les 3 changements");
  assert.deepEqual(decoche.envoi, { gardes: [0, 1, 2], quantites: {}, prix: {} });

  // Tout décoché : « Appliquer » indisponible, le total revient à celui d'avant.
  const rien = etatDeLaRelecture(positions, quatre, { ...CHOIX_VIDE, ecartes: [0, 1, 2, 3] });
  assert.equal(rien.bouton.disponible, false);
  assert.equal(rien.bouton.raison, "Gardez au moins un changement, ou annulez la proposition.");
  assert.equal(rien.totaux.gross, quatre.totaux.avant.gross);

  // Un seul changement décoché : le total suit (la plinthe reste à 17.10 au lieu de 19.70).
  const sansPlinthe = etatDeLaRelecture(positions, quatre, { ecartes: [1, iProfile], quantites: {}, prix: {} });
  const avecPlinthe = etatDeLaRelecture(positions, quatre, { ecartes: [iProfile], quantites: {}, prix: {} });
  assert.equal(Math.round((avecPlinthe.totaux.travaux - sansPlinthe.totaux.travaux) * 100) / 100, Math.round(8 * (19.7 - 17.1) * 100) / 100);
});

test("un nombre tapé qui n'est pas valable : sa phrase sous le champ, et « Appliquer » attend", () => {
  const i = quatre.changements.findIndex((c) => c.sorte === "ajoute" && c.quantite === "a_donner");
  const q = etatDeLaRelecture(positions, quatre, { ...CHOIX_VIDE, quantites: { [i]: "0" } });
  assert.equal(q.bouton.disponible, false);
  assert.match(q.erreurs[String(i)], /Quantité invalide/);
  const p = etatDeLaRelecture(positions, quatre, { ...CHOIX_VIDE, quantites: { [i]: "3" }, prix: { [i]: "beaucoup" } });
  assert.equal(p.bouton.disponible, false);
  assert.match(p.erreurs[`prix-${i}`], /Prix invalide/);
  assert.match(p.bouton.raison!, /videz le champ pour le donner plus tard/);
});

test("un seul poste : le poste visé d'abord, puis les postes liés, chacun avec sa case ; un seul changement n'a pas de case", () => {
  const seul = proposer([{ ...vide, action: "modifier", poste: 1, designation: "Carrelage extérieur, pose seule", article: "P1", raison: "Pose seule." }], { sorte: "poste", rang: 0 });
  assert.equal(avecCases(seul.changements), false);
  // Le vrai champ `lie` du serveur : l'IA rend le poste lié en premier, le serveur remet le poste visé d'abord.
  const avecLie = proposer(
    [
      { ...vide, action: "modifier", poste: 2, article: "P2", raison: "Assortie au carrelage." },
      { ...vide, action: "modifier", poste: 1, designation: "Carrelage extérieur, pose seule", article: "P1", raison: "Pose seule." },
    ],
    { sorte: "poste", rang: 0 },
  );
  assert.deepEqual(
    avecLie.changements.map((c) => (c.sorte === "modifie" ? [c.rang, c.lie ?? false] : null)),
    [
      [0, false],
      [1, true],
    ],
  );
  const g = groupesDeLaRelecture(avecLie.changements);
  assert.deepEqual(g.principaux.map((x) => x.index), [0]);
  assert.deepEqual(g.lies.map((x) => x.index), [1]);
  assert.equal(avecCases(avecLie.changements), true);
  // Tout le devis : aucun poste lié, tout dans le premier groupe.
  assert.deepEqual(groupesDeLaRelecture(quatre.changements).lies, []);
});

test("la portée dans chaque état (même après un rechargement) ; le poste visé et sa place", () => {
  const poste6: Portee = { sorte: "poste", rang: 5 };
  assert.deepEqual(porteeDeLEtat({ etat: "prete", jobId: "j", ...D, consigne: "x", proposition: quatre, devisChange: false }), { sorte: "devis" });
  assert.deepEqual(porteeDeLEtat({ etat: "en_cours", jobId: "j2", ...D, portee: { sorte: "ajout" }, consigne: "x", depuis: "" }), { sorte: "ajout" });
  const echec: EtatConsigne = { etat: "echec", jobId: "j3", consigne: "x", portee: poste6, posteVise: "Plinthe carrelée", erreur: "e" };
  assert.deepEqual(porteeDeLEtat(echec), poste6);
  assert.equal(libelleDeLaDemande(porteeDeLEtat(echec)), "Votre demande pour le poste 6");
  assert.equal(porteeDeLEtat({ etat: "aucune" }), null);
  // « Réessayer » sur ce poste : seulement s'il est toujours au même rang, avec le même texte.
  assert.equal(designationVisee(echec), "Plinthe carrelée");
  assert.equal(posteToujoursEnPlace(echec, (r) => (r === 5 ? "Plinthe carrelée" : null)), true);
  assert.equal(posteToujoursEnPlace(echec, (r) => (r === 5 ? "Carrelage" : null)), false);
  // Une espace ou un retour à la ligne tapé en fin de désignation (l'enregistrement les retire) : c'est le même poste.
  assert.equal(posteToujoursEnPlace(echec, (r) => (r === 5 ? "Plinthe carrelée \n" : null)), true);
  assert.equal(posteToujoursEnPlace({ ...echec, posteVise: null }, () => "Plinthe carrelée"), false, "désignation d'origine inconnue");
  assert.equal(posteToujoursEnPlace({ ...echec, portee: { sorte: "devis" }, posteVise: null }, () => null), true, "tout le devis");
  // Une proposition d'avant (sans posteVise) : la désignation d'avant du poste visé.
  const seul = proposer([{ ...vide, action: "modifier", poste: 2, article: "P2", raison: "Gamme supérieure." }], { sorte: "poste", rang: 1 });
  assert.equal(designationVisee({ etat: "prete", jobId: "j", consigne: "x", portee: seul.portee, posteVise: null, proposition: seul, devisChange: false }), "Plinthe carrelée moyenne gamme");
});

test("les réponses à toucher d'une question ; « Revenir » dit combien et quand (heure de Zurich)", () => {
  assert.deepEqual(choixDeLaQuestion({ etat: "question", jobId: "j", ...D, consigne: "x", question: "Lequel ?", choix: ["Les plafonds", "Les murs"], resume: "", nonFait: [] }), ["Les plafonds", "Les murs"]);
  assert.deepEqual(choixDeLaQuestion({ etat: "question", jobId: "j", ...D, consigne: "x", question: "Lequel ?", choix: [], resume: "", nonFait: [] }), []);
  assert.deepEqual(choixDeLaQuestion({ etat: "aucune" }), []);
  const appliquee = { etat: "appliquee" as const, jobId: "j", ...D, consigne: "x", proposition: quatre, version: 4, defaisable: true, nombre: 11 };
  // 13 h 32 UTC = 14 h 32 à Zurich en hiver ; 12 h 32 UTC = 14 h 32 en été.
  assert.equal(phraseDeLApplication({ ...appliquee, appliqueeLe: "2026-11-25T13:32:00Z" }, "2026-11-25"), "11 postes changés aujourd'hui à 14 h 32");
  assert.equal(phraseDeLApplication({ ...appliquee, appliqueeLe: "2026-07-01T12:32:00Z" }, "2026-07-01"), "11 postes changés aujourd'hui à 14 h 32");
  assert.equal(phraseDeLApplication({ ...appliquee, nombre: 1, appliqueeLe: "2026-11-24T08:05:00Z" }, "2026-11-25"), "1 poste changé hier à 9 h 05");
  // 23 h 30 UTC le 24 = 0 h 30 le 25 à Zurich : « aujourd'hui », pas « hier ».
  assert.match(phraseDeLApplication({ ...appliquee, appliqueeLe: "2026-11-24T23:30:00Z" }, "2026-11-25"), /^11 postes changés aujourd'hui à/);
  assert.equal(phraseDeLApplication({ ...appliquee, appliqueeLe: "2026-11-20T07:00:00Z" }, "2026-11-25"), "11 postes changés le 20 novembre à 8 h");
  assert.equal(phraseDeLApplication({ ...appliquee, appliqueeLe: null }, "2026-11-25"), "11 postes changés");
  const ajouts = { ...quatre, changements: quatre.changements.filter((c) => c.sorte === "ajoute") };
  assert.equal(phraseDeLApplication({ ...appliquee, proposition: ajouts, nombre: 2, appliqueeLe: null }), "2 postes ajoutés");
});

test("avant/après mot à mot : les mots retirés et ajoutés, le reste tel quel", () => {
  assert.deepEqual(differenceDeMots("Chéneau demi-rond inox, développement 333 mm", "Chéneau demi-rond zinc-titane, développement 333 mm"), [
    { texte: "Chéneau demi-rond", sorte: "pareil" },
    { texte: "inox,", sorte: "retire" },
    { texte: "zinc-titane,", sorte: "ajoute" },
    { texte: "développement 333 mm", sorte: "pareil" },
  ]);
  assert.deepEqual(differenceDeMots("Plinthe", "Plinthe"), [{ texte: "Plinthe", sorte: "pareil" }]);
  assert.deepEqual(differenceDeMots("", "Profilé"), [{ texte: "Profilé", sorte: "ajoute" }]);
});

test("relire pendant le travail de l'IA : un rythme calme, rien onglet caché, rien panneau fermé depuis longtemps, rien après 16 minutes", () => {
  const r = (ecouleMs: number, visible = true, fermeDepuisMs: number | null = null) => delaiDeRelecture({ ecouleMs, visible, fermeDepuisMs });
  assert.equal(r(0), 3000);
  assert.equal(r(29_000), 3000);
  assert.equal(r(60_000), 5000);
  assert.equal(r(200_000), 10_000);
  assert.equal(r(600_000), 20_000);
  assert.equal(r(17 * 60_000), null);
  assert.equal(r(10_000, false), null);
  assert.equal(r(10_000, true, 60_000), 3000);
  assert.equal(r(10_000, true, 4 * 60_000), null);
  // Au plus : 10 + 18 + 18 + 33 relectures en 16 minutes.
  let n = 0;
  for (let t = 0; t <= 16 * 60_000; ) {
    const d = r(t);
    if (d === null) break;
    t += d;
    n++;
  }
  assert.ok(n <= 80, `${n} relectures`);
});

test("une option qui perd son prix : le prix devient obligatoire dans la relecture ; décocher lève le blocage", () => {
  // La plinthe est une option chiffrée ; l'IA n'a pas d'article pour la nouvelle matière.
  const avecOption = [postes[0], { ...postes[1], option: true }];
  const lue = lireLaReponse(
    {
      resume: "r",
      question: "",
      non_fait: [],
      changements: [
        { ...vide, action: "modifier", poste: 1, article: "P1", raison: "Pose seule." },
        { ...vide, action: "modifier", poste: 2, designation: "Plinthe en pierre naturelle", article: "aucun", raison: "Pierre." },
      ],
    },
    positionsDeLaPage(avecOption),
    bibliotheque,
  );
  assert.ok(!("error" in lue));
  const issue = calculerLaProposition({ positions: positionsDeLaPage(avecOption), version: 3, empreinte: "e", consigne: "Pierre" }, lue);
  assert.ok(issue.etat === "prete");
  const p = issue.proposition;
  assert.deepEqual(p.changements.map(prixObligatoire), [false, true]);
  const pages = positionsDeLaPage(avecOption);
  // Rien tapé : « Appliquer » indisponible, avec sa raison.
  const sans = etatDeLaRelecture(pages, p, CHOIX_VIDE);
  assert.deepEqual([sans.bouton.disponible, sans.bouton.raison], [false, "Une option a toujours un prix : donnez celui de « Plinthe en pierre naturelle », ou décochez ce changement."]);
  // Le prix tapé : « Appliquer » disponible, le prix part au serveur.
  const avec = etatDeLaRelecture(pages, p, { ...CHOIX_VIDE, prix: { "1": "24.50" } });
  assert.deepEqual([avec.bouton.disponible, avec.envoi.prix], [true, { "1": "24.50" }]);
  // Un prix illisible : sa phrase, sans « le donner plus tard ».
  const faux = etatDeLaRelecture(pages, p, { ...CHOIX_VIDE, prix: { "1": "beaucoup" } });
  assert.deepEqual([faux.bouton.disponible, faux.bouton.raison], [false, "Prix invalide pour « Plinthe en pierre naturelle » : corrigez-le."]);
  // Décoché : le blocage tombe, l'autre changement s'applique.
  const ecarte = etatDeLaRelecture(pages, p, { ...CHOIX_VIDE, ecartes: [1] });
  assert.deepEqual([ecarte.bouton.disponible, ecarte.envoi.gardes], [true, [0]]);
  // Un poste du devis de base sans prix reste facultatif (« plus tard »).
  assert.equal(prixObligatoire(quatre.changements[3]), false);
  assert.equal(etatDeLaRelecture(positions, quatre, { ...CHOIX_VIDE, quantites: { "3": "12" } }).bouton.disponible, true);
});

test("répondre à une question sur un poste : seulement si le poste est toujours à sa place", () => {
  const question: EtatConsigne = { etat: "question", jobId: "j", consigne: "En zinc", portee: { sorte: "poste", rang: 5 }, posteVise: "Chéneau en inox", question: "Naturel ou prépatiné ?", choix: [], resume: "", nonFait: [] };
  assert.equal(refusDeLaReponse(question, (r) => (r === 5 ? "Chéneau en inox" : null)), null);
  // Le poste 3 retiré et enregistré : au rang 6, l'ancien poste 7.
  assert.equal(refusDeLaReponse(question, (r) => (r === 5 ? "Descente en inox" : null)), POSTE_CHANGE);
  assert.equal(refusDeLaReponse(question, (r) => (r === 5 ? " Chéneau en inox  " : null)), null, "espaces des bords");
  assert.equal(refusDeLaReponse(question, () => null), POSTE_CHANGE);
  assert.equal(POSTE_CHANGE, "Le poste a changé : redonnez votre demande.");
  // Une question sur tout le devis : rien à vérifier.
  assert.equal(refusDeLaReponse({ ...question, portee: { sorte: "devis" }, posteVise: null }, () => null), null);
});

test("version dépassée (devis enregistré dans un autre onglet) : la page se relit, puis la même demande repart, une seule fois", () => {
  const refus = { error: "Le devis a été modifié entre-temps : rechargez la page. Rien n'a été enregistré.", versionDepassee: true };
  // Premier refus : relire, puis relancer ; refusé encore après la relance : le dire (jamais de boucle).
  assert.equal(suiteDuRefus(refus, false), "relire");
  assert.equal(suiteDuRefus(refus, true), "dire");
  // Tout autre refus se dit tel quel.
  assert.equal(suiteDuRefus({ error: "L'IA prépare déjà une proposition pour ce devis : attendez-la, ou annulez-la." }, false), "dire");
  // La relance part dès que l'écran a pris une version plus récente que celle refusée.
  assert.equal(suiteDeLaRelecture({ versionRefusee: 4, versionEcran: 4, ecouleMs: 300 }), "attendre");
  assert.equal(suiteDeLaRelecture({ versionRefusee: 4, versionEcran: 5, ecouleMs: 300 }), "relancer");
  assert.equal(suiteDeLaRelecture({ versionRefusee: 4, versionEcran: 6, ecouleMs: 20_000 }), "relancer");
  // Rien de relu au bout du délai : la phrase dit de recharger.
  assert.equal(suiteDeLaRelecture({ versionRefusee: 4, versionEcran: 4, ecouleMs: RELECTURE_DU_DEVIS_MS }), "abandonner");
  assert.match(DEVIS_PAS_RELU, /rechargez la page/);
  assert.match(DEVIS_RELU_ENCORE_CHANGE, /Touchez de nouveau/);
  // Une saisie de cet onglet pas enregistrée qui entre en conflit : jamais écrasée ; la marche à suivre en clair.
  const conflit = refusAvantLaDemande({ sorte: "conflit", texte: "Ce devis a été changé ailleurs." });
  assert.match(conflit, /autre onglet ou un autre appareil/);
  assert.match(conflit, /touchez « Recharger » en haut du devis/);
  assert.match(conflit, /vos derniers changements ici seront perdus/);
  assert.equal(refusAvantLaDemande({ sorte: "a_corriger", texte: "Le poste 3 n'a pas de quantité." }), "Le poste 3 n'a pas de quantité. Puis touchez de nouveau le bouton : rien n'est parti.");
  assert.match(refusAvantLaDemande({ sorte: "en_cours" }), /s'enregistre/);
});

test("une entrée qui ouvre une autre demande en attente : la phrase en tête, avec le mot juste ; la même demande : rien à dire", () => {
  const pourLePoste6: Portee = { sorte: "poste", rang: 5 };
  const prete: EtatConsigne = { etat: "prete", jobId: "j", ...D, consigne: "x", proposition: quatre, devisChange: false };
  assert.equal(avisDeLEntree(prete, { sorte: "ajout" }), "Une proposition attend déjà. Appliquez-la ou annulez-la d'abord.");
  assert.equal(avisDeLEntree(prete, pourLePoste6), "Une proposition attend déjà. Appliquez-la ou annulez-la d'abord.");
  assert.equal(avisDeLEntree(prete, { sorte: "devis" }), null);
  assert.match(avisDeLEntree({ ...prete, devisChange: true }, { sorte: "ajout" }) ?? "", /ne vaut plus\. Refaites-la ou annulez-la d'abord\./);
  const question: EtatConsigne = { etat: "question", jobId: "j", ...D, consigne: "x", question: "?", choix: [], resume: "", nonFait: [] };
  assert.equal(avisDeLEntree(question, { sorte: "ajout" }), "Une question de l'IA attend déjà. Répondez-y ou annulez-la d'abord.");
  const travail: EtatConsigne = { etat: "en_cours", jobId: "j", consigne: "x", portee: pourLePoste6, posteVise: "Plinthe", depuis: "" };
  assert.equal(avisDeLEntree(travail, { sorte: "devis" }), "L'IA prépare déjà une autre demande. Attendez-la ou arrêtez-la d'abord.");
  assert.equal(avisDeLEntree(travail, pourLePoste6), null);
  assert.notEqual(avisDeLEntree(travail, { sorte: "poste", rang: 2 }), null);
  // Rien n'attend (une proposition appliquée, un échec) : la saisie, sans phrase.
  assert.equal(avisDeLEntree({ etat: "echec", jobId: "j", ...D, consigne: "x", erreur: "e" }, { sorte: "ajout" }), null);
  assert.equal(avisDeLEntree({ etat: "aucune" }, { sorte: "ajout" }), null);
  assert.equal(memePortee({ sorte: "poste", rang: 1 }, { sorte: "poste", rang: 1 }), true);
  assert.equal(memePortee({ sorte: "poste", rang: 1 }, { sorte: "poste", rang: 2 }), false);
});

test("la carte du haut dit pour quoi est la demande ; une proposition dépassée « ne vaut plus », que l'IA ait fini ou non", () => {
  const poste: Portee = { sorte: "poste", rang: 5 };
  const ajout: Portee = { sorte: "ajout" };
  const enCours = (portee: Portee): EtatConsigne => ({ etat: "en_cours", jobId: "j", consigne: "x", portee, posteVise: null, depuis: "" });
  assert.equal(carteDuHaut(enCours(poste))?.texte, "L'IA prépare vos changements pour le poste 6. Rien ne change dans le devis tant que vous n'avez pas dit oui.");
  assert.equal(carteDuHaut(enCours(ajout))?.texte, "L'IA prépare vos changements pour des postes à ajouter. Rien ne change dans le devis tant que vous n'avez pas dit oui.");
  assert.equal(carteDuHaut(enCours({ sorte: "devis" }))?.texte, "L'IA prépare vos changements. Rien ne change dans le devis tant que vous n'avez pas dit oui.");
  const prete: EtatConsigne = { etat: "prete", jobId: "j", consigne: "x", portee: poste, posteVise: null, proposition: quatre, devisChange: false };
  assert.equal(carteDuHaut(prete)?.texte, "L'IA a préparé vos changements pour le poste 6 : 2 postes changent, 2 s'ajoutent.");
  assert.equal(carteDuHaut({ ...prete, devisChange: true })?.texte, "Le devis a changé depuis cette proposition pour le poste 6 : elle ne vaut plus.");
  assert.equal(carteDuHaut({ ...prete, portee: { sorte: "devis" }, devisChange: true })?.texte, PROPOSITION_PERIMEE);
  assert.equal(PROPOSITION_PERIMEE, "Le devis a changé depuis cette proposition : elle ne vaut plus.");
  assert.doesNotMatch(PROPOSITION_PERIMEE, /pendant que/);
  assert.equal(carteDuHaut({ etat: "question", jobId: "j", consigne: "x", portee: ajout, posteVise: null, question: "?", choix: [], resume: "", nonFait: [] })?.texte, "Votre demande pour des postes à ajouter : l'IA vous pose une question avant de changer le devis.");
  assert.equal(carteDuHaut({ etat: "sans_effet", jobId: "j", consigne: "x", portee: poste, posteVise: null, resume: "", nonFait: [] })?.texte, "Votre demande pour le poste 6 : l'IA n'a rien trouvé à changer.");
  assert.equal(carteDuHaut({ etat: "echec", jobId: "j", consigne: "x", portee: poste, posteVise: null, erreur: "e" })?.texte, "L'IA n'a pas pu préparer vos changements pour le poste 6.");
  assert.equal(pourQuoi(null), "");
});

test("après une question : la demande de départ, puis la réponse ; « Changer la demande » reprend les deux", () => {
  assert.deepEqual(demandeEtReponse({ consigne: "Les plinthes", depart: "Retirez ce qui est en option" }), { demande: "Retirez ce qui est en option", reponse: "Les plinthes" });
  assert.deepEqual(demandeEtReponse({ consigne: "Tout en zinc", depart: null }), { demande: "Tout en zinc", reponse: null });
  assert.deepEqual(demandeEtReponse({ consigne: "Tout en zinc" }), { demande: "Tout en zinc", reponse: null });
  assert.equal(demandeAReecrire({ consigne: "Les plinthes", depart: "Retirez ce qui est en option" }), "Retirez ce qui est en option. Les plinthes");
  assert.equal(demandeAReecrire({ consigne: "Tout en zinc" }), "Tout en zinc");
});

test("une option : la carte le dit ; l'en-tête et le pied comptent les prix à donner de la même façon", () => {
  // La plinthe est une option chiffrée qui perd son prix (prix d'option à donner) ; le carrelage perd le sien (devis de base).
  const avecOption = [postes[0], { ...postes[1], option: true }];
  const pages = positionsDeLaPage(avecOption);
  const lu0 = lireLaReponse(
    {
      resume: "r",
      question: "",
      non_fait: [],
      changements: [
        { ...vide, action: "modifier", poste: 1, designation: "Carrelage sur plots", article: "aucun", raison: "Sur plots." },
        { ...vide, action: "modifier", poste: 2, designation: "Plinthe en pierre", article: "aucun", raison: "Pierre." },
      ],
    },
    pages,
    bibliotheque,
  );
  assert.ok(!("error" in lu0));
  const issue0 = calculerLaProposition({ positions: pages, version: 3, empreinte: "e", consigne: "x" }, lu0);
  assert.ok(issue0.etat === "prete");
  const p = issue0.proposition;
  assert.deepEqual(p.changements.map(phraseDOption), [null, "En option : pas compté dans le total."]);
  assert.deepEqual(prixEncoreADonner(p.changements), { base: 1, options: 1 });
  // L'en-tête et le pied : le même compte, l'option dite à part (avant : « 2 prix à donner » en haut, « le prix » en bas).
  assert.deepEqual(pastillesDeLaRelecture(p.changements), ["2 prix à donner, dont 1 d'option"]);
  const relecture = etatDeLaRelecture(pages, p, CHOIX_VIDE);
  assert.equal(ceQueLeTotalNeComptePas(relecture.totaux, 0, prixEncoreADonner(p.changements, CHOIX_VIDE).options), "sans les 2 prix à donner, dont 1 d'option");
  // Le prix de l'option tapé : il ne compte plus.
  const tape = { ...CHOIX_VIDE, prix: { "1": "45" } };
  assert.deepEqual(prixEncoreADonner(p.changements, tape), { base: 1, options: 0 });
  assert.equal(ceQueLeTotalNeComptePas(etatDeLaRelecture(pages, p, tape).totaux, 0, 0), "sans le prix à donner");
  // L'option décochée : seul le prix du devis de base reste.
  assert.deepEqual(prixEncoreADonner(p.changements, { ...CHOIX_VIDE, ecartes: [1] }), { base: 1, options: 0 });
  // Seulement des options sans prix.
  assert.equal(texteDesPrixADonner({ base: 0, options: 2 }), "2 prix d'option à donner");
  assert.equal(ceQueLeTotalNeComptePas({ ...relecture.totaux, missing: 0 }, 0, 1), "sans le prix d'option à donner");
  assert.equal(texteDesPrixADonner({ base: 0, options: 0 }), null);
  // Devenir une option, ou un ajout en option : la carte le dit.
  const devient = proposer([{ ...vide, action: "modifier", poste: 2, option: "oui", raison: "Choix du client." }]);
  assert.deepEqual(devient.changements.map(phraseDOption), ["Devient une option : pas comptée dans le total."]);
  const lue = lireLaReponse(
    {
      resume: "r",
      question: "",
      non_fait: [],
      changements: [
        { ...vide, action: "modifier", poste: 2, article: "P2", raison: "Gamme supérieure." },
        { ...vide, action: "ajouter", poste: 2, designation: "Profilé inox", quantite: 8, quantite_vient_de: "postes", unite: "m", article: "P2", option: "oui", raison: "Assorti." },
      ],
    },
    positionsDeLaPage(avecOption),
    bibliotheque,
  );
  assert.ok(!("error" in lue));
  const issue = calculerLaProposition({ positions: positionsDeLaPage(avecOption), version: 3, empreinte: "e", consigne: "x" }, lue);
  assert.ok(issue.etat === "prete");
  assert.deepEqual(issue.proposition.changements.map(phraseDOption), ["En option : pas compté dans le total.", "En option : pas compté dans le total."]);
});

test("un échec : sans code technique, la demande gardée", () => {
  assert.deepEqual(phraseDeLEchec(IA_NE_REPOND_PAS), { titre: "L'IA ne répond pas pour le moment.", suite: "Votre demande est gardée : touchez « Réessayer ». Rien n'a été modifié." });
  assert.deepEqual(phraseDeLEchec("Réponse illisible de l'IA : réessayez."), { titre: "L'IA n'a pas pu préparer vos changements.", suite: "Réponse illisible de l'IA : réessayez. Rien n'a été modifié." });
});
