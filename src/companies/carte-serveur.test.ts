import assert from "node:assert/strict";
import { test } from "node:test";
import { enregistrerCarte, etatCarte } from "./carte-serveur";

// La carte de l'entreprise enregistrée (lot 4), avec un faux client : aucune base. Coordonnées inventées, « [Essai] ».

const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000b1";

function fauxClient(companies: Record<string, unknown>[]) {
  const ecritures: { table: string; valeurs: Record<string, unknown>; ids: unknown[] }[] = [];
  const client = {
    rpc: async () => ({ data: [], error: null }),
    from(table: string) {
      const filtres: ((l: Record<string, unknown>) => boolean)[] = [];
      let valeurs: Record<string, unknown> | null = null;
      const lignes = () => (table === "companies" ? companies : []);
      const b = {
        select: () => b,
        order: () => b,
        update: (v: Record<string, unknown>) => ((valeurs = v), b),
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        neq: (k: string, v: unknown) => (filtres.push((l) => l[k] !== v), b),
        in: (k: string, v: unknown[]) => (filtres.push((l) => v.includes(l[k])), b),
        is: () => b,
        // « c.is.null,c.eq. » seulement (le champ encore vide).
        or: (expr: string) => {
          const c = expr.split(".")[0];
          filtres.push((l) => l[c] == null || l[c] === "");
          return b;
        },
        maybeSingle: async () => ({ data: lignes().find((l) => filtres.every((f) => f(l))) ?? null, error: null }),
        then: (resoudre: (r: unknown) => unknown) => {
          const vises = lignes().filter((l) => filtres.every((f) => f(l)));
          if (valeurs) {
            ecritures.push({ table, valeurs, ids: vises.map((l) => l.id) });
            for (const l of vises) Object.assign(l, valeurs);
          }
          return Promise.resolve({ data: vises.map((l) => ({ ...l })), error: null }).then(resoudre);
        },
      };
      return b;
    },
  } as never;
  return { client, ecritures };
}

const entreprise = (id: string, nom: string) => ({
  id,
  name: nom,
  is_active: true,
  legal_name: null,
  address: null,
  base_locality: null,
  base_east: null,
  phone: null,
  email: null,
  signatory_name: null,
  signatory_role: null,
  signature: null,
  activity_description: null,
  cfc_codes: [],
  website: null,
});

test("carte : les champs reçus seulement ; la localité de base vide prend « NPA localité », située ; ce qui manque est rendu", async () => {
  const { client, ecritures } = fauxClient([entreprise(A, "[Essai] A"), entreprise(B, "[Essai] B")]);
  const situe = async () => ({ east: 2578000, north: 1183000, label: "1700 Fribourg" });
  const r = await enregistrerCarte(client, A, { legal_name: "[Essai] A SA", address: "Rue de l'Essai 3", npa_localite: "1700 Fribourg", phone: "026 000 00 00" }, { geocoder: situe as never });
  assert.equal(r.error, undefined);
  assert.deepEqual(ecritures[0], {
    table: "companies",
    valeurs: { legal_name: "[Essai] A SA", phone: "026 000 00 00", address: "Rue de l'Essai 3\n1700 Fribourg", base_locality: "Fribourg", base_east: 2578000, base_north: 1183000, base_label: "1700 Fribourg" },
    ids: [A],
  });
  assert.equal(ecritures.length, 1, "les autres entreprises ne bougent pas");
  assert.deepEqual(r.manques.find((m) => m.companyId === A)?.manques, ["email", "signatory_name", "signatory_role"]);
  assert.match(r.message ?? "", /^Carte enregistrée\. Zone centrée sur : 1700 Fribourg\. Il manque encore 3 informations\.$/);
  // Introuvable (ou pas la localité saisie) : la localité est gardée, sans position, et le message le dit.
  const autre = fauxClient([entreprise(A, "[Essai] A")]);
  const r2 = await enregistrerCarte(autre.client, A, { npa_localite: "1700 Fribourgg" }, { geocoder: (async () => null) as never });
  assert.match(r2.message ?? "", /« Fribourgg » n'a pas été trouvée sur la carte : la zone d'intervention n'est pas calculée/);
  assert.deepEqual([autre.ecritures[0].valeurs.base_locality, autre.ecritures[0].valeurs.base_east], ["Fribourgg", null]);
});

test("carte : chaque entreprise a la sienne, rien n'est recopié chez les autres (décision du patron du 16.11.2026)", async () => {
  const b = { ...entreprise(B, "[Essai] B"), phone: null, signatory_name: null };
  const { client, ecritures } = fauxClient([entreprise(A, "[Essai] A"), b]);
  const r = await enregistrerCarte(client, A, { signatory_name: "[Essai] Jean Exemple", signatory_role: "Directeur", phone: "026 000 00 00" });
  assert.equal(r.error, undefined);
  assert.deepEqual(ecritures.map((e) => e.ids), [[A]]);
  assert.deepEqual([b.phone, b.signatory_name], [null, null]);
  assert.doesNotMatch(r.message ?? "", /Aussi pour/);
});

test("carte refusée : rien n'est écrit ; état de la carte d'après manquesFiche", async () => {
  const { client, ecritures } = fauxClient([entreprise(A, "[Essai] A")]);
  assert.equal((await enregistrerCarte(client, A, { email: "pas une adresse" })).error, "L'adresse e-mail n'est pas valide.");
  assert.equal((await enregistrerCarte(client, "x", { phone: "1" })).error, "Entreprise introuvable.");
  assert.deepEqual(ecritures, []);
  const e = await etatCarte(client, A);
  assert.deepEqual([e?.complete, e?.manquesFiche], [false, ["signataire", "telephone", "email", "localite"]]);
});

test("carte enregistrée depuis une lettre ouverte : ce qui vient d'y être repris, et toute sa trace", async () => {
  const { client } = fauxClient([entreprise(A, "[Essai] A")]);
  const D = "00000000-0000-4000-8000-0000000000d1";
  const lettre = {
    id: D,
    company_id: A,
    kind: "prise_de_contact",
    status: "brouillon",
    channel: "email",
    sent_at: null,
    send_error: null,
    updated_at: "t1",
    content: { email_subject: "[Essai] Objet", email_body: "Vous pouvez nous joindre au [à compléter : téléphone].", cover_letter: "" },
    repris_de_la_carte: [{ champ: "email", libelle: "e-mail", valeur: "a@example.invalid", le: "2026-11-15T08:00:00.000Z" }],
  };
  const avecLettre = withDrafts(client, [lettre]);
  const r = await enregistrerCarte(avecLettre, A, { phone: "026 000 00 00" }, { lettreOuverte: D });
  assert.equal(r.error, undefined);
  assert.deepEqual(r.reprisDansLaLettre, [{ champ: "telephone", libelle: "téléphone", valeur: "026 000 00 00" }]);
  assert.deepEqual(
    r.traceDeLaLettre?.map((t) => [t.champ, t.valeur]),
    [
      ["email", "a@example.invalid"],
      ["telephone", "026 000 00 00"],
    ],
  );
  // Sans lettre ouverte : la forme d'avant (un nombre).
  const sans = await enregistrerCarte(withDrafts(fauxClient([entreprise(A, "[Essai] A")]).client, []), A, { phone: "026 000 00 01" });
  assert.equal("reprisDansLaLettre" in sans, false);
});

/** Ajoute au faux client des lettres (offer_drafts) et la lecture de leurs trous (draft_holes, reliés comme la base). */
function withDrafts(client: never, drafts: Record<string, unknown>[]) {
  const base = client as { from: (t: string) => unknown; rpc: (n: string, a?: unknown) => Promise<unknown> };
  return {
    rpc: async (nom: string, args: { p_draft: string }) => {
      if (nom !== "draft_holes") return base.rpc(nom, args);
      const d = drafts.find((x) => x.id === args.p_draft);
      const corps = String((d?.content as { email_body: string }).email_body);
      return corps.includes("[à compléter : téléphone]")
        ? { data: [{ champ: "email_body", indice: null, rang: 1, ordre: 1, jeton: "[à compléter : téléphone]", libelle: "téléphone", contexte: "Vous pouvez nous joindre au ", champ_fiche: "telephone", zone: "corps" }], error: null }
        : { data: [], error: null };
    },
    from(table: string) {
      if (table !== "offer_drafts") return base.from(table);
      const filtres: ((l: Record<string, unknown>) => boolean)[] = [];
      let valeurs: Record<string, unknown> | null = null;
      const b = {
        select: () => b,
        update: (v: Record<string, unknown>) => ((valeurs = v), b),
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        in: (k: string, v: unknown[]) => (filtres.push((l) => v.includes(l[k])), b),
        is: (k: string, v: unknown) => (filtres.push((l) => (l[k] ?? null) === v), b),
        or: () => b,
        maybeSingle: async () => ({ data: drafts.find((l) => filtres.every((f) => f(l))) ?? null, error: null }),
        then: (resoudre: (r: unknown) => unknown) => {
          const vises = drafts.filter((l) => filtres.every((f) => f(l)));
          if (valeurs) for (const l of vises) Object.assign(l, valeurs);
          return Promise.resolve({ data: vises.map((l) => ({ ...l })), error: null }).then(resoudre);
        },
      };
      return b;
    },
  } as never;
}

test("carte complète : téléphone, e-mail, signataire, fonction et localité ; la raison sociale et l'adresse, à part, pour la poste", async () => {
  const pleine = { ...entreprise(A, "[Essai] A"), phone: "026 000 00 00", email: "a@example.invalid", signatory_name: "[Essai] Jean", signatory_role: "Directeur", base_locality: "Bulle" };
  const e = await etatCarte(fauxClient([pleine]).client, A);
  assert.deepEqual([e?.complete, e?.essentiels, e?.pourLaPoste], [true, [], ["legal_name", "address", "npa_localite"]]);
  const sansFonction = await etatCarte(fauxClient([{ ...pleine, signatory_role: null }]).client, A);
  assert.deepEqual([sansFonction?.complete, sansFonction?.essentiels], [false, ["fonction"]]);
  const vide = await etatCarte(fauxClient([entreprise(A, "[Essai] A")]).client, A);
  assert.deepEqual(vide?.essentiels, ["telephone", "email", "signataire", "fonction", "localite"]);
  const postale = await etatCarte(fauxClient([{ ...pleine, legal_name: "[Essai] A SA", address: "Rue de l'Essai 1\n1630 Bulle" }]).client, A);
  assert.deepEqual(postale?.pourLaPoste, []);
});

test("géolocalisation : une localité gardée sans position est cherchée de nouveau à chaque enregistrement de la carte", async () => {
  const sansPosition = { ...entreprise(A, "[Essai] A"), base_locality: "Bulle", base_east: null };
  const { client, ecritures } = fauxClient([sansPosition]);
  const demandes: string[] = [];
  const r = await enregistrerCarte(client, A, { phone: "026 000 00 00" }, { geocoder: (async (t: string) => (demandes.push(t), { east: 2571000, north: 1163000, label: "1630 Bulle" })) as never });
  assert.deepEqual(demandes, ["Bulle"]);
  assert.match(r.message ?? "", /Zone centrée sur : 1630 Bulle\./);
  assert.deepEqual([ecritures[0].valeurs.base_east, ecritures[0].valeurs.base_label], [2571000, "1630 Bulle"]);
});

test("point 13 : la carte enregistrée rend les lettres qu'elle n'a pas touchées (nombre, phrase, raison de la lettre ouverte)", async () => {
  const intacte = (id: string) => ({
    id,
    company_id: A,
    project_id: `p-${id}`,
    kind: "prise_de_contact",
    status: "brouillon",
    channel: "email",
    sent_at: null,
    send_error: null,
    created_at: "2026-11-10T06:00:00.000000+00:00",
    updated_at: "2026-11-10T06:00:00.000000+00:00",
    content: { email_subject: "[Essai] Objet", email_body: "Vous pouvez nous joindre au [à compléter : téléphone].", cover_letter: "" },
    repris_de_la_carte: [],
  });
  const D1 = "00000000-0000-4000-8000-0000000000d1";
  const D2 = "00000000-0000-4000-8000-0000000000d2";
  const D3 = "00000000-0000-4000-8000-0000000000d3";
  const lettres = [intacte(D1), intacte(D2), intacte(D3)];
  // Aucun chantier gardé : les trois attendent le « Garder » ; aucune n'est écrite.
  const r = await enregistrerCarte(withDrafts(fauxClient([entreprise(A, "[Essai] A")]).client, lettres), A, { phone: "026 000 00 00" }, { lettreOuverte: D1 });
  assert.equal(r.repris, 0);
  assert.deepEqual(r.enAttente, {
    nombre: 2,
    phrase: "2 lettres plus anciennes seront réécrites quand vous garderez leur chantier.",
    lettres: [D1, D2, D3].map((draftId) => ({ draftId, raison: "a_reecrire_au_garder" })),
    lettreOuverteEnAttente: "a_reecrire_au_garder",
  });
  assert.ok(lettres.every((l) => l.content.email_body.includes("[à compléter : téléphone]")));
  // Rien qui attende : nombre 0, phrase null.
  const sans = await enregistrerCarte(withDrafts(fauxClient([entreprise(A, "[Essai] A")]).client, []), A, { phone: "026 000 00 01" });
  assert.deepEqual(sans.enAttente, { nombre: 0, phrase: null, lettres: [] });
});
