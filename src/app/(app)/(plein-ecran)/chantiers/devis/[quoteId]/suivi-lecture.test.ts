import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { etatDeLaLecture, phraseDeLaLecture } from "@/quotes/lecture-plans";
import { ARRETER_CONFIRMATION, CarteLecture, sansRedite } from "./lecture-vue";
import { lectureChangee, prochainDelai, SuiviDeLecture, type EtatDeLecture } from "./suivi-lecture";

// La lecture des plans sur la page d'un devis : chaque état se rend sans navigateur ni IA, et le suivi ne martèle pas le serveur.

const rien = () => {};
const carte = (etat: EtatDeLecture, phrase: string | null, plus: Partial<Parameters<typeof CarteLecture>[0]> = {}) =>
  renderToStaticMarkup(
    createElement(CarteLecture, { etat, phrase, fichiers: ["plan-rez.pdf"], enCours: false, confirmerArret: false, onArreter: rien, onConfirmerArret: rien, onJoindre: rien, onTaper: rien, ...plus }),
  );

test("le rythme du suivi : 4 s, puis plus lent, jamais plus de 20 s ; la page ne se relit que si l'état a changé", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 10].map(prochainDelai), [4000, 6000, 9000, 13500, 20000, 20000]);
  assert.equal(lectureChangee("en_cours", "en_cours"), false);
  assert.equal(lectureChangee("en_cours", null), false, "un tour raté (réseau) ne relit rien");
  assert.equal(lectureChangee("en_cours", "aucune"), true);
  assert.equal(lectureChangee("en_cours", "echouee"), true);
});

test("la boucle : tours espacés, pause onglet caché, une seule relecture à la fin, rien après l'arrêt", async () => {
  const minuteurs: { f: () => void; ms: number }[] = [];
  const horloge = { setTimeout: (f: () => void, ms: number) => minuteurs.push({ f, ms }) - 1, clearTimeout: () => {} };
  const reponses: (EtatDeLecture | null | Error)[] = ["en_cours", new Error("réseau"), "en_cours", "aucune"];
  let cache = false;
  let relus = 0;
  const suivi = new SuiviDeLecture({
    montre: "en_cours",
    lire: async () => {
      const r = reponses.shift() ?? "aucune";
      if (r instanceof Error) throw r;
      return r;
    },
    cache: () => cache,
    surChangement: () => (relus += 1),
    horloge,
  });
  const tourner = async () => {
    minuteurs.at(-1)!.f();
    await new Promise((r) => setImmediate(r));
  };
  suivi.demarrer();
  assert.equal(minuteurs[0].ms, 4000);
  await tourner(); // en cours
  await tourner(); // réseau coupé : rien ne casse, on continue
  assert.deepEqual(minuteurs.map((m) => m.ms), [4000, 6000, 9000]);
  cache = true;
  await tourner(); // onglet caché : aucun appel
  assert.equal(minuteurs.length, 3);
  cache = false;
  suivi.reprendre(); // de retour : un tour tout de suite (en cours), puis le rythme
  await new Promise((r) => setImmediate(r));
  await tourner(); // finie
  assert.equal(relus, 1);
  const avant = minuteurs.length;
  suivi.reprendre();
  await new Promise((r) => setImmediate(r));
  assert.equal(minuteurs.length, avant, "plus rien après la fin");
});

test("chaque état de la lecture à l'écran, avec la phrase du serveur", () => {
  const maintenant = Date.parse("2026-11-17T10:00:00Z");
  const enCours = etatDeLaLecture({ status: "processing", updated_at: "2026-11-17T09:58:00Z", error: null }, maintenant);
  const interrompue = etatDeLaLecture({ status: "processing", updated_at: "2026-11-17T09:00:00Z", error: null }, maintenant);
  const echouee = etatDeLaLecture({ status: "error", updated_at: "2026-11-17T09:58:00Z", error: "Plan illisible." }, maintenant);
  const joints = etatDeLaLecture({ status: "done", updated_at: "2026-11-17T09:58:00Z", error: "Plan protégé par un mot de passe." }, maintenant);
  assert.deepEqual([enCours.etat, interrompue.etat, echouee.etat, joints.etat], ["en_cours", "interrompue", "echouee", "echec_plans_joints"]);

  const lit = carte("en_cours", phraseDeLaLecture(enCours));
  assert.match(lit, /L&#x27;IA lit le plan|L'IA lit le plan/);
  assert.match(lit, /plan-rez\.pdf/);
  assert.match(lit, /Arrêter la lecture/);
  // « Arrêter » demande d'abord : les plans sont effacés.
  const confirmer = carte("en_cours", phraseDeLaLecture(enCours), { confirmerArret: true });
  assert.ok(confirmer.includes(ARRETER_CONFIRMATION.replace(/'/g, "&#x27;")) || confirmer.includes(ARRETER_CONFIRMATION));
  assert.match(confirmer, /Oui, arrêter/);

  for (const [e, titre] of [[echouee, /a échoué/], [interrompue, /interrompue/]] as const) {
    const html = carte(e.etat, phraseDeLaLecture(e));
    assert.match(html, titre);
    assert.match(html, /Joindre les plans à nouveau/);
    assert.match(html, /Taper mes postes/);
  }
  const html = carte("echec_plans_joints", phraseDeLaLecture(joints));
  assert.match(html, /Les postes du devis sont intacts/);
  assert.match(html, /Garder mes postes/);
  assert.equal(carte("aucune", null), "");
});

test("la page : l'état et la phrase lus par le serveur, le suivi sans AutoRefresh, la reprise vers les plans ou le premier poste", () => {
  const lire = (c: string) => readFileSync(fileURLToPath(new URL(c, import.meta.url)), "utf8");
  const page = lire("./page.tsx");
  const ecran = lire("./ecran-devis.tsx");
  assert.match(page, /const l = etatDeLaLecture\(\{ status: q\.status, updated_at: q\.updated_at, error: q\.error, description: q\.description \}\);/);
  assert.match(ecran, /\{devis\.lecture\.etat === "en_cours" && <SuiviLecture quoteId=\{devis\.id\} preparation=\{devis\.lecture\.preparation\} \/>\}/);
  assert.doesNotMatch(ecran, /<AutoRefresh/);
  assert.match(ecran, /reprendreLeDevisApresEchec\(devis\.id\)/);
  assert.match(ecran, /\?\$\{suite === "plans" \? "plans=1" : "nouveau=1"\}/);
  assert.match(ecran, /ouvrirPlans && devis\.status === "done" \? "plans" : null/);
});

test("la carte ne redit pas son titre : la phrase du serveur sans son début quand le titre le dit déjà (vu au navigateur)", () => {
  const e = (status: string, error: string | null, minutes = 0) => etatDeLaLecture({ status, error, updated_at: new Date(Date.now() - minutes * 60_000).toISOString() });
  assert.equal(sansRedite(phraseDeLaLecture(e("processing", null))), "Comptez quelques minutes : ses postes s'ajouteront ici d'eux-mêmes, avec vos prix. Vous pouvez continuer à taper, ou quitter la page.");
  assert.match(sansRedite(phraseDeLaLecture(e("error", "Plan illisible."))) ?? "", /^Plan illisible\. Reprenez le devis/);
  assert.match(sansRedite(phraseDeLaLecture(e("done", "Plan protégé par un mot de passe."))) ?? "", /^Plan protégé par un mot de passe\. Les postes du devis sont intacts\.$/);
  assert.match(sansRedite(phraseDeLaLecture(e("processing", null, 30))) ?? "", /^Délai dépassé : reprenez le devis/);
  // Une phrase qui ne commence pas ainsi reste entière ; rien reste rien.
  assert.equal(sansRedite("Autre chose."), "Autre chose.");
  assert.equal(sansRedite(null), null);
  // Le titre « L'IA lit le plan » n'est plus suivi de « L'IA lit les plans ».
  const html = carte("en_cours", phraseDeLaLecture(e("processing", null)));
  assert.equal((html.match(/IA lit l/g) ?? []).length, 1);
  // Jamais « ; » ni « ? » seuls en début de ligne.
  assert.match(ARRETER_CONFIRMATION, /lecture\u202f\? Les plans sont effacés\u202f;/);
});

test("le suivi ne tourne jamais en double : l'onglet qui revient pendant une interrogation n'en lance pas une seconde", async () => {
  const { SuiviDeLecture: Suivi } = await import("./suivi-lecture");
  const minuteurs: { f: () => void; ms: number }[] = [];
  const horloge = { setTimeout: (f: () => void, ms: number) => minuteurs.push({ f, ms }) - 1, clearTimeout: () => {} };
  let appels = 0;
  let repondre: (e: EtatDeLecture) => void = () => {};
  const suivi = new Suivi({
    montre: "en_cours",
    lire: () => {
      appels += 1;
      return new Promise<EtatDeLecture>((r) => (repondre = r));
    },
    cache: () => false,
    surChangement: () => {},
    horloge,
  });
  suivi.demarrer();
  minuteurs[0].f(); // une interrogation part et tarde
  suivi.reprendre(); // l'onglet revient pendant ce temps
  suivi.reprendre();
  assert.equal(appels, 1, "une seule interrogation à la fois");
  repondre("en_cours");
  await new Promise((r) => setImmediate(r));
  assert.equal(minuteurs.length, 2, "un seul tour suivant programmé");
  suivi.arreter();
});

test("le devis disparu : le suivi s'arrête et le dit, avec le retour à la liste ; une panne n'est pas une disparition", async () => {
  const { DEVIS_DISPARU, tourDuServeur, SuiviDeLecture: Suivi } = await import("./suivi-lecture");
  const { DevisDisparu } = await import("./lecture-vue");
  assert.equal(tourDuServeur({ error: "Devis introuvable." }), "disparu");
  assert.equal(tourDuServeur({ error: "Autre chose." }), null);
  assert.equal(tourDuServeur({ lecture: { etat: "en_cours" } }), "en_cours");

  const minuteurs: { f: () => void; ms: number }[] = [];
  const horloge = { setTimeout: (f: () => void, ms: number) => minuteurs.push({ f, ms }) - 1, clearTimeout: () => {} };
  let disparitions = 0;
  let relus = 0;
  const suivi = new Suivi({ montre: "en_cours", lire: async () => "disparu", cache: () => false, surChangement: () => (relus += 1), surDisparition: () => (disparitions += 1), horloge });
  suivi.demarrer();
  minuteurs[0].f();
  await new Promise((r) => setImmediate(r));
  assert.equal(disparitions, 1);
  assert.equal(relus, 0, "pas de relecture de la page d'un devis supprimé");
  assert.equal(minuteurs.length, 1, "plus aucun tour");
  suivi.reprendre();
  await new Promise((r) => setImmediate(r));
  assert.equal(minuteurs.length, 1);

  const html = renderToStaticMarkup(createElement(DevisDisparu, { visible: true }));
  assert.ok(html.includes(DEVIS_DISPARU.replace(/'/g, "&#x27;")));
  assert.match(html, /role="alert"/);
  assert.match(html, /href="\/chantiers\?etape=devis"/);
  assert.match(html, /Retour aux devis/);
  // Il couvre la page : la carte de la lecture et « Arrêter la lecture », restés dessous, ne se touchent plus.
  assert.match(html, /^<div role="alert" class="fixed inset-0 z-50/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(DevisDisparu, { visible: false })), /existe plus/);
});

test("une préparation interrompue (rattrapage du matin) : la carte d'échec, sa raison, et les deux issues", async () => {
  const { PREPARATION_INTERROMPUE } = await import("@/quotes/cleanup");
  const e = etatDeLaLecture({ status: "error", error: PREPARATION_INTERROMPUE, updated_at: new Date().toISOString() });
  assert.equal(e.etat, "echouee");
  assert.match(sansRedite(phraseDeLaLecture(e)) ?? "", /^Préparation des plans interrompue avant la lecture \(aucun plan n'a été lu\)\. Reprenez le devis/);
  const html = carte(e.etat, phraseDeLaLecture(e));
  assert.match(html, /Préparation des plans interrompue/);
  assert.match(html, /Joindre les plans à nouveau/);
  assert.match(html, /Taper mes postes/);
});

test("pendant la préparation : « Les plans se préparent », rien ne dit « continuer à taper », « Arrêter la préparation » dit ce qui est sûr", async () => {
  const { ARRETER_PREPARATION, PREPARATION_ARRETEE } = await import("./lecture-vue");
  const { titreDeLaLecture } = await import("@/quotes/lecture-plans");
  const maintenant = Date.parse("2026-11-17T10:00:00Z");
  const prep = etatDeLaLecture({ status: "processing", updated_at: "2026-11-17T09:59:30Z", error: null, description: "" }, maintenant);
  assert.equal(prep.etat, "en_cours");
  const html = carte("en_cours", phraseDeLaLecture(prep), { titre: titreDeLaLecture(prep), preparation: true });
  assert.match(html, /Les plans se préparent/);
  assert.doesNotMatch(html, /IA lit le/, "pas le titre de la lecture");
  assert.doesNotMatch(html, /continuer à taper/);
  assert.equal((html.match(/Les plans se préparent/g) ?? []).length, 1, "le titre ne se redit pas");
  assert.match(html, /La lecture par l&#x27;IA commence ensuite d&#x27;elle-même/);
  assert.match(html, /Arrêter la préparation/);
  // La confirmation : plans effacés, devis vide, aucun poste lu ; jamais « rien n'est payé » (la lecture peut partir à l'instant).
  const confirmer = carte("en_cours", phraseDeLaLecture(prep), { titre: titreDeLaLecture(prep), preparation: true, confirmerArret: true });
  assert.match(confirmer, /Arrêter la préparation \? Les plans sont effacés/);
  assert.match(confirmer, /Continuer/);
  assert.doesNotMatch(ARRETER_PREPARATION + PREPARATION_ARRETEE, /pay|factur|coût|gratuit/i);
  assert.doesNotMatch(ARRETER_PREPARATION + PREPARATION_ARRETEE, /vos postes restent/);
  assert.match(PREPARATION_ARRETEE, /^Préparation arrêtée : les plans sont effacés\./);

  // La préparation ratée ou interrompue : le titre du serveur, sa raison, les deux issues.
  const rate = etatDeLaLecture({ status: "error", updated_at: "2026-11-17T09:59:30Z", error: "Plan illisible.", description: "" }, maintenant);
  const echec = carte("echouee", phraseDeLaLecture(rate), { titre: titreDeLaLecture(rate), preparation: true });
  assert.match(echec, /La préparation des plans a échoué/);
  assert.equal((echec.match(/La préparation des plans a échoué/g) ?? []).length, 1);
  assert.match(echec, /Plan illisible\. Aucune lecture n&#x27;a eu lieu/);
  assert.match(echec, /Joindre les plans à nouveau/);
  const stoppe = etatDeLaLecture({ status: "processing", updated_at: "2026-11-17T09:00:00Z", error: null, description: "" }, maintenant);
  assert.match(carte("interrompue", phraseDeLaLecture(stoppe), { titre: titreDeLaLecture(stoppe), preparation: true }), /La préparation des plans a été interrompue/);
  // Vu au navigateur : les deux issues sont nommées comme les deux boutons, sans « reprenez le devis » (on est sur le devis).
  assert.equal(sansRedite(phraseDeLaLecture(rate)), "Plan illisible. Aucune lecture n'a eu lieu : joignez les plans à nouveau, ou tapez vos postes.");
  assert.equal(sansRedite(phraseDeLaLecture(stoppe)), "Aucun plan n'a été lu : joignez les plans à nouveau, ou tapez vos postes.");
  // Le rattrapage du matin (la préparation passée en échec) : ni « Préparation des plans » redit, ni « aucun plan lu » deux fois.
  const { PREPARATION_INTERROMPUE } = await import("@/quotes/cleanup");
  const rattrape = etatDeLaLecture({ status: "error", updated_at: "2026-11-17T09:00:00Z", error: PREPARATION_INTERROMPUE, description: "" }, maintenant);
  assert.equal(
    sansRedite(phraseDeLaLecture(rattrape)),
    "Elle a été interrompue avant la lecture : aucun plan n'a été lu. Joignez les plans à nouveau, ou tapez vos postes.",
  );
  const { raisonDeLaPreparation } = await import("./lecture-vue");
  assert.equal(raisonDeLaPreparation(PREPARATION_INTERROMPUE), "elle a été interrompue avant la lecture");
  assert.equal(raisonDeLaPreparation("Plan illisible."), "Plan illisible");
  assert.equal(raisonDeLaPreparation(null), "erreur inconnue");

  // La page : le titre et la marque du serveur, l'en-tête sans « vos postes arrivent », le message d'arrêt.
  const ecran = readFileSync(fileURLToPath(new URL("./ecran-devis.tsx", import.meta.url)), "utf8");
  assert.match(ecran, /titre=\{devis\.lecture\.titre\}\n\s*preparation=\{devis\.lecture\.preparation\}/);
  assert.match(ecran, /apres\(devis\.lecture\.preparation \? PREPARATION_ARRETEE : \(r\.message \?\? "Lecture arrêtée\."\)\);/);
  const { PREPARATION_EN_COURS } = await import("./cle");
  assert.doesNotMatch(PREPARATION_EN_COURS, /taper|arrivent/);
});

test("le suivi pendant la préparation : le passage à la lecture relit la page une fois", async () => {
  const { etatSuivi, tourDuServeur, SuiviDeLecture: Suivi } = await import("./suivi-lecture");
  assert.equal(etatSuivi("en_cours", true), "preparation");
  assert.equal(etatSuivi("en_cours", false), "en_cours");
  assert.equal(tourDuServeur({ lecture: { etat: "en_cours", preparation: true } }), "preparation");
  assert.equal(tourDuServeur({ lecture: { etat: "en_cours", preparation: false } }), "en_cours");
  const minuteurs: { f: () => void; ms: number }[] = [];
  const horloge = { setTimeout: (f: () => void, ms: number) => minuteurs.push({ f, ms }) - 1, clearTimeout: () => {} };
  const reponses: ("preparation" | "en_cours")[] = ["preparation", "en_cours"];
  let relus = 0;
  const suivi = new Suivi({ montre: "preparation", lire: async () => reponses.shift() ?? "en_cours", cache: () => false, surChangement: () => (relus += 1), horloge });
  suivi.demarrer();
  assert.equal(minuteurs.length, 1, "la préparation se suit");
  minuteurs[0].f();
  await new Promise((r) => setImmediate(r));
  assert.equal(relus, 0, "toujours en préparation : rien ne se relit");
  minuteurs[1].f();
  await new Promise((r) => setImmediate(r));
  assert.equal(relus, 1, "la lecture commence : la page se relit");
});
