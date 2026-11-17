import assert from "node:assert/strict";
import { test } from "node:test";
import { annulerApresEnregistrement, vueDEnvoi } from "./cle";

// Les règles de la page d'un devis, jouées sans navigateur (relecture des finitions).

test("« Annuler » après « Poste retiré » attend la fin de l'enregistrement en route, puis remet le poste", async () => {
  const journal: string[] = [];
  let finir!: (ok: boolean) => void;
  const enregistrement = new Promise<boolean>((r) => (finir = r));
  const annulation = annulerApresEnregistrement({
    enregistrer: async () => {
      journal.push("enregistrement demandé");
      const ok = await enregistrement;
      journal.push("enregistré");
      return ok;
    },
    remettre: async (): Promise<{ error?: string; message?: string }> => {
      journal.push("poste remis");
      return { message: "Poste remis à sa place." };
    },
    raison: () => null,
  });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(journal, ["enregistrement demandé"], "rien n'est remis tant que la frappe n'est pas enregistrée");
  finir(true);
  assert.deepEqual(await annulation, { message: "Poste remis à sa place." });
  assert.deepEqual(journal, ["enregistrement demandé", "enregistré", "poste remis"]);
});

test("l'enregistrement en route échoue : « Annuler » ne remet rien et dit pourquoi ; une coupure aussi", async () => {
  let remis = false;
  const refus = await annulerApresEnregistrement({
    enregistrer: async () => false,
    remettre: async (): Promise<{ error?: string }> => {
      remis = true;
      return {};
    },
    raison: () => "Pas de réseau : rien n'est perdu à l'écran, réessayez.",
  });
  assert.equal(remis, false);
  assert.equal(refus.error, "le devis n'a pas pu être enregistré d'abord (Pas de réseau : rien n'est perdu à l'écran, réessayez). Le poste n'est pas revenu.");
  const coupe = await annulerApresEnregistrement({ enregistrer: async () => Promise.reject(new Error("réseau")), remettre: async (): Promise<{ error?: string }> => ({}), raison: () => null });
  assert.match(coupe.error ?? "", /réessayez dans un instant\)\. Le poste n'est pas revenu\./);
  // Le refus du serveur (devis changé depuis) passe tel quel.
  const change = await annulerApresEnregistrement({
    enregistrer: async () => true,
    remettre: async (): Promise<{ error?: string }> => ({ error: "Le devis a changé depuis : le poste ne peut plus être remis ; ajoutez-le à nouveau." }),
    raison: () => null,
  });
  assert.match(change.error ?? "", /^Le devis a changé depuis/);
});

test("vueDEnvoi : la manière ouverte d'office, cas par cas", () => {
  const cas: [Parameters<typeof vueDEnvoi>[0], ReturnType<typeof vueDEnvoi>][] = [
    // Premier envoi : l'e-mail seulement s'il est réglé et que le client a une adresse valable.
    [{ renvoi: false, dernierEnvoi: null, expediteur: true, emailValable: true }, "email"],
    [{ renvoi: false, dernierEnvoi: null, expediteur: true, emailValable: false }, "maniere"],
    [{ renvoi: false, dernierEnvoi: null, expediteur: false, emailValable: true }, "maniere"],
    // Un « dernier envoi » ne compte que pour un renvoi (corrigé) : un premier envoi garde la règle de l'e-mail.
    [{ renvoi: false, dernierEnvoi: "lien", expediteur: true, emailValable: true }, "email"],
    // Renvoi : la manière du dernier envoi, même quand l'e-mail serait possible.
    [{ renvoi: true, dernierEnvoi: "lien", expediteur: true, emailValable: true }, "lien"],
    [{ renvoi: true, dernierEnvoi: "main_propre", expediteur: true, emailValable: true }, "main_propre"],
    [{ renvoi: true, dernierEnvoi: "lien", expediteur: false, emailValable: false }, "lien"],
    // Renvoi d'un e-mail : l'e-mail s'il est encore possible, sinon le choix.
    [{ renvoi: true, dernierEnvoi: "email", expediteur: true, emailValable: true }, "email"],
    [{ renvoi: true, dernierEnvoi: "email", expediteur: false, emailValable: true }, "maniere"],
    [{ renvoi: true, dernierEnvoi: "email", expediteur: true, emailValable: false }, "maniere"],
    // Une manière inconnue : la règle d'un premier envoi.
    [{ renvoi: true, dernierEnvoi: null, expediteur: true, emailValable: true }, "email"],
  ];
  for (const [entree, attendu] of cas) assert.equal(vueDEnvoi(entree), attendu, JSON.stringify(entree));
});

test("début des travaux : du mois dernier à dans deux ans, comme setWorksStart", async () => {
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  // La carte est partagée avec la lettre signée et l'offre gagnée (_outils/debut-travaux.tsx) : la règle des bornes y est jouée.
  const { bornesDuDebut } = await import("@/app/(app)/_outils/debut-travaux");
  assert.deepEqual(bornesDuDebut("2026-11-17"), { min: "2026-10-18", max: "2028-11-16" });
  void readFileSync;
  void fileURLToPath;
  const jour = (base: string, n: number) => {
    const d = new Date(`${base}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  assert.deepEqual([jour("2026-11-17", -30), jour("2026-11-17", 730)], ["2026-10-18", "2028-11-16"]);
});

test("un dimanche, « Semaine prochaine » ne désigne jamais demain : startChoices passe au lundi de la semaine d'après", async () => {
  const { startChoices } = await import("@/today/rules");
  const dimanche = startChoices("2026-11-22");
  assert.equal(dimanche[0].date, "2026-11-30");
  assert.equal(dimanche[0].label, "Semaine prochaine (lundi 30 novembre)");
  assert.ok(dimanche.every((c) => c.date !== "2026-11-23"), "aucun choix n'est demain");
  assert.equal(startChoices("2026-11-21")[0].date, "2026-11-23", "un samedi : le lundi qui vient");
});

test("« Effacer » le début des travaux : un message avec « Annuler », qui remet la date effacée par le jeton du serveur", async () => {
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  // La pièce partagée (_outils/debut-travaux.tsx) ; le devis lui passe sa sorte (« devis ») et son id.
  const suivi = readFileSync(fileURLToPath(new URL("../../../../_outils/debut-travaux.tsx", import.meta.url)), "utf8");
  const devis = readFileSync(fileURLToPath(new URL("./suivi.tsx", import.meta.url)), "utf8");
  assert.match(devis, /<CarteDebutDesTravaux kind="devis" id=\{devis\.id\}/);
  const effacer = suivi.slice(suivi.indexOf("const effacer = () =>"), suivi.indexOf("return (", suivi.indexOf("const effacer = () =>")));
  assert.match(effacer, /const annulation = r\.annulation;/);
  assert.match(effacer, /montrer\(DEBUT_EFFACE, \{ annuler: annulation \? \(\) => remettreLeDebut\(kind, id, annulation, \(\) => router\.refresh\(\)\) : undefined \}\);/);
  const remettre = suivi.slice(suivi.indexOf("export async function remettreLeDebut("), suivi.indexOf("/** Le lien « Prévenir le client » part sans adresse"));
  assert.match(remettre, /remettreWorksStart\(kind, id, annulation\)/);
  assert.doesNotMatch(remettre, /setWorksStart/, "plus de passage par la saisie et ses bornes");
  assert.match(remettre, /if \(r\.error\) return \{ error: r\.error \};/, "un refus se dit « Annulation impossible : … »");

});

test("« Prévenir le client » sans adresse sûre : on le dit, l'adresse se choisit dans la messagerie", async () => {
  const { lienPrevenirLeClient } = await import("@/quotes/prevenir-client");
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const d = { titre: "Salle de bain", debut: "2026-11-30", aujourdhui: "2026-11-17", entreprise: { name: "Alpha", signatory_name: null } };
  const avec = lienPrevenirLeClient("client@exemple.ch", d);
  const sans = lienPrevenirLeClient("client@exemple.ch, autre@exemple.ch", d);
  assert.ok(avec.startsWith("mailto:client@exemple.ch?"));
  assert.ok(sans.startsWith("mailto:?"));
  const suivi = readFileSync(fileURLToPath(new URL("../../../../_outils/debut-travaux.tsx", import.meta.url)), "utf8");
  assert.match(suivi, /export const lienSansAdresse = \(lien: string\) => lien\.startsWith\("mailto:\?"\);/);
  assert.match(suivi, /SANS_ADRESSE_SURE = "Pas d'adresse e-mail sûre pour ce client : vous la choisirez dans votre messagerie\."/);
  assert.match(suivi, /\{lienSansAdresse\(vu\.prevenir\) && <> \{sansAdresseSure\(vu\.qui\)\}<\/>\}/);
  // Le devis ne dit pas qui il prévient : le client, et la phrase de toujours.
  const devis = readFileSync(fileURLToPath(new URL("./suivi.tsx", import.meta.url)), "utf8");
  assert.doesNotMatch(devis, /qui:/);
  const { sansAdresseSure, boutonPrevenir, SANS_ADRESSE_SURE } = await import("@/app/(app)/_outils/debut-travaux");
  assert.equal(sansAdresseSure(), SANS_ADRESSE_SURE);
  assert.equal(boutonPrevenir(), "Prévenir le client");
});
