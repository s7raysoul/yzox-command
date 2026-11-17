import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { emailDeReponse } from "@/quotes/reponses";
import { ApercuReponse, avisAdresse, COPIE_CACHEE, emailTelQuIlPartira, etatDesReponses, ICI_LA_REPONSE, VueQuestion, type QuestionAffichee } from "./reponse-vue";

// Répondre à la question d'un client (décision du patron du 17.11.2026) : rendu des deux états, sans navigateur ni envoi.

const SIGNATURE = "[Essai] Paul Exemple\nFS Carrelage Sàrl";
const modele = emailDeReponse({ number: "2026-001", question: "La plinthe est-elle comprise ?", poseeLe: "2026-11-15T09:00:00Z", reponse: ICI_LA_REPONSE, signature: SIGNATURE });
const question = (plus: Partial<QuestionAffichee> = {}): QuestionAffichee => ({
  sorte: "question",
  texte: "La plinthe est-elle comprise ?",
  le: "2026-11-15T09:00:00Z",
  traitee: false,
  reponse: null,
  apercu: { objet: modele.subject, modele: modele.text },
  ...plus,
});
const rien = () => {};
const rendre = (m: QuestionAffichee, etat: ReturnType<typeof etatDesReponses>) =>
  renderToStaticMarkup(createElement(VueQuestion, { m, etat, email: "essai@exemple.ch", telephone: "+41 79 000 00 00", enCours: false, onRepondre: rien, onTraitee: rien, onConfirmer: rien }));
const allume = etatDesReponses({ ouvertes: true, expediteur: "devis@exemple.ch", entreprise: "FS Carrelage", email: "essai@exemple.ch" });

test("allumé : « Répondre », et l'e-mail tel qu'il partira (de, à, objet, réponse, question rappelée, signature), mot pour mot comme l'envoi", () => {
  assert.deepEqual(allume, { sorte: "allume", de: "devis@exemple.ch", a: "essai@exemple.ch" });
  const html = rendre(question(), allume);
  assert.match(html, />Répondre</);
  assert.match(html, /L&#x27;appeler|L'appeler/);
  assert.match(html, /Question traitée/);
  assert.doesNotMatch(html, /Répondre par ma messagerie/);
  const email = emailTelQuIlPartira(question().apercu!, "Oui, elle est comprise.");
  // Le même texte que celui que le serveur enverra avec cette réponse.
  const envoye = emailDeReponse({ number: "2026-001", question: "La plinthe est-elle comprise ?", poseeLe: "2026-11-15T09:00:00Z", reponse: "Oui, elle est comprise.", signature: SIGNATURE });
  assert.deepEqual(email, { objet: envoye.subject, corps: envoye.text });
  const apercu = renderToStaticMarkup(createElement(ApercuReponse, { de: "devis@exemple.ch", a: "essai@exemple.ch", ...email }));
  assert.match(apercu, /Re : votre question sur le devis n° 2026-001/);
  assert.match(apercu, /Oui, elle est comprise\./);
  assert.match(apercu, /Votre question du 15 novembre 2026 :/);
  assert.match(apercu, /Paul Exemple/);
  assert.match(apercu, /devis@exemple\.ch/);
  // De la boîte d'envoi de l'entreprise, copie cachée à elle-même, sans lien du devis : l'aperçu le dit.
  assert.ok(apercu.includes(COPIE_CACHEE.replace(/'/g, "&#x27;")));
  assert.match(COPIE_CACHEE, /^Une copie arrive dans la boîte de l'entreprise\./);
});

test("allumé : la confirmation avant l'envoi, « Un seul e-mail part », « Est-elle partie ? », la réponse partie telle quelle", () => {
  const envoi = readFileSync(fileURLToPath(new URL("./envoi.tsx", import.meta.url)), "utf8");
  assert.match(envoi, /onClick=\{\(\) => setConfirmation\(true\)\}\n\s*>\n\s*Envoyer la réponse/);
  assert.match(envoi, /Envoyer cette réponse à \{apercu\.a\}&nbsp;\?/);
  // Un passage à compléter resté dans la réponse se dit avant la confirmation, et « Envoyer la réponse » reste grisé.
  assert.match(envoi, /const refusDuTexte = refusDesCrochets\(\[texte\]\);/);
  assert.match(envoi, /disabled=\{!texte\.trim\(\) \|\| enCours \|\| Boolean\(refusDuTexte\)\}/);
  assert.match(envoi, /Un seul e-mail part, même si vous touchez deux fois\./);
  const doute = rendre(question({ reponse: { texte: "Oui.", partie: false, enSuspens: true } }), allume);
  assert.match(doute, /Est-elle partie \?/);
  assert.match(doute, /Oui, elle est partie/);
  assert.doesNotMatch(doute, />Répondre</);
  const partie = rendre(question({ traitee: true, reponse: { texte: "Oui, elle est comprise.\nMerci.", partie: true, enSuspens: false } }), allume);
  assert.match(partie, /Votre réponse est partie/);
  assert.match(partie, /Oui, elle est comprise\.\nMerci\./);
  assert.doesNotMatch(partie, /<button|<textarea/);
});

test("éteint ou sans boîte réglée : « Répondre par ma messagerie », « L'appeler », « Question traitée », et pourquoi", () => {
  const eteint = etatDesReponses({ ouvertes: false, expediteur: "devis@exemple.ch", entreprise: "FS Carrelage", email: "essai@exemple.ch" });
  const html = rendre(question(), eteint);
  assert.match(html, /n&#x27;est pas allumée|n'est pas allumée/);
  assert.match(html, /Répondre par ma messagerie/);
  assert.match(html, /mailto:essai@exemple\.ch\?subject=Re%20%3A%20votre%20question%20sur%20le%20devis%20n%C2%B0%202026-001/);
  assert.match(html, /L&#x27;appeler|L'appeler/);
  assert.match(html, /Question traitée/);
  assert.doesNotMatch(html, />Répondre</);
  const sansBoite = etatDesReponses({ ouvertes: true, expediteur: null, entreprise: "FS Carrelage", email: "essai@exemple.ch" });
  assert.match(rendre(question(), sansBoite), /L&#x27;envoi par e-mail n&#x27;est pas réglé pour FS Carrelage|L'envoi par e-mail n'est pas réglé pour FS Carrelage/);
  assert.equal(etatDesReponses({ ouvertes: true, expediteur: "d@exemple.ch", entreprise: "X", email: "" }).sorte, "eteint");
});

test("la réponse : confirmée à l'écran puis envoyée confirmée ; « Est-elle partie ? » a trois réponses, « Renvoyer » avertit d'abord", () => {
  const envoi = readFileSync(fileURLToPath(new URL("./envoi.tsx", import.meta.url)), "utf8");
  // Le serveur exige la confirmation : elle ne part qu'après « Oui, envoyer la réponse ».
  assert.match(envoi, /onClick=\{\(\) => garder\(true\)\}>\n\s*Oui, envoyer la réponse/);
  assert.match(envoi, /repondreAuClient\(id, \{ confirme: true \}\)/);
  assert.match(envoi, /renvoyerLaReponse\(id, \{ confirme: true \}\)/);
  assert.match(envoi, /doute\(abandonnerLaReponse,/);
  assert.match(envoi, /doute\(confirmerLaReponse,/);
  const enDoute = question({ reponse: { texte: "Oui.", partie: false, enSuspens: true, avertissementRenvoi: "Si la première réponse est arrivée, essai@exemple.ch la recevra deux fois." } });
  const trois = rendre(enDoute, allume);
  assert.match(trois, /Est-elle partie \?/);
  assert.match(trois, /Oui, elle est partie/);
  assert.match(trois, />Renvoyer</);
  assert.match(trois, /Non, elle n&#x27;est pas partie|Non, elle n'est pas partie/);
  const avertir = renderToStaticMarkup(
    createElement(VueQuestion, { m: enDoute, etat: allume, email: "essai@exemple.ch", telephone: "", enCours: false, renvoi: true, onRepondre: rien, onTraitee: rien, onConfirmer: rien }),
  );
  assert.match(avertir, /la recevra deux fois/);
  assert.match(avertir, /Oui, renvoyer/);
  // Le refus du serveur, tel quel (une réponse déjà partie, YZ017).
  const refus = renderToStaticMarkup(
    createElement(VueQuestion, { m: enDoute, etat: allume, email: "essai@exemple.ch", telephone: "", enCours: false, erreur: "La réponse à cette question est déjà partie.", onRepondre: rien, onTraitee: rien, onConfirmer: rien }),
  );
  assert.match(refus, /role="alert"[^>]*>La réponse à cette question est déjà partie\./);
});

test("l'adresse relue au moment d'envoyer : si elle a changé depuis la préparation, l'aperçu le dit et montre la nouvelle", () => {
  const envoi = readFileSync(fileURLToPath(new URL("./envoi.tsx", import.meta.url)), "utf8");
  assert.match(envoi, /lireLAdresseDeLaReponse\(id\)/);
  assert.equal(avisAdresse(null), null);
  assert.equal(avisAdresse({ destinataire: "essai@exemple.ch", changee: false }), null);
  const avis = avisAdresse({ destinataire: "nouvelle@exemple.ch", changee: true });
  assert.equal(avis, "L'adresse du client a changé depuis que vous avez préparé cette réponse : elle partira à nouvelle@exemple.ch.");
  const html = renderToStaticMarkup(createElement(ApercuReponse, { de: "devis@exemple.ch", a: "nouvelle@exemple.ch", objet: "o", corps: "c", avis }));
  assert.match(html, /elle partira à nouvelle@exemple\.ch\./);
  assert.match(avisAdresse({ destinataire: null, changee: true }) ?? "", /a été retirée/);
});

test("« Envoyer la réponse » grisé par un « […] » renvoie à la phrase du champ qui dit quoi corriger", () => {
  const envoi = readFileSync(fileURLToPath(new URL("./envoi.tsx", import.meta.url)), "utf8");
  assert.match(envoi, /aria-describedby=\{refusDuTexte \? `\$\{idReponse\}-erreur` : undefined\}/);
  assert.match(envoi, /id=\{idReponse\}\n\s*label="Votre réponse"/);
});

test("« Question traitée » touché : « Répondre » reste là tant que la réponse n'est pas partie ; « Question traitée » s'en va", () => {
  const traitee = rendre(question({ traitee: true }), allume);
  assert.match(traitee, />Répondre</);
  assert.doesNotMatch(traitee, /Question traitée/);
  const eteint = etatDesReponses({ ouvertes: false, expediteur: null, entreprise: "FS Carrelage", email: "essai@exemple.ch" });
  assert.match(rendre(question({ traitee: true }), eteint), /Répondre par ma messagerie/);
  // Réponse partie : plus rien à faire, la réponse se lit telle quelle.
  assert.doesNotMatch(rendre(question({ traitee: true, reponse: { texte: "Oui.", partie: true, enSuspens: false } }), allume), /<button|<a /);
});

test("« Question traitée » a son « Annuler » : rouvrirLaQuestion, et son refus rendu au message tel quel", () => {
  const envoi = readFileSync(fileURLToPath(new URL("./envoi.tsx", import.meta.url)), "utf8");
  const message = readFileSync(fileURLToPath(new URL("../../../../../../kit/message.tsx", import.meta.url)), "utf8");
  assert.match(envoi, /montrer\(r\.message \?\? "Question notée comme traitée\.", \{\n\s*annuler: async \(\) => \{\n\s*const u = await auReseau\(\(\) => rouvrirLaQuestion\(m\.id\)\);\n\s*router\.refresh\(\);\n\s*return u;/);
  // Le refus (« Une réponse à cette question est déjà partie : elle reste traitée. ») revient du serveur dans { error } : le
  // message de la page le dit (« Annulation impossible : … »).
  assert.match(message, /echec = `Annulation impossible : \$\{resultat\.error\}`;/);
});
