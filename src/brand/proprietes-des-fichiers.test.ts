import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { NOM_APPLICATION } from "./nom";

// Règle du patron (18.11.2026) : le nom de l'outil n'apparaît en rien chez un client, un architecte ou un adjudicateur, pas
// même dans les propriétés d'un fichier (« Auteur », « Modifié par », « Producteur »…), qui se lisent d'un clic. L'auteur d'un
// fichier qui peut sortir est l'entreprise qui l'émet. Restent internes, et peuvent garder le nom de l'outil : l'agenda (.ics)
// et le récapitulatif du matin. Fichiers fabriqués ici, marqués « [Essai] » ; rien n'est gardé.

// Le nom de l'outil et son ancien nom (assemblé, comme dans src/estimates/remplir.ts : il n'est écrit nulle part en clair).
const NOMS = new RegExp(`${NOM_APPLICATION}|${String.fromCharCode(121, 122, 111, 120)}`, "i");
// Les valeurs que les bibliothèques posent d'elles-mêmes quand on ne dit rien (« Unknown », « Un-named », react-pdf).
const PAR_DEFAUT = /\bUnknown\b|Un-named|react-pdf|pdfkit/i;
const ENTREPRISE = "[Essai] Entreprise SA";

/** Les propriétés d'un fichier Office (docProps/*.xml), et tout le fichier déplié, en texte. */
function proprietes(fichier: Uint8Array) {
  const parties = unzipSync(fichier);
  const docProps = Object.entries(parties).filter(([k]) => k.startsWith("docProps/")).map(([, v]) => strFromU8(v)).join("\n");
  const tout = Object.values(parties).map((v) => strFromU8(v)).join("\n");
  return { docProps, tout };
}

function verifier(nom: string, fichier: Uint8Array) {
  const { docProps, tout } = proprietes(fichier);
  assert.doesNotMatch(tout, NOMS, `${nom} : le nom de l'outil`);
  assert.doesNotMatch(docProps, PAR_DEFAUT, `${nom} : une valeur posée par la bibliothèque`);
  const creator = /<dc:creator>([^<]*)<\/dc:creator>/.exec(docProps)?.[1];
  const modifiePar = /<cp:lastModifiedBy>([^<]*)<\/cp:lastModifiedBy>/.exec(docProps)?.[1];
  assert.deepEqual([creator, modifiePar], [ENTREPRISE, ENTREPRISE], `${nom} : l'auteur est l'entreprise`);
}

test("Excel de chiffrage, Excel du devis, Word d'une lettre ou d'une offre : l'entreprise pour auteur, jamais l'outil", async () => {
  const { buildEstimateXlsx } = await import("@/estimates/xlsx");
  verifier(
    "chiffrage",
    await buildEstimateXlsx({ projectTitle: "[Essai] Salle", companyName: ENTREPRISE, fileName: "serie.xlsx", date: "2026-11-18T09:00:00.000Z", positions: [] }),
  );

  const { quoteDocument } = await import("@/quotes/document");
  const { buildQuoteXlsx } = await import("@/quotes/xlsx");
  const societe = { name: ENTREPRISE, legal_name: null, address: null, phone: null, email: null, website: null, uid_number: null, base_locality: null, signatory_name: null, signatory_role: null, quote_validity_days: 30, quote_payment_terms: null };
  const poste = { cfc: null, designation: "[Essai] Poste", quantity: 1, unit: "m2", matched_item_id: null, item_label: null, unit_price: 10, total: 10, confidence: null, source: null, note: null };
  const devis = quoteDocument(societe, { number: "2026-001", title: "[Essai] Toiture", client_name: null, client_address: null, positions: [poste], created_at: "2026-11-18T09:00:00Z" }, null);
  verifier("devis", await buildQuoteXlsx(devis));

  const { buildOfferDocx } = await import("@/offers/docx");
  const company = { name: ENTREPRISE, legal_name: null, address: null, phone: null, email: null, website: null, uid_number: null, base_locality: null, signatory_name: null, signatory_role: null, signature: null } as never;
  const project = { title: "[Essai] Chantier", description: null, contracting_authority: null, commune: "[Essai]", architect: null, architect_contact: null, address: null } as never;
  for (const kind of ["prise_de_contact", "offre"] as const) {
    const content = { cover_letter: "[Essai] Lettre", email_subject: "[Essai] Objet", email_body: "", questions: [], references_intro: null, approach: null, documents_checklist: [] } as never;
    verifier(`Word (${kind})`, await buildOfferDocx({ kind, content, company, project }));
  }
});

const ROOT = join(import.meta.dirname, "..", "..");
function fichiers(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((d) => {
    const p = join(dir, d.name);
    if (d.isDirectory()) return fichiers(p);
    return /\.(ts|tsx|mts)$/.test(d.name) && !/\.test\.|-essai\./.test(d.name) ? [relative(ROOT, join(ROOT, p)).split(sep).join("/")] : [];
  });
}

test("garde-fou : chaque fichier fabriqué dit l'entreprise dans ses propriétés ; le nom de l'outil reste aux fichiers internes", () => {
  const code = fichiers("src").map((f) => [f, readFileSync(join(ROOT, f), "utf8")] as const);
  // PDF (react-pdf) : auteur, créateur et producteur posés, jamais le nom de l'outil (sinon « react-pdf »).
  const pdfs = code.filter(([, s]) => /<Document[\s>]/.test(s) && /@react-pdf\/renderer/.test(s));
  assert.deepEqual(pdfs.map(([f]) => f).sort(), ["src/contacts/letters.tsx", "src/quotes/pdf.tsx"]);
  for (const [f, s] of pdfs) {
    const balise = /<Document\b[^>]*>/.exec(s)![0];
    for (const p of ["author", "creator", "producer"]) assert.match(balise, new RegExp(`\\b${p}=\\{`), `${f} : ${p}`);
    assert.doesNotMatch(balise, /NOM_APPLICATION/, f);
  }
  // Excel et Word écrits par l'application : auteur et « modifié par » posés.
  const ecrits = code.filter(([, s]) => /writeBuffer\(\)|Packer\.toBuffer\(/.test(s));
  assert.deepEqual(ecrits.map(([f]) => f).sort(), ["src/estimates/xlsx.ts", "src/offers/docx.ts", "src/quotes/xlsx.ts"]);
  for (const [f, s] of ecrits) {
    assert.match(s, /creator[ :=]/, `${f} : auteur`);
    assert.match(s, /lastModifiedBy[ :=]/, `${f} : modifié par`);
  }
  // Le nom de l'outil n'est lu que par l'interface de l'équipe et ce qui reste interne (agenda, récapitulatif du matin,
  // alertes, identification des collectes, garde du bordereau) ; jamais par un fichier ou un e-mail qui sort.
  const lecteurs = code.filter(([, s]) => /from "(@\/brand\/nom|\.\/nom|@\/brand\/marque)"/.test(s)).map(([f]) => f);
  for (const sortant of ["src/estimates/xlsx.ts", "src/quotes/xlsx.ts", "src/quotes/pdf.tsx", "src/contacts/letters.tsx", "src/offers/docx.ts", "src/mail/send.ts", "src/quotes/email.ts", "src/offers/emails.ts"]) {
    assert.ok(!lecteurs.includes(sortant), `${sortant} ne lit pas le nom de l'outil`);
  }
  // Les e-mails de l'entreprise : ni X-Mailer ni en-tête ni identifiant posé par l'application (nodemailer n'écrit X-Mailer que
  // si on le lui donne ; le Message-ID prend le domaine de l'expéditeur, l'entreprise).
  assert.doesNotMatch(readFileSync(join(ROOT, "src/mail/send.ts"), "utf8"), /xMailer|X-Mailer|headers\s*:|messageId\s*:\s*[`"']/);
});
