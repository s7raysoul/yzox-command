import assert from "node:assert/strict";
import { test } from "node:test";
import { corpsDeLaFonction, vientAvant } from "@/lib/ordre-des-controles-essai";
import {
  ENTREPRISE_INTROUVABLE,
  REGLAGES_ADMIN_SEULEMENT,
  REGLAGES_ENVOI_ADMINISTRATEURS_SEULEMENT,
  RETAPER_MOT_DE_PASSE,
  accesReglagesEnvoi,
  memeConnexion,
} from "./reglages-acces";

// Réglages d'envoi des e-mails : l'entreprise est relue avec la session avant toute écriture par la clé de service. La règle
// d'accès de la base décide (supabase/tests/reglages_envoi_acces.sql) ; ici, une fausse session rend ce que la base rendrait.
// Aucun envoi, aucune connexion.

const MAIL_ACTIONS = "src/app/(app)/(coque)/entreprises/mail-actions.ts";
const ENTREPRISE = "c51ac66c-0f8a-44ec-8bf7-7813f5e5d631";
const MEMBRE = "e5a36000-0000-4000-8000-00000000a001";

/** Fausse session : `visibles` = les entreprises que la règle d'accès laisse voir ; `roles` = le profil de chaque compte. */
function session(visibles: string[], roles: Record<string, string> = {}, erreur = false) {
  const lectures: string[] = [];
  const client = {
    from(table: string) {
      lectures.push(table);
      let id = "";
      const requete = {
        select: () => requete,
        eq: (_colonne: string, valeur: string) => ((id = valeur), requete),
        maybeSingle: async () => {
          if (erreur) return { data: null, error: { message: "panne" } };
          if (table === "companies") return { data: visibles.includes(id) ? { id } : null, error: null };
          if (table === "profiles") return { data: roles[id] ? { role: roles[id] } : null, error: null };
          return { data: null, error: null };
        },
      };
      return requete;
    },
  };
  return { client: client as unknown as Parameters<typeof accesReglagesEnvoi>[0], lectures };
}

const ADMIN = "e5a36000-0000-4000-8000-00000000a009";

test("réglages d'envoi : un administrateur de l'équipe passe (l'entreprise puis son rôle sont lus avec sa session)", async () => {
  const { client, lectures } = session([ENTREPRISE], { [ADMIN]: "admin" });
  assert.deepEqual(await accesReglagesEnvoi(client, ADMIN, ENTREPRISE), { ok: true, companyId: ENTREPRISE });
  assert.deepEqual(lectures, ["companies", "profiles"]);
});

test("réglages d'envoi : un compte hors de l'équipe est refusé (la base ne lui montre pas l'entreprise)", async () => {
  const { client } = session([]);
  assert.deepEqual(await accesReglagesEnvoi(client, "e5a36000-0000-4000-8000-00000000a002", ENTREPRISE), { ok: false, error: ENTREPRISE_INTROUVABLE });
});

test("réglages d'envoi : un identifiant mal formé est refusé sans rien lire", async () => {
  for (const mauvais of ["", "x", "1; drop table companies", `${ENTREPRISE}x`, null, undefined, 42, { id: ENTREPRISE }]) {
    const { client, lectures } = session([ENTREPRISE]);
    assert.deepEqual(await accesReglagesEnvoi(client, MEMBRE, mauvais), { ok: false, error: ENTREPRISE_INTROUVABLE }, String(mauvais));
    assert.deepEqual(lectures, [], "aucune lecture pour un identifiant mal formé");
  }
});

test("réglages d'envoi : une lecture en panne refuse aussi (jamais d'écriture à l'aveugle)", async () => {
  const { client } = session([ENTREPRISE], {}, true);
  const r = await accesReglagesEnvoi(client, MEMBRE, ENTREPRISE);
  assert.equal(r.ok, false);
});

test("réglages d'envoi réservés aux administrateurs (décision du 17.11.2026) : un membre refusé, un administrateur passe", async () => {
  assert.equal(REGLAGES_ENVOI_ADMINISTRATEURS_SEULEMENT, true, "interrupteur allumé");
  assert.equal(REGLAGES_ADMIN_SEULEMENT, "Seul un administrateur peut régler la boîte d'envoi.");
  const { client } = session([ENTREPRISE], { [MEMBRE]: "membre", [ADMIN]: "admin" });
  // Sans quatrième argument, comme l'appellent les actions : l'interrupteur décide.
  assert.deepEqual(await accesReglagesEnvoi(client, MEMBRE, ENTREPRISE), { ok: false, error: REGLAGES_ADMIN_SEULEMENT });
  assert.deepEqual(await accesReglagesEnvoi(client, ADMIN, ENTREPRISE), { ok: true, companyId: ENTREPRISE });
  // Profil introuvable ou lecture du rôle en panne : refusé.
  assert.deepEqual(await accesReglagesEnvoi(client, "e5a36000-0000-4000-8000-00000000a00f", ENTREPRISE), { ok: false, error: REGLAGES_ADMIN_SEULEMENT });
  // Hors équipe : refusé avant même la question du rôle.
  const dehors = session([], { [ADMIN]: "admin" });
  assert.deepEqual(await accesReglagesEnvoi(dehors.client, ADMIN, ENTREPRISE), { ok: false, error: ENTREPRISE_INTROUVABLE });
});

test("réglages d'envoi : enregistrer, changer et retirer passent par la règle des administrateurs, avant la clé de service", () => {
  for (const nom of ["saveMailSettings", "deleteMailSettings"]) {
    const corps = corpsDeLaFonction(MAIL_ACTIONS, nom);
    // Trois arguments : l'interrupteur (allumé) s'applique ; un quatrième argument pourrait le contourner.
    assert.match(corps, /accesReglagesEnvoi\(supabase, user\.id, companyId\)/, `${nom} : appel sans contournement`);
    assert.ok(vientAvant(corps, "if (!acces.ok) return", "createAdminClient("), `${nom} : refus avant la clé de service`);
  }
});

// Mot de passe gardé (champ laissé vide) : seulement avec la même connexion. Sinon la vérification enverrait le mot de passe
// déchiffré au serveur nouvellement indiqué (un membre pourrait y mettre le sien et le récupérer).
const INFOMANIAK = { smtp_host: "mail.infomaniak.com", smtp_port: 465, smtp_user: "boite@example.invalid" };

test("réglages d'envoi : le mot de passe gardé ne sert qu'avec le même serveur, le même port et le même identifiant", () => {
  assert.equal(memeConnexion(INFOMANIAK, { ...INFOMANIAK }), true, "rien ne change (nom de l'expéditeur seul, par exemple)");
  assert.equal(memeConnexion(INFOMANIAK, { ...INFOMANIAK, smtp_host: " Mail.Infomaniak.com " }), true, "casse et blancs du serveur");
  assert.equal(memeConnexion(INFOMANIAK, { ...INFOMANIAK, smtp_host: "smtp.example.invalid" }), false, "autre serveur");
  assert.equal(memeConnexion(INFOMANIAK, { ...INFOMANIAK, smtp_host: "mail.infomaniak.com.example.invalid" }), false, "serveur qui ressemble");
  assert.equal(memeConnexion(INFOMANIAK, { ...INFOMANIAK, smtp_port: 587 }), false, "autre port, donc autre chiffrement");
  assert.equal(memeConnexion(INFOMANIAK, { ...INFOMANIAK, smtp_port: 25 }), false);
  assert.equal(memeConnexion(INFOMANIAK, { ...INFOMANIAK, smtp_user: "autre@example.invalid" }), false, "autre identifiant");
  assert.equal(memeConnexion(INFOMANIAK, { ...INFOMANIAK, smtp_user: "Boite@example.invalid" }), false, "identifiant comparé tel quel");
  assert.equal(RETAPER_MOT_DE_PASSE, "Vous changez le serveur d'envoi : retapez le mot de passe de la boîte.");
});

test("réglages d'envoi : l'action refuse un mot de passe gardé sur une autre connexion avant d'écrire ou de se connecter", () => {
  const save = corpsDeLaFonction(MAIL_ACTIONS, "saveMailSettings");
  assert.ok(vientAvant(save, "accesReglagesEnvoi(", "createAdminClient("), "accès vérifié avant la clé de service");
  assert.match(save, /!password && !memeConnexion\(existing, \{ smtp_host: host, smtp_port: port, smtp_user: smtpUser \}\)\) \{\s*return \{ error: RETAPER_MOT_DE_PASSE \}/);
  for (const ensuite of [".update(row)", ".insert(", "verifyCompanyMail("]) {
    assert.ok(vientAvant(save, "RETAPER_MOT_DE_PASSE", ensuite), `refus avant ${ensuite}`);
  }
  const suppression = corpsDeLaFonction(MAIL_ACTIONS, "deleteMailSettings");
  assert.ok(vientAvant(suppression, "if (!acces.ok) return { error:", "createAdminClient("), "suppression refusée : une phrase, rien de retiré");
});
