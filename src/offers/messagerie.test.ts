import assert from "node:assert/strict";
import { test } from "node:test";
import { noterOuverteMessagerie } from "./messagerie";

// « Ouverte dans la messagerie » avec un faux client : aucune base, aucun envoi.

const client = (reponse: { data?: unknown; error?: { code: string; message: string } | null }, appels: unknown[] = []) =>
  ({
    rpc: async (nom: string, args: unknown) => {
      appels.push([nom, args]);
      return { data: reponse.data ?? null, error: reponse.error ?? null };
    },
  }) as never;

test("ouverte dans la messagerie : la date de la base, et ses refus en clair", async () => {
  const appels: unknown[] = [];
  assert.deepEqual(await noterOuverteMessagerie(client({ data: { draft: "d1", ouverte_messagerie_le: "2026-11-16T08:00:00Z", deja: false } }, appels), "d1"), {
    ouverteLe: "2026-11-16T08:00:00Z",
    deja: false,
  });
  assert.deepEqual(appels, [["lettre_ouverte_messagerie", { p_draft: "d1", p_ouverte: true }]]);
  assert.deepEqual(await noterOuverteMessagerie(client({ error: { code: "55000", message: "Cette lettre est déjà partie." } }), "d1"), { error: "Cette lettre est déjà partie." });
  assert.match((await noterOuverteMessagerie(client({ error: { code: "42501", message: "réservé à l'équipe" } }), "d1")).error ?? "", /réservé à l'équipe : reconnectez-vous/);
  assert.match((await noterOuverteMessagerie(client({ error: { code: "P0002", message: "lettre introuvable" } }), "d1")).error ?? "", /n'existe plus/);
  assert.equal((await noterOuverteMessagerie(client({ error: { code: "XX000", message: "panne" } }), "d1")).error, "Enregistrement impossible : réessayez.");
});

test("lien de messagerie : fabriqué côté serveur, refusé s'il reste un crochet ou si la lettre ne part pas par e-mail", async () => {
  const { lienDeMessagerie } = await import("./messagerie");
  const { crochetRestant } = await import("./crochets");
  const { PAS_PAR_EMAIL } = await import("./canal");
  const brouillon = (content: Record<string, unknown>, channel = "email") => ({
    kind: "prise_de_contact",
    channel,
    content,
    recipient_email: "bureau@example.invalid",
    projects: { id: "p1", title: "(Essai) Villa", description: null },
    companies: { id: "c1", name: "(Essai) Entreprise", legal_name: null, signature: null, signatory_name: "(Essai) Jean", signatory_role: "Directeur (Essai)", phone: "026 000 00 00", email: "essai@example.invalid", address: null, website: null },
  });
  const client = (d: unknown) =>
    ({
      rpc: async () => ({ data: [{ sendable: true, holes: 0, missing_recipient: false, placeholders: 0, empty_text: false, window_closed_on: null, common_message: false }], error: null }),
      from: () => {
        const b = { select: () => b, eq: () => b, contains: () => b, in: () => b, limit: () => b, maybeSingle: async () => ({ data: d, error: null }), then: (r: (x: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(r) };
        return b;
      },
    }) as never;
  const ok = await lienDeMessagerie(client(brouillon({ email_subject: "Objet", email_body: "Madame, Monsieur,\n\nTexte." })), "d1");
  assert.ok("href" in ok && ok.href.startsWith("mailto:bureau@example.invalid?subject=Objet"));
  assert.deepEqual(await lienDeMessagerie(client(brouillon({ email_subject: "Objet", email_body: "Texte.\n\n[Téléphone]" })), "d1"), { error: crochetRestant("[Téléphone]") });
  assert.deepEqual(await lienDeMessagerie(client(brouillon({ email_subject: "Objet", email_body: "Texte." }, "courrier")), "d1"), { error: PAS_PAR_EMAIL });
});
