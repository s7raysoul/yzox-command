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

// Les phrases de chantier relevées par la relecture adverse (la charpente : « portée » est un mot de tous les jours).
const PHRASES_DE_CHANTIER = [
  "Pas de poutre de cette portée dans votre bibliothèque : son prix est à donner.",
  "Je n'ai pas changé les sablières : leur portée n'est pas indiquée dans le devis.",
  "Pas d'article pour une poutre de portée env. 6 m : prix à donner.",
  "Même portée que la poutre principale, même section.",
  "Respectez la consigne de sécurité du chantier.",
];

test("filet des mots, réponse neuve : aucune phrase retirée ; « la consigne » devient « la demande » seulement quand c'est la demande", () => {
  // Rien n'est retiré, même une tournure du logiciel : la consigne système fait le travail.
  for (const p of [...PHRASES_DE_CHANTIER, "Ce changement sort de la portée du poste 4."]) assert.equal(motsDuPatron(p), p);
  assert.equal(motsDuPatron(RESUME_DU_PATRON), RESUME_DU_PATRON.replace("La consigne demande", "Vous demandez"));
  assert.equal(motsDuPatron("Selon votre consigne, le zinc."), "Selon votre demande, le zinc.");
  assert.equal(motsDuPatron("La consigne vise-t-elle aussi les naissances ?"), "La demande vise-t-elle aussi les naissances ?");
  assert.equal(motsDuPatron("Relancez cette consigne avec un autre poste."), "Relancez cette demande avec un autre poste.");
  // Dans le doute, rien ne change : une consigne de chantier, un mot seul, une désignation entre guillemets.
  assert.equal(motsDuPatron("La consigne bennes est comprise."), "La consigne bennes est comprise.");
  assert.equal(motsDuPatron("Consignes reçues."), "Consignes reçues.");
  assert.equal(motsDuPatron("Le poste « la consigne bennes, la consigne. » reste."), "Le poste « la consigne bennes, la consigne. » reste.");
  assert.equal(motsDuPatron("Le prix consigné reste. La porte est en chêne."), "Le prix consigné reste. La porte est en chêne.");
  // Un choix n'est jamais écarté par le filet.
  assert.deepEqual(lireLesChoix(["Oui, le zinc", "Même portée", "Non, l'inox"]), ["Oui, le zinc", "Même portée", "Non, l'inox"]);
});

test("filet des mots, tâche d'avant : les tournures du logiciel réécrites ou retirées, jamais un résultat vide, les phrases de chantier entières", () => {
  const ancienne = (t: string) => motsDuPatron(t, { ancienne: true });
  assert.equal(
    ancienne(RESUME_DU_PATRON),
    "Vous demandez de passer en zinc les postes de ferblanterie actuellement en inox. Cette demande était limitée aux ajouts, sans modifier ceux qui existent. Je ne propose donc aucun changement.",
  );
  assert.equal(
    ancienne(NON_FAIT_DU_PATRON),
    "Le passage de l'inox au zinc n'est pas fait, car il faut modifier des postes existants alors que cette demande était limitée aux ajouts. Touchez « Changer la demande » : elle partira sur tout le devis pour le faire.",
  );
  assert.doesNotMatch(ancienne(RESUME_DU_PATRON) + ancienne(NON_FAIT_DU_PATRON), /consigne|port[ée]e/i);
  // Une phrase avec une tournure du logiciel part ; seule, elle reste (jamais une ligne vidée : le patron croirait que c'est fait).
  assert.equal(ancienne("Ce changement sort de la portée du poste 4. Le reste est fait."), "Le reste est fait.");
  assert.equal(ancienne("Ce changement sort de la portée du poste 4."), "Ce changement sort de la portée du poste 4.");
  assert.equal(ancienne("Hors portée. Avec la portée « un poste », rien."), "Hors portée. Avec la portée « un poste », rien.");
  for (const p of PHRASES_DE_CHANTIER) assert.equal(ancienne(p), p);
});

test("la réponse lue : la raison d'un poste lié jamais filtrée (le bon changement reste), les messages du code et les désignations intacts", () => {
  const BOIS = [article("poutre", "Poutre lamellé-collé", "m", 120), article("panne", "Panne sapin", "m", 40)];
  const CHARPENTE = [poste("Poutre principale lamellé-collé", 6, BOIS[0]), poste("Panne de portée libre, sapin", 12, BOIS[1])];
  const lue = lireLaReponse(
    {
      resume: "Je renforce la poutre et la panne.",
      question: "",
      non_fait: PHRASES_DE_CHANTIER.slice(0, 3),
      changements: [
        ch({ poste: 1, designation: "Poutre principale lamellé-collé renforcée", raison: "Plus forte." }),
        ch({ poste: 2, designation: "Panne de portée libre, sapin renforcée", raison: "Même portée que la poutre principale, même section." }),
      ],
      depasse_la_portee: false,
    },
    CHARPENTE,
    BOIS,
    { sorte: "poste", rang: 0 },
  ) as ReponseLue;
  assert.equal(lue.changements.length, 2);
  const lie = lue.changements[1];
  assert.ok(lie.sorte === "modifie" && lie.lie === true && lie.raison === "Même portée que la poutre principale, même section.");
  assert.deepEqual(lue.nonFait, PHRASES_DE_CHANTIER.slice(0, 3));
  // Un poste ajouté nommé « Consigne bennes de chantier », quantité inconnue : sa désignation et le message du code intacts.
  const ajout = lireLaReponse(
    { resume: "r", question: "", non_fait: [], changements: [{ ...ch({ poste: 2, designation: "Consigne bennes de chantier", unite: "pce", article: "aucun" }), action: "ajouter" }], depasse_la_portee: false },
    CHARPENTE,
    BOIS,
  ) as ReponseLue;
  assert.equal(ajout.changements[0].sorte === "ajoute" && ajout.changements[0].designation, "Consigne bennes de chantier");
  assert.ok(ajout.nonFait.includes("Quantité de « Consigne bennes de chantier » inconnue : donnez-la avant d'appliquer."));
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
