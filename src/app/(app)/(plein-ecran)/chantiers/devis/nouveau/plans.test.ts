import assert from "node:assert/strict";
import { test } from "node:test";
import { ajouterDesPlans, cheminDuPlan, refusDuDepot, TRAVAUX_DEMANDES, UnSeulDepart } from "./plans";

// « Partir des plans » : les contrôles du dépôt et le verrou du bouton, sans navigateur ni IA.

const plan = (name: string, size = 1_000, lastModified = 1) => ({ name, size, lastModified });

test("les plans acceptés : formats, 50 Mo par plan, le nombre, un même fichier gardé une fois", () => {
  const { fichiers, refus } = ajouterDesPlans([], [plan("rez.pdf"), plan("rez.pdf"), plan("etage.PNG"), plan("photo.heic"), plan("note.docx"), plan("gros.pdf", 51 * 1024 * 1024)], 20);
  assert.deepEqual(fichiers.map((f) => f.name), ["rez.pdf", "etage.PNG"]);
  assert.equal(refus, "« photo.heic » est une photo HEIC : enregistrez-la en JPEG, ou faites-en une capture d'écran.");
  // Vu au navigateur : 21 plans choisis, 20 gardés ; le refus dit combien ne sont pas ajoutés.
  assert.equal(ajouterDesPlans([plan("a.pdf")], [plan("b.pdf")], 1).refus, "20 plans au plus : 1 plan n'est pas ajouté.");
  const vingtEtUn = ajouterDesPlans([], Array.from({ length: 21 }, (_, i) => plan(`p${i}.pdf`)), 20);
  assert.equal(vingtEtUn.fichiers.length, 20);
  assert.equal(ajouterDesPlans(vingtEtUn.fichiers, [plan("x.pdf"), plan("y.pdf")], 20).refus, "20 plans au plus : 2 plans ne sont pas ajoutés.");
  // Un plan déjà là, choisi une seconde fois quand tout est plein : rien à dire, il y est.
  assert.equal(ajouterDesPlans(vingtEtUn.fichiers, [plan("p0.pdf")], 20).refus, null);
});

test("ce qui empêche de lancer : aucun plan, trop de plans ou trop lourds, travaux non décrits", () => {
  const rien = { nombre: 0, octets: 0 };
  assert.equal(refusDuDepot({ fichiers: [], fournis: rien, description: "Carrelage" }), "Ajoutez au moins un plan.");
  // Le plan publié ou ceux du dossier suffisent.
  assert.equal(refusDuDepot({ fichiers: [], fournis: { nombre: 1, octets: 50 * 1024 * 1024 }, description: "Carrelage" }), null);
  assert.match(refusDuDepot({ fichiers: [plan("a.pdf", 60 * 1024 * 1024)], fournis: { nombre: 1, octets: 50 * 1024 * 1024 }, description: "x" }) ?? "", /100 Mo/);
  assert.equal(refusDuDepot({ fichiers: [plan("a.pdf")], fournis: rien, description: "  " }), TRAVAUX_DEMANDES);
  assert.equal(refusDuDepot({ fichiers: [plan("a.pdf")], fournis: rien, description: "Carrelage des salles d'eau" }), null);
  assert.equal(cheminDuPlan("plans/c1/u1", 0, "Plan rez-de-chaussée.pdf"), "plans/c1/u1/01-Plan_rez-de-chaussee.pdf");
});

test("le bouton ne part qu'une fois : un second appui pendant le départ ne fait rien ; un départ sans devis créé rend la main", async () => {
  const depart = new UnSeulDepart();
  let departs = 0;
  let finir!: (r: "cree" | "rien_cree") => void;
  const premier = depart.lancer(() => {
    departs += 1;
    return new Promise((r) => (finir = r));
  });
  assert.equal(depart.enRoute, true);
  assert.equal(await depart.lancer(async () => (departs += 1, "cree")), false, "le second appui ne lance rien");
  finir("rien_cree");
  assert.equal(await premier, true);
  assert.equal(departs, 1);
  assert.equal(depart.enRoute, false, "rien de créé : on peut réessayer");
  await depart.lancer(async () => (departs += 1, "cree"));
  assert.equal(depart.enRoute, true, "un devis créé : verrouillé pour de bon");
  assert.equal(await depart.lancer(async () => (departs += 1, "cree")), false);
  assert.equal(departs, 2);
  // Une erreur inattendue rend la main.
  const autre = new UnSeulDepart();
  await assert.rejects(autre.lancer(async () => Promise.reject(new Error("réseau"))));
  assert.equal(autre.enRoute, false);
});

test("coupure après la création : ni « rien n'est créé », ni seconde lecture ; le bouton reste verrouillé et l'écran vérifie", async () => {
  const { CREATION_INCERTAINE, issueDeLaCreation } = await import("./plans");
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  // Les trois issues, jamais confondues : une coupure n'est pas un refus du serveur.
  assert.equal(issueDeLaCreation({ quoteIds: ["q1"], lien: "/chantiers/devis/q1" } as never), "cree");
  assert.equal(issueDeLaCreation({ error: "Bibliothèque de prix vide." }), "refuse");
  assert.equal(issueDeLaCreation({ coupure: true }), "incertain");
  assert.match(CREATION_INCERTAINE, /^On ne sait pas si le devis est créé/);

  // Le verrou : une coupure rend « cree » à UnSeulDepart (le bouton reste verrouillé) ; rendre() seulement après la vérification.
  const depart = new UnSeulDepart();
  await depart.lancer(async () => "cree");
  assert.equal(await depart.lancer(async () => "cree"), false, "un second appui ne relance rien");
  depart.rendre();
  assert.equal(depart.enRoute, false);

  const formulaire = readFileSync(fileURLToPath(new URL("./formulaire.tsx", import.meta.url)), "utf8");
  const coupure = formulaire.slice(formulaire.indexOf("} catch {\n        // La réponse s'est perdue"), formulaire.indexOf('if (issueDeLaCreation(r) === "refuse")'));
  assert.match(coupure, /setIncertain\(\{ premiere: ordre\[0\], dossier: dossierDepot \}\);/);
  assert.match(coupure, /return "cree";/);
  assert.doesNotMatch(coupure, /retirerLesPlansRates/, "les plans restent tant qu'on ne sait pas");
  assert.match(formulaire, /disabled=\{depart\.enRoute \|\| etape !== null \|\| incertain !== null\}/);
  assert.match(formulaire, /Voir dans Chantiers › Devis/);
  assert.doesNotMatch(formulaire, /Réessayer la création/);
  // Les plans ne sont retirés qu'une fois sûr que rien n'est créé.
  const verifier = formulaire.slice(formulaire.indexOf("async function verifier("), formulaire.indexOf("function creer()"));
  assert.match(verifier, /verifierLaCreation\(\(\) => lireLeDevisDuDossier\(premiere, dossierDepot\), attendre\)/);
  // Les revérifications sont comptées à l'écran (une même phrase pendant une trentaine de secondes semblait figée).
  assert.match(verifier, /setReverif\(\(n\) => n \+ 1\)/);
  const { phraseDeReverification, REVERIFICATIONS } = await import("./plans");
  assert.equal(phraseDeReverification(2), `Pas de devis pour l'instant : il est peut-être encore en train de se créer. On revérifie (2 sur ${REVERIFICATIONS.length})…`);
  assert.match(formulaire, /reverif > 0 \? phraseDeReverification\(reverif\) : VERIFICATION_EN_COURS/);
  assert.ok(verifier.indexOf('issue.sorte === "on_ne_sait_pas"') < verifier.indexOf("retirerLesPlansRates"), "rien n'est retiré sans savoir");
  assert.match(verifier, /depart\.rendre\(\);/);
});

const devisNe = (id: string, number: string, entreprise: string, status = "processing", preparation = false) => ({ id, number, companyId: `c-${id}`, entreprise, status, preparation, lien: `/chantiers/devis/${id}` });

test("la vérification après une coupure : un devis s'ouvre, plusieurs se listent, « aucun » revérifié avant de rendre la main, sans réponse on ne sait pas", async () => {
  const { verifierLaCreation, REVERIFICATIONS } = await import("./plans");
  const sans = async () => {};
  const suite = (reponses: unknown[]) => {
    let n = 0;
    const attentes: number[] = [];
    return {
      lire: async () => {
        const r = reponses[Math.min(n++, reponses.length - 1)];
        if (r instanceof Error) throw r;
        return r as never;
      },
      attendre: async (ms: number) => void attentes.push(ms),
      appels: () => n,
      attentes,
    };
  };
  // Un devis : on l'ouvre, par son lien.
  const un = suite([{ quoteId: "q1", devis: [devisNe("q1", "2026-004", "Alpha")] }]);
  assert.deepEqual(await verifierLaCreation(un.lire, un.attendre), { sorte: "ouvrir", lien: "/chantiers/devis/q1" });
  // Plusieurs (un par entreprise) : la liste, pas un choix à sa place.
  const deux = [devisNe("q1", "2026-004", "Alpha"), devisNe("q2", "2026-005", "Beta")];
  assert.deepEqual(await verifierLaCreation(suite([{ quoteId: "q1", devis: deux }]).lire, sans), { sorte: "plusieurs", devis: deux });
  // « Aucun », puis le devis arrive (la création était encore en route) : il s'ouvre, la main n'est jamais rendue.
  const tard = suite([{ aucun: true }, { aucun: true }, { quoteId: "q3", devis: [devisNe("q3", "2026-006", "Alpha")] }]);
  assert.deepEqual(await verifierLaCreation(tard.lire, tard.attendre), { sorte: "ouvrir", lien: "/chantiers/devis/q3" });
  // « Aucun » à chaque fois : « rien n'a été créé » seulement après toutes les revérifications, espacées.
  const rien = suite([{ aucun: true }]);
  assert.deepEqual(await verifierLaCreation(rien.lire, rien.attendre), { sorte: "rien_cree" });
  assert.equal(rien.appels(), REVERIFICATIONS.length + 1);
  assert.deepEqual(rien.attentes, REVERIFICATIONS);
  assert.ok(REVERIFICATIONS.length >= 3 && REVERIFICATIONS.reduce((a, b) => a + b, 0) >= 20_000);
  // On ne sait pas (null, ou pas de réseau), même après un « aucun » : on s'arrête, rien n'est rendu.
  assert.deepEqual(await verifierLaCreation(suite([null]).lire, sans), { sorte: "on_ne_sait_pas" });
  assert.deepEqual(await verifierLaCreation(suite([new Error("réseau")]).lire, sans), { sorte: "on_ne_sait_pas" });
  assert.deepEqual(await verifierLaCreation(suite([{ aucun: true }, null]).lire, sans), { sorte: "on_ne_sait_pas" });

  // À l'écran : la liste des devis trouvés, « Réessayer la vérification » seulement quand on ne sait pas.
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { DevisDuDepotListe } = await import("./plans-vue");
  const liste = renderToStaticMarkup(createElement(DevisDuDepotListe, { devis: deux }));
  // Le numéro en lien, l'entreprise et l'état dessous, dans le même lien (une seule cible d'au moins 44 px).
  assert.match(liste, /href="\/chantiers\/devis\/q1"[^>]*><span[^>]*>Devis n° 2026-004<\/span><span[^>]*>Alpha · l&#x27;IA lit les plans<\/span><\/a>/);
  assert.match(liste, /href="\/chantiers\/devis\/q2"/);
  assert.match(liste, /min-h-11/);
  const { DEVIS_TROUVES } = await import("./plans");
  assert.doesNotMatch(DEVIS_TROUVES, /lit les plans/, "chaque devis dit son état : prêt, en lecture ou échoué");
  const formulaire = readFileSync(fileURLToPath(new URL("./formulaire.tsx", import.meta.url)), "utf8");
  assert.match(formulaire, /\{verif === "on_ne_sait_pas" && \(\n\s*<Bouton.*verifier\(incertain\.premiere, incertain\.dossier\)/);
  assert.doesNotMatch(formulaire, /LIRE_LE_DEVIS_DU_DOSSIER/);
});

test("un dépôt qui a déjà servi : la phrase du serveur telle quelle, le lien vers son devis, et ses plans ne sont pas retirés", async () => {
  const { estDepotDejaServi } = await import("./plans");
  const { phraseDuDepotPris } = await import("@/quotes/depot-plans");
  assert.equal(estDepotDejaServi(phraseDuDepotPris([devisNe("q1", "2026-004", "Alpha")])), true);
  assert.equal(estDepotDejaServi(phraseDuDepotPris([])), true);
  assert.equal(estDepotDejaServi("Bibliothèque de prix vide."), false);
  assert.equal(estDepotDejaServi(undefined), false);
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const formulaire = readFileSync(fileURLToPath(new URL("./formulaire.tsx", import.meta.url)), "utf8");
  const bloc = formulaire.slice(formulaire.indexOf('if (issueDeLaCreation(r) === "refuse" && estDepotDejaServi(r.error))'), formulaire.indexOf('if (issueDeLaCreation(r) === "refuse") {'));
  assert.match(bloc, /setErreurs\(\{ general: r\.error \}\);/, "la phrase telle quelle");
  assert.match(bloc, /lireLeDevisDuDossier\(ordre\[0\], dossierDepot\)/);
  assert.match(bloc, /setNesDuDepot\(v\.devis\)/);
  assert.doesNotMatch(bloc, /retirerLesPlansRates/);
  assert.match(formulaire, /\{!incertain && nesDuDepot\.length > 0 && <DevisDuDepotListe devis=\{nesDuDepot\} \/>\}/);
});

test("une préparation ratée : le devis existe, en échec ; l'écran l'ouvre et le dit, jamais « Rien n'est créé »", async () => {
  const { issueDeLaCreation, messageApresCreation } = await import("./plans");
  const rate = { error: "Plan illisible.", quoteIds: ["q1"], lien: "/chantiers/devis/q1" };
  assert.equal(issueDeLaCreation(rate), "cree", "le devis en échec s'ouvre");
  assert.equal(
    messageApresCreation(rate),
    "Le devis est créé, mais la préparation des plans a échoué : Plan illisible. Sa page vous propose de joindre les plans à nouveau ou de taper vos postes.",
  );
  assert.doesNotMatch(messageApresCreation(rate), /Rien n'est créé/);
  // Une autre entreprise refusée : la phrase du serveur telle quelle ; sans erreur, le message du serveur.
  assert.equal(messageApresCreation({ error: "Le devis est créé, mais : Bibliothèque de prix vide." }), "Le devis est créé, mais : Bibliothèque de prix vide.");
  assert.equal(messageApresCreation({ message: "Devis créé : l'IA lit les plans. Comptez quelques minutes." }), "Devis créé : l'IA lit les plans. Comptez quelques minutes.");
  // « Rien n'est créé » seulement pour un refus avant toute création (aucun devis rendu).
  assert.equal(issueDeLaCreation({ error: "Bibliothèque de prix vide." }), "refuse");
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const formulaire = readFileSync(fileURLToPath(new URL("./formulaire.tsx", import.meta.url)), "utf8");
  assert.match(formulaire, /montrer\(messageApresCreation\(r\), \{ suivre: true \}\);\n\s*router\.replace\(r\.lien \?\? lienDuDevis\(r\.quoteIds\?\.\[0\] \?\? ""\)\);/);
  const refus = formulaire.slice(formulaire.indexOf('if (issueDeLaCreation(r) === "refuse") {'), formulaire.indexOf("montrer(messageApresCreation(r)"));
  assert.match(refus, /Rien n'est créé, les plans déposés sont retirés\./);
});

test("les devis trouvés pour un dépôt : « les plans se préparent » ou « l'IA lit les plans » quand on le sait, sinon un mot qui vaut pour les deux", async () => {
  const { etatDuDevisNe } = await import("./plans-vue");
  assert.equal(etatDuDevisNe({ status: "processing", preparation: true }), "les plans se préparent");
  assert.equal(etatDuDevisNe({ status: "processing", preparation: false }), "l'IA lit les plans");
  assert.equal(etatDuDevisNe({ status: "processing" }), "lecture des plans en cours");
  assert.equal(etatDuDevisNe({ status: "error", preparation: true }), "la préparation des plans a échoué");
  assert.equal(etatDuDevisNe({ status: "error" }), "la lecture a échoué");
  assert.equal(etatDuDevisNe({ status: "done" }), "prêt");
});
