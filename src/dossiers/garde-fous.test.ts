import assert from "node:assert/strict";
import { test } from "node:test";
import { zipSync } from "fflate";
import { clientLot } from "@/offers/client-lot-essai";
import { LECTURE_TROP_LONGUE, extractDossier } from "./extract";
import { ZIP_TROP_GROS, prepareDocuments } from "./files";
import { DOSSIER_BLOQUE_MS, LECTURE_INTERROMPUE, libererDossiersBloques } from "./process";

// Dossiers d'appel d'offres : archives piégées arrêtées avant d'être décompressées, lecture par l'IA arrêtée à son heure de
// fin, dossiers restés « en lecture » libérés par le ménage du matin. Aucune IA (client en doublure), aucune base.

const zeros = (n: number) => new Uint8Array(n);
const enc = (t: string) => new TextEncoder().encode(t);

/** Un ZIP dont le répertoire central annonce, pour chaque fichier, une taille décompressée de `annoncee` octets. */
function zipQuiMent(annoncee: number) {
  const zip = zipSync({ "a.txt": enc("bonjour ".repeat(100)) }, { level: 9 });
  const vue = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  for (let i = zip.length - 22; i >= 0; i--) {
    if (vue.getUint32(i, true) === 0x02014b50) vue.setUint32(i + 24, annoncee, true); // taille décompressée, répertoire central
  }
  return zip;
}

const note = (reports: { name: string; note?: string }[], nom: string) => reports.find((r) => r.name === nom)?.note ?? "";

test("une archive qui annonce une taille énorme est arrêtée avant d'être décompressée", async () => {
  const { reports, documents } = await prepareDocuments([{ name: "piege.zip", data: zipQuiMent(0xfffffff0) }]);
  assert.equal(documents.length, 0);
  assert.match(note(reports, "piege.zip"), new RegExp(ZIP_TROP_GROS));
});

test("le compteur est commun au dépôt entier, ZIP imbriqués compris", async () => {
  // Deux ZIP imbriqués de 600 Ko chacun, sous 1 Mo au total permis : le second dépasse (l'ancien compteur repartait à zéro).
  const interne = (nom: string) => zipSync({ [`${nom}.txt`]: zeros(600_000) }, { level: 9 });
  const externe = zipSync({ "un.zip": interne("un"), "deux.zip": interne("deux") }, { level: 0 });
  const { reports, documents } = await prepareDocuments([{ name: "dossier.zip", data: externe }], { maxDecompresse: 1_000_000 });
  assert.equal(documents.length, 1, "le premier passe");
  assert.match(note(reports, "dossier.zip › deux.zip"), new RegExp(ZIP_TROP_GROS));
  // Sous la limite, tout passe.
  const large = await prepareDocuments([{ name: "dossier.zip", data: externe }], { maxDecompresse: 10_000_000 });
  assert.equal(large.documents.length, 2);
});

test("une archive ordinaire se déplie comme avant", async () => {
  const zip = zipSync({ "cahier.txt": enc("Remise des offres : 2026-12-01"), "__MACOSX/._cahier.txt": enc("x"), "plans/": new Uint8Array(0) });
  const { documents, reports } = await prepareDocuments([{ name: "ao.zip", data: zip }]);
  assert.deepEqual(documents.map((d) => d.name), ["ao.zip › cahier.txt"]);
  assert.ok(reports.every((r) => r.used));
});

test("la lecture par l'IA s'arrête à son heure de fin et le dit", async () => {
  let appels = 0;
  // Un appel qui ne répond jamais, sauf à être interrompu par son signal.
  const client = {
    beta: {
      messages: {
        stream: (_p: unknown, options?: { signal?: AbortSignal }) => {
          appels++;
          return {
            finalMessage: () =>
              new Promise((_, rejeter) => options?.signal?.addEventListener("abort", () => rejeter(Object.assign(new Error("Request was aborted."), { name: "APIUserAbortError" })))),
          };
        },
      },
    },
  };
  const projet = { title: "Halle", canton: "VD", commune: "Morges" };
  await assert.rejects(
    extractDossier([{ name: "cahier.txt", kind: "text", text: "x" }], projet, [], { deadline: Date.now() + 30, client: client as never }),
    (e: Error) => e.message === LECTURE_TROP_LONGUE,
  );
  assert.equal(appels, 1);
  // L'heure déjà passée : aucun appel ne part.
  await assert.rejects(extractDossier([{ name: "cahier.txt", kind: "text", text: "x" }], projet, [], { deadline: Date.now() - 1, client: client as never }), (e: Error) => e.message === LECTURE_TROP_LONGUE);
  assert.equal(appels, 1);
});

test("ménage : un dossier resté « en lecture » plus de 20 minutes passe en échec, un dossier récent ou fini reste tel quel", async () => {
  const M = Date.parse("2026-11-25T05:00:00Z");
  const il = (ms: number) => new Date(M - ms).toISOString();
  const c = clientLot({
    tender_dossiers: [
      { project_id: "bloque", status: "processing", updated_at: il(DOSSIER_BLOQUE_MS + 60_000), error: null },
      { project_id: "recent", status: "processing", updated_at: il(60_000), error: null },
      { project_id: "fini", status: "done", updated_at: il(3 * DOSSIER_BLOQUE_MS), error: null },
    ],
  });
  assert.equal(await libererDossiersBloques(c as never, M), 1);
  assert.deepEqual(
    c.tables.tender_dossiers.map((d) => [d.project_id, d.status, d.error]),
    [
      ["bloque", "error", LECTURE_INTERROMPUE],
      ["recent", "processing", null],
      ["fini", "done", null],
    ],
  );
});
