import assert from "node:assert/strict";
import { test } from "node:test";
import { validerCarte, manquesCarte, decouperAdresse, type FicheCarte } from "@/companies/carte";
import type { OfferContent } from "./draft";
import { PLACEHOLDER_RE, type Trou, type TrouChamp } from "./holes";
import {
  ajouterTrace,
  champCarteDuTrou,
  lettreACompleter,
  lireReprisDeLaCarte,
  lireTrace,
  reporterCarte,
  reporterCarteDansLettres,
  texteLettresCompletees,
  texteRepris,
  texteReprisDe,
} from "./carte-lettres";

// La carte de l'entreprise reportée dans ses lettres en préparation (lot 4). Coordonnées inventées, marquées « [Essai] ».

/** Les trous d'un contenu comme les lit draft_holes (champ, rang dans le texte, jeton, libellé après « : »). */
function trousDe(content: OfferContent, champs: TrouChamp[]): Trou[] {
  const trous: Trou[] = [];
  let ordre = 0;
  for (const champ of champs) {
    const texte = content[champ] as string;
    let rang = 0;
    for (const m of texte.matchAll(new RegExp(PLACEHOLDER_RE.source, PLACEHOLDER_RE.flags))) {
      rang++;
      const libelle = /:\s*([^\]]*)\]/.exec(m[0])?.[1]?.trim() || null;
      // Comme content_holes : les 60 caractères avant le trou, après le dernier retour ou crochet.
      const contexte = texte.slice(Math.max(0, m.index - 60), m.index).replace(/^[\s\S]*[\n[\]]/, "");
      trous.push({ champ, indice: null, rang, ordre: ++ordre, jeton: m[0], libelle, contexte, champ_fiche: null });
    }
  }
  return trous;
}

// La lettre d'essai de l'ergonome : 11 trous, tous sur l'entreprise elle-même.
const LETTRE: OfferContent = {
  email_subject: "N° CAMAC essai – Construction d'une villa individuelle",
  email_body:
    "Madame, Monsieur,\n\nNous sommes [à compléter : raison sociale], entreprise de construction basée à [à compléter : localité], et nous nous permettons de vous contacter au sujet du projet de construction d'une villa individuelle avec garage, Chemin de l'Essai 1 à Bourg (VD).\n\nActive dans [à compléter : corps de métier], notre entreprise [à compléter : activités].\n\nVous pouvez nous joindre au [à compléter : téléphone] ou par e-mail à [à compléter : e-mail].\n\nMeilleures salutations",
  cover_letter:
    "Objet : Projet de construction d'une villa individuelle avec garage\n\nMadame, Monsieur,\n\nNous avons pris connaissance du projet de construction d'une villa individuelle avec garage.\n\nNous sommes [à compléter : raison sociale], entreprise active dans [à compléter : corps de métier].\n\nPour toute question : [à compléter : téléphone], [à compléter : e-mail]. Votre interlocuteur : [à compléter : signataire].\n\nVeuillez agréer, Madame, Monsieur, nos salutations distinguées.",
  approach: "",
  references_intro: "",
  documents_checklist: [],
  questions: [],
  follow_up: "Relancer par téléphone après la fin de l'enquête.",
  internal_notes: [],
  missing_info: [],
};
const CHAMPS: TrouChamp[] = ["email_subject", "email_body", "cover_letter"];

const CARTE: FicheCarte = {
  name: "[Essai] Lettres 1",
  legal_name: "[Essai] Lettres SA",
  address: "Rue de l'Essai 3\n1700 Fribourg",
  base_locality: "Fribourg",
  phone: "026 000 00 00",
  email: "essai@example.invalid",
  signatory_name: "[Essai] Jean Exemple",
  signatory_role: "Directeur",
  signature: null,
  activity_description: "[Essai] Carrelage et pierre naturelle",
  cfc_codes: ["281.6", "282.4"],
  website: null,
};

test("lettre aux 11 trous + carte remplie : 0 trou de coordonnées, le texte du chantier intact", () => {
  const trous = trousDe(LETTRE, CHAMPS);
  assert.equal(trous.length, 11);
  const { content, repris } = reporterCarte(LETTRE, trous, CARTE);
  // Les coordonnées de l'entreprise (raison sociale ×2, localité, téléphone ×2, e-mail ×2, signataire) : 8 reprises.
  assert.equal(repris.length, 8);
  assert.deepEqual(
    repris.map((r) => r.champ).sort(),
    ["email", "email", "localite", "raison_sociale", "raison_sociale", "signataire", "telephone", "telephone"],
  );
  const restants = trousDe(content, CHAMPS).map((t) => t.libelle);
  // Restent seulement ce que l'accord du patron ne couvre pas : corps de métier ×2 et activités.
  assert.deepEqual(restants.sort(), ["activités", "corps de métier", "corps de métier"]);
  assert.match(content.email_body, /Nous sommes \[Essai\] Lettres SA, entreprise de construction basée à Fribourg,/);
  assert.match(content.email_body, /joindre au 026 000 00 00 ou par e-mail à essai@example\.invalid\./);
  assert.match(content.cover_letter, /Votre interlocuteur : \[Essai\] Jean Exemple\./);
  // Le texte du chantier, l'objet et le reste du contenu ne bougent pas : on ne retrouve que les valeurs à la place des jetons.
  const remis = (t: string) => t.replace(/\[Essai\] Lettres SA|Fribourg|026 000 00 00|essai@example\.invalid|\[Essai\] Jean Exemple/g, "§");
  const jetonsEnSigne = (t: string) =>
    t.replace(/\[à compléter : (raison sociale|localité|téléphone|e-mail|signataire)\]/g, "§");
  assert.equal(remis(content.email_body), jetonsEnSigne(LETTRE.email_body));
  assert.equal(remis(content.cover_letter), jetonsEnSigne(LETTRE.cover_letter));
  assert.equal(content.email_subject, LETTRE.email_subject);
  assert.equal(content.follow_up, LETTRE.follow_up);
  assert.equal(texteRepris(repris.length), "8 informations reprises de la carte de l'entreprise");
  assert.equal(texteReprisDe("MS Charpente", repris), "Repris de la carte de MS Charpente : raison sociale, localité, téléphone, e-mail et signataire.");
});

test("carte vide : rien n'est repris, le contenu est rendu tel quel ; un champ vide laisse son trou", () => {
  const vide: FicheCarte = { ...CARTE, legal_name: null, name: "", address: null, base_locality: null, phone: null, email: null, signatory_name: null, signatory_role: null };
  const r = reporterCarte(LETTRE, trousDe(LETTRE, CHAMPS), vide);
  assert.deepEqual(r.repris, []);
  assert.deepEqual(r.content, LETTRE);
  // Sans raison sociale, le nom de l'entreprise la remplace ; sans e-mail, le trou reste.
  const sansEmail = reporterCarte(LETTRE, trousDe(LETTRE, CHAMPS), { ...CARTE, legal_name: null, email: null });
  assert.match(sansEmail.content.email_body, /Nous sommes \[Essai\] Lettres 1,/);
  assert.match(sansEmail.content.email_body, /par e-mail à \[à compléter : e-mail\]\./);
});

test("quel trou demande la carte : seulement quand il désigne sans doute l'entreprise ; dans le doute, le trou reste", () => {
  type T = Parameters<typeof champCarteDuTrou>[0];
  const t = (libelle: string | null, extra: Partial<T> = {}) => champCarteDuTrou({ libelle, champ_fiche: null, contexte: "", zone: "corps", ...extra });
  // Libellés sans équivoque : partout.
  assert.equal(t("Raison sociale"), "raison_sociale");
  assert.equal(t("adresse de l'entreprise"), "adresse");
  assert.equal(t("NPA et localité de l'entreprise"), "npa_localite");
  assert.equal(t("Fonction du signataire"), "fonction");
  assert.equal(t("téléphone"), "telephone");
  assert.equal(t("e-mail", { contexte: "ou par e-mail à l'adresse " }), "email", "« l'adresse » de l'e-mail");
  assert.equal(t("corps de métier"), "metier");
  // Libellés qui peuvent désigner le chantier : dans le corps, le trou reste.
  for (const libelle of ["adresse", "Adresse postale", "ville", "localité", "NPA et localité", "numéro postal", "fonction", "nom de la société"]) {
    assert.equal(t(libelle), null, libelle);
    assert.equal(t(libelle, { champ_fiche: null, zone: "signature" }), null, `${libelle} : pas relié par la base`);
  }
  // … repris quand la base les relie et les place dans la signature.
  assert.equal(t("adresse", { champ_fiche: "adresse", zone: "signature" }), "adresse");
  assert.equal(t("ville", { champ_fiche: "localite", zone: "signature" }), "localite");
  assert.equal(t("fonction", { champ_fiche: "fonction", zone: "signature" }), "fonction");
  assert.equal(t("adresse", { champ_fiche: "adresse", zone: "corps" }), null, "relié, mais dans le corps");
  // … ou quand la phrase parle de l'entreprise.
  assert.equal(t("localité", { contexte: "entreprise de construction basée à " }), "localite");
  // Ce qui précède parle du chantier ou d'un tiers : le trou reste, même avec un libellé sans équivoque ou relié par la base.
  assert.equal(t(null, { champ_fiche: "email", contexte: "le projet situé à l'adresse " }), null);
  assert.equal(t("adresse", { champ_fiche: "adresse", zone: "signature", contexte: "Copie au propriétaire, " }), null);
  assert.equal(t("téléphone", { contexte: "Téléphone de l'architecte : " }), null);
  assert.equal(t("raison sociale", { contexte: "au nom du maître d'ouvrage, " }), null);
  assert.equal(t("localité", { contexte: "la parcelle située à " }), null);
  // Sans libellé : relié par la base, dans la signature ou dans une phrase sur l'entreprise ; sinon le trou reste.
  assert.equal(t(null, { champ_fiche: "telephone", contexte: "Vous pouvez nous joindre au " }), "telephone");
  assert.equal(t(null, { champ_fiche: "telephone", contexte: "Tél. : ", zone: "signature" }), "telephone");
  assert.equal(t(null, { champ_fiche: "telephone", contexte: "Tél. : " }), null, "« Tél. : » dans le corps : de qui ?");
  assert.equal(t(null, { champ_fiche: "localite", contexte: "Nous sommes basés à " }), "localite");
  assert.equal(t(null), null);
  // Trous du chantier.
  assert.equal(t("effectif engagé"), null);
  assert.equal(t("nom du maître d'ouvrage"), null);
});

test("seules les lettres pas parties se complètent : ni partie, ni en cours d'envoi, ni postée, ni au courrier à poster", () => {
  const base = { status: "brouillon", sent_at: null, send_error: null, channel: "email", kind: "prise_de_contact" };
  assert.equal(lettreACompleter(base), true);
  assert.equal(lettreACompleter({ ...base, status: "pret" }), true);
  assert.equal(lettreACompleter({ ...base, status: "envoye", sent_at: "2026-11-15T08:00:00Z" }), false);
  assert.equal(lettreACompleter({ ...base, status: "envoye", sent_at: "2026-11-15T08:00:00Z", send_error: "Envoi en cours" }), false);
  assert.equal(lettreACompleter({ ...base, status: "brouillon", send_error: "Envoi en cours" }), false);
  assert.equal(lettreACompleter({ ...base, channel: "courrier", status: "pret" }), false);
  assert.equal(lettreACompleter({ ...base, status: "ignore" }), false);
});

test("reporterCarteDansLettres : une lettre partie n'est jamais touchée ; une lettre ouverte est écrite telle qu'elle a été lue", async () => {
  const lettres = [
    { id: "ouverte", company_id: "c1", kind: "prise_de_contact", status: "brouillon", channel: "email", sent_at: null, send_error: null, content: LETTRE, updated_at: "t1" },
    { id: "partie", company_id: "c1", kind: "prise_de_contact", status: "envoye", channel: "email", sent_at: "2026-11-15T08:00:00Z", send_error: null, content: LETTRE, updated_at: "t1" },
  ];
  const ecrits: { id: unknown; content: OfferContent }[] = [];
  const client = {
    rpc: async (_nom: string, args: { p_draft: string }) => ({
      data: trousDe(lettres.find((l) => l.id === args.p_draft)!.content, CHAMPS),
      error: null,
    }),
    from(table: string) {
      const filtres: ((l: Record<string, unknown>) => boolean)[] = [];
      let valeurs: { content: OfferContent } | null = null;
      const b = {
        select: () => b,
        update: (v: { content: OfferContent }) => ((valeurs = v), b),
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        in: (k: string, v: unknown[]) => (filtres.push((l) => v.includes(l[k])), b),
        is: (k: string, v: unknown) => (filtres.push((l) => (l[k] ?? null) === v), b),
        or: () => b,
        then: (resoudre: (r: unknown) => unknown) => {
          if (table === "companies") return Promise.resolve({ data: [{ id: "c1", ...CARTE }], error: null }).then(resoudre);
          const vises = lettres.filter((l) => filtres.every((f) => f(l as unknown as Record<string, unknown>)));
          if (valeurs) {
            for (const l of vises) {
              ecrits.push({ id: l.id, content: valeurs.content });
              l.content = valeurs.content;
            }
          }
          return Promise.resolve({ data: vises.map((l) => ({ ...l })), error: null }).then(resoudre);
        },
      };
      return b;
    },
  } as never;
  const r = await reporterCarteDansLettres(client, { companyId: "c1" });
  assert.equal(r.total, 8);
  assert.deepEqual(r.lettres.map((l) => l.draftId), ["ouverte"]);
  assert.deepEqual(ecrits.map((e) => e.id), ["ouverte"]);
  assert.deepEqual(lettres[1].content, LETTRE, "la lettre partie est intacte");
});

test("la carte : validée champ par champ, l'adresse en rue et « NPA localité », ce qui manque encore", () => {
  assert.deepEqual(decouperAdresse("Rue de l'Essai 3, 1700 Fribourg"), { rue: "Rue de l'Essai 3", npaLocalite: "1700 Fribourg" });
  assert.deepEqual(decouperAdresse("Rue de l'Essai 3"), { rue: "Rue de l'Essai 3", npaLocalite: null });
  const ok = validerCarte({ legal_name: " [Essai] SA ", npa_localite: "1700  Fribourg", email: "essai@example.invalid" }, { address: "Rue de l'Essai 3" });
  assert.deepEqual(ok, { colonnes: { legal_name: "[Essai] SA", email: "essai@example.invalid", address: "Rue de l'Essai 3\n1700 Fribourg" }, localite: "Fribourg" });
  assert.deepEqual(validerCarte({ email: "pas une adresse" }, { address: null }), { error: "L'adresse e-mail n'est pas valide." });
  assert.deepEqual(validerCarte({ npa_localite: "Fribourg" }, { address: null }), { error: "Le numéro postal et la localité s'écrivent « 1700 Fribourg »." });
  assert.deepEqual(validerCarte({ phone: "x".repeat(201) }, { address: null }), { error: "Le téléphone est trop long (200 caractères au plus)." });
  // Un champ vidé est effacé ; un champ absent n'est pas touché.
  assert.deepEqual(validerCarte({ signatory_role: "  " }, { address: null }), { colonnes: { signatory_role: null } });
  assert.deepEqual(manquesCarte({ ...CARTE, legal_name: null, signatory_role: "" }), ["legal_name", "signatory_role"]);
});

/** Un faux client pour la trace : la colonne repris_de_la_carte peut manquer (base pas encore à jour). */
function clientTrace(lettres: Record<string, unknown>[], { sansColonne = false } = {}) {
  const ecrits: { id: unknown; valeurs: Record<string, unknown> }[] = [];
  const client = {
    rpc: async (_nom: string, args: { p_draft: string }) => ({ data: trousDe(lettres.find((l) => l.id === args.p_draft)!.content as OfferContent, CHAMPS), error: null }),
    from(table: string) {
      const filtres: ((l: Record<string, unknown>) => boolean)[] = [];
      let valeurs: Record<string, unknown> | null = null;
      let colonnes = "";
      const absente = () => sansColonne && (colonnes.includes("repris_de_la_carte") || (valeurs !== null && "repris_de_la_carte" in valeurs));
      const resultat = () => {
        if (table === "companies") return { data: [{ id: "c1", ...CARTE }], error: null };
        if (absente()) return { data: null, error: { code: "42703", message: "column offer_drafts.repris_de_la_carte does not exist" } };
        const vises = lettres.filter((l) => filtres.every((f) => f(l)));
        if (valeurs) {
          for (const l of vises) {
            ecrits.push({ id: l.id, valeurs });
            Object.assign(l, valeurs);
          }
        }
        return { data: vises.map((l) => ({ ...l })), error: null };
      };
      const b = {
        select: (c?: string) => {
          if (!valeurs) colonnes = c ?? "";
          return b;
        },
        update: (v: Record<string, unknown>) => {
          valeurs = v;
          return b;
        },
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        in: (k: string, v: unknown[]) => (filtres.push((l) => v.includes(l[k])), b),
        is: (k: string, v: unknown) => (filtres.push((l) => (l[k] ?? null) === v), b),
        or: () => b,
        maybeSingle: async () => {
          const r = resultat();
          return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : null, error: r.error };
        },
        then: (resoudre: (r: unknown) => unknown) => Promise.resolve(resultat()).then(resoudre),
      };
      return b;
    },
  } as never;
  return { client, ecrits };
}

const ouverte = (trace: unknown) => ({ id: "ouverte", company_id: "c1", kind: "prise_de_contact", status: "brouillon", channel: "email", sent_at: null, send_error: null, content: structuredClone(LETTRE), updated_at: "t1", repris_de_la_carte: trace });

test("trace de la lettre : ce qui est repris s'ajoute à ce qui l'était, sans doublon, dans la même écriture que le texte", async () => {
  // Déjà repris : le téléphone (même valeur, gardé avec son moment) et une ancienne raison sociale (autre valeur, gardée aussi).
  const avant = [
    { champ: "telephone", libelle: "téléphone", valeur: "026 000 00 00", le: "2026-11-15T07:00:00.000Z" },
    { champ: "raison_sociale", libelle: "raison sociale", valeur: "[Essai] Ancienne SA", le: "2026-11-15T07:00:00.000Z" },
  ];
  const lettre = ouverte(avant);
  const { client, ecrits } = clientTrace([lettre]);
  const r = await reporterCarteDansLettres(client, { draftId: "ouverte" }, new Date("2026-11-16T09:00:00.000Z"));
  assert.equal(r.total, 8);
  assert.equal(ecrits.length, 1, "une seule écriture : le texte et la trace ensemble");
  assert.ok("content" in ecrits[0].valeurs && "repris_de_la_carte" in ecrits[0].valeurs);
  const trace = r.lettres[0].trace;
  assert.deepEqual(trace.slice(0, 2), avant);
  assert.equal(trace.filter((t) => t.champ === "telephone").length, 1, "le téléphone n'est pas noté deux fois");
  assert.deepEqual(
    trace.slice(2).map((t) => [t.champ, t.valeur, t.le]),
    [
      ["raison_sociale", "[Essai] Lettres SA", "2026-11-16T09:00:00.000Z"],
      ["localite", "Fribourg", "2026-11-16T09:00:00.000Z"],
      ["email", "essai@example.invalid", "2026-11-16T09:00:00.000Z"],
      ["signataire", "[Essai] Jean Exemple", "2026-11-16T09:00:00.000Z"],
    ],
  );
  assert.deepEqual(lettre.repris_de_la_carte, trace, "la trace écrite est celle rendue");
  assert.deepEqual(await lireReprisDeLaCarte(client, "ouverte"), { trace });
  // Un second report n'a plus rien à reprendre : la trace ne bouge pas.
  const encore = await reporterCarteDansLettres(client, { draftId: "ouverte" });
  assert.equal(encore.total, 0);
  assert.equal(ecrits.length, 1);
});

test("trace : colonne pas encore dans la base, le report se fait quand même, sans la trace", async () => {
  const lettre = ouverte(undefined);
  const { client, ecrits } = clientTrace([lettre], { sansColonne: true });
  const r = await reporterCarteDansLettres(client, { companyId: "c1" });
  assert.equal(r.error, undefined);
  assert.equal(r.total, 8);
  assert.deepEqual(r.lettres[0].trace, []);
  assert.deepEqual(Object.keys(ecrits[0].valeurs), ["content"]);
  assert.deepEqual(await lireReprisDeLaCarte(client, "ouverte"), { trace: [] });
});

test("trace lue sans confiance ; sans doublon ; le message après l'enregistrement de la fiche", () => {
  assert.deepEqual(lireTrace(null), []);
  assert.deepEqual(lireTrace([{ champ: "inconnu", valeur: "x", le: "t" }, { champ: "email", valeur: 3, le: "t" }, "x", { champ: "email", valeur: "a@example.invalid", le: "t" }]), [
    { champ: "email", libelle: "e-mail", valeur: "a@example.invalid", le: "t" },
  ]);
  const r = { champ: "email" as const, libelle: "e-mail", valeur: "a@example.invalid" };
  assert.deepEqual(ajouterTrace([], [r, r], "t1"), [{ ...r, le: "t1" }]);
  assert.deepEqual(ajouterTrace([{ ...r, le: "t0" }], [r], "t1"), [{ ...r, le: "t0" }]);
  assert.deepEqual(texteLettresCompletees("6", "2"), { tone: "success", texte: "Fiche enregistrée. 6 informations reprises dans 2 lettres en préparation." });
  assert.deepEqual(texteLettresCompletees("1", "1"), { tone: "success", texte: "Fiche enregistrée. 1 information reprise dans 1 lettre en préparation." });
  assert.equal(texteLettresCompletees("erreur", undefined)?.tone, "warning");
  for (const [n, k] of [[undefined, undefined], ["0", "0"], ["2", "5"], ["abc", "1"], ["-1", "1"], ["1.5", "1"]]) assert.equal(texteLettresCompletees(n, k), null);
});
