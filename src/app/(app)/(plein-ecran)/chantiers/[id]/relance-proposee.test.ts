import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { MessagesProvider } from "@/kit/message";
import { RelanceEnSuspens, RelanceProposee, type RelanceVue } from "./relance-proposee";
import { gesteDeLaRelance, messageApres } from "./relance-gestes";
import { PAS_DE_RELANCE } from "@/followups/pas-de-relance";

// La relance proposée d'une lettre ou d'une offre (lot 8, point 2), dessinée sans navigateur : rien n'est appelé, rien ne part.

const routeur = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const rendre = (el: ReactElement) =>
  renderToString(createElement(AppRouterContext.Provider, { value: routeur as never }, createElement(MessagesProvider, null, el))).replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
const ID = "5b1c7d2e-0a4f-4c3b-9e8d-1f2a3b4c5d6e";
const base: RelanceVue = {
  id: "f1",
  objet: "Votre appel d'offres de Bulle",
  texte: "Bonjour, avez-vous pu ouvrir les offres ?",
  destinataire: "commune@exemple.invalid",
  le: "1er décembre 2026",
  parEmail: true,
  raison: null,
  direct: { de: "info@entreprise.invalid" },
  lienMessagerie: null,
};

test("relance proposée, envoi réglé : le texte, « Envoyer la relance » sur confirmation, et « Ne pas relancer »", () => {
  const page = rendre(createElement(RelanceProposee, { draftId: ID, relance: base }));
  assert.ok(page.includes("La relance proposée"));
  assert.ok(page.includes("Votre appel d'offres de Bulle"));
  assert.ok(page.includes("Envoyer la relance"));
  assert.ok(page.includes("Ne pas relancer"));
  // La confirmation existe (fermée) : jamais d'envoi d'un seul appui.
  // Titre de panneau : le « ? » collé au mot d'avant par une espace insécable (kit/insecables.ts).
  assert.ok(page.includes("Envoyer la relance ?"));
  assert.ok(page.includes("Garder la relance"));
  // Dernier passage : la date et le destinataire chacun sur sa ligne (« À » ne reste plus seul en bout de ligne).
  assert.match(page, /<span class="block">Prévue le 1er décembre 2026<\/span><span class="block \[overflow-wrap:anywhere\]">À commune@exemple\.invalid<\/span>/);
  assert.ok(!page.includes(" · À "));
});

test("relance proposée, par la messagerie : le lien, puis « Oui, elle est partie »", () => {
  const page = rendre(createElement(RelanceProposee, { draftId: ID, relance: { ...base, direct: null, lienMessagerie: { href: "mailto:commune@exemple.invalid", copyText: null } } }));
  assert.match(page, /href="mailto:commune@exemple\.invalid"/);
  assert.ok(page.includes("La relance est partie ?"));
});

test("relance proposée, partie par la poste : la raison, pas d'envoi par e-mail", () => {
  const page = rendre(createElement(RelanceProposee, { draftId: ID, relance: { ...base, parEmail: false, direct: null, raison: "Cette lettre est partie par la poste." } }));
  assert.ok(page.includes("Cette lettre est partie par la poste."));
  assert.ok(!page.includes(">Envoyer la relance<"));
});

test("relance dont l'envoi n'est pas confirmé : « Oui, elle est partie » et « Renvoyer »", () => {
  const page = rendre(createElement(RelanceEnSuspens, { draftId: ID, suspens: { id: "f1", etat: "non_confirme" } }));
  assert.ok(page.includes("La relance : est-elle partie ?"));
  assert.ok(page.includes("Oui, elle est partie"));
  assert.ok(page.includes("Renvoyer"));
  const enCours = rendre(createElement(RelanceEnSuspens, { draftId: ID, suspens: { id: "f1", etat: "en_cours" } }));
  assert.ok(enCours.includes("envoi en cours"));
});

test("relance : le geste proposé selon ce que l'écran sait (envoi réglé, messagerie, crochet, partie par la poste)", () => {
  assert.equal(gesteDeLaRelance(base), "envoyer");
  assert.equal(gesteDeLaRelance({ ...base, direct: null, lienMessagerie: { href: "mailto:x", copyText: null } }), "messagerie");
  assert.equal(gesteDeLaRelance({ ...base, direct: null, lienMessagerie: null }), "crochets");
  assert.equal(gesteDeLaRelance({ ...base, parEmail: false }), "pas_par_email");
});

test("relance : un refus du serveur arrive tel quel à l'endroit du geste, jamais remplacé par la réussite", () => {
  for (const refus of ["Cette relance n'est plus proposée : rechargez la page.", "Ce chantier est signé : il n'y a plus de relance à envoyer."]) {
    assert.deepEqual(messageApres({ error: refus }, PAS_DE_RELANCE), { texte: refus, erreur: true });
  }
  assert.deepEqual(messageApres({ message: "Relance envoyée à x." }, "La relance est partie."), { texte: "Relance envoyée à x.", erreur: false });
  assert.deepEqual(messageApres(null, "Relance notée partie."), { texte: "Relance notée partie.", erreur: false });
});

// Ménage des anciens écrans : la relance se corrige ici en entier (objet, texte, adresse), comme dans l'ancienne page « À
// valider ». Sans adresse, jamais « Envoyer » vers personne ni « un passage entre crochets ».
test("relance proposée sans adresse : elle le dit, et l'adresse se corrige avec le texte", () => {
  assert.equal(gesteDeLaRelance({ ...base, destinataire: null }), "sans_destinataire");
  assert.equal(gesteDeLaRelance({ ...base, destinataire: "  " }), "sans_destinataire");
  assert.equal(gesteDeLaRelance({ ...base, destinataire: null, direct: null, lienMessagerie: null }), "sans_destinataire");
  // Partie par la poste : la raison d'abord (pas d'e-mail du tout).
  assert.equal(gesteDeLaRelance({ ...base, destinataire: null, parEmail: false }), "pas_par_email");
  assert.equal(gesteDeLaRelance(base), "envoyer");
  const page = rendre(createElement(RelanceProposee, { draftId: ID, relance: { ...base, destinataire: null } }));
  assert.ok(page.includes("Il manque l'adresse du destinataire : indiquez-la avec « Corriger la relance »."));
  assert.ok(!page.includes(">Envoyer la relance<"));
  assert.ok(page.includes("Corriger la relance"));
});

// Relecteur : le panneau gardait l'adresse tapée à la première ouverture ; corrigée dans un autre onglet, la relance revenait
// à l'ancienne valeur en enregistrant.
test("« Corriger la relance » repart de la relance lue à chaque ouverture, et la suit tant que rien n'est tapé", async () => {
  const { champsDeLaRelance, suivreLaRelance } = await import("./relance-gestes");
  const lueAvant = champsDeLaRelance(base);
  const lueApres = champsDeLaRelance({ ...base, destinataire: "achats@exemple.invalid" });
  assert.deepEqual(lueAvant, { objet: base.objet, texte: base.texte, destinataire: "commune@exemple.invalid" });
  assert.equal(champsDeLaRelance({ ...base, destinataire: null }).destinataire, "");
  // Relue sans changement : rien.
  assert.equal(suivreLaRelance(lueAvant, lueAvant, lueAvant), null);
  // Corrigée ailleurs, rien de tapé ici : les champs suivent la relance relue.
  assert.deepEqual(suivreLaRelance(lueApres, lueAvant, lueAvant), { champs: lueApres, base: lueApres });
  // Une saisie en cours n'est jamais écrasée (le serveur refusera une relance changée, sa phrase s'affiche).
  const saisie = { ...lueAvant, texte: "[Essai] Mon texte" };
  assert.equal(suivreLaRelance(lueApres, lueAvant, saisie), null);
  // L'ouverture repart de la relance lue (et relit la page) ; le refus du serveur s'affiche tel quel.
  const { readFileSync } = await import("node:fs");
  const code = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/relance-proposee.tsx", "utf8");
  assert.match(code, /function ouvrir\(\) \{\s*const lue = champsDeLaRelance\(r\);\s*remplir\(lue\);\s*setBase\(lue\);[\s\S]*?router\.refresh\(\);/);
  assert.match(code, /onClick=\{ouvrir\}[\s\S]*?Corriger la relance/);
  assert.match(code, /const suite = suiteDuRefus\(res\?\.error\);\n\s*if \(res\?\.error && suite === "dire"\) return setErreur\(res\.error\);/);
});

// Vu au navigateur : un refus « après coup » (la relance écartée, partie ou changée ailleurs) s'affichait tel quel, « Cette
// relance a été écartée : rechargez la page. », alors que la page se relit déjà ; et « Enregistrer » ne la relisait pas.
test("relance retirée après coup : chaque geste relit la page et dit pourquoi, sans « rechargez la page »", async () => {
  const { APRES_COUP } = await import("@/followups/apres-coup");
  for (const refus of Object.values(APRES_COUP)) {
    const m = messageApres({ error: refus }, "Relance notée partie.");
    assert.equal(m.erreur, true, refus);
    assert.doesNotMatch(m.texte, /rechargez/i, refus);
  }
  assert.deepEqual(messageApres({ error: APRES_COUP.ecartee }, "x"), { texte: "Cette relance a été écartée.", erreur: true });
  assert.deepEqual(messageApres({ error: APRES_COUP.plusEnDoute }, "x"), { texte: "Cette relance n'attend plus de confirmation.", erreur: true });

  const { readFileSync } = await import("node:fs");
  const code = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/relance-proposee.tsx", "utf8");
  // Aucun refus montré sans passer par messageApres (ou, pour « Enregistrer », gardé sous le texte s'il n'est pas après coup).
  assert.doesNotMatch(code, /montrer\(r\.error|montrer\(res\.error/);
  // Chaque geste : le message trié, puis la page relue.
  for (const geste of ["function geste(", "function enregistrer(", "function envoyer(", "function neRelancerPas(", "function noterPartie("]) {
    const debut = code.indexOf(geste);
    const corps = code.slice(debut, code.indexOf("\n  }\n", debut));
    assert.match(corps, /const m = messageApres\([\s\S]*?montrer\(m\.texte, m\.erreur \? \{ duree: 8000 \} : undefined\);\s*router\.refresh\(\);/, geste);
  }
  // « Enregistrer » : un refus après coup ferme la correction et relit la page ; enregistrée, « Relance corrigée. ».
  const enregistrer = code.slice(code.indexOf("function enregistrer("), code.indexOf("function envoyer("));
  assert.match(enregistrer, /setCorriger\(false\);[\s\S]*messageApres\(res\?\.error \? res : null, "Relance corrigée\."\)/);
});

// Relecteur : sur « La relance a changé entre-temps », « Enregistrer » fermait la correction et la saisie était perdue.
test("« Enregistrer » sur une relance changée entre-temps : la correction reste ouverte avec la saisie, un second appui la garde, on peut la copier", async () => {
  const { APRES_COUP, suiteDuRefus } = await import("@/followups/apres-coup");
  const { SAISIE_GARDEE, saisieACopier } = await import("./relance-gestes");
  assert.equal(suiteDuRefus(APRES_COUP.changee), "relire", "elle peut être encore à valider");
  assert.equal(suiteDuRefus(APRES_COUP.ecartee), "retiree", "écartée : la correction se ferme");
  assert.equal(
    `${messageApres({ error: APRES_COUP.changee }, "").texte} ${SAISIE_GARDEE}`,
    "La relance a changé entre-temps. Votre saisie est gardée ci-dessous : « Enregistrer la relance » la garde, ou copiez-la avant de repartir de la relance relue.",
  );
  assert.equal(saisieACopier({ objet: "Votre offre", texte: "Bonjour,\nmerci.", destinataire: " achats@exemple.invalid " }), "À : achats@exemple.invalid\nObjet : Votre offre\n\nBonjour,\nmerci.");
  assert.equal(saisieACopier({ objet: "O", texte: "T", destinataire: "" }), "Objet : O\n\nT");

  const { readFileSync } = await import("node:fs");
  const code = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/relance-proposee.tsx", "utf8");
  const enregistrer = code.slice(code.indexOf("function enregistrer()"), code.indexOf("function envoyer()"));
  const relire = enregistrer.slice(enregistrer.indexOf('if (res?.error && suite === "relire")'), enregistrer.indexOf("return;", enregistrer.indexOf('if (res?.error && suite === "relire")')));
  assert.match(relire, /setErreur\(`\$\{messageApres\(res, ""\)\.texte\} \$\{SAISIE_GARDEE\}`\);/);
  assert.match(relire, /setGardee\(true\);/);
  assert.match(relire, /router\.refresh\(\);/);
  assert.doesNotMatch(relire, /setCorriger\(false\)/, "la correction reste ouverte");
  // Le refus vient avant la fermeture : seule une relance retirée (ou enregistrée) ferme la correction.
  assert.ok(enregistrer.indexOf('suite === "relire"') < enregistrer.indexOf("setCorriger(false)"));
  assert.match(code, /\{gardee && \(\n\s*<Bouton[\s\S]*?saisieACopier\(\{ objet, texte, destinataire \}\)[\s\S]*?Copier ma saisie/);
});

// Petites gênes (4), vu au navigateur : la relance d'une lettre avait ses propres champs (« À (adresse e-mail) », un bord plus
// fin) ; ceux de la relance d'un devis viennent du kit. Mêmes pièces, mêmes mots.
test("« Corriger la relance » d'une lettre : les champs du kit et les mots de la relance d'un devis", async () => {
  const { readFileSync } = await import("node:fs");
  const lettre = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/relance-proposee.tsx", "utf8");
  const devis = readFileSync("src/app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/relance-vue.tsx", "utf8");
  const correction = lettre.slice(lettre.indexOf("{corriger ? ("), lettre.indexOf(") : (", lettre.indexOf("{corriger ? (")));
  assert.doesNotMatch(correction, /<input|<textarea/, "aucun champ fait à la main");
  assert.doesNotMatch(lettre, /À \(adresse e-mail\)/);
  for (const piece of [/<Champ[\s\S]*?label="Destinataire"/, /<Champ[^>]*?label="Objet"/, /<ZoneTexte[^>]*?label="Texte de la relance"/]) {
    assert.match(correction, piece);
    assert.match(devis, piece, "les mêmes mots que la relance d'un devis");
  }
  // Les boutons en colonne, pleine largeur, comme sur le devis.
  assert.match(correction, /<Bouton large icone=\{Check\}[^>]*>\s*Enregistrer la relance/);
  assert.match(correction, /<Bouton large variante="discret" disabled=\{pending\} onClick=\{\(\) => setCorriger\(false\)\}>\s*Annuler/);
});

// Petites gênes (5), vu au navigateur : une relance sans adresse alors que la lettre en a une dans « À qui ».
test("« Reprendre l'adresse de la lettre » : seulement si la lettre a une adresse e-mail, et il ne fait que remplir le champ", async () => {
  const { adresseAReprendre } = await import("./relance-gestes");
  assert.equal(adresseAReprendre("essai-architecte@exemple.invalid", ""), "essai-architecte@exemple.invalid");
  assert.equal(adresseAReprendre(" essai-architecte@exemple.invalid ", "  "), "essai-architecte@exemple.invalid");
  // Déjà dans le champ : pas de geste.
  assert.equal(adresseAReprendre("essai-architecte@exemple.invalid", "Essai-Architecte@exemple.invalid "), null);
  // Une autre adresse tapée : le geste reste, pour revenir à celle de la lettre.
  assert.equal(adresseAReprendre("essai-architecte@exemple.invalid", "autre@exemple.invalid"), "essai-architecte@exemple.invalid");
  // Pas d'adresse e-mail sur la lettre (ou pas valable) : pas de geste.
  for (const rien of [null, undefined, "", "  ", "pas une adresse"]) assert.equal(adresseAReprendre(rien, ""), null);

  const { readFileSync } = await import("node:fs");
  const code = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/relance-proposee.tsx", "utf8");
  assert.match(code, /const reprendre = adresseAReprendre\(r\.adresseDeLaLettre, destinataire\);/);
  // Le geste remplit le champ, sans rien appeler (ni enregistrer, ni envoyer).
  assert.match(code, /\{r\.parEmail && reprendre && \([\s\S]*?onClick=\{\(\) => setDestinataire\(reprendre\)\}>\s*Reprendre l&apos;adresse de la lettre/);
  const page = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/lettre/[companyId]/page.tsx", "utf8");
  assert.match(page, /adresseDeLaLettre: draft\.recipient_email,/);
});
