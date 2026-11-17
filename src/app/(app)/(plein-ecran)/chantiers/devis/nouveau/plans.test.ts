import assert from "node:assert/strict";
import { test } from "node:test";
import { ajouterDesPlans, cheminDuPlan, refusDuDepot, TRAVAUX_DEMANDES, UnSeulDepart } from "./plans";

// « Partir des plans » : les contrôles du dépôt et le verrou du bouton, sans navigateur ni IA.

const plan = (name: string, size = 1_000, lastModified = 1) => ({ name, size, lastModified });

test("les plans acceptés : formats, 50 Mo par plan, le nombre, un même fichier gardé une fois", () => {
  const { fichiers, refus } = ajouterDesPlans([], [plan("rez.pdf"), plan("rez.pdf"), plan("etage.PNG"), plan("photo.heic"), plan("note.docx"), plan("gros.pdf", 51 * 1024 * 1024)], 20);
  assert.deepEqual(fichiers.map((f) => f.name), ["rez.pdf", "etage.PNG"]);
  assert.equal(refus, "Photo HEIC : enregistrez-la en JPEG.");
  assert.equal(ajouterDesPlans([plan("a.pdf")], [plan("b.pdf")], 1).refus, "20 plans au plus.");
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
