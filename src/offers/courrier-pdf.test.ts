import assert from "node:assert/strict";
import { test } from "node:test";
import { dateDeLaLettre, lettresDuPdf } from "./courrier-pdf";

// Les lettres du PDF de « Courrier à poster » (route /api/courrier), avec un faux client : aucune base, aucun envoi. Noms et
// adresses inventés, marqués « (Essai) ».

type Ligne = Record<string, unknown>;

function fauxClient(tables: Record<string, Ligne[]>, fermees: string[] = []) {
  return {
    rpc: async (_nom: string, args: { p_draft: string }) => ({
      data: [{ draft_id: args.p_draft, kind: "prise_de_contact", missing_recipient: false, placeholders: 0, empty_text: false, window_closed_on: fermees.includes(args.p_draft) ? "2026-11-10" : null, common_message: false, sendable: false }],
      error: null,
    }),
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      const b = {
        select: () => b,
        limit: () => b,
        eq: (c: string, v: unknown) => (filtres.push((l) => l[c] === v), b),
        in: (c: string, v: unknown[]) => (filtres.push((l) => v.includes(l[c])), b),
        is: (c: string, v: unknown) => (filtres.push((l) => (l[c] ?? null) === v), b),
        contains: (c: string, v: unknown[]) => (filtres.push((l) => v.every((x) => (l[c] as unknown[] | undefined)?.includes(x))), b),
        maybeSingle: async () => ({ data: (table === "companies" ? (tables.companies ?? CARTES) : (tables[table] ?? [])).find((l) => filtres.every((f) => f(l))) ?? null, error: null }),
        then: (resoudre: (r: unknown) => unknown) => Promise.resolve({ data: (tables[table] ?? []).filter((l) => filtres.every((f) => f(l))), error: null }).then(resoudre),
      };
      return b;
    },
  } as never;
}

const societe = (nom: string) => ({ name: nom, legal_name: null, address: null, phone: null, email: null, base_locality: null, signatory_name: null, signatory_role: null, logo_path: null });
/** Les cartes des entreprises d'essai, complètes (l'en-tête et la signature de la lettre viennent d'elles, S3). */
const CARTES = ["cA", "cB", "cC"].map((id) => ({ id, name: `(Essai) ${id}`, address: "(Essai) Rue de l'Essai 1\n1700 Fribourg", phone: "026 000 00 00", email: "essai@example.invalid", signatory_name: "(Essai) Jean", signatory_role: "Directeur (Essai)" }));
const lettre = (id: string, extra: Ligne = {}): Ligne => ({
  id,
  kind: "prise_de_contact",
  status: "pret",
  channel: "courrier",
  recipient_name: `(Essai) Destinataire ${id}`,
  recipient_address: "(Essai) Route 1\n1700 Fribourg",
  recipient_email: null,
  sent_at: null,
  send_error: null,
  content: { cover_letter: `(Essai) Lettre ${id}` },
  project_id: `p-${id}`,
  company_id: "cA",
  companies: societe("(Essai) Entreprise A"),
  ...extra,
});
const commun = (id: string, extra: Ligne = {}): Ligne => ({
  id,
  status: "a_imprimer",
  project_id: `p-${id}`,
  company_ids: ["cB"],
  recipient_name: `(Essai) Architecte ${id}`,
  recipient_address: "(Essai) Rue 2\n1700 Fribourg",
  content: { cover_letter: `(Essai) Message ${id}` },
  companies: societe("(Essai) Entreprise B"),
  ...extra,
});

test("PDF mêlé : les messages communs puis les lettres par entreprise, chacune au nom de son entreprise", async () => {
  const tables = { project_contacts: [commun("m1")], offer_drafts: [lettre("d1"), lettre("d2", { company_id: "cC", companies: societe("(Essai) Entreprise C") })] };
  const r = await lettresDuPdf(fauxClient(tables), ["m1"], ["d2", "d1"]);
  assert.deepEqual(
    r.lettres.map((l) => [l.company.name, l.name, l.texte]),
    [
      ["(Essai) Entreprise B", "(Essai) Architecte m1", "(Essai) Message m1"],
      ["(Essai) Entreprise C", "(Essai) Destinataire d2", "(Essai) Lettre d2"],
      ["(Essai) Entreprise A", "(Essai) Destinataire d1", "(Essai) Lettre d1"],
    ],
  );
  assert.deepEqual(r.refusees, []);
});

test("une lettre incomplète, d'une enquête close ou par e-mail ne s'imprime pas, et la raison est rendue", async () => {
  const tables = {
    project_contacts: [],
    offer_drafts: [
      lettre("trou", { content: { cover_letter: "(Essai) Madame, [à compléter]" } }),
      lettre("adresse", { recipient_address: "(Essai) Route 1" }),
      lettre("close"),
      lettre("email", { channel: "email", recipient_email: "essai@example.invalid" }),
      lettre("bonne"),
    ],
  };
  const r = await lettresDuPdf(fauxClient(tables, ["close"]), [], ["trou", "adresse", "close", "email", "bonne"]);
  assert.deepEqual(r.lettres.map((l) => l.texte), ["(Essai) Lettre bonne"]);
  assert.deepEqual(r.refusees, [
    { id: "trou", raison: "Remplacez d'abord les « [à compléter] » de la lettre." },
    { id: "adresse", raison: "Adresse incomplète : complétez-la." },
    { id: "close", raison: "L'enquête est close : cette lettre ne part plus." },
  ]);
  // La lettre par e-mail n'est même pas lue comme une lettre à poster (canal courrier seulement).
});

test("jamais deux lettres au même destinataire pour le même chantier : la lettre de l'entreprise d'un message commun reste de côté", async () => {
  // Un message commun « à imprimer » du même chantier compte l'entreprise de la lettre.
  const meme = { project_contacts: [commun("m1", { project_id: "p-d1", company_ids: ["cA", "cB"] })], offer_drafts: [lettre("d1")] };
  const r = await lettresDuPdf(fauxClient(meme), ["m1"], ["d1"]);
  assert.deepEqual(r.lettres.map((l) => l.texte), ["(Essai) Message m1"]);
  assert.equal(r.refusees.length, 1);
  assert.match(r.refusees[0].raison, /message commun/);
  // Un message commun déjà posté (réimpression) du même chantier, demandé dans le même PDF : la lettre reste aussi de côté.
  const poste = { project_contacts: [commun("m2", { status: "envoye", project_id: "p-d3", company_ids: ["cA"] })], offer_drafts: [lettre("d3", { status: "envoye", sent_at: "2026-11-12T08:00:00Z" })] };
  const r2 = await lettresDuPdf(fauxClient(poste), ["m2"], ["d3"]);
  assert.deepEqual(r2.lettres.map((l) => l.texte), ["(Essai) Message m2"]);
  assert.match(r2.refusees[0]?.raison ?? "", /déjà dans ce courrier/);
});

test("la civilité enregistrée du destinataire va jusqu'au PDF ; sans la colonne (base pas à jour), le PDF sort quand même", async () => {
  const tables = { project_contacts: [], offer_drafts: [lettre("d1", { recipient_civilite: "madame" }), lettre("d2")] };
  const r = await lettresDuPdf(fauxClient(tables), [], ["d1", "d2"]);
  assert.deepEqual(r.lettres.map((l) => l.civilite), ["madame", null]);
  // La lecture de la civilité refusée (colonne absente) : les lettres sortent, sans civilité.
  const client = fauxClient({ project_contacts: [], offer_drafts: [lettre("d1")] }) as unknown as { from: (t: string) => { select: (c?: string) => unknown } };
  const from = client.from.bind(client);
  client.from = (t: string) => {
    const b = from(t);
    const select = b.select.bind(b);
    b.select = (c?: string) => (c === "id, recipient_civilite" ? { in: async () => ({ data: null, error: { code: "42703", message: "column does not exist" } }) } : select(c));
    return b;
  };
  const sans = await lettresDuPdf(client as never, [], ["d1"]);
  assert.deepEqual(sans.lettres.map((l) => [l.name, l.civilite]), [["(Essai) Destinataire d1", null]]);
});

test("S3 : à l'impression, une lettre dont la carte n'a pas d'adresse est laissée de côté, avec la raison", async () => {
  const tables = {
    project_contacts: [],
    offer_drafts: [lettre("d1")],
    companies: [{ ...CARTES[0], address: null }],
  };
  const r = await lettresDuPdf(fauxClient(tables), [], ["d1"]);
  assert.deepEqual(r.lettres, []);
  assert.match(r.refusees[0]?.raison ?? "", /^Il manque l'adresse de .* pour l'en-tête de la lettre : remplissez la carte de l'entreprise\.$/);
});

test("tour 14, point 2 : une lettre déjà postée se réimprime datée du jour où elle est partie ; une lettre à poster, du jour", async () => {
  const tables = {
    project_contacts: [commun("m1", { status: "envoye", sent_at: "2026-11-05T09:00:00Z" }), commun("m2", { status: "a_imprimer", project_id: "p-m2", sent_at: null })],
    offer_drafts: [lettre("d1", { status: "envoye", sent_at: "2026-11-05T09:00:00Z" }), lettre("d2")],
  };
  const r = await lettresDuPdf(fauxClient(tables), ["m1", "m2"], ["d1", "d2"]);
  assert.deepEqual(r.lettres.map((l) => [l.texte, l.posteeLe]), [
    ["(Essai) Message m1", "2026-11-05T09:00:00Z"],
    ["(Essai) Message m2", null],
    ["(Essai) Lettre d1", "2026-11-05T09:00:00Z"],
    ["(Essai) Lettre d2", null],
  ]);
  // Le 17 novembre, la lettre postée le 5 : avant, elle sortait datée du 17 ; maintenant, du 5, comme elle est partie.
  const le17 = new Date("2026-11-17T10:00:00Z");
  // La ligne « Bulle, le … » de letterDocument (src/contacts/letters.tsx, qui charge le moteur du PDF : pas importable ici),
  // avec le même format : jour, mois en toutes lettres, année, à l'heure de Zurich.
  const longDate = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Zurich" });
  const lieu = (_l: (typeof r.lettres)[number], date: Date) => `Bulle, le ${longDate.format(date).replace(/^1 /, "1er ")}`;
  assert.equal(lieu(r.lettres[2], le17), "Bulle, le 17 novembre 2026", "avant : la date de l'impression");
  assert.equal(lieu(r.lettres[2], dateDeLaLettre(r.lettres[2], le17)), "Bulle, le 5 novembre 2026");
  assert.equal(lieu(r.lettres[0], dateDeLaLettre(r.lettres[0], le17)), "Bulle, le 5 novembre 2026", "le message commun posté aussi");
  assert.equal(lieu(r.lettres[3], dateDeLaLettre(r.lettres[3], le17)), "Bulle, le 17 novembre 2026", "à poster : la date du jour");
  // Le même format que letters.tsx, et la route qui passe bien la date de la lettre (pas celle de l'impression).
  const { readFileSync } = await import("node:fs");
  const modele = readFileSync("src/contacts/letters.tsx", "utf8");
  assert.ok(modele.includes('const longDate = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Zurich" });'));
  assert.ok(modele.includes('const day = longDate.format(date).replace(/^1 /, "1er ");'));
  assert.ok(readFileSync("src/app/api/courrier/route.ts", "utf8").includes("lettre.texte, await logos.get(path)!, lettre.date ?? dateDeLaLettre(lettre, now))"));
  // Une date de poste illisible : la date du jour (jamais « Invalid Date »).
  assert.equal(dateDeLaLettre({ posteeLe: "pas une date" }, le17), le17);
  // Le jour de Zurich : postée le 4 à 23 h 30 en Suisse (22 h 30 UTC), la lettre dit le 4.
  assert.equal(lieu(r.lettres[2], dateDeLaLettre({ posteeLe: "2026-11-04T22:30:00Z" }, le17)), "Bulle, le 4 novembre 2026");
});

test("relecture finale, point 2 : un message commun déjà posté se réimprime comme il est parti (partie) ; à imprimer, non", async () => {
  const tables = { project_contacts: [commun("m1", { status: "envoye", sent_at: "2026-11-05T09:00:00Z" }), commun("m2", { status: "a_imprimer", project_id: "p-m2" })], offer_drafts: [] };
  const r = await lettresDuPdf(fauxClient(tables), ["m1", "m2"], []);
  assert.deepEqual(r.lettres.map((l) => [l.texte, l.partie]), [["(Essai) Message m1", true], ["(Essai) Message m2", false]]);
});

test("relecture finale, points 1 et 4 : une lettre partie se réimprime avec sa formule et la date de son impression ; une lettre à poster est à noter imprimée", async () => {
  const tables = {
    project_contacts: [],
    offer_drafts: [
      lettre("d1", { status: "envoye", sent_at: "2026-11-07T09:00:00Z", depart_appel: "Madame Dupont,", depart_date_lettre: "2026-11-05" }),
      lettre("d2", { status: "envoye", sent_at: "2026-11-07T09:00:00Z" }),
      lettre("d3"),
    ],
  };
  const r = await lettresDuPdf(fauxClient(tables), [], ["d1", "d2", "d3"]);
  assert.deepEqual(
    r.lettres.map((l) => [l.texte, l.formule, l.posteeLe, l.lettreANoter]),
    [
      ["(Essai) Lettre d1", "Madame Dupont,", "2026-11-05", null],
      ["(Essai) Lettre d2", null, "2026-11-07T09:00:00Z", null],
      ["(Essai) Lettre d3", null, null, "d3"],
    ],
  );
  // Imprimée le 5, notée postée le 7 : la lettre réimprimée porte le 5.
  assert.equal(dateDeLaLettre({ posteeLe: "2026-11-05" }, new Date("2026-11-17T10:00:00Z")).toISOString(), "2026-11-05T12:00:00.000Z");
  // La route note les lettres imprimées après la fabrication du PDF.
  const { readFileSync } = await import("node:fs");
  const route = readFileSync("src/app/api/courrier/route.ts", "utf8");
  assert.ok(route.indexOf("await noterLettresImprimees(") > route.indexOf("await buildLettersPdf("));
  assert.ok(route.includes("partie: lettre.partie, formule: lettre.formule"));
});
