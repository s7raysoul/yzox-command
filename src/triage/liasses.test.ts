import assert from "node:assert/strict";
import { test } from "node:test";
import type { Database } from "@/lib/database.types";
import {
  LIASSE_REGLES,
  LIASSE_REPONSE,
  aViser,
  ailleursChantiers,
  apresFenetre,
  avisEcarter,
  avisPlusTard,
  dateRepli,
  decisionPastille,
  grouperLiasses,
  ligneDe,
  ligneLiasses,
  messageAnnulation,
  messageVisa,
  nomPublie,
  phraseVisaPartage,
  pourEntreprises,
  sceauxLigne,
  texteLiasse,
  triageAViser,
  type LiasseRegle,
} from "@/triage/liasses";

type Row = Database["public"]["Views"]["triage_classee"]["Row"];

/** Ligne de triage_classee neutre : enquête vaudoise du jour, sans liasse. */
function row(projectId: string, overrides: Partial<Row> = {}): Row {
  return {
    project_id: projectId,
    kind: "enquete",
    source: "vd_camac",
    canton: "VD",
    commune: "Lausanne",
    created_at: "2026-10-25T06:00:00Z",
    published_on: "2026-10-24",
    window_end: "2026-11-05",
    inquiry_end: "2026-11-05",
    offer_deadline: null,
    due_today: true,
    decision: null,
    snooze_until: null,
    snooze_until_permit: null,
    best_score: 2,
    companies_count: 1,
    company_ids: ["c0000000-0000-4000-8000-000000000001"],
    size: null,
    work_type: null,
    has_email: false,
    has_phone: false,
    has_architect_address: false,
    has_applicant_address: false,
    has_architect_name: false,
    architect_relevant_90d: 0,
    architect_replies: 0,
    architect_last_sent_at: null,
    architect: null,
    lots_cfc: [],
    liasse_regle: null,
    ...overrides,
  };
}

const id = (n: number) => `e5a30000-0000-4000-8000-${String(n).padStart(12, "0")}`;

test("règles : ordre de la vue, réponse proposée seulement pour les deux liasses à viser", () => {
  assert.deepEqual(LIASSE_REGLES, ["autre_metier", "installateur", "sans_contact"]);
  assert.deepEqual(LIASSE_REPONSE, { autre_metier: "ecarter", installateur: null, sans_contact: "plus_tard" });
  assert.equal(aViser("autre_metier"), true);
  assert.equal(aViser("sans_contact"), true);
  assert.equal(aViser("installateur"), false);
});

test("ligneDe : règle nulle ou inconnue ignorée, champs relus", () => {
  assert.equal(ligneDe(row(id(1))), null);
  assert.equal(ligneDe(row(id(1), { liasse_regle: "garder" })), null);
  const ligne = ligneDe(
    row(id(2), {
      kind: "appel_offres",
      source: "simap",
      canton: "FR",
      commune: "Ueberstorf",
      liasse_regle: "autre_metier",
      offer_deadline: "2026-11-02T11:00:00Z",
      window_end: "2026-11-02",
      inquiry_end: null,
      lots_cfc: ["211"],
      company_ids: null,
      best_score: null,
      architect: "Bureau X",
    }),
  );
  assert.deepEqual(ligne, {
    projectId: id(2),
    regle: "autre_metier",
    kind: "appel_offres",
    source: "simap",
    commune: "Ueberstorf",
    canton: "FR",
    windowEnd: "2026-11-02",
    offerDeadline: "2026-11-02T11:00:00Z",
    inquiryEnd: null,
    architect: "Bureau X",
    lotsCfc: ["211"],
    companyIds: [],
    bestScore: 0,
  });
});

test("grouperLiasses : liasses à viser d'abord, la plus grosse d'abord, puis les installateurs", () => {
  const rows = [
    row(id(1), { liasse_regle: "installateur" }),
    row(id(2), { liasse_regle: "installateur" }),
    row(id(3), { liasse_regle: "installateur" }),
    row(id(4), { liasse_regle: "autre_metier", kind: "appel_offres" }),
    row(id(5), { liasse_regle: "sans_contact" }),
    row(id(6), { liasse_regle: "sans_contact" }),
    row(id(7)),
  ];
  const liasses = grouperLiasses(rows);
  assert.deepEqual(
    liasses.map((l) => [l.regle, l.n]),
    [
      ["sans_contact", 2],
      ["autre_metier", 1],
      ["installateur", 3],
    ],
  );
  // À taille égale, l'ordre de la vue.
  const egales = grouperLiasses([row(id(5), { liasse_regle: "sans_contact" }), row(id(4), { liasse_regle: "autre_metier" })]);
  assert.deepEqual(
    egales.map((l) => l.regle),
    ["autre_metier", "sans_contact"],
  );
  // Une liasse vide n'existe pas ; sans aucune règle, aucune liasse.
  assert.deepEqual(grouperLiasses([row(id(7)), row(id(8))]), []);
});

test("grouperLiasses : lignes par fenêtre la plus proche, puis commune ; lignes sans règle ignorées", () => {
  const rows = [
    row(id(1), { liasse_regle: "sans_contact", window_end: "2026-11-09", commune: "Aigle" }),
    row(id(2), { liasse_regle: "sans_contact", window_end: "2026-11-03", commune: "Yverdon-les-Bains" }),
    row(id(3), { liasse_regle: "sans_contact", window_end: "2026-11-03", commune: "Écublens" }),
    row(id(4), { liasse_regle: "sans_contact", window_end: null, commune: "Bex" }),
    row(id(5), { liasse_regle: "sans_contact", window_end: "2026-11-03", commune: "Chexbres" }),
    row(id(6), { window_end: "2026-11-02" }),
  ];
  const [liasse] = grouperLiasses(rows);
  assert.equal(liasse.n, 5);
  assert.deepEqual(
    liasse.lignes.map((l) => l.commune),
    ["Chexbres", "Écublens", "Yverdon-les-Bains", "Aigle", "Bex"],
  );
});

test("grouperLiasses : les identifiants de ?carte= sont absents des liasses", () => {
  const rows = [
    row(id(1), { liasse_regle: "autre_metier" }),
    row(id(2), { liasse_regle: "autre_metier" }),
    row(id(3), { liasse_regle: "installateur" }),
  ];
  const liasses = grouperLiasses(rows, new Set([id(1), id(3)]));
  assert.deepEqual(
    liasses.map((l) => [l.regle, l.lignes.map((x) => x.projectId)]),
    [["autre_metier", [id(2)]]],
  );
});

test("triageAViser : valeurs du 2 novembre, 2 visas et 20 cartes", () => {
  assert.deepEqual(triageAViser({ triage_due: 176, triage_en_liasse: 78, triage_liasses: 2, triage_decided_cards_today: 0 }), {
    liasses: 2,
    pile: 98,
    target: 20,
    done: 0,
    cartes: 20,
    total: 22,
  });
});

test("triageAViser : tout décidé, 25 décisions carte par carte, et pile jamais négative", () => {
  // Les liasses visées sortent de triage_due et de triage_en_liasse ; plus rien à trier.
  assert.deepEqual(triageAViser({ triage_due: 0, triage_en_liasse: 0, triage_liasses: 0, triage_decided_cards_today: 20 }), {
    liasses: 0,
    pile: 0,
    target: 20,
    done: 20,
    cartes: 0,
    total: 0,
  });
  // Tout est en liasse : aucune carte.
  assert.deepEqual(triageAViser({ triage_due: 78, triage_en_liasse: 78, triage_liasses: 2, triage_decided_cards_today: 0 }), {
    liasses: 2,
    pile: 0,
    target: 0,
    done: 0,
    cartes: 0,
    total: 2,
  });
  const vingtCinq = triageAViser({ triage_due: 73, triage_en_liasse: 0, triage_liasses: 0, triage_decided_cards_today: 25 });
  assert.equal(vingtCinq.target, 20);
  assert.equal(vingtCinq.cartes, 0);
  assert.equal(vingtCinq.total, 0);
  // triage_due < triage_en_liasse ne devrait pas arriver : la pile reste à 0.
  const borne = triageAViser({ triage_due: 3, triage_en_liasse: 5, triage_liasses: 1, triage_decided_cards_today: 0 });
  assert.equal(borne.pile, 0);
  assert.equal(borne.total, 1);
  // Lot réglable.
  assert.equal(triageAViser({ triage_due: 50, triage_en_liasse: 0, triage_liasses: 0, triage_decided_cards_today: 3 }, 10).cartes, 7);
});

test("dateRepli : fin d'enquête + 60 jours, sinon aujourd'hui + 60", () => {
  assert.equal(dateRepli("2026-11-06", "2026-11-02"), "2027-01-05");
  assert.equal(dateRepli(null, "2026-11-02"), "2027-01-01");
});

test("texteLiasse : textes des trois liasses, singulier et pluriel", () => {
  const am = texteLiasse("autre_metier", 2);
  assert.equal(am.titre, "Lot d'un autre métier");
  assert.equal(am.regle, "Appels d'offres dont les lots CFC officiels ne sont pas les vôtres.");
  assert.equal(am.reponse, "Écarter\u00a0: pas notre métier.");
  assert.equal(am.titreFeuille, "Lot d'un autre métier\u00a0: 2 chantiers");
  assert.equal(am.aide, "Leurs lots CFC officiels ne sont pas les vôtres. Retirez ceux que vous voulez voir.");
  assert.equal(am.bouton, "Écarter les 2");
  assert.equal(am.annulable, "Annulable dans Projets, « Écartés ».");
  assert.equal(texteLiasse("autre_metier", 1).bouton, "Écarter le chantier");
  assert.equal(texteLiasse("autre_metier", 1).titreFeuille, "Lot d'un autre métier\u00a0: 1 chantier");
  // Au singulier, l'aide n'invite pas à retirer : retirer le seul chantier ne laisse rien à viser.
  assert.equal(texteLiasse("autre_metier", 1).aide, "Son lot CFC officiel n'est pas le vôtre.");

  const sc = texteLiasse("sans_contact", 76);
  assert.equal(sc.titre, "Sans personne à joindre");
  assert.equal(sc.regle, "Enquêtes sans auteur, adresse, e-mail ni téléphone publiés.");
  assert.equal(sc.reponse, "Plus tard\u00a0: au permis délivré, et au plus tard 60 jours après la fin d'enquête.");
  assert.equal(sc.titreFeuille, "Sans personne à joindre\u00a0: 76 chantiers");
  assert.equal(
    sc.aide,
    "Ces chantiers reviendront au permis délivré (Vaud), et au plus tard 60 jours après la fin d'enquête. Retirez ceux que vous voulez voir.",
  );
  assert.equal(sc.bouton, "Plus tard pour les 76");
  assert.equal(texteLiasse("sans_contact", 77).bouton, "Plus tard pour les 77");
  assert.equal(texteLiasse("sans_contact", 1).bouton, "Plus tard pour ce chantier");
  assert.equal(
    texteLiasse("sans_contact", 1).aide,
    "Ce chantier reviendra au permis délivré (Vaud), et au plus tard 60 jours après la fin d'enquête.",
  );
  assert.equal(sc.annulable, "Annulable dans Projets, « Plus tard ».");

  const inst = texteLiasse("installateur", 13);
  assert.equal(inst.titre, "Installateur déjà nommé");
  assert.equal(inst.regle, "L'auteur publié est une entreprise du bâtiment ou de l'énergie.");
  assert.equal(inst.reponse, "Pas de réponse proposée\u00a0: ces chantiers sont dans la pile, à vérifier un par un.");
  assert.equal(inst.titreFeuille, "Installateur déjà nommé\u00a0: 13 chantiers");
  assert.equal(inst.aide, "L'auteur publié est peut-être l'installateur. Ouvrez chaque chantier pour décider.");
  assert.equal(inst.bouton, null);
  assert.equal(inst.annulable, null);

  // Aucun chantier gardé dans le visa : le bouton est inactif et ne promet rien.
  assert.equal(texteLiasse("autre_metier", 0).bouton, "Aucun chantier à viser");

  // Le titre de la feuille est un nom, compté sur la liasse : seul le bouton dit ce qui sera visé (les retirés restent listés).
  for (const regle of LIASSE_REGLES as readonly LiasseRegle[]) {
    for (const n of [1, 3, 76]) assert.doesNotMatch(texteLiasse(regle, n).titreFeuille, /^(Écarter|Plus tard)/);
  }
});

test("ligneLiasses : les nombres de la pastille, retirés de ?carte= dits à part", () => {
  // 2 nov. : 2 liasses à viser (2 + 76) et 20 cartes, rien de retiré.
  assert.equal(ligneLiasses({ liasses: 2, cartes: 20 }, 78, 78, 13), "2 liasses à viser (78 chantiers) et 20 cartes");
  // Visa de 2 chantiers d'autre métier, Montreux retiré et en tête par ?carte= : sa liasse est vide à l'écran, mais il y
  // compte encore en base (day_counts) ; la ligne dit 2 + 20 = 22, comme la pastille.
  const apres = triageAViser({ triage_due: 157, triage_en_liasse: 76, triage_liasses: 2, triage_decided_cards_today: 0 });
  assert.equal(apres.total, 22);
  assert.equal(
    ligneLiasses(apres, 76, 75, 9),
    "2 liasses à viser (76 chantiers, dont 1 retiré en tête de la pile) et 20 cartes",
  );
  assert.equal(ligneLiasses({ liasses: 1, cartes: 0 }, 5, 2, 0), "1 liasse à viser (5 chantiers, dont 3 retirés en tête de la pile)");
  // Sans liasse à viser : les installateurs ; sans rien : pas de ligne.
  assert.equal(ligneLiasses({ liasses: 0, cartes: 20 }, 0, 0, 9), "9 chantiers à vérifier\u00a0: installateur déjà nommé");
  assert.equal(ligneLiasses({ liasses: 0, cartes: 20 }, 0, 0, 0), null);
});

test("nomPublie : le nom de l'auteur sans l'adresse ni le reste de l'avis", () => {
  assert.equal(
    nomPublie(
      "Raphaël Serena Ferblanterie-Couverture, 2300 La Chaux-de-Fonds Demande de permis de construire: Sanction minime importance",
    ),
    "Raphaël Serena Ferblanterie-Couverture",
  );
  assert.equal(nomPublie("Benoît Arnaud BA énergies, c/o Artemio Conseils Sàrl, 2000 Neuchâtel"), "Benoît Arnaud BA énergies");
  assert.equal(nomPublie("Mario Buonomo Top Sun Energy SA, Chemin des Nageux 15, 2087 Cornaux"), "Mario Buonomo Top Sun Energy SA");
  assert.equal(nomPublie("Groupe E SA – Direction Solutions Energies"), "Groupe E SA – Direction Solutions Energies");
  assert.equal(nomPublie("  Groupe E   Connect SA "), "Groupe E Connect SA");
  assert.equal(nomPublie(null), null);
  assert.equal(nomPublie(" "), null);
  // La ligne de liasse ne garde que le nom : il est lu sur chaque bouton (« Voir Neuchâtel, NE, … »).
  const ligne = ligneDe(
    row(id(9), { liasse_regle: "installateur", architect: "Raphaël Serena Ferblanterie-Couverture, 2300 La Chaux-de-Fonds Demande de permis" }),
  );
  assert.equal(ligne?.architect, "Raphaël Serena Ferblanterie-Couverture");
});

test("messageVisa : une ligne, singulier, pluriel et chantiers ignorés", () => {
  assert.equal(messageVisa("autre_metier", 2, 0), "2 chantiers écartés.");
  assert.equal(messageVisa("autre_metier", 1, 0), "1 chantier écarté.");
  assert.equal(messageVisa("sans_contact", 76, 0), "76 chantiers mis à plus tard.");
  assert.equal(messageVisa("sans_contact", 1, 0), "1 chantier mis à plus tard.");
  assert.equal(messageVisa("sans_contact", 75, 1), "75 chantiers mis à plus tard. 1 déjà décidé ou sorti de la liasse.");
  assert.equal(messageVisa("autre_metier", 1, 2), "1 chantier écarté. 2 déjà décidés ou sortis de la liasse.");
  assert.equal(messageVisa("autre_metier", 0, 2), "Rien n'a été visé\u00a0: 2 déjà décidés ou sortis de la liasse.");
  assert.equal(messageVisa("sans_contact", 0, 1), "Rien n'a été visé\u00a0: 1 déjà décidé ou sorti de la liasse.");
});

test("messageAnnulation : chantiers rendus à Nouveau et chantiers déjà retriés", () => {
  assert.equal(messageAnnulation(2, 0), "Liasse annulée\u00a0: 2 chantiers reviennent dans Nouveau.");
  assert.equal(messageAnnulation(1, 0), "Liasse annulée\u00a0: 1 chantier revient dans Nouveau.");
  assert.equal(messageAnnulation(1, 1), "Liasse annulée\u00a0: 1 chantier revient dans Nouveau. 1 déjà retrié ou annulé, inchangé.");
  assert.equal(messageAnnulation(74, 2), "Liasse annulée\u00a0: 74 chantiers reviennent dans Nouveau. 2 déjà retriés ou annulés, inchangés.");
  assert.equal(messageAnnulation(0, 2), "Liasse annulée\u00a0: aucun chantier ne revient dans Nouveau. 2 déjà retriés ou annulés, inchangés.");
});

test("lexique : aucun texte ne dit « Reporter », « après l'enquête » ni « On y va »", () => {
  const textes: string[] = [];
  for (const regle of LIASSE_REGLES as readonly LiasseRegle[]) {
    for (const n of [0, 1, 2, 76]) textes.push(...Object.values(texteLiasse(regle, n)).filter((t): t is string => t !== null));
  }
  for (const n of [0, 1, 2]) {
    for (const k of [0, 1, 3]) textes.push(messageVisa("autre_metier", n, k), messageVisa("sans_contact", n, k), messageAnnulation(n, k));
  }
  // Tri filtré (v3.5) : avis, phrase du visa, ligne « Ailleurs ».
  for (const autres of [["FS Chauffage"], ["FS Chauffage", "FS Plâtrerie", "Uniform", "APS Concept Carrelage"]]) {
    textes.push(avisEcarter(autres) ?? "", avisPlusTard(autres) ?? "");
  }
  textes.push(phraseVisaPartage(), ailleursChantiers(1) ?? "", ailleursChantiers(401) ?? "");
  for (const sorte of ["enquete", "offre"] as const) textes.push(apresFenetre("2026-11-13", { date: "2026-11-09", sorte }, "2026-11-06") ?? "");
  for (const t of textes) {
    assert.doesNotMatch(t, /report/i, t);
    assert.doesNotMatch(t, /après l'enquête/, t);
    assert.doesNotMatch(t, /On y va/, t);
    // Ni surtitre ni flèche ni point médian.
    assert.doesNotMatch(t, /→|·/, t);
  }
});

test("decisionPastille : la pastille d'une décision, la même dans le registre et sur la fiche du lieu", () => {
  const d = { decision: "garder", snoozeUntil: null, snoozePermit: false, decidedAt: "2026-11-02T06:42:00Z" };
  assert.equal(decisionPastille(d, "2026-11-03", null), "Gardé le 2 nov.");
  assert.equal(decisionPastille({ ...d, decidedAt: null }, "2026-11-03", null), "Gardé");
  assert.equal(decisionPastille({ ...d, decision: "ecarter" }, "2026-11-03", "pas notre métier"), "Écarté\u00a0: pas notre métier");
  assert.equal(decisionPastille({ ...d, decision: "ecarter" }, "2026-11-03", null), "Écarté\u00a0: autre motif");
  // Carte par carte : une date, ou le permis délivré seul (Vaud).
  const plusTard = { ...d, decision: "plus_tard" };
  assert.equal(decisionPastille({ ...plusTard, snoozeUntil: "2026-12-09" }, "2026-11-03", null), "Plus tard\u00a0: le 9 déc.");
  assert.equal(decisionPastille({ ...plusTard, snoozePermit: true }, "2026-11-03", null), "Plus tard\u00a0: au permis délivré");
  // Visa « sans personne à joindre » : au permis, et la date de repli (dateRepli) ; l'année s'écrit quand elle change.
  const visa = { ...plusTard, snoozePermit: true, snoozeUntil: dateRepli(null, "2026-11-02") };
  assert.equal(decisionPastille(visa, "2027-01-01", null), "Plus tard\u00a0: au permis, au plus tard le 1er janv.");
  assert.equal(decisionPastille(visa, "2026-11-02", null), "Plus tard\u00a0: au permis, au plus tard le 1er janv. 2027");
  assert.equal(decisionPastille({ ...plusTard, snoozeUntil: null }, "2026-11-03", null), "Plus tard");
  for (const t of [decisionPastille(visa, "2026-11-02", null), decisionPastille({ ...plusTard, snoozePermit: true }, "2026-11-03", null)]) {
    assert.doesNotMatch(t, /report/i, t);
    assert.doesNotMatch(t, /après l'enquête/, t);
  }
});

test("triageAViser : valeurs du 6 novembre, Tri filtré sur MS et sur APS", () => {
  // day_counts(today, X) du 6 nov. : le lot de 20 est plein pour MS (22 comme toutes), APS n'a que 19 cartes (21).
  const ms = triageAViser({ triage_due: 184, triage_en_liasse: 95, triage_liasses: 2, triage_decided_cards_today: 0 });
  assert.equal(ms.total, 22);
  assert.equal(ms.pile, 89);
  const aps = triageAViser({ triage_due: 58, triage_en_liasse: 39, triage_liasses: 2, triage_decided_cards_today: 0 });
  assert.equal(aps.total, 21);
  assert.equal(aps.pile, 19);
  assert.equal(aps.cartes, 19);
});

test("avisEcarter et avisPlusTard : la décision vaut pour toutes, une, deux ou trois autres entreprises", () => {
  assert.equal(avisEcarter([]), null);
  assert.equal(avisPlusTard([]), null);
  assert.equal(
    avisEcarter(["FS Chauffage"]),
    "La décision vaut pour toutes\u00a0: FS Chauffage ne verra plus ce chantier dans son Tri, et ses éventuels brouillons dessus seront mis de côté.",
  );
  assert.equal(
    avisEcarter(["FS Chauffage", "FS Plâtrerie"]),
    "La décision vaut pour toutes\u00a0: FS Chauffage et FS Plâtrerie ne verront plus ce chantier dans leur Tri, et leurs éventuels brouillons dessus seront mis de côté.",
  );
  assert.equal(
    avisEcarter(["FS Chauffage", "FS Plâtrerie", "Uniform"]),
    "La décision vaut pour toutes\u00a0: FS Chauffage, FS Plâtrerie et Uniform ne verront plus ce chantier dans leur Tri, et leurs éventuels brouillons dessus seront mis de côté.",
  );
  assert.equal(
    avisPlusTard(["FS Chauffage"]),
    "La décision vaut pour toutes\u00a0: FS Chauffage ne verra plus ce chantier dans son Tri avant la date choisie.",
  );
  assert.equal(
    avisPlusTard(["FS Chauffage", "FS Plâtrerie"]),
    "La décision vaut pour toutes\u00a0: FS Chauffage et FS Plâtrerie ne verront plus ce chantier dans leur Tri avant la date choisie.",
  );
  assert.equal(
    avisPlusTard(["FS Chauffage", "FS Plâtrerie", "Uniform"]),
    "La décision vaut pour toutes\u00a0: FS Chauffage, FS Plâtrerie et Uniform ne verront plus ce chantier dans leur Tri avant la date choisie.",
  );
  // Le tableau reçu n'est pas modifié (joinFr reçoit une copie).
  const autres = Object.freeze(["Uniform", "APS Concept Carrelage"]);
  assert.match(avisEcarter(autres) ?? "", /Uniform et APS Concept Carrelage ne verront plus/);
  // Espace insécable avant « : », jamais l'espace ordinaire.
  for (const t of [avisEcarter(["Uniform"]), avisPlusTard(["Uniform", "MS Charpente"])]) assert.doesNotMatch(t ?? "", / :/);
});

test("phraseVisaPartage : mot pour mot", () => {
  assert.equal(phraseVisaPartage(), "La décision vaut pour toutes les entreprises de ces chantiers.");
});

test("pourEntreprises : le motif ou la date d'abord, le nombre à la fin ; « Gardé » garde le nombre en tête", () => {
  assert.equal(pourEntreprises("Écarté : pas notre métier.", 5), "Écarté : pas notre métier, pour 5 entreprises.");
  assert.equal(pourEntreprises("Écarté\u00a0: trop loin.", 4), "Écarté\u00a0: trop loin, pour 4 entreprises.");
  assert.equal(
    pourEntreprises("Écarté : entreprise ou installateur déjà choisi.", 5),
    "Écarté : entreprise ou installateur déjà choisi, pour 5 entreprises.",
  );
  // « Autre » : pas de motif, le nombre suit le mot.
  assert.equal(pourEntreprises("Écarté.", 5), "Écarté pour 5 entreprises.");
  assert.equal(pourEntreprises("Plus tard : le 13 novembre.", 4), "Plus tard : le 13 novembre, pour 4 entreprises.");
  assert.equal(pourEntreprises("Plus tard\u00a0: le 1er janvier 2027.", 3), "Plus tard\u00a0: le 1er janvier 2027, pour 3 entreprises.");
  assert.equal(pourEntreprises("Plus tard\u00a0: au permis délivré.", 2), "Plus tard\u00a0: au permis délivré, pour 2 entreprises.");
  // « Gardé » n'a pas de motif à couper : tel quel, le nombre en tête (§ 8.3).
  assert.equal(pourEntreprises("Gardé : préparation du message.", 5), "Gardé pour 5 entreprises : préparation du message.");
  assert.equal(pourEntreprises("Gardé : l'offre est à préparer.", 2), "Gardé pour 2 entreprises : l'offre est à préparer.");
  assert.equal(pourEntreprises("Gardé\u00a0: le message commun existe déjà.", 3), "Gardé pour 3 entreprises\u00a0: le message commun existe déjà.");
  // Une seule entreprise : texte de v3.4.
  assert.equal(pourEntreprises("Écarté : pas notre métier.", 1), "Écarté : pas notre métier.");
  assert.equal(pourEntreprises("Plus tard : le 13 novembre.", 1), "Plus tard : le 13 novembre.");
  assert.equal(pourEntreprises("Gardé : préparation du message.", 0), "Gardé : préparation du message.");
  // Avis de décision concurrente, erreur : inchangés.
  assert.equal(pourEntreprises("Déjà trié par Fabrice à\u00a08 h 12.", 5), "Déjà trié par Fabrice à\u00a08 h 12.");
  assert.equal(pourEntreprises("Pas de réseau : la décision n'a pas été enregistrée.", 5), "Pas de réseau : la décision n'a pas été enregistrée.");
});

test("apresFenetre : une date après la fenêtre encore ouverte ne fait revenir le chantier dans aucun Tri", () => {
  const today = "2026-11-06";
  const enquete = { date: "2026-11-09", sorte: "enquete" } as const;
  assert.equal(apresFenetre("2026-11-13", enquete, today), "Après la fin d'enquête du 9 nov.\u00a0: il ne reviendra dans aucun Tri, le vôtre compris.");
  assert.equal(
    apresFenetre("2026-11-13", { date: "2026-11-09", sorte: "offre" }, today),
    "Après le délai d'offre du 9 nov.\u00a0: il ne reviendra dans aucun Tri, le vôtre compris.",
  );
  // Fenêtre qui ferme aujourd'hui : demain est déjà trop tard (triage_candidates : inquiry_end >= aujourd'hui).
  assert.match(apresFenetre("2026-11-07", { date: today, sorte: "enquete" }, today) ?? "", /^Après la fin d'enquête du 6 nov\./);
  // Le dernier jour de la fenêtre le fait encore revenir ; avant aussi.
  assert.equal(apresFenetre("2026-11-09", enquete, today), null);
  assert.equal(apresFenetre("2026-11-08", enquete, today), null);
  // Fenêtre déjà close (permis délivré, retour d'une liasse) ou inconnue : rien, comme en v3.4.
  assert.equal(apresFenetre("2026-11-13", { date: "2026-11-02", sorte: "enquete" }, today), null);
  assert.equal(apresFenetre("2026-11-13", null, today), null);
  // Ni promesse de retour ni « à temps ».
  const t = apresFenetre("2026-11-13", enquete, today) ?? "";
  assert.doesNotMatch(t, /reverront|à temps/);
  assert.doesNotMatch(t, / :/);
});

test("sceauxLigne : l'entreprise choisie en tête, 3 sceaux puis « +n »", () => {
  const [ms, fsc, fsp, uni, aps] = ["ms", "fsc", "fsp", "uni", "aps"];
  // Toutes les entreprises : l'ordre de la vue (score décroissant), les suivantes en « +n ».
  assert.deepEqual(sceauxLigne([uni, fsp, fsc, ms, aps], null), { montrees: [uni, fsp, fsc], autres: [ms, aps] });
  assert.deepEqual(sceauxLigne([fsc, ms], null), { montrees: [fsc, ms], autres: [] });
  // Tri filtré sur MS : son sceau d'abord, l'ordre de la vue ensuite (Bex, VD : U, FSP, FSC, puis MS au score 2).
  assert.deepEqual(sceauxLigne([uni, fsp, fsc, ms, aps], ms), { montrees: [ms, uni, fsp], autres: [fsc, aps] });
  assert.deepEqual(sceauxLigne([fsc, ms], ms), { montrees: [ms, fsc], autres: [] });
  // Entreprise absente de la ligne (sans sceau) : l'ordre de la vue.
  assert.deepEqual(sceauxLigne([fsc, fsp], ms), { montrees: [fsc, fsp], autres: [] });
  assert.deepEqual(sceauxLigne([], ms), { montrees: [], autres: [] });
  // Le tableau reçu n'est pas modifié.
  const ids = Object.freeze([uni, fsp, fsc, ms]);
  sceauxLigne(ids, ms);
  assert.deepEqual(ids, [uni, fsp, fsc, ms]);
});

test("ailleursChantiers : chantiers du jour des autres entreprises, singulier et pluriel", () => {
  assert.equal(ailleursChantiers(0), null);
  assert.equal(ailleursChantiers(1), "Ailleurs\u00a0: 1 chantier du jour pour d'autres entreprises.");
  assert.equal(ailleursChantiers(401), "Ailleurs\u00a0: 401 chantiers du jour pour d'autres entreprises.");
});
