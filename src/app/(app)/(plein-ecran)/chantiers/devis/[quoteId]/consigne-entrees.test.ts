import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { PriceItem } from "@/estimates/library";
import { calculerLaProposition, lireLaReponse, type Portee, type Proposition } from "@/quotes/consigne";
import type { EtatConsigne } from "@/quotes/consigne-serveur";
import {
  accrocheDeLaSaisie,
  aEnvoyer,
  avisDeLEntree,
  carteDuHaut,
  CHOIX_VIDE,
  DEPASSE_LE_POSTE,
  entreeDeLaReecriture,
  etatDeLaRelecture,
  exemplesDeLaSaisie,
  libelleDeLaDemande,
  offreToutLeDevis,
  phaseDeLaConsigne,
  positionsDeLaPage,
  texteDuBoutonAppliquer,
  texteDuBoutonPreparer,
  titreDeLaRelecture,
  titreDeLaSaisie,
  vueDeLaDemande,
  vueDeLEtat,
} from "./consigne-ecran";
import { PanneauConsigne, titreDuPanneau, type Consigne } from "./consigne-vue";
import type { PosteServeur } from "./types";

// Corrections du 25.11.2026 : chaque entrée fait ce que demande le patron. « Ajouter avec l'IA » part sur tout le devis (titre,
// exemples et accroche gardés) ; « Changer ce poste avec l'IA » reste sur son poste, et offre « Le faire sur tout le devis »
// quand la demande va au-delà ; une ancienne demande « ajout seulement » repart sur tout le devis. Rendu sans navigateur.

const p = (plus: Partial<PosteServeur>): PosteServeur => ({
  cfc: "222", designation: "x", quantity: 1, unit: "m", unitPrice: 50, option: false, ia: false, confiance: null, source: null, note: null, modifie: false, lie: false, prixBibliotheque: null, question: null, ...plus,
});
const postes = [p({ designation: "Descente en inox Ø 100", quantity: 12, unitPrice: 80 }), p({ designation: "Chéneau en inox", quantity: 18, unitPrice: 96 })];
const positions = positionsDeLaPage(postes);
const bibliotheque = [{ id: "z1", cfc: "222", designation: "Descente zinc Ø 100", unit: "m", unit_price: 55 }, { id: "c1", cfc: "222", designation: "Crochet zinc", unit: "pce", unit_price: 9 }] as PriceItem[];
const vide = { designation: "", quantite: 0, quantite_vient_de: "aucune", unite: "", cfc: "", article: "", option: "inchange", raison: "r" };
const DEVIS: Portee = { sorte: "devis" };
const POSTE: Portee = { sorte: "poste", rang: 0 };

function proposition(changements: unknown[], portee: Portee, brut: Record<string, unknown> = {}): Proposition {
  const lue = lireLaReponse({ resume: "r", question: "", non_fait: [], changements, ...brut }, positions, bibliotheque, portee);
  if ("error" in lue) throw new Error(lue.error);
  const issue = calculerLaProposition({ positions, version: 1, empreinte: "e", consigne: "x", portee }, lue);
  if (issue.etat !== "prete") throw new Error(issue.etat);
  return issue.proposition;
}
const MODIF = { ...vide, action: "modifier", poste: 1, designation: "Descente en zinc Ø 100", article: "P1" };
const AJOUT = { ...vide, action: "ajouter", poste: 2, designation: "Crochets zinc", quantite: 6, quantite_vient_de: "consigne", unite: "pce", article: "P2", option: "non" };

const rien = () => {};
function consigne(etat: EtatConsigne, plus: Partial<Consigne> = {}): Consigne {
  return {
    etat,
    phase: phaseDeLaConsigne(etat, false),
    portee: vueDeLEtat(etat) ?? DEVIS,
    entree: { sorte: "devis" },
    ouvert: true,
    enCours: false,
    erreur: null,
    statut: null,
    avis: null,
    texte: "",
    setTexte: rien,
    reponse: "",
    setReponse: rien,
    choix: CHOIX_VIDE,
    setChoix: rien,
    relecture: etat.etat === "prete" ? etatDeLaRelecture(positions, etat.proposition, CHOIX_VIDE) : null,
    ouvrir: rien,
    voir: rien,
    fermer: rien,
    lancer: rien,
    repondre: rien,
    repondreAvec: rien,
    refaire: rien,
    offreToutLeDevis: offreToutLeDevis(etat),
    toutLeDevis: rien,
    changerLaDemande: rien,
    annuler: rien,
    ecarter: rien,
    appliquer: rien,
    revenir: rien,
    dicteeMuette: false,
    porteeConnue: true,
    dansLaColonne: false,
    ...plus,
  } as Consigne;
}
const texte = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ");
const rendre = (c: Consigne) => renderToStaticMarkup(createElement(PanneauConsigne, { c, ouvert: true }));

test("la portée envoyée par chaque entrée : « Ajouter avec l'IA » envoie tout le devis (intention « ajout »), le poste reste le poste", () => {
  assert.deepEqual(aEnvoyer({ sorte: "ajout" }), { portee: { sorte: "devis" }, intention: "ajout" });
  assert.deepEqual(aEnvoyer(DEVIS), { portee: { sorte: "devis" }, intention: null });
  assert.deepEqual(aEnvoyer({ sorte: "poste", rang: 4 }), { portee: { sorte: "poste", rang: 4 }, intention: null });
  // Jamais la portée « ajout » au serveur, quelle que soit l'entrée.
  for (const v of [DEVIS, POSTE, { sorte: "ajout" } as Portee]) assert.notEqual(aEnvoyer(v).portee.sorte, "ajout");
  // Ce que l'écran en montre : l'entrée d'où vient la demande.
  assert.deepEqual(vueDeLaDemande(DEVIS, "ajout"), { sorte: "ajout" });
  assert.deepEqual(vueDeLaDemande(DEVIS, null), DEVIS);
  assert.deepEqual(vueDeLaDemande(POSTE, "ajout"), POSTE);
  assert.equal(vueDeLEtat({ etat: "aucune" }), null);
});

test("l'entrée « Ajouter avec l'IA » garde son titre, ses exemples, et l'accroche « Ce qui manque »", () => {
  const ajout: Portee = { sorte: "ajout" };
  assert.equal(titreDeLaSaisie(ajout), "Ajouter avec l'IA");
  assert.deepEqual(exemplesDeLaSaisie(ajout), ["Il manque ", "Ajouter aussi ", "Ajouter en option "]);
  assert.equal(accrocheDeLaSaisie(ajout), "Ce qui manque");
  assert.equal(accrocheDeLaSaisie(DEVIS), "Ce qu'il faut changer");
  assert.equal(accrocheDeLaSaisie(POSTE), "Ce qu'il faut changer");
  // La demande peut changer des postes existants : ni « Préparer les ajouts » ni « Votre demande d'ajout ».
  assert.equal(texteDuBoutonPreparer(ajout), "Préparer les changements");
  assert.equal(libelleDeLaDemande(ajout), "Votre demande");
  const saisie = rendre(consigne({ etat: "aucune" }, { portee: ajout, entree: { sorte: "ajout" } }));
  assert.match(saisie, /placeholder="Ce qui manque"/);
  assert.match(texte(saisie), /Ajouter avec l'IA/);
  assert.match(texte(saisie), /Préparer les changements/);
});

test("une demande de modification depuis « Ajouter avec l'IA » : le titre et le bouton de la vérification suivent le contenu", () => {
  const changements = proposition([MODIF], DEVIS);
  const ajouts = proposition([AJOUT], DEVIS);
  const lesDeux = proposition([MODIF, AJOUT], DEVIS);
  assert.equal(titreDeLaRelecture(changements), "Vérifiez le changement");
  assert.equal(titreDeLaRelecture(lesDeux), "Vérifiez les changements");
  assert.equal(titreDeLaRelecture(ajouts), "Vérifiez l'ajout");
  assert.equal(texteDuBoutonAppliquer(DEVIS, changements.changements), "Appliquer le changement");
  assert.equal(texteDuBoutonAppliquer(DEVIS, lesDeux.changements), "Appliquer les 2 changements");
  assert.equal(texteDuBoutonAppliquer(DEVIS, ajouts.changements), "Appliquer l'ajout");
  // L'état venu de « Ajouter avec l'IA » : la vue garde l'entrée (le panneau), la carte du haut ne dit plus « pour des postes à ajouter ».
  const etat: EtatConsigne = { etat: "prete", jobId: "j", consigne: "je veux tout en zinc", portee: DEVIS, posteVise: null, intention: "ajout", proposition: changements, devisChange: false };
  const c = consigne(etat);
  assert.equal(titreDuPanneau(c), "Vérifiez le changement");
  assert.equal(carteDuHaut(etat)?.texte, "L'IA a préparé vos changements : 1 poste change.");
  const html = texte(rendre(c));
  assert.match(html, /Vérifiez le changement/);
  assert.match(html, /Appliquer le changement/);
  assert.doesNotMatch(html, /ajout/i);
  // Une autre entrée touchée pendant qu'elle attend : l'avis ; la même entrée : rien.
  assert.equal(avisDeLEntree(etat, { sorte: "ajout" }), null);
  assert.equal(avisDeLEntree(etat, DEVIS), "Une proposition attend déjà. Appliquez-la ou annulez-la d'abord.");
});

test("« Le faire sur tout le devis » : seulement quand le serveur dit que la demande sur un poste allait au-delà", () => {
  const base = { jobId: "j", consigne: "Tout en zinc", posteVise: "Descente en inox Ø 100" };
  const sansEffet = (portee: Portee, depasseLaPortee?: boolean): EtatConsigne => ({ etat: "sans_effet", ...base, portee, resume: "Votre demande vise tout le devis.", nonFait: [], depasseLaPortee });
  assert.equal(offreToutLeDevis(sansEffet(POSTE, true)), true);
  assert.equal(offreToutLeDevis(sansEffet(POSTE, false)), false);
  assert.equal(offreToutLeDevis(sansEffet(POSTE)), false);
  assert.equal(offreToutLeDevis(sansEffet(DEVIS, true)), false);
  // Une tâche d'avant « ajout seulement » : jamais « au-delà de ce poste » (il n'y a pas de poste).
  assert.equal(offreToutLeDevis(sansEffet({ sorte: "ajout" }, true)), false);
  // Une proposition (le poste visé) dont un ajout a été écarté par le code : offert, tant qu'elle vaut.
  const partielle = proposition([MODIF, AJOUT], POSTE);
  assert.equal(partielle.depasseLaPortee, true);
  const prete: EtatConsigne = { etat: "prete", ...base, portee: POSTE, proposition: partielle, devisChange: false };
  assert.equal(offreToutLeDevis(prete), true);
  assert.equal(offreToutLeDevis({ ...prete, devisChange: true }), false);
  assert.equal(offreToutLeDevis({ ...prete, proposition: proposition([MODIF], POSTE) }), false);
  assert.equal(offreToutLeDevis({ etat: "aucune" }), false);
  // Rendu : « rien à changer » sur un poste, le bouton en premier, la phrase qui dit qu'il y aura d'abord les changements.
  const rienHtml = texte(rendre(consigne(sansEffet(POSTE, true))));
  assert.ok(rienHtml.includes(DEPASSE_LE_POSTE));
  assert.match(rienHtml, /Le faire sur tout le devis Changer la demande/);
  assert.doesNotMatch(texte(rendre(consigne(sansEffet(POSTE, false)))), /Le faire sur tout le devis/);
  // La relecture partielle : le bouton sous « Ce que l'IA n'a pas fait ».
  const relecture = texte(rendre(consigne(prete)));
  assert.match(relecture, /Ce que l'IA n'a pas fait .*La demande portait sur le poste 1 : un ajout ou un retrait de poste a été écarté\..*Le faire sur tout le devis/);
  // Le geste remplace la proposition prête : la phrase le dit ; après « rien à changer », rien n'est remplacé.
  assert.match(relecture, /vous verrez d'abord les changements\. Cette proposition sera remplacée\. Le faire sur tout le devis/);
  assert.doesNotMatch(rienHtml, /sera remplacée/);
  assert.doesNotMatch(texte(rendre(consigne({ ...prete, proposition: proposition([MODIF], POSTE) }))), /Le faire sur tout le devis/);
});

test("« Changer la demande » : une ancienne demande « ajout seulement » repart sur tout le devis", () => {
  const base = { jobId: "j", consigne: "je veux tout en zinc et non en inox", posteVise: null, resume: "", nonFait: [] };
  assert.equal(entreeDeLaReecriture({ etat: "sans_effet", ...base, portee: { sorte: "ajout" } }), "devis");
  assert.equal(entreeDeLaReecriture({ etat: "sans_effet", ...base, portee: DEVIS, intention: "ajout" }), "ajout");
  assert.equal(entreeDeLaReecriture({ etat: "sans_effet", ...base, portee: DEVIS }), "devis");
  assert.equal(entreeDeLaReecriture({ etat: "sans_effet", ...base, portee: POSTE }), null);
  // « Réessayer » ou « Refaire » d'une ancienne demande « ajout » : envoyée sur tout le devis (aEnvoyer de sa vue).
  assert.deepEqual(aEnvoyer(vueDeLaDemande({ sorte: "ajout" }, null)), { portee: DEVIS, intention: "ajout" });
});

test("la dictée qui n'a pas répondu : le champ passe devant le bouton « Parler » et prend le focus du panneau", () => {
  const avant = rendre(consigne({ etat: "aucune" }));
  assert.match(texte(avant), /Ou écrivez/);
  assert.doesNotMatch(avant, /data-autofocus/);
  const apres = rendre(consigne({ etat: "aucune" }, { dicteeMuette: true }));
  assert.match(texte(apres), /Écrivez votre demande/);
  assert.match(apres, /<textarea[^>]*data-autofocus=""/);
  // La réponse à une question, sans choix : le champ aussi.
  const question: EtatConsigne = { etat: "question", jobId: "j", consigne: "x", portee: DEVIS, posteVise: null, question: "Le zinc naturel ?", choix: [], resume: "", nonFait: [] };
  assert.match(rendre(consigne(question, { phase: "question", dicteeMuette: true })), /<textarea[^>]*data-autofocus=""/);
});
