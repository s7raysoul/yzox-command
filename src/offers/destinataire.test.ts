import assert from "node:assert/strict";
import { test } from "node:test";
import { corrigerDestinataire, validerDestinataire } from "./destinataire";

// Corriger le destinataire d'une lettre (lot 4), avec un faux client. Noms et adresses inventés, marqués « [Essai] ».

const ACTUEL = { channel: "courrier", recipient_name: "[Essai] Requérant", recipient_address: "[Essai] Route 1\n1700 Fribourg", recipient_phone: null, recipient_email: null };

test("validation : adresse avec « NPA localité », téléphone, e-mail ; le canal doit avoir ses coordonnées ; aucun message ne répète la valeur", () => {
  assert.deepEqual(validerDestinataire({ adresse: "[Essai] Chemin 2, 1630 Bulle" }, ACTUEL), { colonnes: { recipient_address: "[Essai] Chemin 2\n1630 Bulle" } });
  const sansNpa = validerDestinataire({ adresse: "[Essai] Chemin 2" }, ACTUEL);
  assert.deepEqual(sansNpa, { error: "L'adresse doit se terminer par le numéro postal et la localité (ex. « 1700 Fribourg »)." });
  assert.doesNotMatch(JSON.stringify(sansNpa), /Chemin/);
  assert.deepEqual(validerDestinataire({ telephone: "026 000 00 00", canal: "telephone" }, ACTUEL), { colonnes: { recipient_phone: "026 000 00 00", channel: "telephone" } });
  assert.deepEqual(validerDestinataire({ canal: "telephone" }, ACTUEL), { error: "Pour appeler, indiquez le numéro de téléphone du destinataire." });
  assert.deepEqual(validerDestinataire({ canal: "email" }, ACTUEL), { error: "Pour partir par e-mail, indiquez l'adresse e-mail du destinataire." });
  assert.deepEqual(validerDestinataire({ email: "essai@example.invalid", canal: "email" }, ACTUEL), { colonnes: { recipient_email: "essai@example.invalid", channel: "email" } });
  assert.deepEqual(validerDestinataire({ nom: "" }, ACTUEL), { error: "Pour partir par la poste, indiquez le nom et l'adresse complète du destinataire." });
  assert.deepEqual(validerDestinataire({ email: "pas une adresse" }, ACTUEL), { error: "L'adresse e-mail du destinataire n'est pas valide." });
  assert.deepEqual(validerDestinataire({ canal: "pigeon" }, ACTUEL), { error: "Façon de partir inconnue." });
});

function fauxClient(lettre: Record<string, unknown>) {
  // ecrits : ce qui est écrit, sans la marque du destinataire corrigé ; marques : la marque de chaque écriture (point 2).
  const ecrits: Record<string, unknown>[] = [];
  const marques: unknown[] = [];
  const client = {
    from() {
      const filtres: ((l: Record<string, unknown>) => boolean)[] = [];
      let valeurs: Record<string, unknown> | null = null;
      const b = {
        select: () => b,
        update: (v: Record<string, unknown>) => ((valeurs = v), b),
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        in: (k: string, v: unknown[]) => (filtres.push((l) => v.includes(l[k])), b),
        is: (k: string, v: unknown) => (filtres.push((l) => (l[k] ?? null) === v), b),
        maybeSingle: async () => ({ data: filtres.every((f) => f(lettre)) ? { ...lettre } : null, error: null }),
        then: (resoudre: (r: unknown) => unknown) => {
          const vise = filtres.every((f) => f(lettre));
          if (valeurs && vise) {
            const { destinataire_corrige_le: marque, ...sansMarque } = valeurs;
            ecrits.push(sansMarque);
            marques.push(marque);
            Object.assign(lettre, valeurs);
          }
          return Promise.resolve({ data: vise ? [{ id: lettre.id }] : [], error: null }).then(resoudre);
        },
      };
      return b;
    },
  } as never;
  return { client, ecrits, marques };
}

const lettre = (extra: Record<string, unknown> = {}) => ({ id: "d1", kind: "prise_de_contact", status: "brouillon", sent_at: null, send_error: null, updated_at: "t1", ...ACTUEL, ...extra });

test("correction : écrite sur une lettre en préparation ; au courrier, la lettre en sort ; partie, refusée ; une offre ne change que son e-mail", async () => {
  const a = fauxClient(lettre());
  assert.deepEqual(await corrigerDestinataire(a.client, "d1", { nom: "[Essai] Autre nom" }), { message: "Destinataire corrigé.", formule: "Madame, Monsieur," });
  assert.deepEqual(a.ecrits, [{ recipient_name: "[Essai] Autre nom" }]);
  const c = fauxClient(lettre({ status: "pret" }));
  const r = await corrigerDestinataire(c.client, "d1", { adresse: "[Essai] Chemin 2, 1630 Bulle" });
  assert.match(r.message ?? "", /a quitté le courrier à poster/);
  assert.equal(c.ecrits[0].status, "brouillon");
  const p = fauxClient(lettre({ status: "envoye", sent_at: "2026-11-15T08:00:00Z" }));
  assert.deepEqual(await corrigerDestinataire(p.client, "d1", { nom: "x" }), { error: "Cette lettre est partie : son destinataire ne se change plus." });
  assert.deepEqual(p.ecrits, []);
  const o = fauxClient(lettre({ kind: "offre", channel: null }));
  assert.deepEqual(await corrigerDestinataire(o.client, "d1", { nom: "x" }), { error: "Pour une offre, seule l'adresse e-mail de l'adjudicateur se corrige." });
  assert.deepEqual(await corrigerDestinataire(o.client, "d1", { email: "ao@example.invalid" }), { message: "Destinataire corrigé." });
});

test("correction : tout changement de façon de partir repasse la lettre en brouillon ; même canal, le statut ne bouge pas", async () => {
  // Prête par e-mail, passée à la poste : brouillon (jamais au courrier à poster sans « Mettre à la poste »).
  const e = fauxClient(lettre({ status: "pret", channel: "email", recipient_email: "a@example.invalid" }));
  const r = await corrigerDestinataire(e.client, "d1", { canal: "courrier" });
  assert.deepEqual(e.ecrits, [{ channel: "courrier", status: "brouillon", ouverte_messagerie_le: null }], "la marque « ouverte dans la messagerie » tombe");
  assert.match(r.message ?? "", /de nouveau un brouillon/);
  // Brouillon par la poste, passé au téléphone : brouillon.
  const t = fauxClient(lettre({ recipient_phone: "026 000 00 00" }));
  await corrigerDestinataire(t.client, "d1", { canal: "telephone" });
  assert.deepEqual(t.ecrits, [{ channel: "telephone", status: "brouillon", ouverte_messagerie_le: null }]);
  // Prête par e-mail, l'adresse e-mail corrigée sans changer de canal : reste prête.
  const m = fauxClient(lettre({ status: "pret", channel: "email", recipient_email: "a@example.invalid" }));
  assert.deepEqual(await corrigerDestinataire(m.client, "d1", { email: "b@example.invalid", canal: "email" }), { message: "Destinataire corrigé.", formule: "Madame, Monsieur," });
  assert.deepEqual(m.ecrits, [{ recipient_email: "b@example.invalid", channel: "email", ouverte_messagerie_le: null }], "l'adresse change : la marque « ouverte dans la messagerie » tombe");
  // Même adresse, même canal : la marque reste.
  const meme = fauxClient(lettre({ status: "pret", channel: "email", recipient_email: "b@example.invalid" }));
  await corrigerDestinataire(meme.client, "d1", { email: "b@example.invalid", nom: "[Essai] Autre" });
  assert.equal("ouverte_messagerie_le" in meme.ecrits[0], false);
});

test("civilité : « monsieur », « madame » ou vide ; un nom corrigé sans civilité l'efface ; la formule calculée est rendue ; jamais pour une offre", async () => {
  const a = fauxClient(lettre({ recipient_name: "Dupont" }));
  assert.deepEqual(await corrigerDestinataire(a.client, "d1", { civilite: "Madame" }), { message: "Destinataire corrigé.", formule: "Madame Dupont," });
  assert.deepEqual(a.ecrits, [{ recipient_civilite: "madame" }]);
  // Effacée (vide ou null) : la formule générique.
  assert.deepEqual((await corrigerDestinataire(a.client, "d1", { civilite: "" })).formule, "Madame, Monsieur,");
  assert.equal(a.ecrits[1].recipient_civilite, null);
  // Valeur inconnue : refusée, sans la répéter.
  const r = await corrigerDestinataire(a.client, "d1", { civilite: "Maître" });
  assert.deepEqual(r, { error: "Civilité : « Monsieur », « Madame », ou rien." });
  assert.equal(a.ecrits.length, 2);
  // Un nom corrigé sans civilité : celle de l'ancien nom tombe.
  const b = fauxClient(lettre({ recipient_name: "Dupont", recipient_civilite: "monsieur" }));
  assert.deepEqual(await corrigerDestinataire(b.client, "d1", { nom: "[Essai] Bureau Rochat" }), { message: "Destinataire corrigé.", formule: "Madame, Monsieur," });
  assert.deepEqual(b.ecrits, [{ recipient_name: "[Essai] Bureau Rochat", recipient_civilite: null }]);
  // Le nom et la civilité ensemble.
  const c = fauxClient(lettre({ recipient_name: "Dupont", recipient_civilite: "monsieur" }));
  assert.equal((await corrigerDestinataire(c.client, "d1", { nom: "Rochat", civilite: "madame" })).formule, "Madame Rochat,");
  // Une offre : seule l'adresse e-mail se corrige.
  const o = fauxClient(lettre({ kind: "offre", channel: null }));
  assert.deepEqual(await corrigerDestinataire(o.client, "d1", { civilite: "madame" }), { error: "Pour une offre, seule l'adresse e-mail de l'adjudicateur se corrige." });
});

test("point 2 : la correction pose destinataire_corrige_le dans la même écriture, effacement de l'e-mail compris ; rien de changé : rien n'est posé", async () => {
  const efface = fauxClient(lettre({ recipient_email: "ancien@example.invalid" }));
  assert.deepEqual((await corrigerDestinataire(efface.client, "d1", { email: null })).error, undefined);
  assert.deepEqual(efface.ecrits.map((e) => e.recipient_email), [null], "une seule écriture, l'e-mail effacé");
  assert.equal(efface.marques.length, 1);
  assert.equal(typeof efface.marques[0], "string", "la marque, non nulle, dans la même écriture");
  assert.ok(!Number.isNaN(Date.parse(efface.marques[0] as string)));
  const nom = fauxClient(lettre());
  await corrigerDestinataire(nom.client, "d1", { nom: "[Essai] Autre nom" });
  assert.equal(typeof nom.marques[0], "string");
  const rien = fauxClient(lettre());
  assert.deepEqual(await corrigerDestinataire(rien.client, "d1", {}), { message: "Rien n'a changé.", formule: "Madame, Monsieur," });
  assert.equal(rien.marques.length, 0);
});
