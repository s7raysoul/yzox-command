import assert from "node:assert/strict";
import { test } from "node:test";
import type { PriceItem } from "@/estimates/library";
import {
  calculerLaProposition,
  INDICATION_AJOUT,
  lireLaReponse,
  lireLesChoix,
  lireLIntention,
  messageDeLaConsigne,
  motsDuPatron,
  parleDeLaPortee,
  REGLES_CONSIGNE,
  type ReponseLue,
} from "./consigne";
import type { QuotePosition } from "./positions";

// Corrections du 25.11.2026, après le premier usage réel : « Ajouter avec l'IA » n'enferme plus l'IA dans les ajouts (tout le
// devis, avec une simple indication), une demande sur un poste qui va au-delà le dit par un champ sûr (depasseLaPortee), et
// l'IA parle au patron avec ses mots (consigne système, et le filet du code sur « consigne » et « portée »). Doublures
// seulement : aucune IA, aucune base.

const article = (id: string, designation: string, unit: string, unit_price: number): PriceItem => ({ id, cfc: "222", designation, unit, unit_price });
const BIBLIOTHEQUE = [article("inox", "Descente EP inox Ø 100", "m", 80), article("zinc", "Descente EP zinc Ø 100", "m", 55), article("crochet", "Crochet de chéneau zinc", "pce", 9.5)];
const poste = (designation: string, quantity: number, a: PriceItem): QuotePosition => ({
  cfc: "222",
  designation,
  quantity,
  unit: a.unit,
  matched_item_id: a.id,
  item_label: a.designation,
  unit_price: Number(a.unit_price),
  total: quantity * Number(a.unit_price),
  confidence: "haute",
  source: null,
  note: null,
});
const DEVIS = [poste("Descente en inox Ø 100", 12, BIBLIOTHEQUE[0]), poste("Chéneau en inox", 18, BIBLIOTHEQUE[0])];
const ch = (plus: Record<string, unknown>) => ({ action: "modifier", poste: 1, designation: "", quantite: 0, quantite_vient_de: "aucune", unite: "", cfc: "", article: "", option: "inchange", raison: "", ...plus });

// Les phrases exactes de l'écran du patron, le 25.11.2026 (portée « ajout », état « rien à changer »).
const RESUME_DU_PATRON =
  "La consigne demande de passer en zinc les postes de ferblanterie actuellement en inox. La portée choisie ne permet que d'ajouter des postes, sans modifier ceux qui existent. Je ne propose donc aucun changement.";
const NON_FAIT_DU_PATRON =
  "Le passage de l'inox au zinc n'est pas fait, car il faut modifier des postes existants alors que la portée choisie ne permet que des ajouts. Relancez la consigne avec la portée « tout le devis » pour le faire.";

test("filet des mots : une phrase sur la portée du logiciel est retirée, « consigne » devient « demande »", () => {
  assert.equal(motsDuPatron(RESUME_DU_PATRON), "Vous demandez de passer en zinc les postes de ferblanterie actuellement en inox. Je ne propose donc aucun changement.");
  // Toutes les phrases parlaient de la portée : rien ne reste (la ligne disparaît de l'écran).
  assert.equal(motsDuPatron(NON_FAIT_DU_PATRON), "");
  assert.equal(motsDuPatron("Consignes reçues."), "Demandes reçues.");
  assert.equal(motsDuPatron("Selon votre consigne, le zinc."), "Selon votre demande, le zinc.");
  // « consigné », « consigner », « porte » : d'autres mots, inchangés.
  assert.equal(motsDuPatron("Le prix consigné reste. La porte est en chêne."), "Le prix consigné reste. La porte est en chêne.");
  // La portée d'une poutre (un chiffre la suit, ou un adjectif la précède) : le sens du chantier, gardé.
  assert.equal(parleDeLaPortee("La poutre passe à une portée de 6.50 m."), false);
  assert.equal(parleDeLaPortee("Poutre lamellé-collé de grande portée."), false);
  assert.equal(parleDeLaPortee("Hors de la portée de cette demande."), true);
  assert.equal(parleDeLaPortee("La portee choisie ne permet pas."), true);
  // La question ne disparaît jamais : toutes ses phrases retirées, elle reste entière, « consigne » remplacé.
  assert.equal(motsDuPatron("Avec quelle portée ?", { garderSiVide: true }), "Avec quelle portée ?");
  assert.equal(motsDuPatron("La portée est un poste. Le zinc naturel ?", { garderSiVide: true }), "Le zinc naturel ?");
  // Un choix qui parle de la portée est écarté (2 valables au moins, sinon aucun).
  assert.deepEqual(lireLesChoix(["Oui, le zinc", "Changer la portée", "Non, l'inox"]), ["Oui, le zinc", "Non, l'inox"]);
});

test("filet des mots dans la réponse lue : résumé, question, choix, ce qui n'a pas été fait, raisons", () => {
  const lue = lireLaReponse(
    { resume: RESUME_DU_PATRON, question: "", non_fait: [NON_FAIT_DU_PATRON, "Pas de naissance en zinc : son prix est à donner."], changements: [ch({ designation: "Descente en zinc Ø 100", article: "P2", raison: "Comme le dit la consigne. La portée le permet." })] },
    DEVIS,
    BIBLIOTHEQUE,
  ) as ReponseLue;
  assert.doesNotMatch(JSON.stringify([lue.resume, lue.nonFait, lue.changements]), /consigne|port[ée]e/i);
  assert.deepEqual(lue.nonFait, ["Pas de naissance en zinc : son prix est à donner."]);
  assert.equal(lue.changements[0].raison, "Comme le dit la demande.");
  const question = lireLaReponse({ resume: "", question: "La consigne vise-t-elle aussi les naissances ?", choix: ["Oui", "Non"], non_fait: [], changements: [] }, DEVIS, BIBLIOTHEQUE) as ReponseLue;
  assert.equal(question.question, "La demande vise-t-elle aussi les naissances ?");
});

test("« Ajouter avec l'IA » : tout le devis, l'intention dite à l'IA comme simple indication ; une modification y est proposée", () => {
  assert.equal(lireLIntention("ajout"), "ajout");
  assert.equal(lireLIntention("autre"), null);
  assert.equal(lireLIntention(undefined), null);
  const m = messageDeLaConsigne({ entreprise: { name: "X", cfc_codes: [], activity_description: null }, positions: DEVIS, articles: BIBLIOTHEQUE, consigne: "je veux tout en zinc et non en inox", portee: { sorte: "devis" }, intention: "ajout" });
  assert.match(m, /## Ce que la demande peut changer\nTout le devis : tu peux modifier, retirer et ajouter des postes\./);
  assert.ok(m.includes(`## Indication\n${INDICATION_AJOUT}`));
  assert.match(INDICATION_AJOUT, /Ce n'est qu'une indication : si sa demande change aussi des postes existants .* fais ces changements normalement\./);
  // La réponse de l'IA sur tout le devis : la modification passe (rien n'est écarté pour la portée).
  const lue = lireLaReponse({ resume: "Je passe vos descentes en zinc.", question: "", non_fait: [], changements: [ch({ designation: "Descente en zinc Ø 100", article: "P2", raison: "Zinc au lieu d'inox." })] }, DEVIS, BIBLIOTHEQUE, { sorte: "devis" }) as ReponseLue;
  assert.equal(lue.changements.length, 1);
  assert.equal(lue.depasseLaPortee, false);
  const issue = calculerLaProposition({ positions: DEVIS, version: 1, empreinte: "e", consigne: "je veux tout en zinc", portee: { sorte: "devis" } }, lue);
  assert.equal(issue.etat, "prete");
  if (issue.etat === "prete") assert.equal(issue.proposition.changements[0].sorte, "modifie");
});

test("une demande sur un poste qui va au-delà : depasseLaPortee, posé par le code ou par l'IA ; jamais sur tout le devis", () => {
  const un = { sorte: "poste", rang: 0 } as const;
  // Le code écarte un ajout hors de la portée : la proposition (le poste visé) tient, et le dit.
  const parLeCode = lireLaReponse(
    { resume: "r", question: "", non_fait: [], changements: [ch({ designation: "Descente en zinc Ø 100", article: "P2", raison: "Zinc." }), { ...ch({ poste: 1, designation: "Crochets", quantite: 4, quantite_vient_de: "consigne", unite: "pce", article: "P3" }), action: "ajouter" }] },
    DEVIS,
    BIBLIOTHEQUE,
    un,
  ) as ReponseLue;
  assert.equal(parLeCode.depasseLaPortee, true);
  const prete = calculerLaProposition({ positions: DEVIS, version: 1, empreinte: "e", consigne: "x", portee: un }, parLeCode);
  assert.equal(prete.etat === "prete" && prete.proposition.depasseLaPortee, true);
  // L'IA le dit (rien de fait sur ce poste) : « rien à changer », et le champ le porte.
  const parLIA = lireLaReponse({ resume: "Votre demande vise tout le devis.", question: "", non_fait: [], changements: [], depasse_la_portee: true }, DEVIS, BIBLIOTHEQUE, un) as ReponseLue;
  assert.deepEqual(calculerLaProposition({ positions: DEVIS, version: 1, empreinte: "e", consigne: "x", portee: un }, parLIA), { etat: "sans_effet", resume: "Votre demande vise tout le devis.", nonFait: [], depasseLaPortee: true });
  // Sur tout le devis : jamais, même si l'IA le met ; une réponse sans le champ (enregistrée avant) : non.
  assert.equal((lireLaReponse({ resume: "r", question: "", non_fait: [], changements: [], depasse_la_portee: true }, DEVIS, BIBLIOTHEQUE, { sorte: "devis" }) as ReponseLue).depasseLaPortee, false);
  assert.equal((lireLaReponse({ resume: "r", question: "", non_fait: [], changements: [] }, DEVIS, BIBLIOTHEQUE, un) as ReponseLue).depasseLaPortee, false);
  // Un texte de l'IA qui parle de « tout le devis » ne suffit pas : seul le champ compte.
  assert.equal((lireLaReponse({ resume: "Relancez sur tout le devis.", question: "", non_fait: [], changements: [], depasse_la_portee: false }, DEVIS, BIBLIOTHEQUE, un) as ReponseLue).depasseLaPortee, false);
});

test("la consigne système : parler au patron à la deuxième personne, sans les mots du logiciel, avec les mots des boutons", () => {
  assert.match(REGLES_CONSIGNE, /à la deuxième personne \(« vous »\)/);
  assert.match(REGLES_CONSIGNE, /Jamais les mots « consigne » ni « portée », jamais « article P12 »/);
  assert.match(REGLES_CONSIGNE, /jamais le mot « CFC » ni un code CFC/);
  assert.match(REGLES_CONSIGNE, /« Changer la demande »/);
  assert.match(REGLES_CONSIGNE, /« Le faire sur tout le devis »/);
  assert.match(REGLES_CONSIGNE, /depasse_la_portee à true/);
  // Essai réel du 25.11.2026 : « je veux tout en silicate et non en acrylique » avait donné une question au lieu des changements.
  assert.match(REGLES_CONSIGNE, /« tout », « partout », « toutes les… » ne sont pas ambigus/);
  assert.match(REGLES_CONSIGNE, /ce n'est qu'une indication\. Fais toujours ce que sa demande dit, ajouts comme modifications\./);
  // Plus de « consigne » pour parler de la demande du patron (le seul reste : la valeur « consigne » du champ quantite_vient_de).
  assert.deepEqual(REGLES_CONSIGNE.match(/consigne/g)?.length, (REGLES_CONSIGNE.match(/« consigne »/g)?.length ?? 0));
});
