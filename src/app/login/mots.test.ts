import assert from "node:assert/strict";
import { test } from "node:test";
import { AuthApiError, AuthRetryableFetchError, AuthUnknownError } from "@supabase/supabase-js";
import { IDENTIFIANTS_INCORRECTS, messageDeConnexionRefusee, SERVEUR_SANS_REPONSE, TROP_DE_TENTATIVES } from "./mots";

// La connexion qui échoue : une panne du serveur de connexion n'est pas un mauvais mot de passe. Aucun réseau.

test("panne passagère (pas de réponse, erreur 5xx) : « Le serveur de connexion ne répond pas : réessayez. »", () => {
  assert.equal(messageDeConnexionRefusee(new AuthRetryableFetchError("fetch failed", 0)), SERVEUR_SANS_REPONSE);
  assert.equal(messageDeConnexionRefusee(new AuthRetryableFetchError("Service Unavailable", 503)), SERVEUR_SANS_REPONSE);
  assert.equal(SERVEUR_SANS_REPONSE, "Le serveur de connexion ne répond pas : réessayez.");
  // La phrase ne dit rien du compte (ni « inconnu », ni « existe »).
  assert.doesNotMatch(SERVEUR_SANS_REPONSE, /compte|existe|inconnu|mot de passe|e-mail/i);
});

test("trop d'essais (erreur 429) : « Trop de tentatives de connexion », sans rien dire du compte", () => {
  assert.equal(messageDeConnexionRefusee(new AuthApiError("Request rate limit reached", 429, "over_request_rate_limit")), TROP_DE_TENTATIVES);
  assert.equal(TROP_DE_TENTATIVES, "Trop de tentatives de connexion : attendez quelques minutes, puis réessayez.");
  assert.doesNotMatch(TROP_DE_TENTATIVES, /compte|existe|inconnu|mot de passe|e-mail/i);
});

test("toute autre erreur garde le message d'avant (mot de passe faux, compte inconnu, erreur inconnue)", () => {
  for (const e of [
    new AuthApiError("Invalid login credentials", 400, "invalid_credentials"),
    new AuthApiError("Email not confirmed", 400, "email_not_confirmed"),
    new AuthUnknownError("?", null),
    new Error("autre"),
    null,
  ]) {
    assert.equal(messageDeConnexionRefusee(e), IDENTIFIANTS_INCORRECTS, String(e));
  }
  assert.equal(IDENTIFIANTS_INCORRECTS, "E-mail ou mot de passe incorrect.");
});

test("l'action de connexion passe par ce tri (rien d'autre n'écrit le message)", async () => {
  const { readFileSync } = await import("node:fs");
  const action = readFileSync(new URL("./actions.ts", import.meta.url), "utf8");
  assert.match(action, /return \{ error: messageDeConnexionRefusee\(error\), email \};/);
  assert.doesNotMatch(action, /mot de passe incorrect/);
});

test("dernier passage : un seul bouton vert plein sur la connexion, et un message jamais coupé en « reconnectez- / vous. »", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync("src/app/login/page.tsx", "utf8");
  // « Réessayer » (serveur muet) en gris des cartes ; « Se connecter » reste le seul principal.
  assert.match(page, /<BoutonLien href=\{vers\} large variante="secondaire">\s*Réessayer/);
  assert.match(readFileSync("src/app/message-connexion.tsx", "utf8"), /\[text-wrap:balance\]/);
  // Les deux-points restent collés au mot d'avant : jamais « : reconnectez-vous. » en début de ligne.
  const { insecables } = await import("@/kit/insecables");
  assert.match(readFileSync("src/app/message-connexion.tsx", "utf8"), /typeof children === "string" \? insecables\(children\) : children/);
  assert.equal(insecables("Votre session a expiré : reconnectez-vous."), "Votre session a expiré : reconnectez-vous.");
  assert.equal(insecables("« Lancer » ?"), "« Lancer » ?");
});
