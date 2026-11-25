import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { PriceItem } from "@/estimates/library";
import { calculerLaProposition, lireLaReponse, type Proposition } from "@/quotes/consigne";
import type { EtatConsigne } from "@/quotes/consigne-serveur";
import { BoutonIA, OptionIA } from "./bouton-ia";
import { CHOIX_VIDE, etatDeLaRelecture, phaseDeLaConsigne, positionsDeLaPage, RAISON_LECTURE, type Choix } from "./consigne-ecran";
import { CarteConsigneColonne, CarteEtatConsigne, LigneRevenir, ListeDesChangements, PanneauConsigne, type Consigne } from "./consigne-vue";
import type { PosteServeur } from "./types";

// « Modifier avec l'IA » rendu sans navigateur : les cartes de la relecture (avant/après, pastilles, cases, champs de quantité et
// de prix), la carte du haut, la ligne « Revenir », le panneau et la carte de la colonne, et les entrées (grisées, absentes).

const p = (plus: Partial<PosteServeur>): PosteServeur => ({
  cfc: "281.6", designation: "x", quantity: 1, unit: "m2", unitPrice: 50, option: false, ia: false, confiance: null, source: null, note: null, modifie: false, lie: false, prixBibliotheque: null, question: null, ...plus,
});
const postes = [p({ designation: "Chéneau demi-rond inox, développement 333 mm", quantity: 24, unit: "m", unitPrice: 96 }), p({ designation: "Talon de chéneau inox", quantity: 4, unit: "pce", unitPrice: 32 })];
const positions = positionsDeLaPage(postes);
const bibliotheque = [{ id: "z1", cfc: "301", designation: "Chéneau demi-rond zinc dév. 333", unit: "m", unit_price: 68.5 }] as PriceItem[];
const vide = { designation: "", quantite: 0, quantite_vient_de: "aucune", unite: "", cfc: "", article: "", option: "inchange" };

function proposition(): Proposition {
  const lue = lireLaReponse(
    {
      resume: "r",
      question: "",
      non_fait: ["Pas de talon en zinc dans votre bibliothèque : son prix est à donner."],
      changements: [
        { ...vide, action: "modifier", poste: 1, designation: "Chéneau demi-rond zinc-titane, développement 333 mm", article: "P1", raison: "En zinc." },
        { ...vide, action: "modifier", poste: 2, designation: "Talon de chéneau zinc", article: "aucun", raison: "En zinc." },
        { ...vide, action: "ajouter", poste: 2, designation: "Crochets de chéneau zinc", quantite: 0, quantite_vient_de: "aucune", unite: "pce", article: "aucun", option: "non", raison: "Ils manquaient." },
      ],
    },
    positions,
    bibliotheque,
  );
  if ("error" in lue) throw new Error(lue.error);
  const issue = calculerLaProposition({ positions, version: 1, empreinte: "e", consigne: "Tout en zinc" }, lue);
  if (issue.etat !== "prete") throw new Error(issue.etat);
  return issue.proposition;
}

/** Un état de l'écran, comme le rendrait useConsigne (les gestes ne font rien ici). */
function consigne(etat: EtatConsigne, plus: Partial<Consigne> = {}, choix: Choix = CHOIX_VIDE): Consigne {
  const rien = () => {};
  const phase = phaseDeLaConsigne(etat, false);
  return {
    etat,
    phase,
    portee: { sorte: "devis" },
    entree: { sorte: "devis" },
    ouvert: true,
    enCours: false,
    erreur: null,
    texte: "",
    setTexte: rien,
    reponse: "",
    setReponse: rien,
    choix,
    setChoix: rien,
    relecture: etat.etat === "prete" ? etatDeLaRelecture(positions, etat.proposition, choix) : null,
    ecartee: null,
    ouvrir: rien,
    voir: rien,
    fermer: rien,
    lancer: rien,
    repondre: rien,
    refaire: rien,
    changerLaDemande: rien,
    annuler: rien,
    ecarter: rien,
    appliquer: rien,
    revenir: rien,
    porteeConnue: true,
    dansLaColonne: false,
    ...plus,
  } as Consigne;
}

const texte = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

test("relecture : avant/après mot à mot, « Votre bibliothèque », prix et quantité à donner, une case « Garder » par changement", () => {
  const prop = proposition();
  const html = renderToStaticMarkup(createElement(ListeDesChangements, { c: consigne({ etat: "prete", jobId: "j", consigne: "Tout en zinc", proposition: prop, devisChange: false }), proposition: prop }));
  const t = texte(html);
  assert.match(html, /<del[^>]*>.*inox,<\/del>/);
  assert.match(html, /<ins[^>]*>.*zinc-titane,<\/ins>/);
  assert.match(t, /Votre bibliothèque : Chéneau demi-rond zinc dév\. 333/);
  assert.match(t, /24 m × 96\.00 68\.50 = 1'644\.00/);
  assert.match(t, /Prix à donner/);
  assert.match(t, /Quantité à donner/);
  // La quantité d'un poste ajouté se tape ici ; le prix à donner peut s'y taper (facultatif).
  assert.match(html, /<label for="consigne-quantite-2"[^>]*>Quantité en pce<\/label>/);
  assert.match(html, /<label for="consigne-prix-1"[^>]*>Prix CHF la pièce \(facultatif\)<\/label>/);
  assert.equal((html.match(/role="checkbox"/g) ?? []).length, 3);
  assert.match(t, /Garder ce changement/);
  assert.match(t, /Garder cet ajout/);
  // 44 px au moins : les cases et les champs.
  assert.match(html, /role="checkbox" aria-checked="true" class="flex min-h-14/);
  assert.match(html, /id="consigne-quantite-2" inputMode="decimal"[^>]*class="w-full min-h-12/);
});

test("relecture décochée : la carte le dit, sans ses champs ; un prix tapé entre dans le calcul de la carte", () => {
  const prop = proposition();
  const etat: EtatConsigne = { etat: "prete", jobId: "j", consigne: "Tout en zinc", proposition: prop, devisChange: false };
  const decoche = texte(renderToStaticMarkup(createElement(ListeDesChangements, { c: consigne(etat, {}, { ...CHOIX_VIDE, ecartes: [2] }), proposition: prop })));
  assert.match(decoche, /Pas ajouté/);
  assert.doesNotMatch(decoche, /Quantité en pce/);
  const tape = texte(renderToStaticMarkup(createElement(ListeDesChangements, { c: consigne(etat, {}, { ...CHOIX_VIDE, prix: { "1": "21" } }), proposition: prop })));
  assert.match(tape, /4 pce × 32\.00 21\.00 = 84\.00/);
});

test("le panneau de la relecture : son titre, le nouveau total et « avant », « Appliquer » indisponible avec sa raison", () => {
  const prop = proposition();
  const etat: EtatConsigne = { etat: "prete", jobId: "j", consigne: "Tout en zinc", proposition: prop, devisChange: false };
  const html = renderToStaticMarkup(createElement(PanneauConsigne, { c: consigne(etat), ouvert: true }));
  const t = texte(html);
  assert.match(t, /Vérifiez les changements/);
  assert.match(t, /« Tout en zinc »/);
  assert.match(t, /2 postes changent, 1 s'ajoute\./);
  assert.match(t, /Ce que l'IA n'a pas fait/);
  assert.match(t, /Nouveau total TVA comprise/);
  assert.match(t, /avant : /);
  assert.match(t, /Donnez la quantité de « Crochets de chéneau zinc » ou décochez ce poste\./);
  assert.match(html, /<button type="button" disabled=""[^>]*>Appliquer les 3 changements<\/button>/);
  // La quantité donnée : « Appliquer » se libère.
  const libre = renderToStaticMarkup(createElement(PanneauConsigne, { c: consigne(etat, {}, { ...CHOIX_VIDE, quantites: { "2": "12" } }), ouvert: true }));
  assert.doesNotMatch(libre, /disabled=""[^>]*>Appliquer/);
});

test("chaque état a son contenu et ses boutons : travail, question, devis changé, rien à changer, échec", () => {
  const prop = proposition();
  const rendre = (etat: EtatConsigne, plus: Partial<Consigne> = {}) => texte(renderToStaticMarkup(createElement(PanneauConsigne, { c: consigne(etat, plus), ouvert: true })));
  const travail = rendre({ etat: "en_cours", jobId: "j", consigne: "Tout en zinc", depuis: "" });
  assert.match(travail, /L'IA relit vos postes et cherche vos prix…/);
  assert.match(travail, /Rien ne change tant que vous n'avez pas dit oui/);
  assert.match(travail, /Fermer, l'IA continue/);
  assert.match(travail, /Arrêter l'IA/);
  const question = rendre({ etat: "question", jobId: "j", consigne: "Tout en zinc", question: "Zinc naturel ou prépatiné ?", resume: "", nonFait: [] }, { phase: "question" });
  assert.match(question, /L'IA vous demande Zinc naturel ou prépatiné \?/);
  assert.match(question, /Envoyer ma réponse/);
  const perimee = rendre({ etat: "prete", jobId: "j", consigne: "Tout en zinc", proposition: prop, devisChange: true }, { phase: "perimee" });
  assert.match(perimee, /Le devis a changé pendant que l'IA travaillait/);
  assert.match(perimee, /Refaire avec la même demande/);
  const rien = rendre({ etat: "sans_effet", jobId: "j", consigne: "Tout en zinc", resume: "Aucun poste en inox.", nonFait: [] }, { phase: "sans_effet" });
  assert.match(rien, /L'IA n'a rien trouvé à changer\. Aucun poste en inox\./);
  assert.match(rien, /Changer la demande/);
  const echec = rendre({ etat: "echec", jobId: "j", consigne: "Tout en zinc", erreur: "Erreur du service d'IA (500) : réessayez." }, { phase: "echec" });
  assert.match(echec, /L'IA n'a pas pu préparer vos changements\. Erreur du service d'IA \(500\) : réessayez\. Rien n'a été modifié\./);
  assert.match(echec, /Réessayer/);
  assert.doesNotMatch(rendre({ etat: "echec", jobId: "j", consigne: "x", erreur: "e" }, { phase: "echec", porteeConnue: false }), /Réessayer/);
  // La saisie : « Préparer les changements » indisponible tant que la demande est vide, et la phrase de rappel.
  const saisie = renderToStaticMarkup(createElement(PanneauConsigne, { c: consigne({ etat: "aucune" }), ouvert: true }));
  assert.match(saisie, /disabled=""[^>]*>Préparer les changements/);
  assert.match(texte(saisie), /Dites ce qu'il faut changer, comme à un collègue\./);
  assert.match(texte(saisie), /sans prix connu, elle met « prix à donner »/);
});

test("la carte du haut, la ligne « Revenir » (tant que rien n'a changé depuis) et la carte de la colonne", () => {
  const prop = proposition();
  const pret = texte(renderToStaticMarkup(createElement(CarteEtatConsigne, { c: consigne({ etat: "prete", jobId: "j", consigne: "x", proposition: prop, devisChange: false }) })));
  assert.match(pret, /L'IA a préparé vos changements : 2 postes changent, 1 s'ajoute\. Voir les changements/);
  assert.equal(renderToStaticMarkup(createElement(CarteEtatConsigne, { c: consigne({ etat: "aucune" }) })), "");
  const appliquee: EtatConsigne = { etat: "appliquee", jobId: "j", consigne: "Tout en zinc", proposition: prop, version: 4, defaisable: true };
  assert.match(texte(renderToStaticMarkup(createElement(LigneRevenir, { c: consigne(appliquee), versionEcran: 4 }))), /Revenir au devis d'avant les changements de l'IA/);
  assert.equal(renderToStaticMarkup(createElement(LigneRevenir, { c: consigne(appliquee), versionEcran: 5 })), "", "le devis a changé depuis");
  assert.equal(renderToStaticMarkup(createElement(LigneRevenir, { c: consigne({ ...appliquee, defaisable: false }), versionEcran: 4 })), "");
  const colonne = texte(renderToStaticMarkup(createElement(CarteConsigneColonne, { c: consigne({ etat: "prete", jobId: "j", consigne: "Tout en zinc", proposition: prop, devisChange: false }, { dansLaColonne: true }) })));
  assert.match(colonne, /Modifier avec l'IA/);
  assert.match(colonne, /Appliquer les 3 changements/);
  // Dans la colonne, ce que l'IA n'a pas fait se lit à gauche, avec les changements : la colonne reste courte.
  assert.doesNotMatch(colonne, /Ce que l'IA n'a pas fait/);
});

test("les entrées : grisées avec leur raison pendant une lecture des plans, absentes pour un devis signé ; dans le menu en premier", () => {
  const grise = renderToStaticMarkup(createElement(BoutonIA, { dispo: { sorte: "grisee", raison: RAISON_LECTURE }, onClick: () => {} }, "Modifier avec l'IA"));
  assert.match(grise, /disabled=""/);
  assert.match(texte(grise), /L'IA lit les plans de ce devis : attendez la fin de la lecture\./);
  assert.equal(renderToStaticMarkup(createElement(BoutonIA, { dispo: { sorte: "absente" }, onClick: () => {} }, "x")), "");
  assert.match(renderToStaticMarkup(createElement(BoutonIA, { dispo: { sorte: "prete" }, onClick: () => {} }, "x")), /min-h-13/);
  assert.match(texte(renderToStaticMarkup(createElement(OptionIA, { dispo: { sorte: "prete" }, onClick: () => {} }))), /Modifier avec l'IA Dites ce qu'il faut changer : l'IA propose, vous vérifiez/);
  const ecran = readFileSync(fileURLToPath(new URL("./ecran-devis.tsx", import.meta.url)), "utf8");
  // Le menu « ⋯ » : « Modifier avec l'IA » en première ligne.
  assert.match(ecran, /titre=\{`Devis \$\{devis\.numero\}`\}>\n\s*<div className="flex flex-col gap-1">\n\s*<OptionIA/);
  // La demande part après l'enregistrement de ce qui ne l'est pas encore (la règle des autres actions de l'écran).
  assert.match(ecran, /apresEnregistrement,\n\s*executer,/);
  const vue = readFileSync(fileURLToPath(new URL("./consigne-etat.tsx", import.meta.url)), "utf8");
  assert.match(vue, /d\.apresEnregistrement\(\(\) =>\n\s*demarrer\(async \(\) => \{\n[^]*?donnerUneConsigne/);
  // L'état se relit par lireLaConsigne (lectures de tables), jamais par une fonction de la base.
  assert.doesNotMatch(vue, /\.rpc\(/);
});
