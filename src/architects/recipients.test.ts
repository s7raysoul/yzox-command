import assert from "node:assert/strict";
import { test } from "node:test";
import { IDS_PAR_ECRITURE, REPORT_RATE, fillDraftRecipients, phraseCorriges, reporterLEmail } from "./recipients";

// L'e-mail trouvé d'un architecte n'est reporté que sur les lettres qui partent par e-mail (ou d'avant, sans canal) : jamais
// sur une lettre par la poste ou par téléphone, ni sur une lettre jamais modifiée d'un chantier que son entreprise n'a pas
// gardé. Faux client : aucune base. Adresses inventées.

type Ligne = Record<string, unknown>;
const NE = "2026-11-10T07:00:00.000000+00:00";
const lettre = (id: string, plus: Ligne): Ligne => ({
  id,
  kind: "prise_de_contact",
  status: "brouillon",
  recipient_email: null,
  project_id: "p1",
  company_id: "c1",
  channel: null,
  created_at: NE,
  // Modifiée (une écriture après la rédaction), sauf mention contraire.
  updated_at: "2026-11-11T07:00:00.000000+00:00",
  content: { email_body: "[Essai] Lettre" },
  ...plus,
});

const champ = (l: Ligne, k: string) => {
  const m = /^(\w+)->>(\w+)$/.exec(k);
  return m ? (l[m[1]] as Ligne | null)?.[m[2]] : l[k];
};

function fauxClient(brouillons: Ligne[], tri: Ligne[], jobs: Ligne[] = [], fiche: Ligne = {}) {
  const ecritures: string[][] = [];
  let panne = false;
  let refus: { code: string; message: string } | null = null;
  const client = {
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      const b = {
        select: () => b,
        limit: () => b,
        update: (v: Ligne) => ((valeurs = v), b),
        eq: (k: string, v: unknown) => (filtres.push((l) => champ(l, k) === v), b),
        in: (k: string, v: unknown[]) => (filtres.push((l) => v.includes(champ(l, k))), b),
        is: (k: string, v: unknown) => (filtres.push((l) => (l[k] ?? null) === v), b),
        // « channel.is.null,channel.eq.email » : l'un ou l'autre.
        or: (expr: string) => {
          const ok = expr.split(",").map((m) => {
            const [k, op, v] = m.split(".");
            return (l: Ligne) => (op === "is" ? (l[k] ?? null) === null : l[k] === v);
          });
          filtres.push((l) => ok.some((f) => f(l)));
          return b;
        },
        maybeSingle: async () => ({ data: table === "architects" ? { email: "bureau@example.invalid", ne_plus_contacter: false, ...fiche } : null, error: null }),
        then: (resoudre: (r: unknown) => unknown) => {
          if (table === "projects") return Promise.resolve({ data: [{ id: "p1" }, { id: "p2" }], error: null }).then(resoudre);
          const lignes = table === "project_company_triage" ? tri : table === "jobs" ? jobs : brouillons;
          const vises = lignes.filter((l) => filtres.every((f) => f(l)));
          if (valeurs && panne) return Promise.resolve({ data: null, error: { code: "57014", message: "délai" } }).then(resoudre);
          if (valeurs && refus) return Promise.resolve({ data: null, error: refus }).then(resoudre);
          if (valeurs) {
            for (const l of vises) Object.assign(l, valeurs);
            ecritures.push(vises.map((l) => l.id as string));
          }
          return Promise.resolve({ data: vises.map((l) => ({ ...l })), error: null }).then(resoudre);
        },
      };
      return b;
    },
  };
  return { client: client as never, ecritures, enPanne: () => (panne = true), refuse: (r: { code: string; message: string }) => (refus = r) };
}

test("fillDraftRecipients : seulement les lettres par e-mail ou sans canal, jamais celles par la poste ou par téléphone", async () => {
  const brouillons = [lettre("a", {}), lettre("b", { channel: "email" }), lettre("c", { status: "pret", channel: "courrier" }), lettre("d", { channel: "telephone" })];
  const { client } = fauxClient(brouillons, []);
  assert.equal(await fillDraftRecipients(client, "arch1"), 2);
  assert.deepEqual(
    brouillons.map((l) => [l.id, l.recipient_email]),
    [
      ["a", "bureau@example.invalid"],
      ["b", "bureau@example.invalid"],
      ["c", null],
      ["d", null],
    ],
  );
});

test("fillDraftRecipients : une lettre jamais modifiée d'un chantier non gardé pour son entreprise n'est pas touchée ; gardé : écrite comme avant", async () => {
  const brouillons = [
    // Jamais modifiée, chantier p1 pas gardé (aucune décision) : rien.
    lettre("intacte-non-gardee", { updated_at: NE }),
    // Jamais modifiée, chantier p2 gardé pour c1 : écrite.
    lettre("intacte-gardee", { updated_at: NE, project_id: "p2" }),
    // Jamais modifiée, chantier p2 gardé pour une autre entreprise seulement : rien.
    lettre("intacte-autre", { updated_at: NE, project_id: "p2", company_id: "c2" }),
    // Modifiée, chantier non gardé : écrite comme avant.
    lettre("modifiee", {}),
  ];
  const tri = [{ project_id: "p2", company_id: "c1", decision: "garder", cochees: [] }, { project_id: "p2", company_id: "c2", decision: "ecarter", cochees: [] }];
  const { client, ecritures } = fauxClient(brouillons, tri);
  assert.equal(await fillDraftRecipients(client, "arch1"), 2);
  assert.deepEqual(brouillons.filter((l) => l.recipient_email).map((l) => l.id), ["intacte-gardee", "modifiee"]);
  assert.deepEqual(ecritures, [["intacte-gardee", "modifiee"]]);
  assert.deepEqual(brouillons.find((l) => l.id === "intacte-non-gardee")?.updated_at, NE, "elle reste réécrivable au « Garder »");
});

test("M-1 : la même règle que la réécriture : une lettre de la consigne actuelle reçoit l'e-mail même sur un chantier non gardé ; une réécriture en file la fait attendre", async () => {
  const actuelle = { email_body: "[Essai] Lettre", aide_memoire: { points: ["[Essai] Nous sommes…"], question: "[Essai] ?" } };
  const brouillons = [
    // Régénérée, jamais modifiée depuis, de la consigne actuelle, chantier p1 pas gardé : la réécriture ne la reprendra pas, elle
    // reçoit donc l'e-mail.
    lettre("actuelle-non-gardee", { updated_at: NE, content: actuelle }),
    // Ancienne consigne, chantier p2 gardé, sa réécriture attend en file : rien maintenant (le passage suivant l'écrira).
    lettre("en-file", { updated_at: NE, project_id: "p2" }),
  ];
  const tri = [{ project_id: "p2", company_id: "c1", decision: "garder", cochees: [] }];
  const maintenant = new Date().toISOString();
  const jobs = [{ type: "draft", status: "queued", created_at: maintenant, started_at: null, payload: { projectId: "p2", companyId: "c1", reecrire: true } }];
  const { client } = fauxClient(brouillons, tri, jobs);
  assert.equal(await fillDraftRecipients(client, "arch1"), 1);
  assert.deepEqual(brouillons.map((l) => [l.id, l.recipient_email]), [
    ["actuelle-non-gardee", "bureau@example.invalid"],
    ["en-file", null],
  ]);
  // La réécriture partie (plus en file) : le passage suivant écrit le destinataire.
  jobs[0].status = "done";
  assert.equal(await fillDraftRecipients(fauxClient(brouillons, tri, jobs).client, "arch1"), 1);
  assert.equal(brouillons[1].recipient_email, "bureau@example.invalid");
});

test("M-2 : beaucoup de lettres : écrites par tranches ; un report raté ne fait pas planter l'action, il est dit", async () => {
  const beaucoup = Array.from({ length: 250 }, (_, i) => lettre(`l${i}`, {}));
  const { client, ecritures } = fauxClient(beaucoup, []);
  assert.equal(await fillDraftRecipients(client, "arch1"), 250);
  assert.deepEqual(ecritures.map((e) => e.length), [IDS_PAR_ECRITURE, IDS_PAR_ECRITURE, 50]);
  const rate = fauxClient([lettre("a", {})], []);
  rate.enPanne();
  const avant = console.error;
  console.error = () => undefined;
  try {
    await assert.rejects(fillDraftRecipients(rate.client, "arch1"));
    assert.deepEqual(await reporterLEmail(rate.client, "arch1"), { filled: 0, corriges: 0, rate: true });
  } finally {
    console.error = avant;
  }
  assert.equal(REPORT_RATE, "E-mail enregistré ; le report dans les lettres a échoué : il sera refait demain matin.");
});

test("point 5 / tour 12 : les lettres au destinataire corrigé à la main ne sont jamais changées, ni le matin ni au geste, et le message les compte ; un plafond", async () => {
  const actuelle = { email_body: "[Essai] Lettre", aide_memoire: { points: ["[Essai] Nous sommes…"], question: "[Essai] ?" } };
  const tri = [{ project_id: "p1", company_id: "c1", decision: "garder", cochees: [] }];
  const brouillons = [
    // Le patron a effacé l'adresse à la main : la marque est posée.
    lettre("effacee", { content: actuelle, destinataire_corrige_le: "2026-11-16T09:00:00.000Z" }),
    lettre("effacee-2", { content: actuelle, destinataire_corrige_le: "2026-11-16T09:05:00.000Z" }),
    // Retouchée autrement (le texte), destinataire jamais corrigé : complétée.
    lettre("retouchee", { content: actuelle }),
    // Jamais écrite depuis sa rédaction, chantier gardé : complétée.
    lettre("jamais-ecrite", { updated_at: NE, content: actuelle }),
  ];
  const { client } = fauxClient(brouillons, tri);
  assert.equal(await fillDraftRecipients(client, "arch1"), 2);
  assert.deepEqual(brouillons.map((l) => [l.id, l.recipient_email]), [
    ["effacee", null],
    ["effacee-2", null],
    ["retouchee", "bureau@example.invalid"],
    ["jamais-ecrite", "bureau@example.invalid"],
  ]);
  // Le geste du patron (enregistrer l'e-mail) ne les change pas non plus, et le dit.
  const r = await reporterLEmail(fauxClient(brouillons, tri).client, "arch1");
  assert.deepEqual(r, { filled: 0, corriges: 2, rate: false });
  assert.equal(phraseCorriges(r.corriges), "2 lettres dont vous aviez corrigé le destinataire à la main n'ont pas été changées.");
  assert.equal(phraseCorriges(1), "1 lettre dont vous aviez corrigé le destinataire à la main n'a pas été changée.");
  assert.equal(phraseCorriges(0), null);
  assert.deepEqual(brouillons.slice(0, 2).map((l) => l.recipient_email), [null, null]);
  // Le plafond : au plus max lettres écrites.
  const beaucoup = Array.from({ length: 12 }, (_, i) => lettre(`m${i}`, { content: actuelle }));
  assert.equal(await fillDraftRecipients(fauxClient(beaucoup, tri).client, "arch1", { max: 5 }), 5);
  assert.equal(beaucoup.filter((l) => l.recipient_email).length, 5);
});

test("« ne plus contacter » : rien n'est reporté pour une fiche marquée ; un refus YZ020 de la base arrête le report sans faire échouer le reste", async () => {
  const brouillons = [lettre("a", {}), lettre("b", { channel: "email" })];
  const marquee = fauxClient(brouillons, [], [], { ne_plus_contacter: true });
  assert.equal(await fillDraftRecipients(marquee.client, "arch1"), 0);
  assert.deepEqual(marquee.ecritures, [], "aucune écriture");
  assert.deepEqual(brouillons.map((l) => l.recipient_email), [null, null]);
  // Marquée entre la lecture et l'écriture : la base refuse (YZ020) ; pas d'erreur levée, rien d'écrit.
  const course = fauxClient(brouillons, []);
  course.refuse({ code: "YZ020", message: "Ce destinataire a demandé à ne plus être contacté (fiche d'architecte marquée « ne plus contacter »)." });
  assert.equal(await fillDraftRecipients(course.client, "arch1"), 0);
  assert.deepEqual(await reporterLEmail(course.client, "arch1"), { filled: 0, corriges: 0, rate: false });
  assert.deepEqual(brouillons.map((l) => l.recipient_email), [null, null]);
});
