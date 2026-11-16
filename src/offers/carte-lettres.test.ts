import assert from "node:assert/strict";
import { test } from "node:test";
import { validerCarte, manquesCarte, decouperAdresse, type FicheCarte } from "@/companies/carte";
import type { OfferContent } from "./draft";
import { passagesACompleter, type Trou, type TrouChamp } from "./holes";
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

/** Ce que content_holes relie à la carte pour les libellés de ces lettres (formes-base.md, § 6 : libellés sans équivoque). */
const RELIES_PAR_LA_BASE: Record<string, Trou["champ_fiche"]> = {
  "raison sociale": "raison_sociale",
  localité: "localite",
  téléphone: "telephone",
  "e-mail": "email",
  signataire: "signataire",
};

/** Les trous d'un contenu comme les lit draft_holes (champ, rang dans le texte, jeton, libellé après « : »). */
function trousDe(content: OfferContent, champs: TrouChamp[]): Trou[] {
  const trous: Trou[] = [];
  let ordre = 0;
  for (const champ of champs) {
    const texte = content[champ] as string;
    let rang = 0;
    for (const m of passagesACompleter(texte)) {
      rang++;
      const libelle = /:\s*([^\]]*)\]/.exec(m.jeton)?.[1]?.trim() || null;
      // Comme content_holes : les 60 caractères avant le trou, après le dernier retour ou crochet.
      const contexte = texte.slice(Math.max(0, m.at - 60), m.at).replace(/^[\s\S]*[\n[\]]/, "");
      trous.push({ champ, indice: null, rang, ordre: ++ordre, jeton: m.jeton, libelle, contexte, champ_fiche: RELIES_PAR_LA_BASE[libelle ?? ""] ?? null, zone: "corps" });
    }
  }
  return trous;
}

// La lettre d'essai de l'ergonome : 11 trous, tous sur l'entreprise elle-même, écrits avec les tournures de la liste fermée de
// la base (20261116190000 : « nous sommes basés à », « nous écrire à », « notre téléphone : »…). Les tournures d'origine de
// l'IA (« entreprise de construction basée à », « par e-mail à », « Pour toute question : ») : test plus bas.
const LETTRE: OfferContent = {
  email_subject: "N° CAMAC essai – Construction d'une villa individuelle",
  email_body:
    "Madame, Monsieur,\n\nNous sommes [à compléter : raison sociale]. Nous sommes basés à [à compléter : localité], et nous nous permettons de vous contacter au sujet du projet de construction d'une villa individuelle avec garage, Chemin de l'Essai 1 à Bourg (VD).\n\nActive dans [à compléter : corps de métier], notre entreprise [à compléter : activités].\n\nVous pouvez nous joindre au [à compléter : téléphone] ou nous écrire à [à compléter : e-mail].\n\nMeilleures salutations",
  cover_letter:
    "Objet : Projet de construction d'une villa individuelle avec garage\n\nMadame, Monsieur,\n\nNous avons pris connaissance du projet de construction d'une villa individuelle avec garage.\n\nNous sommes [à compléter : raison sociale], entreprise active dans [à compléter : corps de métier].\n\nNotre téléphone : [à compléter : téléphone]. Notre e-mail : [à compléter : e-mail]. Votre interlocuteur : [à compléter : signataire].\n\nVeuillez agréer, Madame, Monsieur, nos salutations distinguées.",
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
  assert.match(content.email_body, /Nous sommes \[Essai\] Lettres SA\. Nous sommes basés à Fribourg,/);
  assert.match(content.email_body, /joindre au 026 000 00 00 ou nous écrire à essai@example\.invalid\./);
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
  assert.equal(texteReprisDe("Uniform", repris), "Repris de la carte d'Uniform : raison sociale, localité, téléphone, e-mail et signataire.");
});

test("carte vide : rien n'est repris, le contenu est rendu tel quel ; un champ vide laisse son trou", () => {
  const vide: FicheCarte = { ...CARTE, legal_name: null, name: "", address: null, base_locality: null, phone: null, email: null, signatory_name: null, signatory_role: null };
  const r = reporterCarte(LETTRE, trousDe(LETTRE, CHAMPS), vide);
  assert.deepEqual(r.repris, []);
  assert.deepEqual(r.content, LETTRE);
  // Sans raison sociale, le nom de l'entreprise la remplace ; sans e-mail, le trou reste.
  const sansEmail = reporterCarte(LETTRE, trousDe(LETTRE, CHAMPS), { ...CARTE, legal_name: null, email: null });
  assert.match(sansEmail.content.email_body, /Nous sommes \[Essai\] Lettres 1\./);
  assert.match(sansEmail.content.email_body, /nous écrire à \[à compléter : e-mail\]\./);
});

test("quel trou demande la carte : la base relie ; jamais dans l'objet ; dans la signature le lien suffit ; dans le corps, la liste fermée de la base", () => {
  type T = Parameters<typeof champCarteDuTrou>[0];
  const t = (champ_fiche: T["champ_fiche"], avant: string, zone: T["zone"] = "corps", libelle: string | null = null, noms: string[] = []) =>
    champCarteDuTrou({ champ_fiche, zone, libelle }, avant, noms);
  // La liste fermée (20261116190000), collée juste avant le crochet, au présent.
  for (const [champ, avant] of [
    ["localite", "Madame, Monsieur,\n\nNous sommes basés à "],
    ["localite", "Fondée en 1990, nous sommes une entreprise familiale établie à "],
    ["localite", "Notre entreprise est basée à "],
    ["localite", "Notre société, installée à "],
    // (« Entreprise de <métier> basée à » : le métier doit être un mot du nom de l'entreprise, 20261116220000 ; voir le test du
    // point 9, avec les vrais noms et la suite de la phrase.)
    ["telephone", "Vous pouvez nous joindre au "],
    ["telephone", "N'hésitez pas à nous contacter au "],
    ["telephone", "Notre numéro de téléphone : "],
    ["email", "Vous pouvez aussi nous écrire à "],
    ["email", "Notre e-mail : "],
    ["adresse", "Notre adresse : "],
  ] as const) {
    assert.equal(t(champ, avant), champ, avant);
  }
  // Un libellé qui nomme l'entreprise : lié partout hors de l'objet, sans tournure.
  assert.equal(t("raison_sociale", "Nous sommes ", "corps", "raison sociale"), "raison_sociale");
  assert.equal(t("signataire", "Merci. Votre interlocuteur : ", "corps", "Nom du signataire"), "signataire");
  assert.equal(t("telephone", "Pour toute question : ", "corps", "Téléphone de l'entreprise"), "telephone");
  assert.equal(t("raison_sociale", "Objet : ", "objet", "raison sociale"), null);
  // Une tournure d'une autre famille, ou un libellé nu d'une autre famille : rien.
  assert.equal(t("email", "Vous pouvez nous joindre au "), null);
  assert.equal(t("telephone", "Vous pouvez nous joindre au ", "corps", "localité"), null);
  // Tout le reste : à compléter à la main.
  for (const [champ, avant, zone] of [
    ["localite", "Objet : Mise à l'enquête n° 45 à ", "objet"],
    ["localite", "Madame, Monsieur,\n\nNous avons vu la mise à l'enquête de votre villa à ", "corps"],
    ["localite", "Le chantier de votre maison, rue du Lac 12, à ", "corps"],
    ["localite", "Nous sommes [à compléter : raison sociale], entreprise de construction basée à ", "corps"],
    ["localite", "Jusqu'en 2020, nous étions basés à ", "corps"],
    ["localite", "Nous sommes, comme votre architecte, basés à ", "corps"],
    ["localite", "Notre atelier se trouve à ", "corps"],
    ["telephone", "Pour joindre le maître d'ouvrage au ", "corps"],
    ["telephone", "Vous pouvez nous joindre sur le chantier au ", "corps"],
    ["telephone", "Merci. Pour toute question : ", "corps"],
    ["telephone", "Notre numéro : ", "corps"],
    ["email", "Vous pouvez nous joindre au [à compléter : téléphone] ou par e-mail à ", "corps"],
    ["telephone", "Vous pouvez nous joindre au ", "objet"],
    ["raison_sociale", "Nous sommes ", "corps"],
    ["signataire", "Votre interlocuteur : ", "corps"],
    ["fonction", "Notre directeur, ", "corps"],
  ] as const) {
    assert.equal(t(champ, avant, zone), null, avant);
  }
  // Dans la signature, le lien de la base suffit ; sans lien, jamais.
  assert.equal(t("adresse", "Veuillez agréer nos salutations.\n", "signature"), "adresse");
  assert.equal(t("fonction", "Veuillez agréer nos salutations.\nJean Martin\n", "signature"), "fonction");
  assert.equal(t(null, "Vous pouvez nous joindre au "), null);
  assert.equal(t(null, "Cordialement,\n", "signature"), null);
  // Le contexte de la base sert quand le texte manque (la tournure collée seulement, jamais le début de phrase).
  assert.equal(champCarteDuTrou({ champ_fiche: "telephone", zone: "corps", contexte: "Vous pouvez nous joindre au " }), "telephone");
  assert.equal(champCarteDuTrou({ champ_fiche: "localite", zone: "corps", contexte: "Entreprise de carrelage basée à " }), null);
});

test("C2 : « Entreprise concurrente / générale / adjudicataire du lot 3 basée à », « Société mère basée à » : jamais la localité de l'entreprise", () => {
  const t = (avant: string, noms: string[] = []) => champCarteDuTrou({ champ_fiche: "localite", zone: "corps" }, avant, noms);
  for (const avant of [
    "Entreprise concurrente basée à ",
    "Entreprise générale basée à ",
    "Société mère basée à ",
    "Entreprise adjudicataire du lot 3 basée à ",
    "L'entreprise générale basée à ",
    "Votre entreprise basée à ",
    "Une entreprise concurrente basée à ",
    "La société mère, basée à ",
    "Merci à l'entreprise de carrelage basée à ",
    "Notre client, basé à ",
    "Nous travaillons avec un partenaire basé à ",
  ]) {
    assert.equal(t(avant), null, avant);
  }
  // Le nom de l'entreprise elle-même en tout début de phrase : oui ; une autre entreprise : non.
  assert.equal(t("Essai Carrelages Sàrl, basée à ", ["Essai Carrelages Sàrl"]), "localite");
  assert.equal(t("Merci. Essai Carrelages, établie à ", ["Essai Carrelages"]), "localite");
  assert.equal(t("Essai Autre SA, basée à ", ["Essai Carrelages"]), null);
  assert.equal(t("Nous sommes heureux de collaborer avec Essai Carrelages, basée à ", ["Essai Carrelages"]), null);
  assert.equal(t("Essai Carrelages, entreprise de carrelage basée à ", ["Essai Carrelages"]), null, "hors de la liste");
});

test("la lettre telle que l'IA l'écrit (« entreprise de construction basée à », « par e-mail à », « Pour toute question : ») : seuls les libellés de l'entreprise et « nous joindre au » sont repris", () => {
  const ia: OfferContent = {
    ...LETTRE,
    email_body:
      "Madame, Monsieur,\n\nNous sommes [à compléter : raison sociale], entreprise de construction basée à [à compléter : localité], et nous nous permettons de vous contacter.\n\nVous pouvez nous joindre au [à compléter : téléphone] ou par e-mail à [à compléter : e-mail].\n\nMeilleures salutations",
    cover_letter: "Objet : Villa\n\nMadame, Monsieur,\n\nPour toute question : [à compléter : téléphone], [à compléter : e-mail]. Votre interlocuteur : [à compléter : signataire].\n\nVeuillez agréer nos salutations distinguées.",
  };
  const { repris } = reporterCarte(ia, trousDe(ia, CHAMPS), CARTE);
  assert.deepEqual(repris.map((r) => r.champ).sort(), ["raison_sociale", "signataire", "telephone"]);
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



test("report de la carte : « [Nom du signataire] » de la signature (relié par la base) est rempli après l'enregistrement de la carte", () => {
  const content = { ...LETTRE, email_body: "Madame, Monsieur,\n\nTexte.\n\nMeilleures salutations\n[Nom du signataire]" };
  const trous = [{ champ: "email_body" as const, indice: null, rang: 1, ordre: 1, jeton: "[Nom du signataire]", libelle: "Nom du signataire", contexte: "", champ_fiche: "signataire" as const, zone: "signature" as const }];
  const r = reporterCarte(content, trous, CARTE);
  assert.deepEqual(r.repris.map((x) => x.champ), ["signataire"]);
  assert.ok(r.content.email_body.endsWith("Meilleures salutations\n[Essai] Jean Exemple"));
});

test("carte complète et lettre au format réel de l'IA (« [Nom du signataire] », « [Fonction] », « [Téléphone] » en signature) : 0 passage restant, trace à trois entrées", async () => {
  const content = {
    ...LETTRE,
    email_subject: "Villa à Bulle",
    email_body: "Madame, Monsieur,\n\nNous avons vu votre projet de villa.\n\nMeilleures salutations\n\n[Nom du signataire]\n[Fonction]\n[Téléphone]",
    cover_letter: "Objet : Villa\n\nMadame, Monsieur,\n\nTexte.\n\nVeuillez agréer nos salutations distinguées.\n\n[Nom du signataire]\n[Fonction]\n[Téléphone]",
  };
  const lettre = { id: "d1", company_id: "c1", kind: "prise_de_contact", status: "brouillon", channel: "email", sent_at: null, send_error: null, content, updated_at: "t1", repris_de_la_carte: [] as unknown };
  // Ce que la base rend pour cette lettre (content_holes, 20261116160000, relevé sur la base locale).
  const ligneDeLaBase = (champ: "email_body" | "cover_letter", rang: number, jeton: string, champ_fiche: string) => ({ champ, indice: null, rang, ordre: rang, jeton, libelle: jeton.slice(1, -1), contexte: "", champ_fiche, zone: "signature" });
  const trous = (["email_body", "cover_letter"] as const).flatMap((c) => [ligneDeLaBase(c, 1, "[Nom du signataire]", "signataire"), ligneDeLaBase(c, 2, "[Fonction]", "fonction"), ligneDeLaBase(c, 3, "[Téléphone]", "telephone")]);
  const { client } = clientTrace([lettre]);
  (client as unknown as { rpc: unknown }).rpc = async () => ({ data: trous, error: null });
  const r = await reporterCarteDansLettres(client, { draftId: "d1" }, new Date("2026-11-16T10:00:00.000Z"));
  assert.equal(r.total, 6);
  const apres = lettre.content as typeof content;
  for (const texte of [apres.email_body, apres.cover_letter]) assert.deepEqual(crochetsDe(texte), [], texte);
  assert.deepEqual((lettre.repris_de_la_carte as { champ: string }[]).map((t) => t.champ), ["signataire", "fonction", "telephone"]);
});

const crochetsDe = (t: string) => passagesACompleter(t).map((m) => m.jeton);


test("rel6 : neuf phrases d'un tiers (relecture du 16.11.2026) restent à compléter avec la liste fermée", () => {
  const t = (champ: "localite" | "email" | "telephone", avant: string) => champCarteDuTrou({ champ_fiche: champ, zone: "corps" }, avant, ["Essai Carrelages"]);
  for (const [champ, avant] of [
    ["localite", "Votre fournisseur actuel, établi à "],
    ["localite", "Notre partenaire carreleur, installé à "],
    ["localite", "Le sous-traitant retenu, basé à "],
    ["localite", "Notre bureau d'études partenaire, situé à "],
    ["localite", "Votre gérant, M. Favre, est basé à "],
    ["localite", "Notre entreprise a visité votre villa à "],
    ["email", "Pourriez-vous nous communiquer votre e-mail : "],
    ["telephone", "Pour toute question : l'architecte au "],
    ["telephone", "Pour toute question concernant votre dossier, votre notaire au "],
  ] as const) {
    assert.equal(t(champ, avant), null, avant);
  }
});

// « nous joindre au [téléphone] », « nous appeler au [téléphone] » : le numéro de l'entreprise, quel que soit le sujet de la
// phrase (décision de l'orchestrateur, confirmée par le relecteur, 16.11.2026).
test("« Votre voisin souhaite nous joindre au », « Votre locataire peut nous appeler au » : le téléphone de l'entreprise", () => {
  const t = (avant: string) => champCarteDuTrou({ champ_fiche: "telephone", zone: "corps" }, avant);
  assert.equal(t("Votre voisin souhaite nous joindre au "), "telephone");
  assert.equal(t("Votre locataire peut nous appeler au "), "telephone");
});

// Point 12 (designer, étape 8) : le report de la carte ne touche pas une lettre « jamais touchée » qui sera réécrite au
// « Garder » (chantier pas gardé pour l'entreprise), ni pendant sa réécriture ; sinon il se fait comme avant.
function clientGarder(lettre: Record<string, unknown>, { garde, reecriture, vieille = false }: { garde: boolean; reecriture: boolean; vieille?: boolean }) {
  const tables: Record<string, Record<string, unknown>[]> = {
    offer_drafts: [lettre],
    companies: [{ id: "c1", ...CARTE }],
    project_company_triage: garde ? [{ project_id: "p1", company_id: "c1", decision: "garder", cochees: [] }] : [],
    jobs: reecriture ? [{ type: "draft", status: "queued", payload: { projectId: "p1", companyId: "c1", reecrire: true }, created_at: new Date(Date.now() - (vieille ? 3600_000 : 60_000)).toISOString(), started_at: null }] : [],
  };
  const ecrits: unknown[] = [];
  return {
    ecrits,
    client: {
      rpc: async () => ({ data: trousDe(lettre.content as OfferContent, CHAMPS), error: null }),
      from(table: string) {
        const filtres: ((l: Record<string, unknown>) => boolean)[] = [];
        let valeurs: Record<string, unknown> | null = null;
        const champ = (l: Record<string, unknown>, k: string) => (k.startsWith("payload->>") ? (l.payload as Record<string, unknown>)[k.slice(10)] : l[k]);
        const b = {
          select: () => b,
          update: (v: Record<string, unknown>) => ((valeurs = v), b),
          eq: (k: string, v: unknown) => (filtres.push((l) => champ(l, k) === v), b),
          in: (k: string, v: unknown[]) => (filtres.push((l) => v.includes(l[k])), b),
          is: (k: string, v: unknown) => (filtres.push((l) => (l[k] ?? null) === v), b),
          or: () => b,
          then: (r: (x: unknown) => unknown) => {
            const vises = (tables[table] ?? []).filter((l) => filtres.every((f) => f(l)));
            if (valeurs) {
              for (const l of vises) {
                ecrits.push(valeurs);
                Object.assign(l, valeurs);
              }
            }
            return Promise.resolve({ data: vises.map((l) => ({ ...l })), error: null }).then(r);
          },
        };
        return b;
      },
    } as never,
  };
}
const jamaisTouchee = () => ({
  id: "d1",
  project_id: "p1",
  company_id: "c1",
  kind: "prise_de_contact",
  status: "brouillon",
  channel: "email",
  sent_at: null,
  send_error: null,
  content: structuredClone(LETTRE),
  created_at: "2026-11-10T06:00:00.000000+00:00",
  updated_at: "2026-11-10T06:00:00.000000+00:00",
  repris_de_la_carte: [],
});

test("point 12 : lettre jamais touchée d'un chantier pas gardé → le report ne la touche pas (elle sera réécrite au « Garder »)", async () => {
  const lettre = jamaisTouchee();
  const { client, ecrits } = clientGarder(lettre, { garde: false, reecriture: false });
  const r = await reporterCarteDansLettres(client, { companyId: "c1" });
  assert.deepEqual([r.total, r.enAttente], [0, [{ draftId: "d1", raison: "a_reecrire_au_garder" }]]);
  assert.deepEqual(ecrits, []);
  assert.deepEqual(lettre.content, LETTRE);
});

test("point 12 : chantier gardé, réécriture en file → le report attend ; gardé sans réécriture, ou lettre déjà touchée → le report se fait", async () => {
  const enCours = clientGarder(jamaisTouchee(), { garde: true, reecriture: true });
  const r1 = await reporterCarteDansLettres(enCours.client, { draftId: "d1" });
  assert.deepEqual([r1.total, r1.enAttente], [0, [{ draftId: "d1", raison: "reecriture_en_cours" }]]);
  // Une réécriture restée en file plus de 20 minutes (fonction coupée) : le report ne l'attend plus.
  const bloquee = clientGarder(jamaisTouchee(), { garde: true, reecriture: true, vieille: true });
  assert.equal((await reporterCarteDansLettres(bloquee.client, { draftId: "d1" })).total, 8);
  const garde = clientGarder(jamaisTouchee(), { garde: true, reecriture: false });
  assert.equal((await reporterCarteDansLettres(garde.client, { draftId: "d1" })).total, 8);
  const touchee = clientGarder({ ...jamaisTouchee(), updated_at: "2026-11-11T08:00:00.000000+00:00" }, { garde: false, reecriture: false });
  assert.equal((await reporterCarteDansLettres(touchee.client, { companyId: "c1" })).total, 8);
});

test("point 13 : la phrase des lettres laissées telles quelles par la carte (sauf la lettre ouverte)", async () => {
  const { phraseEnAttente } = await import("./carte-lettres");
  assert.equal(phraseEnAttente(undefined), null);
  assert.equal(phraseEnAttente([{ draftId: "d1", raison: "a_reecrire_au_garder" }], "d1"), null);
  assert.equal(phraseEnAttente([{ draftId: "d1", raison: "a_reecrire_au_garder" }]), "1 lettre plus ancienne sera réécrite quand vous garderez son chantier.");
  assert.equal(
    phraseEnAttente([
      { draftId: "d1", raison: "a_reecrire_au_garder" },
      { draftId: "d2", raison: "a_reecrire_au_garder" },
      { draftId: "d3", raison: "reecriture_en_cours" },
    ]),
    "2 lettres plus anciennes seront réécrites quand vous garderez leur chantier. 1 lettre est en cours de réécriture : la carte y sera reportée ensuite.",
  );
});

test("point 10 : le report ne remplit jamais plus que la base — sans son lien (champ_fiche), rien ; avec, jamais un autre champ que le sien", async () => {
  const { champCarteDuTrou, CHAMPS_REPRIS } = await import("./carte-lettres");
  const avants = [
    "Nous sommes basés à ",
    "Entreprise de carrelage basée à ",
    "Vous pouvez nous joindre au ",
    "Vous pouvez aussi nous écrire à ",
    "Notre adresse : ",
    "Notre e-mail : ",
    "Pour toute question : ",
    "Veuillez agréer nos salutations.\n",
    "Objet : ",
    "",
  ];
  const libelles = [null, "raison sociale", "localité", "téléphone", "Téléphone de l'entreprise", "e-mail de l'entreprise", "adresse de l'entreprise", "Nom du signataire", "Fonction", "signataire", "à compléter"];
  const zones = ["corps", "objet", "signature"] as const;
  const champs = [null, ...CHAMPS_REPRIS, "signature"] as const;
  let essais = 0;
  for (const champ_fiche of champs)
    for (const zone of zones)
      for (const libelle of libelles)
        for (const avant of avants) {
          const r = champCarteDuTrou({ champ_fiche: champ_fiche as never, zone, libelle }, avant, ["[Essai] Entreprise"]);
          essais++;
          if (champ_fiche === null) assert.equal(r, null, `sans lien : ${zone} ${libelle} ${JSON.stringify(avant)}`);
          else assert.ok(r === null || r === champ_fiche, `${champ_fiche} → ${r} (${zone}, ${libelle}, ${JSON.stringify(avant)})`);
        }
  assert.ok(essais > 1000);
});

test("point 9 : la règle recopiée de la base (content_holes, 20261116220000) donne le même verdict qu'elle, phrase par phrase", () => {
  // Les verdicts de la base locale (content_holes, lu en lecture seule le 16.11.2026) pour une entreprise « [Essai] Carrelages
  // Dupont » (nom court « Dupont ») : la même règle ici ne doit en différer sur aucune phrase.
  const NOMS = ["[Essai] Carrelages Dupont", "Dupont", "[Essai] Carrelages Dupont SA"];
  const verdicts: [string, string, string | null][] = [
    ["Madame, Monsieur,\n\nNous sommes basés à [à compléter : localité].", "[à compléter : localité]", "localite"],
    ["Fondée en 1990, nous sommes une entreprise familiale établie à [à compléter : localité].", "[à compléter : localité]", "localite"],
    ["Notre entreprise est basée à [à compléter : localité].", "[à compléter : localité]", "localite"],
    ["Notre société, installée à [à compléter : localité], vous répond.", "[à compléter : localité]", "localite"],
    ["Madame, Monsieur,\n\nEntreprise de carrelage basée à [à compléter : localité], nous vous écrivons.", "[à compléter : localité]", null],
    ["Madame, Monsieur,\n\nEntreprise de carrelages basée à [à compléter : localité], nous vous écrivons.", "[à compléter : localité]", "localite"],
    ["Merci. Société de construction établie à [à compléter : localité].", "[à compléter : localité]", null],
    ["PME d'électricité installée à [à compléter : localité].", "[à compléter : localité]", null],
    ["Entreprise basée à [à compléter : localité], nous vous proposons nos services.", "[à compléter : localité]", "localite"],
    ["Entreprise basée à [à compléter : localité] comme Martin SA, nous vous proposons.", "[à compléter : localité]", null],
    ["Entreprise de carrelages basée à [à compléter : localité] depuis 1990.", "[à compléter : localité]", "localite"],
    ["Entreprise de carrelages basée à [à compléter : localité], partenaire de Martin.", "[à compléter : localité]", null],
    ["Entreprise de carrelages fins basée à [à compléter : localité].", "[à compléter : localité]", null],
    ["Dupont, basée à [à compléter : localité], vous écrit.", "[à compléter : localité]", "localite"],
    ["Dupont basée à [à compléter : localité].", "[à compléter : localité]", "localite"],
    ["Merci. Dupont, basée à [à compléter : localité].", "[à compléter : localité]", "localite"],
    ["Vous pouvez nous joindre au [à compléter : téléphone].", "[à compléter : téléphone]", "telephone"],
    ["N'hésitez pas à nous contacter au [à compléter : téléphone].", "[à compléter : téléphone]", "telephone"],
    ["Notre numéro de téléphone : [à compléter : téléphone].", "[à compléter : téléphone]", "telephone"],
    ["Vous pouvez aussi nous écrire à [à compléter : e-mail].", "[à compléter : e-mail]", "email"],
    ["Notre e-mail : [à compléter : e-mail].", "[à compléter : e-mail]", "email"],
    ["Notre adresse : [à compléter : adresse].", "[à compléter : adresse]", "adresse"],
    ["Le client nous a écrit : « vous pouvez nous joindre au [à compléter : téléphone] ».", "[à compléter : téléphone]", null],
    ["Le client nous a écrit : vous pouvez nous joindre au [à compléter : téléphone].", "[à compléter : téléphone]", null],
    ["Il a dit « nous sommes basés à [à compléter : localité] ».", "[à compléter : localité]", null],
    ["Il a dit ‘nous sommes basés à [à compléter : localité]’.", "[à compléter : localité]", null],
    ["Il a dit „nous sommes basés à [à compléter : localité]“.", "[à compléter : localité]", null],
    ["Il a dit ‹ nous sommes basés à [à compléter : localité] ›.", "[à compléter : localité]", null],
    ["Selon l'art. 5, nous sommes basés à [à compléter : localité].", "[à compléter : localité]", "localite"],
    ["Selon l'art. 5, Entreprise de carrelages basée à [à compléter : localité].", "[à compléter : localité]", null],
    ["Nous sommes une entreprise concurrente basée à [à compléter : localité].", "[à compléter : localité]", null],
    ["Nous sommes une entreprise partenaire basée à [à compléter : localité].", "[à compléter : localité]", null],
    ["Nous sommes une PME Dupont basée à [à compléter : localité].", "[à compléter : localité]", null],
    ["Nous sommes une entreprise Martin basée à [à compléter : localité].", "[à compléter : localité]", null],
    ["Nous sommes une PME basée à [à compléter : localité].", "[à compléter : localité]", "localite"],
    ["Nous sommes, comme votre architecte, basés à [à compléter : localité].", "[à compléter : localité]", null],
    ["Jusqu'en 2020, nous étions basés à [à compléter : localité].", "[à compléter : localité]", null],
    ["Entreprise concurrente basée à [à compléter : localité].", "[à compléter : localité]", null],
    ["Société mère basée à [à compléter : localité].", "[à compléter : localité]", null],
    ["Entreprise générale basée à [à compléter : localité].", "[à compléter : localité]", null],
    ["Madame, Monsieur,\n\nNous avons vu la mise à l'enquête de votre villa à [à compléter : localité].", "[à compléter : localité]", null],
    ["Votre voisin souhaite nous joindre au [à compléter : téléphone].", "[à compléter : téléphone]", "telephone"],
    ["Nous sommes [à compléter : raison sociale], entreprise de construction basée à [à compléter : localité].", "[à compléter : localité]", null],
    ["Entreprise de carrelages basée à [à compléter : localité]. Martin SA viendra.", "[à compléter : localité]", "localite"],
    ["Entreprise de carrelages basée à [à compléter : localité]\nMartin SA viendra.", "[à compléter : localité]", "localite"],
    ["Notre entreprise de carrelages basée à [à compléter : localité].", "[à compléter : localité]", null],
    ["Entreprise de Dupont basée à [à compléter : localité].", "[à compléter : localité]", "localite"],
    ["Entreprise d'Dupont basée à [à compléter : localité].", "[à compléter : localité]", "localite"],
    ["Merci beaucoup.Entreprise de carrelages basée à [à compléter : localité].", "[à compléter : localité]", null],
    ["Entreprise de carrelages basée à [à compléter : localité] et Dupont.", "[à compléter : localité]", "localite"],
    ["Entreprise de carrelages basée à [à compléter : localité], nous sommes des Carrelages.", "[à compléter : localité]", "localite"],
    ["Société de carrelages, basée à [à compléter : localité].", "[à compléter : localité]", "localite"],
    ["Une entreprise de carrelages basée à [à compléter : localité].", "[à compléter : localité]", null],
    ["Nous sommes une entreprise de carrelage basée à [à compléter : localité].", "[à compléter : localité]", "localite"],
    ["Nous sommes un atelier basé à [à compléter : localité].", "[à compléter : localité]", "localite"],
    ["Nous sommes une petite entreprise familiale de pose basée à [à compléter : localité].", "[à compléter : localité]", null]
  ];
  for (const [phrase, jeton, attendu] of verdicts) {
    const at = phrase.indexOf(jeton);
    const libelle = /à compléter : ([^\]]+)\]/.exec(jeton)?.[1] ?? null;
    const mien = (["localite", "telephone", "email", "adresse"] as const).find((c) => champCarteDuTrou({ champ_fiche: c, zone: "corps", libelle }, phrase.slice(0, at), NOMS, phrase.slice(at + jeton.length)) === c) ?? null;
    assert.equal(mien, attendu, phrase);
  }
  assert.equal(verdicts.length, 56);
});

test("point 6 : la règle recopiée suit celle de la base — la dernière content_holes des migrations est celle qui a été recopiée", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const { createHash } = await import("node:crypto");
  const fichiers = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
  let derniere: { fichier: string; corps: string } | null = null;
  for (const f of fichiers) {
    const sql = readFileSync(`supabase/migrations/${f}`, "utf8");
    const i = sql.search(/FUNCTION public\.content_holes\(/i);
    if (i >= 0) derniere = { fichier: f, corps: sql.slice(i, sql.indexOf("$function$;", i)) };
  }
  assert.ok(derniere, "content_holes introuvable dans les migrations");
  // Les morceaux recopiés dans carte-lettres.ts, tels que la base les écrit.
  for (const morceau of [
    "'ÉÈÊËÀÂÄÎÏÔÖÛÜÇéèêëàâäîïôöûüç’', 'eeeeaaaiioouuceeeeaaaiioouuc'''",
    "'\\mnous\\s+sommes\\s+(.{0,60})(basee?s?|etablie?s?|installee?s?)\\s+a\\s*$'",
    "!~ '\\m(qui|que|dont|par|avec|des|du|un|une|pas|ne|n|est|sont|chez|pour|selon|comme|clients?|voisins?|concurrente?s?|partenaires?)\\M'",
    "'\\mnotre\\s+(entreprise|societe)(\\s*,|\\s+est)\\s+(basee|etablie|installee)\\s+a\\s*$'",
    "'(^\\s*|[.!?]\\s+)([A-ZÀ-ÝÉ][^\\s,]*)(\\s+(?:de|d[''’])\\s*([^\\s,]+))?$'",
    "'^.*[.!?]\\s+(?=[A-ZÀ-ÝÉ])'",
    "'[«“„‘‹\"][^»”’›\"]*$'",
    "'([.!?]\\s|\\n).*$'",
  ]) {
    assert.ok(derniere.corps.includes(morceau), `${derniere.fichier} : ${morceau}`);
  }
  // L'empreinte de la fonction recopiée (20261116220000) : si la base la change, ce test échoue jusqu'à ce que la règle de
  // carte-lettres.ts soit recopiée de nouveau (et la comparaison phrase par phrase refaite), puis cette empreinte mise à jour.
  assert.equal(
    createHash("sha256").update(derniere.corps).digest("hex"),
    "666ea9a81763ce61b26f126fd5f31553fd6686b8a6ae279e9bf221d3710002f8",
    `La règle de content_holes a changé dans ${derniere.fichier} : recopie-la dans src/offers/carte-lettres.ts.`,
  );
});
