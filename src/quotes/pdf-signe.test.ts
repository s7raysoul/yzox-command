import assert from "node:assert/strict";
import { test } from "node:test";
import { lirePdfSigne } from "./pdf-signe";
import { sha256Hex } from "./signature";

const Q = "44444444-4444-4444-8444-444444444444";
type Ligne = Record<string, unknown>;
function base(tables: Record<string, Ligne[]>) {
  return {
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      const b = {
        select: () => b,
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        limit: () => b,
        maybeSingle: async () => ({ data: (tables[table] ?? []).find((l) => filtres.every((f) => f(l))) ?? null, error: null }),
      };
      return b;
    },
  } as never;
}

const PDF = Buffer.from("%PDF-signé (Essai)");
const tables = (pdf = PDF): Record<string, Ligne[]> => ({
  quotes: [{ id: Q, accepted_at: "2026-11-12T10:00:00Z", accepted_version: 2 }],
  quote_acceptances: [{ quote_id: Q, quote_version: 2, accept_token_hash: "h-signe", pdf_sha256: sha256Hex(PDF) }],
  quote_sent_pdfs: [{ quote_id: Q, accept_token_hash: "h-signe", file_name: "Devis 2026-001 - FS - Balcons.pdf", pdf: `\\x${pdf.toString("hex")}` }],
});

test("PDF signé : celui gardé avec le lien signé, vérifié par l'empreinte de la preuve", async () => {
  const t = tables();
  assert.deepEqual(await lirePdfSigne(base(t), base(t), Q), { pdf: PDF, fileName: "Devis 2026-001 - FS - Balcons (signé).pdf" });
});

test("PDF signé : refus en clair (pas signé, PDF non gardé, PDF qui ne correspond pas à la preuve)", async () => {
  const pasSigne = tables();
  pasSigne.quotes[0].accepted_at = null;
  assert.deepEqual(await lirePdfSigne(base(pasSigne), base(pasSigne), Q), { error: "Ce devis n'est pas signé.", status: 404 });
  const sansPdf = { ...tables(), quote_sent_pdfs: [] };
  assert.equal(((await lirePdfSigne(base(sansPdf), base(sansPdf), Q)) as { status: number }).status, 404);
  const autre = tables(Buffer.from("%PDF-autre"));
  assert.deepEqual(await lirePdfSigne(base(autre), base(autre), Q), { error: "Le PDF gardé n'est pas celui que le client a signé.", status: 409 });
});

test("PDF signé : celui du journal des envois pour le jeton signé, jamais celui d'un envoi plus récent", async () => {
  const AUTRE = Buffer.from("%PDF-dernier envoi (Essai)");
  const t = tables();
  // Le dernier PDF gardé porte un autre jeton (un envoi plus récent) ; le journal garde celui de l'envoi signé.
  t.quote_sent_pdfs = [{ quote_id: Q, accept_token_hash: "h-recent", file_name: "Devis recent.pdf", pdf: `\\x${AUTRE.toString("hex")}` }];
  t.quote_envois = [
    { quote_id: Q, accept_token_hash: "h-recent", file_name: "Devis recent.pdf", pdf: `\\x${AUTRE.toString("hex")}` },
    { quote_id: Q, accept_token_hash: "h-signe", file_name: "Devis 2026-001 - FS - Balcons.pdf", pdf: `\\x${PDF.toString("hex")}` },
  ];
  assert.deepEqual(await lirePdfSigne(base(t), base(t), Q), { pdf: PDF, fileName: "Devis 2026-001 - FS - Balcons (signé).pdf" });
  // Ligne du journal sans PDF (pas encore copié) : repli sur le PDF gardé, seulement s'il porte le même jeton.
  const sansCopie = tables();
  sansCopie.quote_envois = [{ quote_id: Q, accept_token_hash: "h-signe", file_name: null, pdf: null }];
  assert.deepEqual(await lirePdfSigne(base(sansCopie), base(sansCopie), Q), { pdf: PDF, fileName: "Devis 2026-001 - FS - Balcons (signé).pdf" });
  t.quote_envois = [];
  assert.equal(((await lirePdfSigne(base(t), base(t), Q)) as { status: number }).status, 404);
});
