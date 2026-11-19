import assert from "node:assert/strict";
import { test } from "node:test";
import { ENVOI_EN_COURS } from "@/offers/texte-envoi";
import { CHAINE_MAX_MS, depuisDeLaChaine, lettresDuGarder, planLettres, REDACTION_RECENTE_MS, redactionsEnCours, resumeLettres, type LettreLue } from "./lettres";

// Une lettre par entreprise, jamais de lettre commune : ce que « Garder » fait pour chaque entreprise gardée.

const A = "a";
const B = "b";
const lettre = (company_id: string, status: string, kind = "prise_de_contact", sent_at: string | null = null) => ({ company_id, kind, status, sent_at });

test("deux entreprises gardent le même chantier : chacune a sa propre lettre (aucun message commun)", () => {
  const plan = planLettres([A, B], [], null);
  assert.deepEqual([...plan], [
    [A, "a_preparer"],
    [B, "a_preparer"],
  ]);
  assert.deepEqual(resumeLettres(plan, 2, 0, true), { sorte: "preparation", n: 2, architecte: true });
});

test("A gardé puis B gardé : la lettre de A ne bouge pas, B reçoit la sienne", () => {
  // Second geste, pour B seule (entreprise choisie) : A n'est même pas dans le geste.
  assert.deepEqual([...planLettres([B], [lettre(A, "brouillon")], null)], [[B, "a_preparer"]]);
  // Second geste en « Toutes », A recochée : sa lettre existe, rien n'est refait pour elle.
  assert.deepEqual([...planLettres([A, B], [lettre(A, "pret")], null)], [
    [A, "existe"],
    [B, "a_preparer"],
  ]);
});

test("ce qui existe déjà : lettre partie, message commun d'avant, lettre mise de côté, offre", () => {
  const plan = planLettres(
    ["envoyee", "commun", "commun_parti", "de_cote", "offre", "rien"],
    [lettre("envoyee", "envoye", "prise_de_contact", "2026-11-14T10:00:00Z"), lettre("de_cote", "ignore"), lettre("offre", "ignore", "offre")],
    { company_ids: ["commun", "commun_parti"], status: "pret" },
  );
  assert.equal(plan.get("envoyee"), "deja_ecrit");
  assert.equal(plan.get("commun"), "message_commun", "un ancien message commun encore à envoyer la couvre : pas de seconde lettre");
  assert.equal(plan.get("de_cote"), "reprise", "sa lettre mise de côté revient");
  assert.equal(plan.get("offre"), "existe", "une offre mise de côté n'est pas touchée");
  assert.equal(plan.get("rien"), "a_preparer");
  const parti = planLettres(["commun_parti"], [], { company_ids: ["commun_parti"], status: "envoye" });
  assert.equal(parti.get("commun_parti"), "deja_ecrit");
  const ecarte = planLettres(["x"], [], { company_ids: ["x"], status: "ignore" });
  assert.equal(ecarte.get("x"), "a_preparer", "un message commun écarté ne compte plus");
});

test("le résumé dit ce qui se passe vraiment", () => {
  assert.deepEqual(resumeLettres(new Map([[A, "existe"]]), 0, 0, true), { sorte: "existe" });
  assert.deepEqual(resumeLettres(new Map([[A, "deja_ecrit"]]), 0, 0, true), { sorte: "deja_ecrit" });
  assert.deepEqual(resumeLettres(new Map([[A, "a_preparer"]]), 0, 1, false), { sorte: "echec", n: 1 });
  // Une rédaction partie, l'autre non : jamais « une lettre par entreprise se prépare » tout court.
  assert.deepEqual(resumeLettres(new Map([[A, "a_preparer"], [B, "a_preparer"]]), 1, 1, true), { sorte: "en_partie", prepare: 1, echecs: 1 });
  assert.deepEqual(resumeLettres(new Map([[A, "reprise"]]), 0, 0, false), { sorte: "preparation", n: 1, architecte: false });
});

// L'annulation d'un « Garder » : quelles lettres partent (nées d'une rédaction de « Garder »), lesquelles retournent de côté.
const GESTE = "2026-11-15T09:00:00.000Z";
const lue = (id: string, company_id: string, extra: Partial<LettreLue> = {}): LettreLue => ({
  id,
  company_id,
  kind: "prise_de_contact",
  status: "brouillon",
  sent_at: null,
  send_error: null,
  created_at: "2026-11-15T09:00:30.000Z",
  updated_at: "2026-11-15T09:00:30.000Z",
  ...extra,
});
const GARDEES = [
  { companyId: A, depuis: GESTE },
  { companyId: B, depuis: GESTE },
];
const toutes = (...ids: string[]) => new Set(ids);

test("annuler « Garder » : seule la lettre née de sa rédaction et jamais retouchée est supprimée", () => {
  const lettres = [
    lue("creee", A),
    lue("retouchee", B, { updated_at: "2026-11-15T09:05:00.000Z" }),
    lue("partie", A, { status: "envoye", sent_at: "2026-11-15T09:02:00.000Z" }),
    lue("envoi_en_cours", B, { status: "envoye", send_error: ENVOI_EN_COURS, updated_at: "2026-11-15T09:03:00.000Z" }),
    lue("autre_entreprise", "c"),
    lue("offre", A, { kind: "offre" }),
    lue("avant", A, { created_at: "2026-11-10T08:00:00.000Z", updated_at: "2026-11-10T08:00:00.000Z" }),
  ];
  const r = lettresDuGarder(lettres, GARDEES, { issues: toutes(...lettres.map((l) => l.id)) });
  assert.deepEqual(r.aSupprimer.map((l) => l.id), ["creee"]);
  assert.deepEqual(r.aRemettreDeCote, [], "une lettre d'avant, jamais touchée par le geste, reste telle quelle");
});

test("une lettre préparée autrement (« Préparer la lettre ») après le geste n'est jamais supprimée par « Annuler »", () => {
  const preparee = lue("preparee", B, { created_at: "2026-11-15T09:01:00.000Z", updated_at: "2026-11-15T09:01:00.000Z" });
  assert.deepEqual(lettresDuGarder([preparee], GARDEES, { issues: toutes() }).aSupprimer, []);
  assert.deepEqual(lettresDuGarder([preparee], GARDEES, { issues: toutes("preparee") }).aSupprimer.map((l) => l.id), ["preparee"]);
});

test("reprise connue de l'annulation en mémoire : remise de côté seulement à sa date exacte ; retouchée dans la minute, elle reste", () => {
  const reprise = lue("reprise", A, { created_at: "2026-11-01T08:00:00.000Z", updated_at: "2026-11-15T09:00:01.000Z" });
  const repris = [{ id: "reprise", updatedAt: "2026-11-15T09:00:01.000Z" }];
  assert.deepEqual(lettresDuGarder([reprise], GARDEES, { issues: toutes(), repris }).aRemettreDeCote.map((l) => l.id), ["reprise"]);
  // Garder, retoucher la lettre 20 secondes après, annuler : elle reste en préparation.
  const retouchee = { ...reprise, updated_at: "2026-11-15T09:00:21.000Z" };
  assert.deepEqual(lettresDuGarder([retouchee], GARDEES, { issues: toutes(), repris }).aRemettreDeCote, []);
  // Une lettre que ce geste n'a pas reprise : jamais.
  assert.deepEqual(lettresDuGarder([reprise], GARDEES, { issues: toutes(), repris: [] }).aRemettreDeCote, []);
});

test("fiche ou registre (sans annulation en mémoire) : seules les lettres que la décision d'avant avait mises de côté", () => {
  const reprise = lue("reprise", A, { created_at: "2026-11-01T08:00:00.000Z", updated_at: "2026-11-15T09:00:01.000Z" });
  const autre = lue("autre", A, { id: "autre", created_at: "2026-11-01T08:00:00.000Z", updated_at: "2026-11-15T09:00:02.000Z" });
  assert.deepEqual(lettresDuGarder([reprise, autre], GARDEES, { issues: toutes(), candidates: toutes("reprise") }).aRemettreDeCote.map((l) => l.id), ["reprise"]);
  // Sans candidates ni repris : rien ne retourne de côté.
  assert.deepEqual(lettresDuGarder([reprise], GARDEES, { issues: toutes() }).aRemettreDeCote, []);
});

test("« Changer » de A à A + B : la lettre de A, restée cochée, n'est ni supprimée ni remise de côté", () => {
  const lettres = [lue("lettre_a", A), lue("reprise_a", A, { created_at: "2026-11-01T08:00:00.000Z", updated_at: "2026-11-15T09:00:01.000Z" })];
  const r = lettresDuGarder(lettres, [{ companyId: A, depuis: GESTE }], {
    issues: toutes("lettre_a"),
    garderPour: [A, B],
    repris: [{ id: "reprise_a", updatedAt: "2026-11-15T09:00:01.000Z" }],
  });
  assert.deepEqual([r.aSupprimer, r.aRemettreDeCote], [[], []]);
  // Puis « Garder » pour A et B : la lettre de A existe, seule B en reçoit une.
  assert.deepEqual([...planLettres([A, B], [lue("lettre_a", A)], null)], [
    [A, "existe"],
    [B, "a_preparer"],
  ]);
});

test("« Annuler » après « Changer » : la lettre née du premier « Garder » se défait aussi ; une lettre préparée autrement entre-temps reste", () => {
  const lettreA = lue("lettre_a", A, { created_at: "2026-11-15T09:00:30.000Z", updated_at: "2026-11-15T09:00:30.000Z" });
  const prepareeB = lue("preparee_b", B, { created_at: "2026-11-15T09:01:00.000Z", updated_at: "2026-11-15T09:01:00.000Z" });
  const lettreB = lue("lettre_b", B, { created_at: "2026-11-15T09:02:40.000Z", updated_at: "2026-11-15T09:02:40.000Z" });
  const changer = "2026-11-15T09:02:00.000Z";
  const depuis = depuisDeLaChaine(changer, GESTE);
  const r = lettresDuGarder([lettreA, prepareeB, lettreB], [{ companyId: A, depuis }, { companyId: B, depuis }], { issues: toutes("lettre_a", "lettre_b") });
  assert.deepEqual(r.aSupprimer.map((l) => l.id), ["lettre_a", "lettre_b"]);
});

test("heure du premier geste forgée : jamais plus de deux heures avant l'heure du geste lue en base", () => {
  assert.equal(CHAINE_MAX_MS, 2 * 60 * 60_000);
  const geste = "2026-11-15T12:00:00.000Z";
  assert.equal(depuisDeLaChaine(geste, "2026-11-15T11:30:00.000Z"), "2026-11-15T11:30:00.000Z");
  // writtenAt et lettresDepuis forgés ensemble (trois jours plus tôt) : ignorés, on garde l'heure du geste.
  assert.equal(depuisDeLaChaine(geste, "2026-11-12T12:00:00.000Z"), geste);
  assert.equal(depuisDeLaChaine(geste, "2026-11-15T13:00:00.000Z"), geste, "après le geste : ignorée");
  assert.equal(depuisDeLaChaine(geste, "pas une date"), geste);
  assert.equal(depuisDeLaChaine(geste, null), geste);
  // Aucune lettre plus ancienne que le geste (à deux heures près) n'est supprimée, même née d'une rédaction de « Garder ».
  const vieille = lue("vieille", A, { created_at: "2026-11-13T09:00:00.000Z", updated_at: "2026-11-13T09:00:00.000Z" });
  const depuis = depuisDeLaChaine(geste, "2026-11-12T12:00:00.000Z");
  assert.deepEqual(lettresDuGarder([vieille], [{ companyId: A, depuis }], { issues: toutes("vieille") }).aSupprimer, []);
});

test("une rédaction restée « en cours » (tâche coupée) ne bloque pas la lettre : seules les tâches récentes comptent", () => {
  const maintenant = Date.parse("2026-11-15T10:00:00.000Z");
  const taches = [
    { payload: { companyId: A }, created_at: "2026-11-15T09:55:00.000Z", started_at: null },
    { payload: { companyId: B }, created_at: "2026-11-15T08:00:00.000Z", started_at: "2026-11-15T08:00:05.000Z" },
  ];
  assert.equal(REDACTION_RECENTE_MS, 20 * 60_000);
  assert.deepEqual([...redactionsEnCours(taches, maintenant)], [A]);
});

test("annuler « Garder » : les lettres de ce geste qui restent (corrigées, réservées, parties) sont rendues, pour que l'écran le dise", async () => {
  const { finDesLettresRestees } = await import("./lettres");
  const lettres = [
    lue("creee", A),
    lue("retouchee", B, { updated_at: "2026-11-15T09:05:00.000Z" }),
    lue("relue", B, { status: "pret", updated_at: "2026-11-15T09:04:00.000Z" }),
    lue("partie", A, { status: "envoye", sent_at: "2026-11-15T09:02:00.000Z" }),
    lue("envoi_en_cours", B, { status: "envoye", send_error: ENVOI_EN_COURS, updated_at: "2026-11-15T09:03:00.000Z" }),
    // Pas de ce geste : jamais dites.
    lue("preparee_autrement", A, { updated_at: "2026-11-15T09:06:00.000Z" }),
    lue("autre_entreprise", "c", { updated_at: "2026-11-15T09:06:00.000Z" }),
    lue("offre", A, { kind: "offre", updated_at: "2026-11-15T09:06:00.000Z" }),
    lue("avant", A, { created_at: "2026-11-10T08:00:00.000Z", updated_at: "2026-11-10T08:00:00.000Z" }),
  ];
  const issues = toutes("creee", "retouchee", "relue", "partie", "envoi_en_cours", "autre_entreprise", "offre", "avant");
  const r = lettresDuGarder(lettres, GARDEES, { issues });
  assert.deepEqual(r.aSupprimer.map((l) => l.id), ["creee"], "rien ne change à ce qui est supprimé");
  assert.deepEqual(r.restees, { corrigees: ["retouchee", "relue"], parties: ["partie", "envoi_en_cours"] });
  // Reprise par ce « Garder » puis retouchée : elle reste, corrigée ; reprise et jamais touchée : remise de côté, rien à dire.
  const reprise = lue("reprise", A, { created_at: "2026-11-10T08:00:00.000Z", updated_at: "2026-11-15T09:00:10.000Z" });
  const retouchee = { ...reprise, id: "reprise_retouchee", updated_at: "2026-11-15T09:30:00.000Z" };
  const repris = [{ id: "reprise", updatedAt: "2026-11-15T09:00:10.000Z" }, { id: "reprise_retouchee", updatedAt: "2026-11-15T09:00:10.000Z" }];
  const rr = lettresDuGarder([reprise, retouchee], GARDEES, { issues: toutes(), repris });
  assert.deepEqual([rr.aRemettreDeCote.map((l) => l.id), rr.restees], [["reprise"], { corrigees: ["reprise_retouchee"], parties: [] }]);
  // « Changer » : une entreprise restée cochée garde sa lettre, rien n'est dit pour elle.
  assert.deepEqual(lettresDuGarder(lettres, GARDEES, { issues, garderPour: [A, B] }).restees, { corrigees: [], parties: [] });
  assert.equal(finDesLettresRestees(r.restees), " ; les lettres que vous avez corrigées restent sur leur page ; les lettres déjà parties restent.");
  assert.equal(finDesLettresRestees({ corrigees: ["x", "x"], parties: [] }), " ; la lettre que vous avez corrigée reste sur sa page.");
  assert.equal(finDesLettresRestees(null), ".");
});

// 18.11.2026 : après un « Garder » sur l'accueil, plus de relecture de tout l'écran toutes les 5 secondes.
test("après un « Garder » : les rédactions de chaque chantier, en cours et finies (écrites ou en échec)", async () => {
  const { redactionsParChantier, REDACTION_RECENTE_MS } = await import("./lettres");
  const maintenant = Date.parse("2026-11-18T08:00:00Z");
  const tache = (projectId: string, status: string, depuis: number) => ({ payload: { projectId, companyId: "e1" }, status, created_at: new Date(maintenant - depuis).toISOString(), started_at: null });
  const etats = redactionsParChantier(
    ["p1", "p2", "p3"],
    [
      tache("p1", "running", 30_000),
      tache("p1", "queued", 30_000),
      tache("p1", "done", 30_000),
      tache("p2", "error", 30_000),
      // Restée « en cours » trop longtemps (coupée) : elle ne compte plus ; un autre chantier, une tâche sans chantier : ignorés.
      tache("p3", "running", REDACTION_RECENTE_MS + 1_000),
      tache("p9", "running", 1_000),
      { payload: null, status: "running", created_at: new Date(maintenant).toISOString(), started_at: null },
    ],
    maintenant,
  );
  assert.deepEqual(etats, { p1: { enCours: 2, finies: 1 }, p2: { enCours: 0, finies: 1 }, p3: { enCours: 0, finies: 0 } });
});

test("après un « Garder » pour trois entreprises : une relecture à chaque lettre finie, jamais deux pour la même, jamais deux à la fois", async () => {
  const { suiteDuSuivi } = await import("./lettres");
  const vu = { finies: new Map<string, number>(), aZero: new Set<string>() };
  const e = (enCours: number, finies: number) => ({ p1: { enCours, finies } });
  // Les trois lettres se rédigent : rien à relire.
  assert.deepEqual(suiteDuSuivi(["p1"], e(3, 0), vu, false), { relire: false, termines: [], encore: true });
  // Une lettre finie : une relecture ; la même réponse ensuite : pas de seconde relecture.
  assert.deepEqual(suiteDuSuivi(["p1"], e(2, 1), vu, false), { relire: true, termines: [], encore: true });
  assert.deepEqual(suiteDuSuivi(["p1"], e(2, 1), vu, false), { relire: false, termines: [], encore: true });
  // Une deuxième finie pendant qu'une relecture est en route : on attend, et on la redemande à la réponse suivante.
  assert.deepEqual(suiteDuSuivi(["p1"], e(1, 2), vu, true), { relire: false, termines: [], encore: true });
  assert.deepEqual(suiteDuSuivi(["p1"], e(1, 2), vu, false), { relire: true, termines: [], encore: true });
  // La troisième reste bloquée « en cours » : les deux premières sont déjà à l'écran, les questions continuent (une dernière
  // relecture viendra quand elles seront épuisées).
  assert.deepEqual(suiteDuSuivi(["p1"], e(1, 2), vu, false), { relire: false, termines: [], encore: true });
  // Elle finit (écrite ou en échec) : une relecture ; à la réponse d'après, le chantier n'est plus suivi.
  assert.deepEqual(suiteDuSuivi(["p1"], e(0, 3), vu, false), { relire: true, termines: [], encore: true });
  assert.deepEqual(suiteDuSuivi(["p1"], e(0, 3), vu, false), { relire: false, termines: ["p1"], encore: false });
});

test("après un « Garder » : une rédaction en échec, ou aucune rédaction, fait relire l'écran une fois puis cesse de dire « se rédige… »", async () => {
  const { suiteDuSuivi } = await import("./lettres");
  // p1 : sa seule rédaction a échoué (finie, plus rien en cours) ; p2 : aucune tâche (lettre sans destinataire) ; p3 : en cours.
  const etats = { p1: { enCours: 0, finies: 1 }, p2: { enCours: 0, finies: 0 }, p3: { enCours: 1, finies: 0 } };
  const vu = { finies: new Map<string, number>(), aZero: new Set<string>() };
  assert.deepEqual(suiteDuSuivi(["p1", "p2", "p3"], etats, vu, false), { relire: true, termines: [], encore: true });
  // La relecture encore en route à la réponse suivante : on ne retire rien de l'écran avant qu'elle soit finie.
  assert.deepEqual(suiteDuSuivi(["p1", "p2", "p3"], etats, vu, true), { relire: false, termines: [], encore: true });
  assert.deepEqual(suiteDuSuivi(["p1", "p2", "p3"], etats, vu, false), { relire: false, termines: ["p1", "p2"], encore: true });
  // Un chantier absent de la réponse compte comme sans rédaction.
  assert.deepEqual(suiteDuSuivi(["p4"], {}, { finies: new Map(), aZero: new Set() }, false), { relire: true, termines: [], encore: true });
});

test("après un « Garder » : une question légère toutes les 5 s, jamais deux à la fois, la relecture jamais pendant qu'une autre est en route, et une dernière à la fin", async () => {
  const { readFileSync } = await import("node:fs");
  const bloc = readFileSync("src/app/(app)/(coque)/_aujourdhui/lettres-qui-se-preparent.tsx", "utf8");
  // Plus de relecture à intervalle fixe : la question suivante ne part qu'après la réponse de la précédente.
  assert.doesNotMatch(bloc, /setInterval/);
  assert.match(bloc, /const etats = await redactionsDesChantiers\(chantiers\)\.catch\(\(\) => null\);/);
  assert.match(bloc, /suiteDuSuivi\(chantiers, etats, vu, relectureEnRoute\.current\)/);
  assert.match(bloc, /if \(questions < QUESTIONS_MAX\) minuteur = setTimeout\(demander, PAUSE_MS\);/);
  // Une seule façon de relire l'écran, dans une transition ; la dernière relecture quand les questions sont épuisées.
  assert.equal(bloc.match(/router\.refresh\(\)/g)?.length, 1);
  assert.match(bloc, /relire\(\(\) => router\.refresh\(\)\);/);
  assert.match(bloc, /else if \(!suite\?\.relire && !relectureEnRoute\.current\) relireLEcran\(\);/);
  // Un chantier reste suivi tant qu'une de ses lettres se rédige, même si une autre est déjà là.
  assert.match(bloc, /const suivies = lettresQuiSePreparent\.filter\(\(l\) => !termines\.includes\(l\.projectId\)\);/);
  assert.match(bloc, /const cle = suivies\.map\(/);
  // La question est une lecture de table : ni fonction lourde de la base, ni rafraîchissement, ni écriture.
  const actions = readFileSync("src/app/(app)/_decisions/gestes-actions.ts", "utf8");
  const question = actions.slice(actions.indexOf("export async function redactionsDesChantiers("));
  assert.match(question, /\.from\("jobs"\)\s*\.select\("payload, status, created_at, started_at"\)\s*\.eq\("type", "draft"\)\s*\.in\("payload->>projectId", ids\)/);
  assert.doesNotMatch(question, /\.rpc\(|revalidatePath|\.insert\(|\.update\(|\.delete\(/);
});
