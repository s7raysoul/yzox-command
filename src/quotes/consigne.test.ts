import assert from "node:assert/strict";
import { test } from "node:test";
import type { PriceItem } from "@/estimates/library";
import {
  appliquerLesChangements,
  calculerLaProposition,
  choisirLesChangements,
  CHOIX_LONGUEUR_MAX,
  erreurLisible,
  IA_NE_REPOND_PAS,
  OPTION_SANS_PRIX,
  optionSansPrix,
  postesApresLaSelection,
  lireLaConsigne,
  lireLaReponse,
  lireLesChoix,
  MAX_CHANGEMENTS,
  messageDeLaConsigne,
  prixToujoursLesMemes,
  articlesDesChangements,
  REGLES_CONSIGNE,
  REPONSE_ILLISIBLE,
  SCHEMA_CONSIGNE,
  texteDeLaBibliotheque,
  TROP_DE_CHANGEMENTS,
  type ReponseLue,
} from "./consigne";
import { CONSIGNE_REFUSEE, demanderALIA, erreurDuService, IA_CREDIT_EPUISE, IA_REQUETE_REFUSEE, reglageDeLaReflexion, REPONSE_TROP_LONGUE } from "./consigne-ia";
import { quoteTotals, type QuotePosition } from "./positions";

// Doublures seulement : aucun appel réel à l'IA, aucune base. Les articles et les postes sont fabriqués en mémoire.

const article = (id: string, designation: string, unit: string, unit_price: number, cfc = "222"): PriceItem => ({ id, cfc, designation, unit, unit_price });
const BIBLIOTHEQUE: PriceItem[] = [
  article("a-desc-inox", "Descente EP inox, Ø 100 mm", "m", 80),
  article("a-chen-inox", "Chéneau inox, dév. 333 mm", "m", 120),
  article("a-nais-inox", "Naissance inox", "pce", 40),
  article("a-desc-zinc", "Descente EP zinc-titane, Ø 100 mm", "m", 55),
  article("a-carrelage", "Carrelage de sol 30x30", "m2", 100, "281.6"),
  article("a-chen-zinc", "Chéneau zinc-titane, dév. 333 mm", "m", 70),
];

const poste = (designation: string, quantity: number, unit: string, a: PriceItem | null, plus: Partial<QuotePosition> = {}): QuotePosition => ({
  cfc: a?.cfc ?? null,
  designation,
  quantity,
  unit,
  matched_item_id: a?.id ?? null,
  item_label: a?.designation ?? null,
  unit_price: a ? Number(a.unit_price) : null,
  total: a ? Math.round(quantity * Number(a.unit_price) * 100) / 100 : null,
  confidence: "haute",
  source: "Plan façade",
  note: null,
  ...plus,
});

const DEVIS: QuotePosition[] = [
  poste("Descente d'eaux pluviales en inox, Ø 100 mm", 12, "m", BIBLIOTHEQUE[0]),
  poste("Chéneau en inox, développé 333 mm", 18.5, "m", BIBLIOTHEQUE[1]),
  poste("Carrelage de sol 30x30", 40, "m2", BIBLIOTHEQUE[4]),
  poste("Naissance en inox", 4, "pce", BIBLIOTHEQUE[2]),
];

const changement = (plus: Record<string, unknown>) => ({ action: "modifier", poste: 1, designation: "", quantite: 0, quantite_vient_de: "aucune", unite: "", cfc: "", article: "", option: "inchange", raison: "", ...plus });
const reponse = (changements: unknown[], plus: Record<string, unknown> = {}) => ({ resume: "Résumé.", question: "", non_fait: [], changements, ...plus });

const base = { positions: DEVIS, version: 3, empreinte: "e1", consigne: "Je veux du zinc, pas de l'inox." };

test("inox → zinc sur plusieurs postes : prix de la bibliothèque, prix à donner, le reste intact, totaux avant/après", () => {
  const lue = lireLaReponse(
    reponse(
      [
        changement({ poste: 1, designation: "Descente d'eaux pluviales en zinc-titane, Ø 100 mm", article: "P4", raison: "Zinc au lieu d'inox." }),
        changement({ poste: 2, designation: "Chéneau en zinc-titane, développé 333 mm", article: "P6", raison: "Zinc au lieu d'inox." }),
        changement({ poste: 4, designation: "Naissance en zinc-titane", article: "aucun", raison: "Zinc au lieu d'inox." }),
      ],
      { non_fait: ["Pas de naissance en zinc dans votre bibliothèque : son prix est à donner."] },
    ),
    DEVIS,
    BIBLIOTHEQUE,
  ) as ReponseLue;
  assert.ok(!("error" in lue));
  const issue = calculerLaProposition(base, lue);
  assert.equal(issue.etat, "prete");
  if (issue.etat !== "prete") return;
  const p = issue.proposition;
  assert.deepEqual(
    p.changements.map((c) => [c.sorte, c.sorte === "modifie" ? c.apres.prix : null, c.sorte === "modifie" ? c.prix : null]),
    [
      ["modifie", 55, "bibliotheque"],
      ["modifie", 70, "bibliotheque"],
      ["modifie", null, "a_donner"],
    ],
  );
  // Le prix vient de l'article nommé, et le poste dit d'où il vient.
  const premier = p.changements[0];
  assert.ok(premier.sorte === "modifie");
  assert.deepEqual(premier.apres.article, { id: "a-desc-zinc", designation: "Descente EP zinc-titane, Ø 100 mm" });
  assert.deepEqual([premier.avant.total, premier.apres.total], [960, 660]);
  assert.deepEqual(p.nonFait, ["Pas de naissance en zinc dans votre bibliothèque : son prix est à donner."]);

  const apres = appliquerLesChangements(DEVIS, issue.proposition.detail);
  // Le carrelage n'est pas visé : il reste tel quel, à l'octet près.
  assert.deepEqual(apres[2], DEVIS[2]);
  assert.deepEqual([apres[0].edited, apres[0].matched_item_id, apres[0].unit_price, apres[0].quantity], [true, "a-desc-zinc", 55, 12]);
  assert.deepEqual([apres[3].matched_item_id, apres[3].unit_price, apres[3].total], [null, null, null]);
  // Les totaux sont ceux de quoteTotals, la seule règle de calcul.
  assert.deepEqual(p.totaux.avant.net, quoteTotals(DEVIS).net);
  assert.deepEqual(p.totaux.apres.net, quoteTotals(apres).net);
  assert.equal(p.totaux.apres.missing, 1);
  assert.equal(p.totaux.apres.net, 660 + 1295 + 4000);
});

test("consigne ambiguë : une question, et aucun changement même si l'IA en a mis", () => {
  const lue = lireLaReponse(reponse([changement({ article: "P4" })], { question: "Voulez-vous aussi les naissances en zinc ?" }), DEVIS, BIBLIOTHEQUE) as ReponseLue;
  assert.deepEqual(lue.changements, []);
  const issue = calculerLaProposition(base, lue);
  assert.deepEqual(issue, { etat: "question", question: "Voulez-vous aussi les naissances en zinc ?", choix: [], resume: "Résumé.", nonFait: [], depasseLaPortee: false });
  // Avec des réponses à toucher : gardées avec la question.
  const avecChoix = lireLaReponse(reponse([], { question: "Quel zinc voulez-vous ?", choix: ["Zinc-titane naturel", "Zinc prépatiné gris"] }), DEVIS, BIBLIOTHEQUE) as ReponseLue;
  assert.deepEqual(calculerLaProposition(base, avecChoix), { etat: "question", question: "Quel zinc voulez-vous ?", choix: ["Zinc-titane naturel", "Zinc prépatiné gris"], resume: "Résumé.", nonFait: [], depasseLaPortee: false });
  // Sans question, les choix ne servent à rien : jamais gardés.
  assert.deepEqual((lireLaReponse(reponse([], { choix: ["Oui", "Non"] }), DEVIS, BIBLIOTHEQUE) as ReponseLue).choix, []);
});

test("les réponses à toucher : courtes, sans doublon, jamais un prix ni un identifiant d'article, 2 à 4", () => {
  assert.deepEqual(lireLesChoix(["Oui, les plafonds", "Non, les murs"]), ["Oui, les plafonds", "Non, les murs"]);
  // Doublons (casse, accents, ponctuation) : un seul ; « autre chose » : le champ libre le fait déjà.
  assert.deepEqual(lireLesChoix(["Zinc prépatiné", "zinc prepatine.", "Zinc-titane", "Autre chose"]), ["Zinc prépatiné", "Zinc-titane"]);
  // Un prix, sous toutes ses formes, ou un identifiant d'article : écarté.
  for (const prix of ["Zinc à 62.00 le m", "Zinc, CHF 62", "Zinc 62 fr.", "Zinc 62.-", "Zinc 1'200 le lot", "Zinc à 62 francs", "Zinc (P12)"]) {
    assert.deepEqual(lireLesChoix([prix, "Zinc-titane", "Cuivre"]), ["Zinc-titane", "Cuivre"], prix);
  }
  // Une dimension n'est pas un prix.
  assert.deepEqual(lireLesChoix(["Descente Ø 100", "Descente Ø 120", "Plaques de 12.5 mm"]), ["Descente Ø 100", "Descente Ø 120", "Plaques de 12.5 mm"]);
  // Trop long : écarté plutôt que coupé au milieu d'un mot.
  assert.deepEqual(lireLesChoix(["x".repeat(CHOIX_LONGUEUR_MAX + 1), "Oui", "Non"]), ["Oui", "Non"]);
  // 4 au plus ; moins de 2 valables : aucune (la question se répond librement) ; pas une liste : aucune.
  assert.deepEqual(lireLesChoix(["A1", "B1", "C1", "D1", "E1"]), ["A1", "B1", "C1", "D1"]);
  assert.deepEqual(lireLesChoix(["Oui", "CHF 12"]), []);
  assert.deepEqual(lireLesChoix(["Oui", 3, null, ""]), []);
  assert.deepEqual(lireLesChoix("Oui, non"), []);
  // Les restes techniques de l'IA sont nettoyés comme ailleurs.
  assert.deepEqual(lireLesChoix(["`Oui`", "Non  merci"]), ["Oui", "Non merci"]);
});

test("la consigne système : l'interprétation la plus probable dans la question, des réponses à toucher, pas de sigle", () => {
  assert.match(REGLES_CONSIGNE, /dictée à voix haute/);
  assert.match(REGLES_CONSIGNE, /propose l'interprétation la plus probable/);
  assert.match(REGLES_CONSIGNE, /« Parlez-vous des plafonds suspendus \? »/);
  assert.match(REGLES_CONSIGNE, /choix : avec une question, 2 à 4 réponses courtes/);
  assert.match(REGLES_CONSIGNE, /Jamais de prix ni de montant/);
  assert.match(REGLES_CONSIGNE, /pas de sigle ni de code repris des désignations \(« Q4 »/);
  assert.deepEqual(SCHEMA_CONSIGNE.required, ["resume", "question", "choix", "non_fait", "changements", "depasse_la_portee"]);
  assert.deepEqual(SCHEMA_CONSIGNE.properties.depasse_la_portee, { type: "boolean" });
  assert.deepEqual(SCHEMA_CONSIGNE.properties.choix, { type: "array", items: { type: "string" } });
});

test("consigne sans effet : aucun changement, ou des changements qui ne changent rien", () => {
  const vide = lireLaReponse(reponse([], { resume: "Aucun poste en cuivre dans ce devis." }), DEVIS, BIBLIOTHEQUE) as ReponseLue;
  assert.deepEqual(calculerLaProposition(base, vide), { etat: "sans_effet", resume: "Aucun poste en cuivre dans ce devis.", nonFait: [], depasseLaPortee: false });
  // Même désignation, même article, même quantité : rien ne change, rien n'est proposé.
  const pareil = lireLaReponse(reponse([changement({ poste: 3, designation: DEVIS[2].designation, article: "P5", quantite: 40 })]), DEVIS, BIBLIOTHEQUE) as ReponseLue;
  assert.equal(calculerLaProposition(base, pareil).etat, "sans_effet");
});

test("réponse mal formée ou démesurée : refusée en entier", () => {
  assert.deepEqual(lireLaReponse("du texte", DEVIS, BIBLIOTHEQUE), { error: REPONSE_ILLISIBLE });
  assert.deepEqual(lireLaReponse({}, DEVIS, BIBLIOTHEQUE), { error: REPONSE_ILLISIBLE });
  assert.deepEqual(lireLaReponse({ resume: "x", changements: "tout" }, DEVIS, BIBLIOTHEQUE), { error: REPONSE_ILLISIBLE });
  assert.deepEqual(lireLaReponse(reponse(Array.from({ length: MAX_CHANGEMENTS + 1 }, () => changement({}))), DEVIS, BIBLIOTHEQUE), { error: TROP_DE_CHANGEMENTS });
});

test("l'IA qui triche : prix inventé, poste inconnu, poste changé deux fois, quantité folle, unité d'un autre article", () => {
  const lue = lireLaReponse(
    reponse([
      // Un identifiant hors de la liste envoyée, et un prix glissé en plus : jamais repris, ni l'ancien prix gardé.
      { ...changement({ poste: 1, designation: "Descente en zinc", article: "P99" }), unit_price: 999, prix: 999 },
      changement({ poste: 9, designation: "Poste fantôme", article: "P4" }),
      changement({ poste: 0, article: "P4" }),
      changement({ poste: 2, article: "P6" }),
      changement({ poste: 2, article: "P2" }),
      changement({ poste: 3, quantite: 400_000, quantite_vient_de: "consigne" }),
      // Un article au mètre pour un poste à la pièce : son prix ne vaut pas, il reste à donner.
      changement({ poste: 4, article: "P4" }),
    ]),
    DEVIS,
    BIBLIOTHEQUE,
  ) as ReponseLue;
  assert.ok(!("error" in lue));
  const apres = appliquerLesChangements(DEVIS, lue.changements);
  assert.equal(apres.length, 4);
  assert.deepEqual([apres[0].designation, apres[0].unit_price, apres[0].matched_item_id], ["Descente en zinc", null, null]);
  assert.match(apres[0].note ?? "", /ne vient pas de votre bibliothèque/);
  assert.ok(apres.every((p) => p.unit_price !== 999));
  assert.deepEqual([apres[1].matched_item_id, apres[1].unit_price], ["a-chen-zinc", 70]);
  assert.deepEqual(apres[2], DEVIS[2]);
  assert.deepEqual([apres[3].unit_price, apres[3].matched_item_id], [null, null]);
  assert.match(apres[3].note ?? "", /Unité du poste \(pce\) différente/);
  for (const phrase of [
    "Le prix proposé pour le poste 1 ne vient pas de votre bibliothèque : il reste à donner.",
    "Un changement visait un poste qui n'existe pas dans le devis : il a été écarté.",
    "Le poste 2 était changé deux fois : seul le premier changement est gardé.",
    "La quantité proposée pour le poste 3 n'est pas plausible : ce changement a été écarté.",
    "L'article proposé pour le poste 4 n'est pas dans la même unité : son prix reste à donner.",
  ]) {
    assert.ok(lue.nonFait.includes(phrase), phrase);
  }
});

test("ajouter, retirer, option : places, prix de la bibliothèque, option toujours chiffrée, au plus 300 postes", () => {
  const lue = lireLaReponse(
    reponse([
      { action: "ajouter", poste: 0, designation: "Installation de chantier", quantite: 1, quantite_vient_de: "consigne", unite: "fft", cfc: "", article: "aucun", option: "oui", raison: "Demandé." },
      { action: "ajouter", poste: 4, designation: "Chéneau zinc supplémentaire", quantite: 3, quantite_vient_de: "consigne", unite: "m", cfc: "", article: "P6", option: "oui", raison: "Demandé." },
      { action: "retirer", poste: 3, designation: "", quantite: 0, unite: "", cfc: "", article: "", option: "inchange", raison: "Plus de carrelage." },
      changement({ poste: 4, option: "oui" }),
      { action: "ajouter", poste: 2, designation: "", quantite: 2, quantite_vient_de: "consigne", unite: "m", cfc: "", article: "", option: "inchange", raison: "" },
    ]),
    DEVIS,
    BIBLIOTHEQUE,
  ) as ReponseLue;
  const apres = appliquerLesChangements(DEVIS, lue.changements);
  assert.deepEqual(
    apres.map((p) => [p.designation.slice(0, 22), p.unit_price, p.option === true]),
    [
      ["Installation de chanti", null, false],
      ["Descente d'eaux pluvia", 80, false],
      ["Chéneau en inox, dével", 120, false],
      ["Naissance en inox", 40, true],
      ["Chéneau zinc supplémen", 70, true],
    ],
  );
  assert.equal(apres[4].cfc, "222");
  assert.ok(lue.nonFait.includes("Un poste ajouté ne devient pas une option : une option a toujours un prix, donnez d'abord le sien."));
  assert.ok(lue.nonFait.includes("Un poste à ajouter n'avait pas de désignation, de quantité ou d'unité valables : il a été écarté."));
  // Le devis plein : un ajout de plus est écarté.
  const plein = Array.from({ length: 300 }, (_, i) => poste(`Poste ${i + 1}`, 1, "pce", null));
  const trop = lireLaReponse(reponse([{ action: "ajouter", poste: 300, designation: "Un de plus", quantite: 1, quantite_vient_de: "consigne", unite: "pce", cfc: "", article: "", option: "inchange", raison: "" }]), plein, BIBLIOTHEQUE) as ReponseLue;
  assert.deepEqual(trop.changements, []);
  assert.match(trop.nonFait[0], /ne peut pas dépasser 300 postes/);
});

test("changer d'unité sans changer d'article : le prix d'avant ne vaut plus, il est à donner", () => {
  const lue = lireLaReponse(reponse([changement({ poste: 3, unite: "m", quantite: 25, quantite_vient_de: "consigne" })]), DEVIS, BIBLIOTHEQUE) as ReponseLue;
  const apres = appliquerLesChangements(DEVIS, lue.changements);
  assert.deepEqual([apres[2].unit, apres[2].quantity, apres[2].unit_price, apres[2].total], ["m", 25, null, null]);
  assert.match(apres[2].source ?? "", /^Quantité de votre demande/);
});

test("ce que l'IA reçoit : la bibliothèque avec ses références, les postes avec prix, article, option et question", () => {
  const avecQuestion = [...DEVIS, poste("Plinthes", 8, "m", null, { question: { texte: "Tout le tour ?", choix: [{ libelle: "Oui", quantite: 10 }, { libelle: "Non", quantite: 8 }] }, unit_price: 17, option: true })];
  const m = messageDeLaConsigne({ entreprise: { name: "MS Charpente", cfc_codes: ["222"], activity_description: null }, positions: avecQuestion, articles: BIBLIOTHEQUE, consigne: "  Du zinc.  " });
  assert.match(m, /^Entreprise : MS Charpente\nCodes CFC : 222/);
  assert.match(m, /\n1 \| 222 \| Descente d'eaux pluviales en inox, Ø 100 mm \| 12 m \| 80\.00 CHF \| P1 \| base\n/);
  assert.match(m, /\n5 \| - \| Plinthes \| 8 m \| 17\.00 CHF \(tapé par l'entreprise\) \| aucun \| option \| question en attente : Tout le tour \?\n/);
  assert.match(m, /## Demande du patron\nDu zinc\.\n/);
  // Le mot « consigne » ne figure plus dans le message (l'IA le reprenait dans ses phrases pour le patron) ; aucune indication
  // d'entrée sans « Ajouter avec l'IA ».
  assert.doesNotMatch(m, /consigne/i);
  assert.doesNotMatch(m, /## Indication/);
  assert.match(texteDeLaBibliotheque(BIBLIOTHEQUE), /\nP4 \| 222 \| Descente EP zinc-titane, Ø 100 mm \| m \| 55\.00\n/);
  const suite = messageDeLaConsigne({ entreprise: { name: "X", cfc_codes: [], activity_description: null }, positions: DEVIS, articles: BIBLIOTHEQUE, consigne: "Oui, aussi.", suite: { consigne: "Du zinc.", question: "Les naissances aussi ?" } });
  assert.match(suite, /Demande : Du zinc\.\nTa question : Les naissances aussi \?\n\n## Réponse du patron, qui vaut demande\nOui, aussi\./);
  assert.deepEqual(lireLaConsigne("   "), { error: "Écrivez ce que l'IA doit changer dans le devis." });
  assert.deepEqual(lireLaConsigne("x".repeat(2001)), { error: "La demande est trop longue : 2 000 caractères au plus." });
});

test("« Appliquer » relit les prix : le même article au même prix, sinon refusé", () => {
  const lue = lireLaReponse(reponse([changement({ poste: 1, article: "P4" })]), DEVIS, BIBLIOTHEQUE) as ReponseLue;
  const attendus = articlesDesChangements(lue.changements);
  assert.deepEqual(attendus.map((a) => a.id), ["a-desc-zinc"]);
  assert.equal(prixToujoursLesMemes(attendus, [{ id: "a-desc-zinc", unit: "m", unit_price: "55.00" }]), true);
  assert.equal(prixToujoursLesMemes(attendus, [{ id: "a-desc-zinc", unit: "m", unit_price: 56 }]), false);
  assert.equal(prixToujoursLesMemes(attendus, []), false);
});

test("réglage de la réflexion selon le modèle", () => {
  assert.deepEqual(reglageDeLaReflexion("claude-opus-5-5"), {});
  assert.deepEqual(reglageDeLaReflexion("claude-fable-5-2"), {});
  assert.deepEqual(reglageDeLaReflexion("claude-opus-4-8"), { thinking: { type: "adaptive" } });
});

/** Un faux client de l'IA : garde la requête, rend le message donné. Aucun appel réel. */
function fauxClient(message: Record<string, unknown>) {
  const requetes: Record<string, unknown>[] = [];
  const client = { beta: { messages: { stream: (body: Record<string, unknown>) => (requetes.push(body), { finalMessage: async () => message }) } } };
  return { client: client as never, requetes };
}
const usage = { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const demande = { entreprise: { name: "X", cfc_codes: [], activity_description: null }, positions: DEVIS, articles: BIBLIOTHEQUE, consigne: "Du zinc.", deadline: Date.now() + 60_000 };

test("l'appel à l'IA : sortie structurée, sans préremplissage ; refus, réponse coupée, repli côté serveur", async () => {
  const bon = fauxClient({ stop_reason: "end_turn", model: "claude-opus-5-5", usage, content: [{ type: "text", text: JSON.stringify(reponse([])) }] });
  const r = await demanderALIA(demande, { client: bon.client });
  assert.deepEqual(r.brut, reponse([]));
  const requete = bon.requetes[0] as { model: string; messages: { role: string }[]; output_config: { format: { type: string }; effort: string }; thinking?: unknown; fallbacks?: unknown };
  assert.equal(requete.model, "claude-opus-5-5");
  assert.equal(requete.output_config.format.type, "json_schema");
  assert.equal(requete.output_config.effort, "high");
  assert.equal(requete.thinking, undefined);
  assert.equal(requete.fallbacks, "default");
  assert.deepEqual(requete.messages.map((m) => m.role), ["user"]);

  await assert.rejects(demanderALIA(demande, { client: fauxClient({ stop_reason: "refusal", model: "m", usage, content: [] }).client }), { message: CONSIGNE_REFUSEE });
  await assert.rejects(demanderALIA(demande, { client: fauxClient({ stop_reason: "max_tokens", model: "m", usage, content: [{ type: "text", text: "{" }] }).client }), { message: REPONSE_TROP_LONGUE });
  await assert.rejects(demanderALIA(demande, { client: fauxClient({ stop_reason: "end_turn", model: "m", usage, content: [{ type: "text", text: "pas du JSON" }] }).client }), { message: "Réponse illisible de l'IA : réessayez." });
  // Après un repli, seule la réponse qui suit le dernier bloc « fallback » compte.
  const repli = fauxClient({ stop_reason: "end_turn", model: "m", usage, content: [{ type: "text", text: "abandonné" }, { type: "fallback" }, { type: "text", text: JSON.stringify(reponse([], { resume: "Repli." })) }] });
  assert.equal(((await demanderALIA(demande, { client: repli.client })).brut as { resume: string }).resume, "Repli.");
});

test("une option chiffrée qui perd son prix (article « aucun », inconnu, autre unité) : « Appliquer » la refuse sans son prix", () => {
  // Le chéneau inox est une option chiffrée ; « en zinc » sans chéneau en zinc dans la bibliothèque.
  const avecOption = DEVIS.map((p, i) => (i === 1 ? { ...p, option: true } : p));
  for (const [nom, plus] of [
    ["article « aucun »", { article: "aucun" }],
    ["article inconnu", { article: "P99" }],
    ["autre unité", { article: "P3" }],
    ["unité changée", { unite: "m2" }],
  ] as const) {
    const lue = lireLaReponse(reponse([changement({ poste: 2, designation: "Chéneau en zinc, développé 333 mm", raison: "Zinc.", ...plus })]), avecOption, BIBLIOTHEQUE) as ReponseLue;
    assert.ok(!("error" in lue), nom);
    const issue = calculerLaProposition({ ...base, positions: avecOption }, lue);
    assert.ok(issue.etat === "prete", nom);
    const ligne = issue.proposition.changements[0];
    // Toujours une option, prix à donner : le patron le lit, et la raison est dans « ce que l'IA n'a pas fait ».
    assert.ok(ligne.sorte === "modifie" && ligne.apres.option && ligne.apres.prix === null && ligne.prix === "a_donner", nom);
    assert.ok(issue.proposition.nonFait.includes("Le poste 2 est une option : donnez son prix avant d'appliquer, ou décochez ce changement."), nom);
    // Sans prix : refusé, avec la phrase.
    const sans = choisirLesChangements(issue.proposition.detail, {});
    assert.ok(!("error" in sans));
    assert.ok(optionSansPrix(avecOption, sans.changements[0]), nom);
    assert.deepEqual(postesApresLaSelection(avecOption, sans.changements), { error: OPTION_SANS_PRIX }, nom);
    // Avec le prix donné par le patron : appliqué, l'option a son prix.
    const avec = choisirLesChangements(issue.proposition.detail, { prix: { "0": 65 } });
    assert.ok(!("error" in avec));
    const ecrit = postesApresLaSelection(avecOption, avec.changements);
    assert.ok(!("error" in ecrit), nom);
    assert.deepEqual([ecrit.positions[1].option, ecrit.positions[1].unit_price, ecrit.positions[1].total], [true, 65, 1202.5], nom);
  }
  // Un prix tapé à 4 décimales (petite fourniture à 0.0245 CHF) est gardé tel quel, comme partout ailleurs (prixExact).
  const lue = lireLaReponse(reponse([changement({ poste: 2, designation: "Chéneau en zinc, développé 333 mm", raison: "Zinc.", article: "aucun" })]), avecOption, BIBLIOTHEQUE) as ReponseLue;
  const fin = calculerLaProposition({ ...base, positions: avecOption }, lue);
  assert.ok(fin.etat === "prete");
  const precis = choisirLesChangements(fin.proposition.detail, { prix: { "0": 0.0245 } });
  assert.ok(!("error" in precis));
  assert.equal((precis.changements[0] as { prixSaisi?: number }).prixSaisi, 0.0245);
  // Le même changement, l'option remise dans le devis de base (« non ») : plus d'option, le prix peut attendre.
  const versLaBase = lireLaReponse(reponse([changement({ poste: 2, article: "aucun", option: "non", raison: "Zinc." })]), avecOption, BIBLIOTHEQUE) as ReponseLue;
  const choisis = choisirLesChangements(versLaBase.changements, {});
  assert.ok(!("error" in choisis));
  assert.ok(!("error" in postesApresLaSelection(avecOption, choisis.changements)));
  // Un poste ajouté en option sans article : il reste dans le devis de base (jamais une option sans prix).
  const ajout = lireLaReponse(
    reponse([changement({ action: "ajouter", poste: 2, designation: "Crochets de chéneau", quantite: 4, quantite_vient_de: "consigne", unite: "pce", article: "aucun", option: "oui", raison: "Manquent." })]),
    DEVIS,
    BIBLIOTHEQUE,
    { sorte: "ajout" },
  ) as ReponseLue;
  assert.ok(!("error" in ajout));
  assert.ok(ajout.changements[0].sorte === "ajoute" && ajout.changements[0].option === false);
  assert.ok(!optionSansPrix(DEVIS, ajout.changements[0]));
  // Un poste que la consigne ne touche pas (une option déjà sans prix dans le devis) ne bloque pas les autres changements.
  const ancienne = avecOption.map((p, i) => (i === 1 ? { ...p, matched_item_id: null, item_label: null, unit_price: null, total: null } : p));
  const autre = lireLaReponse(reponse([changement({ poste: 1, article: "P4", raison: "Zinc." })]), ancienne, BIBLIOTHEQUE) as ReponseLue;
  assert.ok(!("error" in postesApresLaSelection(ancienne, autre.changements)));
});

test("une erreur du service d'IA : aucun code à l'écran, la demande gardée ; le code reste au journal", () => {
  const journal: unknown[][] = [];
  const avant = console.error;
  console.error = (...a: unknown[]) => void journal.push(a);
  try {
    assert.equal(erreurDuService({ status: 500, message: "Internal server error" }).message, IA_NE_REPOND_PAS);
    assert.equal(erreurDuService({ status: 529, message: "Overloaded" }).message, IA_NE_REPOND_PAS);
    assert.equal(erreurDuService({ status: undefined, message: "fetch failed" }).message, IA_NE_REPOND_PAS);
    assert.equal(erreurDuService({ status: 400, message: "bad request" }).message, IA_REQUETE_REFUSEE);
    assert.equal(erreurDuService({ status: 400, message: "Your credit balance is too low" }).message, IA_CREDIT_EPUISE);
  } finally {
    console.error = avant;
  }
  for (const t of [IA_NE_REPOND_PAS, IA_REQUETE_REFUSEE]) assert.doesNotMatch(t, /\d/);
  assert.equal(IA_NE_REPOND_PAS, "L'IA ne répond pas pour le moment. Votre demande est gardée.");
  // Le code est au journal du serveur, pas dans la phrase.
  assert.deepEqual(
    journal.map((a) => (a[1] as { status: unknown }).status),
    [500, 529, "réseau", 400, 400],
  );
  // Une tâche d'avant qui a gardé l'ancienne phrase : la nouvelle la remplace à l'écran ; toute autre erreur reste telle quelle.
  assert.equal(erreurLisible("Erreur du service d'IA (500) : réessayez."), IA_NE_REPOND_PAS);
  assert.equal(erreurLisible("Erreur du service d'IA (réseau) : réessayez."), IA_NE_REPOND_PAS);
  assert.equal(erreurLisible("Réponse illisible de l'IA : réessayez."), "Réponse illisible de l'IA : réessayez.");
});
