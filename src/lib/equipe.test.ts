import assert from "node:assert/strict";
import { test } from "node:test";
import { HORS_EQUIPE, refusHorsEquipe } from "./equipe";
import { corpsDeLaFonction, vientAvant } from "./ordre-des-controles-essai";

// Compte hors de l'équipe (sans profil) : refusé avant toute écriture par la clé de service. Le profil est lu avec la session ;
// la base ne montre un profil qu'à un membre (is_team_member, supabase/tests/reglages_envoi_acces.sql pour la même règle).
// Aucun envoi, aucune connexion.

const MEMBRE = "e5a36000-0000-4000-8000-00000000a001";
const DEHORS = "e5a36000-0000-4000-8000-00000000a002";

function session(membres: string[], erreur = false) {
  return {
    from: () => {
      let id = "";
      const requete = {
        select: () => requete,
        eq: (_c: string, v: string) => ((id = v), requete),
        maybeSingle: async () => (erreur ? { data: null, error: { message: "panne" } } : { data: membres.includes(id) ? { id } : null, error: null }),
      };
      return requete;
    },
  } as unknown as Parameters<typeof refusHorsEquipe>[0];
}

test("équipe : un membre passe, un compte hors de l'équipe est refusé, une lecture en panne refuse", async () => {
  assert.equal(await refusHorsEquipe(session([MEMBRE]), MEMBRE), null);
  assert.equal(await refusHorsEquipe(session([MEMBRE]), DEHORS), HORS_EQUIPE);
  assert.equal(await refusHorsEquipe(session([MEMBRE], true), MEMBRE), HORS_EQUIPE);
  assert.equal(HORS_EQUIPE, "Réservé aux membres de l'équipe.");
});

const JOBS = "src/app/(app)/(coque)/jobs-actions.ts";

test("tâches : le contrôle d'équipe vient avant la clé de service (lancer une tâche, chiffrer une série, lire des plans)", () => {
  // start() : toutes les tâches lancées d'un bouton (collecte, message commun, relances, architectes, lettre, dossier).
  const start = corpsDeLaFonction(JOBS, "start");
  assert.ok(vientAvant(start, "refusHorsEquipe(", "startJob("), "start : contrôle avant la création de la tâche");
  for (const nom of ["startEstimate", "startQuotes"]) {
    const corps = corpsDeLaFonction(JOBS, nom);
    assert.ok(vientAvant(corps, "refusHorsEquipe(", "createAdminClient("), `${nom} : contrôle avant la clé de service`);
    assert.ok(vientAvant(corps, "if (refus) return", "createAdminClient("), `${nom} : le refus s'arrête là`);
  }
});

test("alertes : le contrôle d'équipe vient avant le retrait d'un ancien abonnement par la clé de service", () => {
  const corps = corpsDeLaFonction("src/app/(app)/(coque)/parametres/alert-actions.ts", "savePushSubscription");
  assert.ok(vientAvant(corps, "refusHorsEquipe(", "createAdminClient("), "contrôle avant la clé de service");
  assert.ok(vientAvant(corps, "if (refus) return", "createAdminClient("), "le refus s'arrête là");
});

test("agenda : le lien d'abonnement (tout l'agenda) n'est lu ou créé par la clé de service qu'après le contrôle d'équipe", () => {
  const corps = corpsDeLaFonction("src/app/(app)/(coque)/agenda/page.tsx", "AgendaPage");
  assert.ok(vientAvant(corps, "refusHorsEquipe(", "getCalendarToken("), "contrôle avant le jeton");
  assert.match(corps, /refus \? null : getCalendarToken\(/, "refusé : aucun jeton");
});
