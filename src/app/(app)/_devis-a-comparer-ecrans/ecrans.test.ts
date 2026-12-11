import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { MessagesProvider } from "@/kit/message";
import { sansCommentaires } from "@/outils-de-test/sans-commentaires";
import { EcranComparaison } from "../(plein-ecran)/a-comparer/[devisId]/comparaison";
import { CarteDeLigne } from "../(plein-ecran)/a-comparer/[devisId]/ligne";
import { PanneauBrouillon, previsionDuBrouillon } from "../(plein-ecran)/a-comparer/[devisId]/panneau-brouillon";
import { PanneauPrix } from "../(plein-ecran)/a-comparer/[devisId]/panneau-prix";
import { outilsPour } from "../_coque/navigation";
import {
  adresseDuDepot,
  adresseDuDevis,
  compter,
  ecartEnMots,
  etatEnMots,
  filtrer,
  LISTE,
  motDeLaLigne,
  ordonner,
  parChapitre,
  parUniteEnMots,
  prixTape,
  quantiteEnMots,
  retourDuDepot,
  titreDuVerdict,
  uniteADemander,
} from "./ecran";
import { LIGNES_EXEMPLE, OUVERTE_AVEC_VERDICT, OUVERTE_EXEMPLE } from "./exemple-pour-essais";
import { LigneDevisRecu, verdictEnPastille } from "./ligne-devis-recu";
import { ReserveAuxAdministrateurs } from "./reserve";

// « Devis à comparer » : les écrans, rendus avec des données d'EXEMPLE écrites dans le code (« Entreprise A ») ; aucune
// lecture, aucune écriture, aucun appel d'action (ils ne partent qu'au toucher).

const routeur = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const rendre = (el: ReactElement) =>
  renderToString(createElement(AppRouterContext.Provider, { value: routeur as never }, createElement(MessagesProvider, null, el)))
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/<!-- -->/g, "");
const sansGeste = async () => null;
const ligne = (rang: number) => LIGNES_EXEMPLE.find((l) => l.rang === rang)!;

test("devis à comparer : les mots du verdict suivent la décision du patron (10 %, 25 %), l'écart exact toujours dit", () => {
  assert.equal(titreDuVerdict({ net: false, phrase: "x" }).titre, "Pas encore de verdict");
  assert.equal(titreDuVerdict({ net: true, sens: "meme_niveau", pct: -4, ecartFr: -1, prudence: false, phrase: "" }).titre, "Au même niveau, −4 %");
  assert.equal(titreDuVerdict({ net: true, sens: "plus_cher", pct: 13, ecartFr: 1, prudence: false, phrase: "" }).titre, "Vous êtes 13 % plus cher");
  assert.equal(titreDuVerdict({ net: true, sens: "beaucoup_moins_cher", pct: -31, ecartFr: -1, prudence: false, phrase: "" }).titre, "Vous êtes beaucoup moins cher, 31 %");
  assert.equal(motDeLaLigne(ligne(0)), "Plus cher, +13 %");
  assert.equal(motDeLaLigne(ligne(5)), "Au même niveau, −4 %");
  assert.equal(motDeLaLigne(ligne(1)), null);
  assert.equal(ecartEnMots(ligne(0)), "+ CHF 520.00 sur cette ligne");
  assert.equal(ecartEnMots(ligne(5)), "− CHF 30.00 sur cette ligne");
});

test("devis à comparer : les unités telles que les devis les impriment (« Pce(s) », « Pièces », « Jours »)", () => {
  assert.equal(parUniteEnMots("Pce(s)"), "la pièce");
  assert.equal(parUniteEnMots("Pièces"), "la pièce");
  assert.equal(parUniteEnMots("Jours"), "le jour");
  assert.equal(quantiteEnMots(1, "Pce(s)"), "1 pièce");
  assert.equal(quantiteEnMots(1, "Jours"), "1 jour");
  assert.equal(quantiteEnMots(19, "m"), "19 m");
});

test("devis à comparer, la liste : le verdict arrive en pastille ; sans verdict net, où il en est", () => {
  const base = { comparaisonId: "c1", partComparee: 0, sansPrix: 3, enAlerte: 0, enRapprochement: false };
  // Sans verdict : où il en est (relecture du 11.12.2026), le même compte que la comparaison.
  assert.deepEqual(verdictEnPastille({ ...base, verdict: { net: false, phrase: "x" } }), { mot: "3 lignes sans prix", ton: "neutre" });
  assert.equal(verdictEnPastille({ ...base, partComparee: 0.123, sansPrix: 1, verdict: { net: false } })?.mot, "Comparé à 12 %, 1 ligne sans prix");
  assert.equal(verdictEnPastille({ ...base, partComparee: 0.997, sansPrix: 1, verdict: { net: false } })?.mot, "Comparé à 99 %, 1 ligne sans prix", "jamais 100 % s'il en manque");
  assert.equal(verdictEnPastille({ ...base, partComparee: 0, sansPrix: 0, verdict: { net: false } })?.mot, "Pas encore de verdict");
  assert.deepEqual(verdictEnPastille({ ...base, verdict: { net: true, sens: "plus_cher", pct: 13, phrase: "x", prudence: false } }), { mot: "Plus cher, +13 %", ton: "presse" });
  assert.deepEqual(verdictEnPastille({ ...base, enRapprochement: true, verdict: { net: false, phrase: "x" } }), { mot: "Se compare…", ton: "neutre" });
  assert.equal(verdictEnPastille(undefined), null);
  assert.equal(verdictEnPastille(undefined, true)?.mot, "Votre devis cible est effacé");
});

test("devis à comparer : états, unités et nombres en mots", () => {
  assert.equal(etatEnMots(ligne(1)).mot, "Vous n'avez pas de prix");
  assert.equal(etatEnMots(ligne(3)).mot, "À comparer à la main");
  assert.equal(etatEnMots(ligne(4)).mot, "Écart très grand, à vérifier");
  assert.equal(etatEnMots(ligne(0)).mot, "Comparée");
  assert.equal(parUniteEnMots("m2"), "le m²");
  assert.equal(parUniteEnMots("pce."), "la pièce");
  assert.equal(parUniteEnMots("BOU"), "par BOU");
  assert.equal(parUniteEnMots(null), null);
  assert.equal(quantiteEnMots(4, "pce"), "4 pièces");
  assert.equal(quantiteEnMots(12.5, "m2"), "12.5 m²");
  assert.equal(prixTape("2'890"), 2890);
  assert.equal(prixTape("12,50"), 12.5);
  assert.equal(prixTape("CHF 30.–"), 30);
  assert.equal(prixTape("-3"), null);
  assert.equal(prixTape("beaucoup"), null);
  // L'unité se demande quand le devis reçu ne l'imprime pas, ou quand le moteur la suppose ; jamais pour un chapitre.
  assert.equal(uniteADemander(ligne(1)), true);
  assert.equal(uniteADemander(ligne(0)), false);
  // Le drapeau du moteur (leur.uniteSupposee), plus le texte de la raison.
  assert.equal(uniteADemander({ ...ligne(0), leur: { ...ligne(0).leur, uniteSupposee: true } }), true);
  assert.equal(uniteADemander(ligne(6)), false);
});

test("devis à comparer : « Toutes » montre tout, les vues ne cachent rien, l'ordre du devis garde les chapitres", () => {
  const c = compter(LIGNES_EXEMPLE);
  assert.deepEqual(c, { toutes: 7, sans_prix: 3, a_la_main: 1, comparees: 3 });
  assert.equal(c.sans_prix + c.a_la_main + c.comparees, c.toutes, "chaque ligne est dans une vue");
  assert.equal(filtrer(LIGNES_EXEMPLE, "toutes").length, 7);
  assert.deepEqual(filtrer(LIGNES_EXEMPLE, "sans_prix").map((l) => l.rang), [1, 2, 6]);
  assert.deepEqual(ordonner(LIGNES_EXEMPLE, "poids").map((l) => l.rang).slice(0, 2), [6, 0]);
  const groupes = parChapitre(ordonner(LIGNES_EXEMPLE, "devis"), OUVERTE_EXEMPLE.chapitres);
  assert.deepEqual(groupes.map((g) => g.titre), ["1 Fenêtres et stores", null]);
});

test("devis à comparer : les adresses ne commencent jamais par « /devis » (le proxy les rendrait au client)", () => {
  for (const a of [LISTE, adresseDuDevis("x", { c: "y", suivi: "z" }), adresseDuDepot({ chantier: "c" })]) assert.doesNotMatch(a, /^\/devis/i, a);
  assert.equal(adresseDuDevis("d1", { c: "c1" }), "/a-comparer/d1?c=c1");
  assert.deepEqual(retourDuDepot("architecte:5b1c7d2e-0a4f-4c3b-9e8d-1f2a3b4c5d6e", null), { href: "/architectes/5b1c7d2e-0a4f-4c3b-9e8d-1f2a3b4c5d6e", label: "Architecte" });
  assert.deepEqual(retourDuDepot("https://ailleurs.example", null), { href: LISTE, label: "Devis à comparer" });
});

test("devis à comparer : le menu de l'ordinateur ne montre l'entrée qu'aux administrateurs", () => {
  assert.ok(outilsPour(true).some((o) => o.href === "/a-comparer"));
  assert.ok(!outilsPour(false).some((o) => o.href === "/a-comparer"));
  const chercher = readFileSync("src/app/(app)/(coque)/chercher/page.tsx", "utf8");
  assert.match(chercher, /outilsPour\(await estAdministrateur\(\)\)/);
});

test("devis à comparer, une ligne sans prix : la case « Votre prix », « Ou choisir un de mes postes », jamais leur prix dans la case", () => {
  const html = rendre(createElement(CarteDeLigne, { l: ligne(1), geste: sansGeste, ouvrir: () => {} }));
  assert.ok(html.includes("Vous n'avez pas de prix"));
  assert.ok(html.includes("2'650.00"));
  assert.ok(html.includes("Ou choisir un de mes postes"));
  assert.ok(html.includes(">Comparer<"));
  assert.match(html, /<input[^>]*value=""/, "la case de son prix part vide");
  assert.ok(html.includes("Unité non imprimée sur le devis reçu"), "la raison du moteur, telle quelle");
  // Une proposition peu sûre se prend d'un appui.
  assert.ok(rendre(createElement(CarteDeLigne, { l: ligne(2), geste: sansGeste, ouvrir: () => {} })).includes("Prendre ce poste proposé"));
  // Un chapitre au forfait : une seule case, les autres façons derrière un lien.
  const chapitre = rendre(createElement(CarteDeLigne, { l: ligne(6), geste: sansGeste, ouvrir: () => {} }));
  assert.ok(chapitre.includes("Votre prix pour ce chapitre"));
  assert.ok(chapitre.includes("Autres façons : avec mes postes, ou depuis mon devis"));
  assert.equal((chapitre.match(/<input/g) ?? []).length, 1);
});

test("devis à comparer, une ligne en alerte : « C'est bien le même travail » ; confirmée : « Défaire »", () => {
  const alerte = rendre(createElement(CarteDeLigne, { l: ligne(4), geste: sansGeste, ouvrir: () => {} }));
  assert.ok(alerte.includes("C'est bien le même travail"));
  const confirmee = rendre(createElement(CarteDeLigne, { l: { ...ligne(4), horsVerdict: false }, geste: sansGeste, ouvrir: () => {} }));
  assert.ok(confirmee.includes("Vous avez confirmé"));
  assert.ok(confirmee.includes("Défaire"));
});

test("devis à comparer, « Donner mon prix » : ses mots jamais pré-remplis, la case « aussi dans mes prix posés » cochée d'office", () => {
  const html = rendre(createElement(PanneauPrix, { ligne: ligne(1), prixDepart: "2890", entreprise: "Menuiserie", geste: sansGeste, fermer: () => {} }));
  assert.ok(html.includes("Vos mots pour ce travail"));
  assert.ok(html.includes("Aussi dans mes prix posés, Menuiserie"));
  assert.match(html, /role="checkbox" aria-checked="true"/);
  assert.ok(html.includes("Unité de votre prix"), "l'unité se demande : le devis reçu ne l'imprime pas");
  // Leur désignation est montrée en tête du panneau, mais jamais dans une case ; leur prix n'est nulle part dans une case.
  const valeurs = [...html.matchAll(/<input[^>]*value="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(valeurs, ["2890", ""], "son prix tapé, puis ses mots vides");
  assert.ok(!valeurs.some((v) => v.includes("Porte") || v.includes("2650") || v.includes("2'650")));
});

test("devis à comparer, l'écran : verdict, signaux, vues, « Préparer mon devis » ; rien du prix d'achat", () => {
  const props = { entreprises: [{ id: OUVERTE_EXEMPLE.companyId, nom: "Menuiserie", active: true }], chantier: null, titreDuDevisCible: null };
  const sans = rendre(createElement(EcranComparaison, { ouverte: OUVERTE_EXEMPLE, ...props }));
  assert.ok(sans.includes("Pas encore de verdict : vous avez un prix pour 12 %"), "la phrase du moteur, telle quelle");
  assert.ok(!sans.includes(">Pas encore de verdict<"), "sans verdict net, pas de titre qui la redit");
  assert.ok(sans.includes("3 lignes sans prix chez vous, CHF 35'165.00 du devis reçu (86 %)"));
  assert.ok(sans.includes("Vos prix posés, Menuiserie"));
  assert.ok(sans.includes("Préparer mon devis"));
  for (const l of LIGNES_EXEMPLE) assert.ok(sans.includes(l.leur.designation), `ligne ${l.rang} montrée`);
  const avec = rendre(createElement(EcranComparaison, { ouverte: OUVERTE_AVEC_VERDICT, ...props }));
  assert.ok(avec.includes("Vous êtes 13 % plus cher"));
  assert.ok(avec.includes("Vous êtes 13 % plus cher (+ CHF 5'330.00 sur CHF 41'000.00)"));
  assert.ok(!/interne|coutParUnite|prix d'achat/i.test(sans + avec));
});

test("devis à comparer : la liste et le refus aux autres membres", () => {
  const html = rendre(
    createElement(LigneDevisRecu, {
      d: { id: "d1", libelle: "Entreprise A, 26.03.2026, fenêtres", totaux: "écart", elements: 11, monnaie: "CHF", totalHt: 17390, deposeLe: "2026-12-11", architecteId: null, architecte: null, comparaisons: [{ id: "c1", companyId: "e1", cible: "prix_poses", quoteId: null, devisEfface: false, resume: null }] },
      noms: new Map([["e1", "Menuiserie"]]),
      quand: "aujourd'hui",
    }),
  );
  assert.ok(html.includes("Entreprise A, 26.03.2026, fenêtres"));
  assert.ok(html.includes("Un total ne tombe pas juste"));
  assert.ok(html.includes("Face à Menuiserie"));
  assert.ok(html.includes("CHF 17'390.00 HT · 11 lignes · déposé aujourd'hui"), "le montant sous le libellé, qui n'est jamais coupé");
  assert.ok(html.includes('href="/a-comparer/d1?c=c1"'));
  assert.ok(rendre(createElement(ReserveAuxAdministrateurs)).includes("Réservé aux administrateurs"));
});

function lister(dossier: string): string[] {
  return readdirSync(dossier).flatMap((n) => {
    const f = join(dossier, n);
    return statSync(f).isDirectory() ? lister(f) : /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [f] : [];
  });
}

test("devis à comparer : chaque page vérifie l'administrateur ; les écrans passent par appels.ts ; les données d'exemple ne servent qu'aux essais", () => {
  const pages = [...lister("src/app/(app)/(coque)/a-comparer"), ...lister("src/app/(app)/(plein-ecran)/a-comparer")].filter((f) => f.endsWith("page.tsx"));
  assert.equal(pages.length, 4);
  for (const p of pages) assert.match(readFileSync(p, "utf8"), /estAdministrateur\(\)/, p);
  const ecrans = [...lister("src/app/(app)/(coque)/a-comparer"), ...lister("src/app/(app)/(plein-ecran)/a-comparer"), ...lister("src/app/(app)/_devis-a-comparer-ecrans")];
  for (const f of ecrans) {
    const code = sansCommentaires(f, readFileSync(f, "utf8"));
    if (!f.endsWith("appels.ts")) assert.doesNotMatch(code, /_devis-a-comparer\/actions["']/, f);
    if (!f.endsWith("exemple-pour-essais.ts")) assert.doesNotMatch(code, /exemple-pour-essais/, f);
  }
});

test("devis à comparer : son devis cible effacé, la comparaison se lit seulement (aucun geste, ni « Préparer mon devis », ni « Changer »)", () => {
  const props = { entreprises: [{ id: OUVERTE_EXEMPLE.companyId, nom: "Menuiserie", active: true }], chantier: null, titreDuDevisCible: null };
  const html = rendre(createElement(EcranComparaison, { ouverte: { ...OUVERTE_EXEMPLE, devisEfface: true }, ...props }));
  assert.ok(html.includes("Votre devis a été effacé : cette comparaison se lit seulement."));
  for (const geste of ["Préparer mon devis", ">Changer<", "Ou choisir un de mes postes", "Prendre ce poste proposé", "C'est bien le même travail", "Changer mon prix", ">Comparer<"]) {
    assert.ok(!html.includes(geste), `pas de « ${geste} »`);
  }
  assert.ok(html.includes("Voir le fichier"), "le fichier se voit toujours");
  const ligneSeule = rendre(createElement(CarteDeLigne, { l: ligne(1), lectureSeule: true, geste: sansGeste, ouvrir: () => {} }));
  assert.doesNotMatch(ligneSeule, /<input/);
});

test("devis à comparer, une ligne : « Leur prix » / « Votre prix » ; rien à comparer chez eux ; « imprimé » seulement pour un vrai rabais", () => {
  const zero = rendre(createElement(CarteDeLigne, { l: { ...ligne(6), etat: "a_la_main", leur: { ...ligne(6).leur, prix: 0, prixNet: 0, montantNet: 0 } }, geste: sansGeste, ouvrir: () => {} }));
  assert.ok(zero.includes("rien à comparer"));
  assert.ok(!zero.includes("à donner"));
  const sans = rendre(createElement(CarteDeLigne, { l: ligne(1), geste: sansGeste, ouvrir: () => {} }));
  assert.ok(sans.includes("Leur prix") && sans.includes("Votre prix") && sans.includes("à donner"));
  const arrondi = rendre(createElement(CarteDeLigne, { l: { ...ligne(0), leur: { ...ligne(0).leur, prix: 1020.4 } }, geste: sansGeste, ouvrir: () => {} }));
  assert.ok(!arrondi.includes("imprimé"), "un écart d'arrondi ne se dit pas");
  const rabais = rendre(createElement(CarteDeLigne, { l: { ...ligne(0), leur: { ...ligne(0).leur, prix: 1100 } }, geste: sansGeste, ouvrir: () => {} }));
  assert.ok(rabais.includes("imprimé 1'100.00, avant leur rabais"));
  // Le descriptif et les cotes, dès que la comparaison les rend.
  const details = rendre(createElement(CarteDeLigne, { l: { ...ligne(0), leur: { ...ligne(0).leur, numero: "3", complement: "Profil 82 mm, triple vitrage", cotes: { largeur_mm: 1200, hauteur_mm: 1400, surface_m2: 1.68 } } as never }, geste: sansGeste, ouvrir: () => {} }));
  assert.ok(details.includes("Profil 82 mm, triple vitrage"));
  assert.ok(details.includes("1'200 × 1'400 mm"));
});

test("devis à comparer, « Préparer mon devis » : il annonce ce que fera le brouillon ; sans poste ni prix, il ne propose pas de le créer", () => {
  assert.deepEqual(previsionDuBrouillon(LIGNES_EXEMPLE), { postes: 2, saisis: 1, aCompleter: 4 });
  const rien = LIGNES_EXEMPLE.map((l) => ({ ...l, etat: "sans_prix" as const, vous: null }));
  assert.deepEqual(previsionDuBrouillon(rien), { postes: 0, saisis: 0, aCompleter: 7 });
  const html = rendre(createElement(PanneauBrouillon, { comparaisonId: "c1", lignes: rien, chantier: null, entreprise: "Menuiserie", fermer: () => {} }));
  assert.ok(html.includes("Aucune ligne ne peut encore devenir un poste"));
  assert.ok(!html.includes("Créer le brouillon"));
  assert.ok(html.includes("7 lignes à compléter"));
});
