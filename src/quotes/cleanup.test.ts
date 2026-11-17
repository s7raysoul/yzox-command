import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanupQuotes } from "./cleanup";

// Rattrapage des lectures interrompues : devis par devis, fausse base en mémoire (rien n'est écrit nulle part).

type Ligne = Record<string, unknown>;
function fausseBase(devis: Ligne[]) {
  const journal: string[] = [];
  const b0 = {
    journal,
    storage: { from: () => ({ list: async () => ({ data: [], error: null }), remove: async () => ({ data: null, error: null }) }) },
    from() {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      const b = {
        select: () => b,
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        lt: () => b,
        not: () => b,
        is: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        update: (v: Ligne) => ((valeurs = v), b),
        then: (r: (x: unknown) => unknown) => {
          const vises = devis.filter((l) => filtres.every((f) => f(l)));
          if (valeurs) {
            // Comme la base : un devis signé ne change plus de statut (YZ010).
            if (vises.some((l) => l.accepted_at || l.casse) && "status" in valeurs) return Promise.resolve({ data: null, error: { code: "YZ010", message: "signé" } }).then(r);
            for (const l of vises) Object.assign(l, valeurs);
          }
          return Promise.resolve({ data: vises.map((l) => ({ ...l })), error: null }).then(r);
        },
      };
      return b;
    },
  };
  return b0;
}

test("rattrapage : devis par devis ; un devis signé pendant la lecture est laissé, les autres sont rattrapés quand même", async () => {
  const devis: Ligne[] = [
    { id: "signe", company_id: "c1", status: "processing", version: 3, plans_folder: null, accepted_at: "2026-11-17T10:00:00Z" },
    { id: "nouveau", company_id: "c1", status: "processing", version: 0, plans_folder: null, accepted_at: null },
    { id: "ajout", company_id: "c1", status: "processing", version: 4, plans_folder: null, accepted_at: null },
  ];
  const base = fausseBase(devis);
  const erreurs: unknown[] = [];
  const avant = console.error;
  console.error = (...m: unknown[]) => void erreurs.push(m.join(" "));
  try {
    const r = await cleanupQuotes(base as never);
    assert.deepEqual(r, { staleQuotes: 2, removedFolders: 0, errors: 0 });
  } finally {
    console.error = avant;
  }
  assert.deepEqual(devis.map((d) => [d.id, d.status]), [["signe", "processing"], ["nouveau", "error"], ["ajout", "done"]]);
  assert.ok(erreurs.some((m) => String(m).includes("devis signe signé pendant une lecture")));
});

test("rattrapage : une écriture refusée pour un devis est journalisée, les suivants sont rattrapés", async () => {
  const devis: Ligne[] = [
    { id: "casse", company_id: "c1", status: "processing", version: 0, plans_folder: null, accepted_at: null, casse: true },
    { id: "suivant", company_id: "c1", status: "processing", version: 0, plans_folder: null, accepted_at: null },
  ];
  const avant = console.error;
  console.error = () => undefined;
  try {
    assert.deepEqual(await cleanupQuotes(fausseBase(devis) as never), { staleQuotes: 1, removedFolders: 0, errors: 1 });
  } finally {
    console.error = avant;
  }
  assert.equal(devis[1].status, "error");
});

test("N6 : un devis lu avant ce lot (version 0, des postes) dont la lecture de plans joints est interrompue redevient prêt, pas en échec", async () => {
  const { devisDejaLa } = await import("./cleanup");
  const poste = { designation: "Carrelage (Essai)", quantity: 10, unit: "m2", unit_price: 100, total: 1000 };
  assert.equal(devisDejaLa({ version: 0, positions: [] }), false);
  assert.equal(devisDejaLa({ version: 0, positions: null }), false);
  assert.equal(devisDejaLa({ version: 0, positions: [poste] }), true);
  assert.equal(devisDejaLa({ version: 2, positions: [] }), true);
  const devis: Ligne[] = [
    { id: "ancien", company_id: "c1", status: "processing", version: 0, positions: [poste], plans_folder: null, accepted_at: null, signed_on_paper_on: null },
    { id: "neuf", company_id: "c1", status: "processing", version: 0, positions: [], plans_folder: null, accepted_at: null, signed_on_paper_on: null },
    { id: "papier", company_id: "c1", status: "processing", version: 2, positions: [poste], plans_folder: null, accepted_at: null, signed_on_paper_on: "2026-11-15" },
  ];
  const avant = console.error;
  console.error = () => {};
  try {
    await cleanupQuotes(fausseBase(devis) as never);
  } finally {
    console.error = avant;
  }
  assert.deepEqual(devis.map((d) => [d.id, d.status]), [["ancien", "done"], ["neuf", "error"], ["papier", "processing"]]);
  assert.match(String(devis[0].error), /Lecture des plans joints interrompue/);
  assert.deepEqual(devis[0].positions, [poste]);
});

test("une préparation interrompue (« Partir des plans », serveur arrêté) : le devis vide qui tient son dossier passe en échec, ses plans partent", async () => {
  const { PREPARATION_INTERROMPUE, preparationInterrompue } = await import("./cleanup");
  const maintenant = Date.parse("2026-11-17T12:00:00Z");
  const vieux = "2026-11-17T09:00:00Z";
  const ne = { id: "ne", company_id: "11111111-1111-4111-8111-111111111111", status: "done", plans_folder: "plans/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222", sent_at: null, created_at: vieux, version: 0, positions: [], accepted_at: null };
  assert.equal(preparationInterrompue(ne, maintenant), true);
  // Né à l'instant (la préparation peut encore tourner), déjà des postes, déjà enregistré, envoyé, sans dossier : laissé.
  assert.equal(preparationInterrompue({ ...ne, created_at: "2026-11-17T11:30:00Z" }, maintenant), false);
  assert.equal(preparationInterrompue({ ...ne, positions: [{ designation: "Poste (Essai)" }] }, maintenant), false);
  assert.equal(preparationInterrompue({ ...ne, version: 2 }, maintenant), false);
  assert.equal(preparationInterrompue({ ...ne, sent_at: vieux }, maintenant), false);
  assert.equal(preparationInterrompue({ ...ne, plans_folder: null }, maintenant), false);
  assert.equal(preparationInterrompue({ ...ne, status: "processing" }, maintenant), false);

  // Le rattrapage lit l'heure réelle : un devis né trois heures avant elle (quel que soit le jour où le test tourne).
  const devis: Ligne[] = [{ ...ne, created_at: new Date(Date.now() - 3 * 3_600_000).toISOString() }];
  const r = await cleanupQuotes(fausseBase(devis) as never);
  assert.equal(r.staleQuotes, 1);
  assert.deepEqual([devis[0].status, devis[0].error, devis[0].plans_folder], ["error", PREPARATION_INTERROMPUE, null]);
  // La page dit l'échec avec ses deux issues, sans rien relancer : « La lecture des plans a échoué : … Reprenez le devis… ».
  const { etatDeLaLecture, phraseDeLaLecture } = await import("./lecture-plans");
  const etat = etatDeLaLecture({ status: "error", updated_at: vieux, error: PREPARATION_INTERROMPUE }, maintenant);
  assert.equal(etat.etat, "echouee");
  assert.equal(
    phraseDeLaLecture(etat),
    "La lecture des plans a échoué : Préparation des plans interrompue avant la lecture (aucun plan n'a été lu). Reprenez le devis pour joindre les plans à nouveau ou taper vos postes.",
  );
});

test("rattrapage : un devis né en préparation et jamais lancé (serveur arrêté), resté « en cours » : préparation interrompue, jamais relancé", async () => {
  const { PREPARATION_INTERROMPUE } = await import("./cleanup");
  const devis: Ligne[] = [{ id: "ne", company_id: "c1", status: "processing", version: 0, positions: [], description: "", plans_folder: null, accepted_at: null }];
  const r = await cleanupQuotes(fausseBase(devis) as never);
  assert.equal(r.staleQuotes, 1);
  assert.deepEqual([devis[0].status, devis[0].error], ["error", PREPARATION_INTERROMPUE]);
  const { etatDeLaLecture, titreDeLaLecture } = await import("./lecture-plans");
  assert.equal(titreDeLaLecture(etatDeLaLecture({ status: "error", updated_at: "2026-11-17T09:00:00Z", error: PREPARATION_INTERROMPUE, description: "" })), "La préparation des plans a échoué");
});
