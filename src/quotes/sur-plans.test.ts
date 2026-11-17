import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { depotDuDossier, phraseDuDepotPris, type DevisDuDepot } from "./depot-plans";
import { etatDeLaLecture, phraseDeLaLecture, titreDeLaLecture } from "./lecture-plans";
import { etatDuDevis } from "./par-etat";

const LU = { outcome: null, accepted_at: null, accepted_version: null, sent_at: null, sent_version: null, version: 0, next_action_on: null } as never as Parameters<typeof etatDuDevis>[0];
import { enPreparation, PREPARATION_ARRETEE } from "./plans-joints";
import { creerLesDevisSurPlans, DEPOT_ILLISIBLE, type AccesSurPlans } from "./sur-plans";

// « Nouveau devis » sur plans : une fausse base (l'index unique des plans, la trace du dépôt), un faux stockage (dossier →
// plans) et une fausse lecture qui efface son dossier en finissant, comme runQuote. Aucune base réelle, aucune IA.

const C1 = "11111111-1111-4111-8111-111111111111";
const DEPOT = "22222222-2222-4222-8222-222222222222";
const DEPOSE = `plans/${C1}/${DEPOT}`;
const tick = () => new Promise((r) => setImmediate(r));

type Devis = { id: string; number: string; companyId: string; plans_folder: string | null; group_id: string; status: string; description?: string; error?: string | null };

/** Une base et un stockage partagés par plusieurs appuis (les appels simultanés voient la même base). */
function monde({ premiereEchoue = false, creationRatee = [] as string[], deja = [] as Devis[] } = {}) {
  const stockage = new Map<string, string[]>([[DEPOSE, ["01-plan.pdf", "02-coupe.pdf"]]]);
  const quotes: Devis[] = [...deja];
  const gestes: string[] = [];
  const lus = new Map<string, string[]>();
  let n = 0;
  let numero = 0;
  const lire = (folder: string): DevisDuDepot[] =>
    quotes
      .filter((q) => q.group_id === depotDuDossier(folder) || q.plans_folder === folder)
      .map((q) => ({ id: q.id, number: q.number, companyId: q.companyId, entreprise: `Entreprise ${q.companyId}`, status: q.status, preparation: (q.description ?? "x") === "", lien: `/chantiers/devis/${q.id}` }));
  const acces = (folder = DEPOSE): AccesSurPlans => ({
    dejaServi: async () => (await tick(), lire(folder)),
    phrase: phraseDuDepotPris,
    copier: async (companyId) => {
      gestes.push(`copier ${companyId}`);
      await tick();
      const plans = stockage.get(folder);
      if (!plans?.length) return { error: "Les plans ne sont plus là : déposez-les à nouveau." };
      const copie = `plans/${companyId}/copie-${++n}`;
      stockage.set(copie, [...plans]);
      return { folder: copie };
    },
    creer: async (companyId, _client, dossier) => {
      await tick();
      gestes.push(`créer ${companyId}`);
      if (creationRatee.includes(companyId)) return { error: "Création impossible (Essai)." };
      // L'index unique quotes_plans_folder_key : un dossier tenu par un devis refuse le second, sans numéro pris.
      if (quotes.some((q) => q.plans_folder === dossier)) return { error: "Ces plans sont déjà pris par un autre devis : rien de nouveau n'est créé.", dejaPris: true };
      const id = `q${quotes.length + 1}-${companyId}`;
      // Né « lecture en cours », la description vide (la marque de la préparation), comme creerDevisVide avec un dépôt.
      quotes.push({ id, number: `2026-${String(++numero).padStart(3, "0")}`, companyId, plans_folder: dossier, group_id: depotDuDossier(folder)!, status: "processing", description: "" });
      return { quoteId: id, companyId };
    },
    encorePrepare: async (quoteId, dossier) => {
      await tick();
      const q = quotes.find((x) => x.id === quoteId);
      return !!q && enPreparation({ status: q.status, description: q.description ?? null }) && q.plans_folder === dossier;
    },
    // Comme arreterLaPreparation : seulement un devis encore en préparation pour ce dossier.
    arreter: async (quoteId, dossier) => {
      gestes.push(`arrêter ${quoteId}`);
      const q = quotes.find((x) => x.id === quoteId);
      if (q && enPreparation({ status: q.status, description: q.description ?? null }) && q.plans_folder === dossier) Object.assign(q, { status: "done", plans_folder: null });
    },
    // Comme echouerLaPreparation : seulement un devis encore en préparation pour ce dossier.
    echouer: async (quoteId, dossier, raison) => {
      gestes.push(`échec ${quoteId}`);
      const q = quotes.find((x) => x.id === quoteId);
      if (q && enPreparation({ status: q.status, description: q.description ?? null }) && q.plans_folder === dossier) Object.assign(q, { status: "error", error: raison, plans_folder: null });
    },
    relire: async () => ({ version: 0, clientId: "k1" }),
    // Comme lancerLaLectureDuDevisNe : seulement un devis encore en préparation pour ce dossier, une seule fois.
    joindre: async (quoteId, dossier) => {
      const q = quotes.find((x) => x.id === quoteId);
      if (!q || !enPreparation({ status: q.status, description: q.description ?? null }) || q.plans_folder !== dossier) return { error: PREPARATION_ARRETEE, arretee: true };
      gestes.push(`lire ${quoteId}`);
      lus.set(quoteId, stockage.get(dossier) ?? []);
      q.description = "Travaux (Essai)";
      // La lecture efface son dossier quand elle finit (ou échoue), et le libère.
      if (premiereEchoue && quoteId.startsWith("q1-")) {
        stockage.delete(dossier);
        Object.assign(q, { status: "error", plans_folder: null });
      }
      return {};
    },
    retirer: async (_c, dossier) => {
      gestes.push(`retirer ${dossier}`);
      if (!quotes.some((q) => q.plans_folder === dossier)) stockage.delete(dossier);
    },
  });
  return { acces, gestes, lus, stockage, quotes };
}

const lectures = (gestes: string[]) => gestes.filter((g) => g.startsWith("lire"));

test("double appui, une entreprise : un seul devis, une seule lecture ; le second dit où est le devis, aucun numéro pris", async () => {
  const m = monde();
  const [a, b] = await Promise.all([creerLesDevisSurPlans([C1], DEPOSE, undefined, m.acces()), creerLesDevisSurPlans([C1], DEPOSE, undefined, m.acces())]);
  const reussi = [a, b].filter((r) => "quoteIds" in r);
  const refuse = [a, b].find((r) => "error" in r);
  assert.equal(reussi.length, 1);
  assert.equal(m.quotes.length, 1);
  assert.deepEqual(m.quotes.map((q) => q.number), ["2026-001"]);
  assert.equal(lectures(m.gestes).length, 1);
  assert.ok(refuse && "error" in refuse);
  assert.match(refuse.error, /^Ces plans ont déjà servi : c'est le devis n° 2026-001 de Entreprise /);
  // Les plans déposés ne sont pas retirés par le second appui.
  assert.equal(m.gestes.some((g) => g.startsWith("retirer")), false);
});

test("double appui, trois entreprises : trois devis, trois lectures, deux copies ; le second appui ne copie rien", async () => {
  const m = monde();
  const ids = [C1, "c2", "c3"];
  const [a, b] = await Promise.all([creerLesDevisSurPlans(ids, DEPOSE, undefined, m.acces()), creerLesDevisSurPlans(ids, DEPOSE, undefined, m.acces())]);
  assert.equal([a, b].filter((r) => "quoteIds" in r).length, 1);
  assert.equal(m.quotes.length, 3);
  assert.equal(lectures(m.gestes).length, 3);
  assert.equal(m.gestes.filter((g) => g.startsWith("copier")).length, 2);
  // Chaque devis porte le dépôt d'origine, même ceux qui lisent une copie.
  assert.deepEqual([...new Set(m.quotes.map((q) => q.group_id))], [DEPOT]);
});

test("un dossier déjà en lecture pour un autre devis (même entreprise) : refusé avant toute copie et toute création", async () => {
  const autre: Devis = { id: "q-autre", number: "2026-007", companyId: C1, plans_folder: DEPOSE, group_id: "33333333-3333-4333-8333-333333333333", status: "processing" };
  const m = monde({ deja: [autre] });
  const r = await creerLesDevisSurPlans([C1, "c2"], DEPOSE, undefined, m.acces());
  assert.ok("error" in r);
  assert.match(r.error, /devis n° 2026-007/);
  assert.deepEqual(m.gestes, []);
  assert.equal(m.quotes.length, 1);
});

test("un nouvel essai sur le même dépôt après la lecture (dossier libéré) : refusé, avec où est le devis", async () => {
  const m = monde({ premiereEchoue: true });
  const premier = await creerLesDevisSurPlans([C1], DEPOSE, undefined, m.acces());
  assert.ok("quoteIds" in premier);
  assert.equal(m.quotes[0].plans_folder, null);
  // La réponse s'est perdue : le patron réessaie avec le même dépôt.
  const encore = await creerLesDevisSurPlans([C1], DEPOSE, undefined, m.acces());
  assert.ok("error" in encore);
  assert.match(encore.error, /devis n° 2026-001/);
  assert.equal(m.quotes.length, 1);
  assert.equal(lectures(m.gestes).length, 1);
});

test("plusieurs entreprises, la première lecture échoue aussitôt (dossier effacé) : les autres devis ont bien leurs plans", async () => {
  const m = monde({ premiereEchoue: true });
  const r = await creerLesDevisSurPlans([C1, "c2", "c3"], DEPOSE, undefined, m.acces());
  assert.ok("quoteIds" in r);
  assert.equal(r.quoteIds.length, 3);
  // Toutes les copies avant la moindre lecture.
  assert.ok(m.gestes.indexOf("lire q1-" + C1) > m.gestes.lastIndexOf("copier c3"));
  for (const q of r.quoteIds) assert.deepEqual(m.lus.get(q), ["01-plan.pdf", "02-coupe.pdf"]);
});

test("la première création ratée : aucun devis, aucune copie, les plans déposés retirés ; une suivante ratée : seule sa copie part", async () => {
  const premier = monde({ creationRatee: [C1] });
  assert.deepEqual(await creerLesDevisSurPlans([C1, "c2"], DEPOSE, undefined, premier.acces()), { error: "Création impossible (Essai)." });
  assert.equal(premier.gestes.some((g) => g.startsWith("copier") || g.startsWith("lire")), false);
  assert.equal(premier.stockage.has(DEPOSE), false);
  const second = monde({ creationRatee: ["c2"] });
  const r = await creerLesDevisSurPlans([C1, "c2", "c3"], DEPOSE, undefined, second.acces());
  assert.ok("quoteIds" in r);
  assert.deepEqual(r.erreurs, ["Création impossible (Essai)."]);
  assert.ok(second.gestes.includes("retirer plans/c2/copie-1"));
  assert.equal(second.stockage.has("plans/c2/copie-1"), false);
});

test("la préparation qui échoue : le devis n'est pas supprimé, il passe en échec (« La préparation des plans a échoué ») ; ses plans partent, rien n'est copié ni lu", async () => {
  const m = monde();
  const prepare = { ...m.acces(), preparer: async () => ({ error: "Plan publié introuvable (Essai)." }) };
  const r = await creerLesDevisSurPlans([C1, "c2"], DEPOSE, undefined, prepare);
  assert.deepEqual(r, { error: "Plan publié introuvable (Essai).", enEchec: `q1-${C1}` });
  assert.deepEqual(m.gestes, [`créer ${C1}`, `échec q1-${C1}`, `retirer ${DEPOSE}`]);
  assert.deepEqual([m.quotes[0].status, m.quotes[0].error, m.quotes[0].plans_folder], ["error", "Plan publié introuvable (Essai).", null]);
  assert.equal(m.stockage.has(DEPOSE), false);
  // La page le dit sans parler d'une lecture : aucune n'a eu lieu.
  const e = etatDeLaLecture({ status: "error", updated_at: "2026-11-17T10:00:00Z", error: m.quotes[0].error!, description: m.quotes[0].description });
  assert.deepEqual(e, { etat: "echouee", erreur: "Plan publié introuvable (Essai).", preparation: true });
  assert.equal(titreDeLaLecture(e), "La préparation des plans a échoué");
  assert.equal(
    phraseDeLaLecture(e),
    "La préparation des plans a échoué : Plan publié introuvable (Essai). Aucune lecture n'a eu lieu : reprenez le devis pour joindre les plans à nouveau ou taper vos postes.",
  );
  // La vérification du dépôt impossible : rien n'est créé.
  const n = monde();
  const aveugle = { ...n.acces(), dejaServi: async () => null };
  assert.deepEqual(await creerLesDevisSurPlans([C1], DEPOSE, undefined, aveugle), { error: DEPOT_ILLISIBLE });
  assert.deepEqual(n.quotes, []);
});

test("pendant la préparation, le devis ne se présente jamais « prêt » : la vérification après coupure, la page et la liste le disent en lecture", async () => {
  const m = monde();
  let vu: { verif: DevisDuDepot[] | null; statut: string; description?: string } | null = null;
  let finir!: () => void;
  const lente = new Promise<void>((r) => (finir = r));
  const acces = {
    ...m.acces(),
    preparer: async () => {
      // L'écran relit le dépôt (après une coupure) pendant que le serveur prépare encore.
      vu = { verif: await m.acces().dejaServi(), statut: m.quotes[0].status, description: m.quotes[0].description };
      await lente;
      return {};
    },
  };
  const creation = creerLesDevisSurPlans([C1], DEPOSE, undefined, acces);
  while (vu === null) await tick();
  const v = vu as { verif: DevisDuDepot[]; statut: string; description?: string };
  // La vérification trouve le devis, « lecture en cours » (jamais « aucun », jamais « prêt »).
  assert.deepEqual(v.verif.map((d) => d.status), ["processing"]);
  // La page : verrouillée (statut « processing »), elle suit la lecture, la carte dit « Les plans se préparent ».
  const page = etatDeLaLecture({ status: v.statut, updated_at: new Date().toISOString(), error: null, description: v.description });
  assert.deepEqual([page.etat, "preparation" in page && page.preparation, titreDeLaLecture(page)], ["en_cours", true, "Les plans se préparent"]);
  // La liste : « lecture en cours » (à finir), pas « prêt » ; aucune écriture ne passe (enregistrement, postes : statut « done » exigé).
  assert.equal(etatDuDevis({ ...LU, status: v.statut }, "2026-11-17"), "a_finir");
  // Le retrait des plans demandé par l'écran ne passe pas : un devis tient le dossier.
  await m.acces().retirer(C1, DEPOSE);
  assert.equal(m.stockage.has(DEPOSE), true);
  finir();
  const r = await creation;
  assert.ok("quoteIds" in r);
  assert.deepEqual(m.lus.get(r.quoteIds[0]), ["01-plan.pdf", "02-coupe.pdf"]);
  // Lancée, la marque tombe : la carte redevient « L'IA lit les plans ».
  const lancee = etatDeLaLecture({ status: "processing", updated_at: new Date().toISOString(), error: null, description: m.quotes[0].description });
  assert.equal(titreDeLaLecture(lancee), "L'IA lit les plans");
});

test("« Arrêter la lecture » pendant la préparation : le devis redevient prêt, et aucune lecture ne part ensuite", async () => {
  const m = monde();
  const acces = {
    ...m.acces(),
    preparer: async () => {
      // Le patron arrête pendant la préparation (arreterLecture : prêt, dossier libéré, plans effacés).
      Object.assign(m.quotes[0], { status: "done", plans_folder: null, error: null });
      m.stockage.delete(DEPOSE);
      return {};
    },
  };
  const r = await creerLesDevisSurPlans([C1], DEPOSE, undefined, acces);
  assert.ok("quoteIds" in r);
  assert.deepEqual(r.erreurs, [PREPARATION_ARRETEE]);
  assert.equal(lectures(m.gestes).length, 0);
  assert.equal(m.quotes[0].status, "done");
  // Et un second lancement sur un devis déjà lancé ne part pas non plus.
  const n = monde();
  const ok = await creerLesDevisSurPlans([C1], DEPOSE, undefined, n.acces());
  assert.ok("quoteIds" in ok);
  assert.deepEqual(await n.acces().joindre(ok.quoteIds[0], DEPOSE), { error: PREPARATION_ARRETEE, arretee: true });
  assert.equal(lectures(n.gestes).length, 1);
});

test("double appui pendant la préparation : le second est refusé avant de rien verser (« Ces plans ont déjà servi »), une seule préparation", async () => {
  const m = monde();
  let preparations = 0;
  const avecPreparation = () => ({ ...m.acces(), preparer: async () => (preparations++, await tick(), await tick(), {}) });
  const [a, b] = await Promise.all([creerLesDevisSurPlans([C1], DEPOSE, undefined, avecPreparation()), creerLesDevisSurPlans([C1], DEPOSE, undefined, avecPreparation())]);
  const refuse = [a, b].find((r) => "error" in r);
  assert.ok(refuse && "error" in refuse);
  assert.match(refuse.error, /^Ces plans ont déjà servi/);
  assert.equal(preparations, 1);
  assert.equal(m.quotes.length, 1);
  assert.equal(lectures(m.gestes).length, 1);
});

test("un dépôt dont l'uuid est déjà le groupe d'anciens devis (ancien « Nouveau devis ») : refusé avant tout, rien n'est rattaché", async () => {
  // Un groupe de l'ancien parcours : group_id posé par le serveur, aucun dossier de plans aujourd'hui.
  const ancien: Devis = { id: "q-ancien", number: "2026-002", companyId: "c9", plans_folder: null, group_id: DEPOT, status: "done" };
  const m = monde({ deja: [ancien] });
  const r = await creerLesDevisSurPlans([C1], DEPOSE, undefined, m.acces());
  assert.ok("error" in r);
  assert.match(r.error, /devis n° 2026-002/);
  assert.deepEqual(m.gestes, []);
  assert.deepEqual(m.quotes.map((q) => q.id), ["q-ancien"]);
});

test("l'action : la vérification et la réservation passent par la base ; le dépôt porté par chaque devis ; lireLeDevisDuDossier", () => {
  const actions = readFileSync(join(process.cwd(), "src/app/(app)/_devis/actions.ts"), "utf8");
  const action = actions.slice(actions.indexOf("export async function creerUnDevisSurPlans("), actions.indexOf("export async function lireLeDevisDuDossier("));
  assert.match(action, /await creerLesDevisSurPlans\(ids, folder, input\.clientId, \{/);
  assert.match(action, /dejaServi: \(\) => devisDuDepot\(admin, folder\)/);
  assert.match(action, /\{ plansFolder: dossier, groupId: depot \}/);
  // Rien n'écrit dans le dépôt avant sa vérification et sa réservation : le plan du SITN et les plans du dossier sont versés
  // dans preparer, que sur-plans.ts n'appelle qu'après la naissance du premier devis.
  const avant = action.slice(0, action.indexOf("await creerLesDevisSurPlans("));
  assert.doesNotMatch(avant, /storePublishedPlan\(|copyDossierPlans\(|listPlans\(/);
  const lire = actions.slice(actions.indexOf("export async function lireLeDevisDuDossier("));
  assert.match(lire, /refusHorsEquipe\(supabase, user\.id\)/);
  assert.match(lire, /devisDuDepot\(supabase, String\(dossier\)\)/);
  // Le dépôt n'est jamais repris de ce que l'écran envoie au devis vide.
  const vide = readFileSync(join(process.cwd(), "src/quotes/vide.ts"), "utf8");
  assert.match(vide, /depot\?: \{ plansFolder: string; groupId: string \}/);
  assert.doesNotMatch(vide.slice(vide.indexOf("export type DevisVide"), vide.indexOf("function texte")), /plansFolder|groupId|plans_folder/);
});

test("le dépôt : son identifiant, et la phrase qui dit où est le devis", () => {
  assert.equal(depotDuDossier(DEPOSE), DEPOT);
  assert.equal(depotDuDossier("plans/x/y"), null);
  assert.equal(depotDuDossier(`${DEPOSE}/../autre`), null);
  const d = (number: string): DevisDuDepot => ({ id: number, number, companyId: C1, entreprise: "Carrelage (Essai)", status: "done", preparation: false, lien: "/x" });
  assert.equal(phraseDuDepotPris([d("2026-004")]), "Ces plans ont déjà servi : c'est le devis n° 2026-004 de Carrelage (Essai). Ouvrez-le ; rien de nouveau n'est créé.");
  assert.match(phraseDuDepotPris([d("2026-004"), d("2026-005"), d("2026-006")]), /\(et 2 autres pour les autres entreprises\)/);
});

test("l'ordre dans sur-plans.ts : le premier devis naît avant la préparation, et passe en échec si elle échoue", () => {
  const source = readFileSync(join(process.cwd(), "src/quotes/sur-plans.ts"), "utf8");
  const corps = source.slice(source.indexOf("export async function creerLesDevisSurPlans("));
  assert.ok(corps.indexOf("await acces.creer(premiere") < corps.indexOf("await acces.preparer?.()"));
  assert.ok(corps.indexOf("await acces.echouer(premier.quoteId, folder, prepare.error)") > corps.indexOf("await acces.preparer?.()"));
  const actions = readFileSync(join(process.cwd(), "src/app/(app)/_devis/actions.ts"), "utf8");
  assert.match(actions, /echouer: async \(quoteId, dossier, raison\) => void \(await echouerLaPreparation\(admin, quoteId, dossier, raison\)\)/);
  assert.match(actions, /lancerLaLectureDuDevisNe\(admin, quoteId, dossier, description, /);
  // Le devis né d'un dépôt est « lecture en cours » dès l'insertion.
  assert.match(readFileSync(join(process.cwd(), "src/quotes/vide.ts"), "utf8"), /status: depot \? "processing" : "done"/);
});

test("« le devis de ce dossier » : chaque devis dit s'il se prépare, par la même règle que la page (lectureDuDevis)", async () => {
  const { devisDuDepot } = await import("./depot-plans");
  const lignes = [
    { id: "q1", number: "2026-001", company_id: C1, status: "processing", created_at: "2026-11-17T10:00:00Z", updated_at: new Date().toISOString(), error: null, description: "", companies: { name: "Alpha (Essai)" } },
    { id: "q2", number: "2026-002", company_id: "c2", status: "processing", created_at: "2026-11-17T10:00:01Z", updated_at: new Date().toISOString(), error: null, description: "Faïence (Essai)", companies: { name: "Beta (Essai)" } },
    { id: "q3", number: "2026-003", company_id: "c3", status: "error", created_at: "2026-11-17T10:00:02Z", updated_at: new Date().toISOString(), error: "Plan illisible (Essai)", description: "", companies: { name: "Gamma (Essai)" } },
  ];
  const client = {
    from: () => {
      let parDepot = false;
      const b = {
        select: () => b,
        eq: (k: string) => ((parDepot = k === "group_id"), b),
        order: () => b,
        limit: async () => ({ data: parDepot ? lignes : [], error: null }),
      };
      return b;
    },
  } as never;
  const devis = await devisDuDepot(client, DEPOSE);
  assert.deepEqual(devis?.map((d) => [d.id, d.status, d.preparation]), [["q1", "processing", true], ["q2", "processing", false], ["q3", "error", true]]);
});

test("« Arrêter » pendant la préparation, trois entreprises : aucune copie, aucun autre devis, aucune lecture ; le plan reversé après l'arrêt est retiré", async () => {
  const m = monde();
  const acces = {
    ...m.acces(),
    preparer: async () => {
      // Le patron arrête (arreterLecture : prêt, dossier libéré, plans effacés)…
      Object.assign(m.quotes[0], { status: "done", plans_folder: null, error: null });
      m.stockage.delete(DEPOSE);
      // … puis le plan du SITN qui arrivait est reversé dans le dossier déposé.
      m.stockage.set(DEPOSE, ["sitn.pdf"]);
      return {};
    },
  };
  const r = await creerLesDevisSurPlans([C1, "c2", "c3"], DEPOSE, undefined, acces);
  assert.deepEqual(r, { quoteIds: [`q1-${C1}`], erreurs: [PREPARATION_ARRETEE] });
  assert.equal(m.quotes.length, 1);
  assert.equal(m.gestes.some((g) => g.startsWith("copier") || g.startsWith("lire") || g.startsWith("créer c")), false);
  assert.equal(m.stockage.has(DEPOSE), false);
  assert.equal(m.quotes[0].status, "done");
});

test("« Arrêter » pendant les copies, ou juste avant les lectures : rien ne part ; les devis déjà nés sont arrêtés, leurs copies retirées", async () => {
  // Pendant les copies : le premier est arrêté pendant la copie de la deuxième entreprise ; aucun autre devis ne naît.
  const m = monde();
  const base = m.acces();
  let copies = 0;
  const pendantLesCopies = {
    ...base,
    copier: async (companyId: string) => {
      const r = await base.copier(companyId);
      if (++copies === 1) Object.assign(m.quotes[0], { status: "done", plans_folder: null });
      return r;
    },
  };
  const r = await creerLesDevisSurPlans([C1, "c2", "c3"], DEPOSE, undefined, pendantLesCopies);
  assert.deepEqual(r, { quoteIds: [`q1-${C1}`], erreurs: [PREPARATION_ARRETEE] });
  assert.equal(m.quotes.length, 1);
  assert.equal(lectures(m.gestes).length, 0);
  assert.equal([...m.stockage.keys()].some((k) => k.includes("copie-")), false);

  // Juste avant les lectures (les autres devis déjà nés) : le lancement du premier refuse ; les autres sont arrêtés.
  const n = monde();
  const b = n.acces();
  const avantLesLectures = {
    ...b,
    joindre: async (quoteId: string, dossier: string) => {
      if (quoteId.startsWith("q1-")) Object.assign(n.quotes[0], { status: "done", plans_folder: null });
      return b.joindre(quoteId, dossier);
    },
  };
  const r2 = await creerLesDevisSurPlans([C1, "c2", "c3"], DEPOSE, undefined, avantLesLectures);
  assert.ok("quoteIds" in r2);
  assert.deepEqual(r2.erreurs, [PREPARATION_ARRETEE]);
  assert.equal(lectures(n.gestes).length, 0);
  assert.deepEqual(n.quotes.map((q) => [q.status, q.plans_folder]), [["done", null], ["done", null], ["done", null]]);
  assert.equal([...n.stockage.keys()].some((k) => k.includes("copie-")), false);
});
