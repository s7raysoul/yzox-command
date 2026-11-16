import assert from "node:assert/strict";
import { test } from "node:test";
import { MESSAGE_COMMUN_DEPUIS_L_APPLICATION } from "@/contacts/send";
import { loadReadyContacts } from "./load";

// Plateau « Prêts à partir » (lot 4) : un ancien message commun n'offre jamais « Envoyer l'e-mail », même quand l'entreprise
// qui signe a l'envoi configuré (ce bouton ne menait qu'au refus de l'envoi direct). Faux client, aucune base.

const A = "00000000-0000-4000-8000-0000000000a1";

function fauxClient() {
  const contact = {
    id: "00000000-0000-4000-8000-0000000000c1",
    project_id: "00000000-0000-4000-8000-0000000000p1",
    status: "pret",
    channel: "email",
    recipient_name: "(Essai) Bureau",
    recipient_email: "bureau@example.invalid",
    recipient_phone: null,
    recipient_address: null,
    content: { email_subject: "(Essai) Objet", email_body: "(Essai) Texte", cover_letter: "", call_script: "", missing_info: [] },
    error: null,
    lead_company_id: A,
    company_ids: [A],
    projects: null,
  };
  const entreprise = { id: A, name: "(Essai) A", cfc_codes: [], signature: null, signatory_name: null, signatory_role: null, legal_name: null, phone: null, website: null };
  return {
    from(table: string) {
      const lignes = table === "project_contacts" ? [contact] : [entreprise];
      const b = {
        select: () => b,
        in: () => b,
        contains: () => b,
        order: () => b,
        limit: () => b,
        then: (resoudre: (r: unknown) => unknown) => Promise.resolve({ data: lignes, error: null }).then(resoudre),
      };
      return b;
    },
  } as never;
}

test("message commun : jamais « Envoyer l'e-mail » depuis l'application, même avec l'envoi configuré", async () => {
  assert.equal(MESSAGE_COMMUN_DEPUIS_L_APPLICATION, false);
  const [c] = await loadReadyContacts(fauxClient(), new Set([A]));
  assert.equal(c.channel, "email");
  assert.equal(c.canSend, false);
  assert.ok(c.mailto?.startsWith("mailto:"), "la messagerie reste le chemin");
});

test("message commun avec un crochet resté (« [Nom du signataire] ») : pas de lien de messagerie, à compléter avant l'envoi", async () => {
  const client = fauxClient() as unknown as { from: (t: string) => { select: () => unknown } };
  const from = client.from.bind(client);
  client.from = (t: string) => {
    const b = from(t) as unknown as Record<string, unknown> & { then: (r: (x: unknown) => unknown) => Promise<unknown> };
    if (t !== "project_contacts") return b as never;
    const then = b.then;
    b.then = (r) =>
      then((x: unknown) => {
        const res = x as { data: Record<string, unknown>[] };
        return r({ ...res, data: res.data.map((c) => ({ ...c, content: { ...(c.content as object), email_body: "(Essai) Texte\n\n[Nom du signataire]" } })) });
      });
    return b as never;
  };
  const [c] = await loadReadyContacts(client as never, new Set([A]));
  assert.equal(c.mailto, null);
  assert.ok(c.placeholders >= 1);
});
