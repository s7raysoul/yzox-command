import assert from "node:assert/strict";
import { test } from "node:test";
import type { PriceItem } from "@/estimates/library";
import {
  appliquerLesChangements,
  calculerLaProposition,
  choisirLesChangements,
  lireLaPortee,
  lireLaReponse,
  messageDeLaConsigne,
  postesApresLaSelection,
  RIEN_DE_GARDE,
  totauxDeLaSelection,
  type Proposition,
  type ReponseLue,
} from "./consigne";
import { quoteTotals, type QuotePosition } from "./positions";

// Les trois portées d'une consigne (tout le devis, un poste, ajout seulement), les postes ajoutés (prix et quantité), et le
// choix des changements gardés avant « Appliquer ». Doublures seulement : aucune IA, aucune base.

const article = (id: string, designation: string, unit: string, unit_price: number, cfc = "222"): PriceItem => ({ id, cfc, designation, unit, unit_price });
const BIBLIOTHEQUE: PriceItem[] = [
  article("desc-inox", "Descente EP inox Ø 100", "m", 80),
  article("desc-zinc", "Descente EP zinc Ø 100", "m", 55),
  article("crochet", "Crochet de chéneau zinc", "pce", 9.5),
  article("chen-zinc", "Chéneau zinc dév. 333", "m", 70),
];
const poste = (designation: string, quantity: number, unit: string, a: PriceItem | null): QuotePosition => ({
  cfc: "222",
  designation,
  quantity,
  unit,
  matched_item_id: a?.id ?? null,
  item_label: a?.designation ?? null,
  unit_price: a ? Number(a.unit_price) : null,
  total: a ? quantity * Number(a.unit_price) : null,
  confidence: "haute",
  source: null,
  note: null,
});
const DEVIS = [poste("Descente en inox Ø 100", 12, "m", BIBLIOTHEQUE[0]), poste("Chéneau en zinc dév. 333", 18, "m", BIBLIOTHEQUE[3]), poste("Bandeau de rive", 10, "m", null)];

const ch = (plus: Record<string, unknown>) => ({ action: "modifier", poste: 1, designation: "", quantite: 0, quantite_vient_de: "aucune", unite: "", cfc: "", article: "", option: "inchange", raison: "", ...plus });
const reponse = (changements: unknown[]) => ({ resume: "Résumé.", question: "", non_fait: [], changements });

test("portée lue sur le devis de l'écran : tout le devis par défaut, un poste qui existe, ajout seulement", () => {
  assert.deepEqual(lireLaPortee(undefined, 3), { sorte: "devis" });
  assert.deepEqual(lireLaPortee({ sorte: "poste", rang: 2 }, 3), { sorte: "poste", rang: 2 });
  assert.deepEqual(lireLaPortee({ sorte: "poste", rang: 3 }, 3), { error: "Poste introuvable : rechargez la page." });
  assert.deepEqual(lireLaPortee({ sorte: "ajout" }, 3), { sorte: "ajout" });
  assert.deepEqual(lireLaPortee({ sorte: "tout" }, 3), { error: "Portée de la demande illisible : rechargez la page." });
  // L'IA reçoit tout le devis, et la portée en clair.
  const m = messageDeLaConsigne({ entreprise: { name: "X", cfc_codes: [], activity_description: null }, positions: DEVIS, articles: BIBLIOTHEQUE, consigne: "En zinc.", portee: { sorte: "poste", rang: 0 } });
  assert.match(m, /## Ce que la demande peut changer\nUn seul poste : la demande porte sur le poste 1 \(« Descente en inox Ø 100 »\).*aucun ajout, aucun retrait\. Si la demande va plus loin, depasse_la_portee vaut true\./);
  assert.match(m, /\n3 \| 222 \| Bandeau de rive \|/);
});

test("un seul poste : le poste visé d'abord, puis ses postes liés avec leur raison ; lié sans raison, ajout et retrait écartés", () => {
  const devis = [...DEVIS, poste("Coudes de descente en inox Ø 100", 6, "pce", null)];
  const lue = lireLaReponse(
    reponse([
      // Le poste lié vient avant dans la réponse : la proposition remet le poste visé en premier.
      ch({ poste: 4, designation: "Coudes de descente en zinc Ø 100", article: "aucun", raison: "Assortis à la descente en zinc." }),
      ch({ poste: 1, designation: "Descente en zinc Ø 100", article: "P2", raison: "Zinc." }),
      ch({ poste: 2, designation: "Chéneau en cuivre", article: "aucun", raison: "" }),
      { ...ch({ poste: 3, raison: "Plus utile." }), action: "retirer" },
      { ...ch({ poste: 1, designation: "Crochets", quantite: 4, quantite_vient_de: "consigne", unite: "pce", article: "P3", raison: "Manquent." }), action: "ajouter" },
    ]),
    devis,
    BIBLIOTHEQUE,
    { sorte: "poste", rang: 0 },
  ) as ReponseLue;
  assert.deepEqual(lue.changements.map((c) => [c.sorte, c.sorte === "ajoute" ? c.apres : c.rang, c.sorte === "modifie" ? (c.lie ?? false) : null]), [
    ["modifie", 0, false],
    ["modifie", 3, true],
  ]);
  assert.deepEqual(lue.nonFait, [
    "Le poste 2 était proposé sans raison avec le poste 1 : ce changement a été écarté.",
    "La demande portait sur le poste 1 : un ajout ou un retrait de poste a été écarté.",
  ]);
  const issue = calculerLaProposition({ positions: devis, version: 1, empreinte: "e", consigne: "En zinc.", portee: { sorte: "poste", rang: 0 } }, lue);
  assert.ok(issue.etat === "prete");
  const lignes = (issue as { proposition: Proposition }).proposition.changements;
  assert.deepEqual(lignes.map((l) => (l.sorte === "modifie" ? [l.rang, l.lie ?? false, l.raison] : null)), [
    [0, false, "Zinc."],
    [3, true, "Assortis à la descente en zinc."],
  ]);
  const apres = appliquerLesChangements(devis, lue.changements);
  assert.deepEqual([apres[0].designation, apres[0].unit_price], ["Descente en zinc Ø 100", 55]);
  assert.deepEqual([apres[3].designation, apres[3].unit_price], ["Coudes de descente en zinc Ø 100", null]);
  assert.deepEqual(apres.slice(1, 3), devis.slice(1, 3));
  // « lie » ne s'écrit jamais dans le devis.
  assert.equal("lie" in apres[3], false);
});

test("ajout seulement : aucune modification ni aucun retrait des postes existants", () => {
  const lue = lireLaReponse(
    reponse([
      ch({ poste: 1, article: "P2" }),
      { ...ch({ poste: 2 }), action: "retirer" },
      { ...ch({ poste: 2, designation: "Crochets de chéneau en zinc", quantite: 18, quantite_vient_de: "postes", unite: "pce", article: "P3", raison: "Un crochet par mètre de chéneau : 18 m." }), action: "ajouter" },
    ]),
    DEVIS,
    BIBLIOTHEQUE,
    { sorte: "ajout" },
  ) as ReponseLue;
  assert.deepEqual(lue.changements.map((c) => c.sorte), ["ajoute"]);
  assert.deepEqual(lue.nonFait, ["Cette demande ajoute des postes seulement : un changement d'un poste existant a été écarté."]);
  const apres = appliquerLesChangements(DEVIS, lue.changements);
  // Le poste ajouté se place après le chéneau (sa place logique, donnée par l'IA), les autres restent tels quels.
  assert.deepEqual(apres.map((p) => p.designation), ["Descente en inox Ø 100", "Chéneau en zinc dév. 333", "Crochets de chéneau en zinc", "Bandeau de rive"]);
  assert.deepEqual([apres[2].quantity, apres[2].unit_price, apres[2].matched_item_id, apres[2].total], [18, 9.5, "crochet", 171]);
  assert.match(apres[2].source ?? "", /^Quantité reprise des postes du devis : Un crochet par mètre/);
});

test("postes ajoutés : prix de la bibliothèque ou à donner ; quantité inconnue jamais devinée, à donner avant d'appliquer", () => {
  const lue = lireLaReponse(
    reponse([
      { ...ch({ poste: 3, designation: "Échafaudage de façade", quantite: 0, quantite_vient_de: "aucune", unite: "m2", article: "aucun", raison: "Demandé." }), action: "ajouter" },
      // Une quantité sans dire d'où elle vient : jamais présentée comme sûre, elle est à donner.
      { ...ch({ poste: 2, designation: "Crochets de chéneau", quantite: 25, quantite_vient_de: "aucune", unite: "pce", article: "P3" }), action: "ajouter" },
    ]),
    DEVIS,
    BIBLIOTHEQUE,
    { sorte: "ajout" },
  ) as ReponseLue;
  const issue = calculerLaProposition({ positions: DEVIS, version: 1, empreinte: "e", consigne: "Ajoute l'échafaudage et les crochets.", portee: { sorte: "ajout" } }, lue);
  assert.equal(issue.etat, "prete");
  if (issue.etat !== "prete") return;
  const p = issue.proposition;
  assert.deepEqual(
    p.changements.map((c) => (c.sorte === "ajoute" ? [c.poste.designation, c.poste.quantite, c.quantite, c.poste.prix, c.prix] : null)),
    [
      ["Échafaudage de façade", null, "a_donner", null, "a_donner"],
      ["Crochets de chéneau", null, "a_donner", 9.5, "bibliotheque"],
    ],
  );
  assert.equal(p.quantitesADonner, 2);
  assert.ok(p.nonFait.includes("Quantité de « Échafaudage de façade » inconnue : donnez-la avant d'appliquer."));
  // Les totaux de l'aperçu comptent ces postes pour zéro.
  assert.equal(p.totaux.apres.net, p.totaux.avant.net);

  // « Appliquer » sans les quantités : refusé ; avec, les postes s'écrivent ; un prix tapé pour le poste « prix à donner ».
  assert.deepEqual(choisirLesChangements(p.detail), { error: "Donnez la quantité de « Échafaudage de façade » avant d'appliquer, ou écartez ce poste." });
  const choisis = choisirLesChangements(p.detail, { quantites: { "0": 120, "1": 20 }, prix: { "0": 14.5 } });
  assert.ok("changements" in choisis);
  const ecrits = postesApresLaSelection(DEVIS, choisis.changements);
  assert.ok("positions" in ecrits);
  assert.deepEqual(
    ecrits.positions.map((x) => [x.designation, x.quantity, x.unit_price, x.matched_item_id, x.total]),
    [
      ["Descente en inox Ø 100", 12, 80, "desc-inox", 960],
      ["Chéneau en zinc dév. 333", 18, 70, "chen-zinc", 1260],
      ["Crochets de chéneau", 20, 9.5, "crochet", 190],
      ["Bandeau de rive", 10, null, null, null],
      ["Échafaudage de façade", 120, 14.5, null, 1740],
    ],
  );
  // Un prix tapé seulement pour un poste « prix à donner » (jamais par-dessus un prix de la bibliothèque).
  assert.deepEqual(choisirLesChangements(p.detail, { quantites: { "0": 1, "1": 1 }, prix: { "1": 5 } }), {
    error: "Ce poste a déjà son prix de la bibliothèque : donnez un prix seulement à un poste « prix à donner ».",
  });
});

test("garder ou écarter chaque changement : totaux recalculés, numéros contrôlés, au moins un changement", () => {
  const lue = lireLaReponse(
    reponse([
      ch({ poste: 1, designation: "Descente en zinc Ø 100", article: "P2" }),
      { ...ch({ poste: 3 }), action: "retirer" },
      { ...ch({ poste: 2, designation: "Crochets", quantite: 18, quantite_vient_de: "postes", unite: "pce", article: "P3" }), action: "ajouter" },
    ]),
    DEVIS,
    BIBLIOTHEQUE,
  ) as ReponseLue;
  const issue = calculerLaProposition({ positions: DEVIS, version: 1, empreinte: "e", consigne: "Zinc et crochets." }, lue);
  assert.ok(issue.etat === "prete");
  const p = (issue as { proposition: Proposition }).proposition;
  // Tout gardé : les totaux de la proposition.
  assert.deepEqual(totauxDeLaSelection(DEVIS, p), p.totaux.apres);
  // Seulement la descente en zinc : le total suit, calculé par quoteTotals sur les postes qu'écrira « Appliquer ».
  const seul = choisirLesChangements(p.detail, { gardes: [0] });
  assert.ok("changements" in seul);
  const apres = appliquerLesChangements(DEVIS, seul.changements);
  assert.deepEqual(totauxDeLaSelection(DEVIS, p, { gardes: [0] }), (({ escompte: _e, ...t }) => (void _e, t))(quoteTotals(apres)));
  assert.equal(apres.length, 3);
  assert.deepEqual(choisirLesChangements(p.detail, { gardes: [] }), { error: RIEN_DE_GARDE });
  assert.deepEqual(choisirLesChangements(p.detail, { gardes: [0, 0] }), { error: "Cette proposition a changé : rechargez la page." });
  assert.deepEqual(choisirLesChangements(p.detail, { gardes: [7] }), { error: "Cette proposition a changé : rechargez la page." });
  assert.deepEqual(choisirLesChangements(p.detail, { gardes: [0], quantites: { "2": 5 } }), { error: "Une quantité ou un prix vise un changement écarté : rechargez la page." });
});

test("un devis plein : les ajouts gardés ne dépassent jamais 300 postes", () => {
  const plein = Array.from({ length: 299 }, (_, i) => poste(`Poste ${i + 1}`, 1, "pce", null));
  const lue = lireLaReponse(
    reponse([
      { ...ch({ poste: 1 }), action: "retirer" },
      { ...ch({ poste: 299, designation: "Un", quantite: 1, quantite_vient_de: "consigne", unite: "pce" }), action: "ajouter" },
      { ...ch({ poste: 299, designation: "Deux", quantite: 1, quantite_vient_de: "consigne", unite: "pce" }), action: "ajouter" },
    ]),
    plein,
    BIBLIOTHEQUE,
  ) as ReponseLue;
  assert.equal(lue.changements.length, 3);
  // Écarter le retrait ferait 301 postes : refusé en clair.
  const sansRetrait = choisirLesChangements(lue.changements, { gardes: [1, 2] });
  assert.ok("changements" in sansRetrait);
  assert.deepEqual(postesApresLaSelection(plein, sansRetrait.changements), { error: "300 postes au plus par devis : écartez des ajouts." });
});
