import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ChiffresDuJour, LigneChantier } from "@/chantiers/rail";
import { EnTeteNouveau, NOUVEAU_MAX, cachesParFiltre, cleDemandee, departDepuisNote, groupesParNote, lienNouveau, noteDeDepart, paginationListe, positionValable, pourDe, suiteNouveau, textePlage } from "./en-tete-nouveau";
import { LienSuite } from "./listes";

// En-tête de Nouveau (lot 13) : chaque nombre mène à sa part de la liste triée par note, et le filtre dit ce qu'il cache.

const par = { "5": 456, "4": 443, "3": 80, "2": 8, "1": 99, "0": 231 };

test("les groupes par note : leur nombre et leur place dans la liste ; la somme fait Nouveau", () => {
  const g = groupesParNote(par, 0);
  assert.deepEqual(g.map((x) => [x.texte, x.depart]), [["456 notés 5", 0], ["443 notés 4", 456], ["80 notés 3", 899], ["338 en dessous", 979]]);
  assert.equal(g.reduce((t, x) => t + x.n, 0), 1317);
  assert.equal(groupesParNote({ ...par, "5": 1 }, 2)[0].texte, "1 noté 5");
  assert.deepEqual(groupesParNote(par, 2).at(-1), { cle: "sans", texte: "2 pas encore notés", libelle: "pas notés", n: 2, noteMin: -1, depart: 1317, dn: "sans" });
  assert.deepEqual(g.map((x) => x.libelle), ["notés 5", "notés 4", "notés 3", "en dessous"]);
});

test("le filtre « 4 et 5 » cache 418 avis, « 3 et plus » 338 ; « Tout » rien", () => {
  assert.equal(cachesParFiltre(par, 4), 418);
  assert.equal(cachesParFiltre(par, 3), 338);
  assert.equal(cachesParFiltre(par, null), 0);
});

test("l'adresse de Nouveau garde le filtre, la position, le nombre de lignes et l'entreprise", () => {
  assert.equal(lienNouveau({ note: null }, null), "/chantiers?etape=nouveau");
  assert.equal(lienNouveau({ note: 4, a: 456, n: 100 }, "c1"), "/chantiers?etape=nouveau&note=4&a=456&n=100&entreprise=c1");
});

test("les notes et le retour au début restent dans le type choisi, sans proposer d'écart en bloc", () => {
  const chiffres = { nouveauParNote: par, etapes: { nouveau: 1317 } } as ChiffresDuJour;
  const html = renderToStaticMarkup(EnTeteNouveau({ type: "enquete", chiffres, noteMin: 4, entreprise: "c1", depart: 456, choisie: null }));
  assert.match(html, /Toutes les notes/);
  assert.match(html, /Revenir au début/);
  assert.doesNotMatch(html, /Écarter/);
  assert.equal(html.match(/aria-current="page"/g)?.length, 1);
  assert.deepEqual(Array.from(html.matchAll(/href="([^"]+)"/g), (m) => m[1].replaceAll("&amp;", "&")), [
    "/chantiers?etape=nouveau&type=enquete&entreprise=c1",
    "/chantiers?etape=nouveau&type=enquete&note=4&entreprise=c1",
    "/chantiers?etape=nouveau&type=enquete&note=3&entreprise=c1",
    "/chantiers?etape=nouveau&type=enquete&note=4&entreprise=c1",
  ]);
});

test("les positions distinguent les types, les entreprises et les listes ; seule Nouveau tient compte de la note", () => {
  const ancienne = pourDe(null, 4);
  assert.equal(ancienne, pourDe(null, 4, null, null));
  const actuel = pourDe(null, 4, "enquete");
  assert.notEqual(actuel, pourDe(null, 4, "appel_offres"));
  assert.notEqual(actuel, pourDe(null, 4, "enquete", "clos"));
  assert.notEqual(actuel, pourDe("c1", 4, "enquete"));
  assert.equal(positionValable({ a: 456, n: 50, apres: null }, ancienne, actuel), false);
  assert.equal(pourDe(null, 4, "enquete", "clos"), pourDe(null, null, "enquete", "clos"));
  assert.notEqual(pourDe(null, 4, "enquete", "clos"), pourDe(null, 4, "enquete", "ecarte"));
});

test("après une clé, le retour au début reste accessible même si le détail par note manque", () => {
  const chiffres = { nouveauParNote: null } as ChiffresDuJour;
  const html = renderToStaticMarkup(EnTeteNouveau({ type: "appel_offres", chiffres, noteMin: 3, entreprise: "e1", depart: 0, reprise: true, choisie: null }));
  assert.match(html, /Revenir au début/);
  assert.match(html, /href="\/chantiers\?etape=nouveau&amp;type=appel_offres&amp;note=3&amp;entreprise=e1"/);
  assert.doesNotMatch(html, /Filtre de note/);
});

test("la suite annonce combien de lignes vont s'ajouter seulement quand le nombre est connu", () => {
  const href = "/chantiers?liste=clos&type=enquete";
  const lien = (reste: number | null, repli = false) => renderToStaticMarkup(LienSuite({ dans: "autre", suite: { href, reste, repli } }));
  assert.match(lien(84), /Voir la suite \(50 de plus sur 84\)/);
  assert.match(lien(7), /Voir la suite \(7 de plus\)/);
  assert.match(lien(1), /Voir le dernier/);
  assert.match(lien(null, true), /href="\/chantiers\?liste=clos&amp;type=enquete#autre-plage"[^>]*>Voir la suite<\/a>/);
});

test("une note de départ est remplacée par la position rendue avec les lignes, y compris dans le lien suivant", () => {
  const pour = pourDe("c1", 4, "appel_offres");
  const { suite, plage } = paginationListe(
    { apres: 456, total: 899, lignes: new Array<LigneChantier>(50), suite: true, suiteCle: "n506" },
    { liste: null, entreprise: "c1", filtres: { type: "appel_offres", note: 4 }, pour, n: 50, apresCle: null, positionCle: null },
  );
  assert.deepEqual(plage, { de: 457, a: 506, total: 899 });
  assert.equal(suite?.reste, 393);
  assert.deepEqual(Object.fromEntries(new URL(suite!.href, "http://x").searchParams), {
    etape: "nouveau", type: "appel_offres", note: "4", entreprise: "c1", a: "456", n: "100", pour,
  });
});

test("une autre liste dépasse 2 500 avis par pages de 50 puis par clé, sans perdre les filtres ni proposer de suite fictive", () => {
  const pour = pourDe("c1", 3, "enquete", "clos");
  const options = { liste: "clos", entreprise: "c1", filtres: { type: "enquete", note: 3 }, pour } as const;
  const debut = { total: 2567, apres: 0, suite: true };
  let apresCle: string | null = null;
  let positionCle: number | null = null;
  for (let i = 0; i < 5; i++) {
    for (let n = 50; n <= 500; n += 50) {
      const cle = `cle-suite-${500 * i + n}`;
      const page = { ...debut, lignes: new Array<LigneChantier>(n), suiteCle: cle };
      const { suite, plage } = paginationListe(page, { ...options, n, apresCle, positionCle });
      assert.ok(suite);
      const params = new URL(suite.href, "http://x").searchParams;
      assert.equal(params.get("type"), "enquete");
      assert.equal(params.get("entreprise"), "c1");
      assert.equal(params.get("note"), "3");
      assert.equal(params.get("liste"), "clos");
      assert.equal(params.get("pour"), pour);
      assert.equal(params.get("n"), n === 500 ? null : String(n + 50));
      assert.equal(params.get("apres"), n === 500 ? cle : apresCle);
      assert.equal(suite.repli, n === 500);
      assert.equal(suite.reste, i > 0 ? null : 2567 - n);
      assert.deepEqual(plage, i > 0 ? { de: i * 500 + 1, a: i * 500 + n, total: 2567 } : null);
      apresCle = params.get("apres");
      positionCle = Number(params.get("p")) || null;
    }
  }
  assert.equal(positionCle, 2501);
  assert.deepEqual(paginationListe({ ...debut, lignes: new Array<LigneChantier>(67), suite: false }, { ...options, n: 100, apresCle, positionCle }), {
    plage: { de: 2501, a: 2567, total: 2567 }, suite: null,
  });
});

// Parcours complet de Nouveau pour une entreprise, « Voir la suite » après « Voir la suite », comme la base le fait (suite par
// clé, migration 270000) : une page = les avis encore dans la liste après la clé de place, dans l'ordre (fixe pour une
// entreprise : la note d'un avis ne change pas quand on décide les autres) ; la clé rendue est la place de la dernière ligne
// lue. Entre deux clics, des avis sont décidés ici et ailleurs : chaque avis resté est vu, aucun n'est sauté ni revu. En
// « Toutes », la note de tri d'un avis peut changer (meilleure note restante) : ce test ne le promet pas pour « Toutes ».
function parcourir(total: number, ecarterTous: number, ailleursTous: number, nDepart = 50) {
  const ordre = Array.from({ length: total }, (_, i) => `a${i}`);
  const place = new Map(ordre.map((id, i) => [id, i]));
  const decides = new Set<string>();
  const vusParFenetre = new Map<string, Set<string>>();
  let etat: { a: number; apres: string | null; n: number } = { a: 0, apres: null, n: nDepart };
  for (let tour = 0; tour < 2000; tour++) {
    const restants = ordre.filter((id) => !decides.has(id));
    const debut = etat.apres ? restants.filter((id) => place.get(id)! > place.get(etat.apres!)!) : restants.slice(etat.a);
    const lues = debut.slice(0, Math.min(etat.n, NOUVEAU_MAX));
    if (lues.length === 0) break;
    const fenetre = etat.apres ?? `a=${etat.a}`;
    vusParFenetre.set(fenetre, new Set([...(vusParFenetre.get(fenetre) ?? []), ...lues]));
    // Le patron décide un avis sur ecarterTous dans la fenêtre ; ailleurs, d'autres décident un avis sur ailleursTous.
    lues.filter((_, i) => i % ecarterTous === 0).slice(0, 5).forEach((id) => decides.add(id));
    restants.filter((_, i) => (i + tour) % ailleursTous === 0).slice(0, 3).forEach((id) => decides.add(id));
    if (debut.length <= lues.length) break;
    etat = suiteNouveau({ a: etat.a, apres: etat.apres, n: etat.n, lues: lues.length, suiteCle: lues[lues.length - 1] });
  }
  const vus = new Set([...vusParFenetre.values()].flatMap((v) => [...v]));
  // Un même avis dans deux fenêtres différentes (deux clés de départ) : revu.
  const fenetres = [...vusParFenetre.values()];
  const revus = ordre.filter((id) => fenetres.filter((f) => f.has(id)).length > 1);
  return { restants: ordre.filter((id) => !decides.has(id)), vus, revus };
}

test("Nouveau d'une entreprise parcouru en entier, des avis décidés ici et ailleurs : chaque avis restant vu, aucun sauté ni revu", () => {
  for (const [ici, ailleurs] of [[9, 97], [7, 41], [13, 400]]) {
    const { restants, vus, revus } = parcourir(1317, ici, ailleurs);
    assert.deepEqual(restants.filter((id) => !vus.has(id)), [], `aucun avis sauté (${ici}, ${ailleurs})`);
    assert.deepEqual(revus, [], `aucun avis revu d'une fenêtre à l'autre (${ici}, ${ailleurs})`);
  }
});

test("la suite : sous 500 lignes la page s'allonge du même départ ; au-delà, elle repart de la clé de la dernière ligne lue", () => {
  assert.deepEqual(suiteNouveau({ a: 0, apres: null, n: 450, lues: 450, suiteCle: "k450" }), { a: 0, apres: null, n: 500 });
  assert.deepEqual(suiteNouveau({ a: 0, apres: null, n: 500, lues: 500, suiteCle: "k500" }), { a: 0, apres: "k500", n: 50 });
  assert.deepEqual(suiteNouveau({ a: 0, apres: "k500", n: 50, lues: 50, suiteCle: "k550" }), { a: 0, apres: "k500", n: 100 }, "la page reprise s'allonge aussi");
  // n=1000 tapé à la main : 500 lus, la suite repart de la clé du 500e (jamais 500 lignes sautées).
  assert.deepEqual(suiteNouveau({ a: 0, apres: null, n: 1000, lues: 500, suiteCle: "k500" }), { a: 0, apres: "k500", n: 50 });
  // Sans clé rendue (ancienne base) : la position atteinte.
  assert.deepEqual(suiteNouveau({ a: 456, apres: null, n: 500, lues: 500, suiteCle: null }), { a: 956, apres: null, n: 50 });
  assert.equal(lienNouveau({ note: 4, apres: "djF8LTV8", n: 100 }, "c1"), "/chantiers?etape=nouveau&note=4&apres=djF8LTV8&n=100&entreprise=c1");
  assert.equal(cleDemandee("djF8LTV8MTc5NDg0"), "djF8LTV8MTc5NDg0");
  assert.equal(cleDemandee("<script>"), null);
});

test("une position de Nouveau ne vaut que pour sa liste : une autre entreprise ou un autre filtre repart du début", () => {
  const toutes = pourDe(null, null);
  const carrelage = pourDe("43b4f305-ae08-484f-b27f-cfa132c132b6", null);
  assert.equal(toutes, "toutes~0");
  assert.equal(pourDe(null, 4), "toutes~4");
  // Après la 500e ligne en « Toutes », Carrelage touchée : la clé de « Toutes » ne vaut pas pour Carrelage.
  assert.equal(positionValable({ a: 0, apres: "djF8LTV8", n: 50 }, toutes, carrelage), false);
  assert.equal(positionValable({ a: 0, apres: "djF8LTV8", n: 50 }, carrelage, carrelage), true);
  assert.equal(positionValable({ a: 456, apres: null, n: 50 }, undefined, toutes), false, "une position sans « pour » (ancienne adresse) ne vaut rien");
  assert.equal(positionValable({ a: 0, apres: null, n: 50 }, undefined, carrelage), true, "sans position, rien à vérifier");
  assert.equal(lienNouveau({ note: null, apres: "djF8LTV8", pour: carrelage }, null), `/chantiers?etape=nouveau&apres=djF8LTV8&${new URLSearchParams({ pour: carrelage })}`);
  assert.equal(lienNouveau({ note: null, pour: carrelage }, null), "/chantiers?etape=nouveau", "pas de « pour » sans position");
});

test("les liens de l'en-tête disent la place par la note : la position se recalcule au clic, d'après les nombres de ce moment", () => {
  assert.deepEqual(groupesParNote(par, 0).map((g) => g.dn), [null, 4, 3, 2]);
  assert.equal(lienNouveau({ note: null, dn: 4 }, null), "/chantiers?etape=nouveau&dn=4");
  assert.deepEqual(["4", "3", "2", "sans", "9", undefined].map(noteDeDepart), [4, 3, 2, "sans", null, null]);
  assert.equal(departDepuisNote(par, 4, null), 456);
  assert.equal(departDepuisNote(par, 2, null), 979);
  assert.equal(departDepuisNote(par, "sans", null), 1317);
  // Des avis notés 5 décidés entre-temps : la place des « notés 4 » suit (le lien ne porte plus de nombre figé).
  assert.equal(departDepuisNote({ ...par, "5": 450 }, 4, null), 450);
  // Avec le filtre « 4 et 5 », les avis sans note suivent directement les notés 4.
  assert.equal(departDepuisNote(par, "sans", 4), 899);
});

test("après une clé, l'adresse porte la place du premier avis montré (affichage), jamais sans clé", () => {
  const avec = new URL(lienNouveau({ note: null, apres: "Y2xlZGV0ZXN0", position: 501, pour: "toutes~0" }, null), "http://x");
  assert.equal(avec.searchParams.get("p"), "501");
  const sans = new URL(lienNouveau({ note: null, a: 50, position: 501, pour: "toutes~0" }, null), "http://x");
  assert.equal(sans.searchParams.get("p"), null);
});

test("« Avis 501 à 550 sur 1 317 »", () => {
  assert.equal(textePlage({ de: 501, a: 550, total: 1317 }).replace(/\s/g, " "), "Avis 501 à 550 sur 1 317");
  assert.equal(textePlage({ de: 1317, a: 1317, total: 1317 }).replace(/\s/g, " "), "Avis 1 317 sur 1 317");
  // L'adresse date d'avant une décision : ne jamais gonfler le total réel pour l'accommoder.
  assert.equal(textePlage({ de: 501, a: 550, total: 520 }), "Liste actualisée · 520 avis");
  const options = { liste: null, filtres: { type: null, note: null }, entreprise: null, pour: "toutes~0", n: 50, apresCle: "ancienne", positionCle: 501 };
  const page = { total: 520, apres: 0, lignes: new Array<LigneChantier>(50), suite: false, suiteCle: null };
  assert.deepEqual(paginationListe(page, options).plage, { de: 471, a: 520, total: 520 });
  assert.equal(paginationListe({ ...page, suite: true }, options).plage, null);
  const decalee = paginationListe({ ...page, total: 649, premierRang: 500, suite: true }, options);
  assert.deepEqual(decalee.plage, { de: 500, a: 549, total: 649 });
  assert.match(decalee.suite!.href, /[?&]p=500(&|$)/);
});
