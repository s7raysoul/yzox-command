import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { cleDeLEcran, LECTURE_EN_COURS } from "./cle";
import { ChoixDeLaManiere, FormulaireEmail, PiedEmail } from "./envoi-vues";

// La page d'un devis (lot 5) : règles lues dans le fichier, et le formulaire de l'e-mail rendu sans navigateur (en local,
// l'envoi n'est pas réglé : le passage au navigateur ne pouvait pas le voir).

const ecran = readFileSync(fileURLToPath(new URL("./ecran-devis.tsx", import.meta.url)), "utf8");

test("ordinateur large : deux colonnes (écran 37), la barre du bas devient une carte collée à droite", () => {
  assert.match(ecran, /xl:grid xl:grid-cols-\[minmax\(0,1fr\)_400px\]/);
  assert.match(ecran, /xl:sticky xl:top-4/);
  assert.match(ecran, /<BarreActions className=\{cn\(COLONNE, "xl:hidden"\)\} principal=\{totalEtAction\("barre"\)\} \/>/);
  assert.match(ecran, /hidden xl:block">\{totalEtAction\("carte"\)\}/);
  // Au téléphone, l'ordre de la maquette : ce qui se passe chez le client avant les postes.
  const ordre = (quoi: string) => Number(new RegExp(`max-xl:order-(\\d)[^\\n]*\\n\\s*(?:\\{[^\\n]*\\n\\s*)?[^\\n]*${quoi}`).exec(ecran)?.[1]);
  assert.ok(ordre("<CarteChezLeClient") < ordre('titre="Postes"'));
});

test("B1 : ouvert pendant la lecture des plans, l'écran repart des postes lus quand elle finit ; pas à chaque enregistrement", () => {
  const base = { client_id: null, outcome: null, accepted_at: null, enSuspens: null, relance: null };
  const pendant = cleDeLEcran({ ...base, statut: "processing" });
  const apres = cleDeLEcran({ ...base, statut: "done" });
  // L'ancienne clé (client, issue, signature) restait la même : l'écran gardait ses postes vides, et le premier poste ajouté
  // effaçait ceux de l'IA.
  assert.notEqual(pendant, apres, "la fin de la lecture fait repartir l'écran");
  assert.notEqual(apres, cleDeLEcran({ ...base, statut: "error" }));
  // Un enregistrement tout seul (nouvelle version) ou un envoi ne la changent pas : le panneau ouvert reste ouvert.
  assert.equal(apres, cleDeLEcran({ ...base, statut: "done" }));
  assert.notEqual(apres, cleDeLEcran({ ...base, statut: "done", outcome: "perdu" }));
  assert.equal(apres, cleDeLEcran({ ...base, statut: "done", outcome: "devis" }), "l'envoi pose « devis » : rien ne se remonte (« Le lien est prêt » reste)");
  const page = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf8");
  assert.match(page, /<EcranDevis key=\{cle\}/);
  assert.match(page, /statut: devis\.status/);
  // Pendant la lecture : verrouillé (aucun poste ajouté ni enregistré), et l'écran le dit.
  assert.match(ecran, /const verrouille = [^\n]*devis\.status !== "done"/);
  assert.match(ecran, /if \(devis\.status === "processing" && devis\.lecture\.etat === "en_cours"\) return devis\.lecture\.preparation \? PREPARATION_EN_COURS : LECTURE_EN_COURS;/);
  assert.equal(LECTURE_EN_COURS, "La lecture des plans est en cours : vos postes arrivent.");
});

test("B2 : le panneau d'envoi part de l'e-mail refait à son ouverture, jamais de celui du chargement de la page", () => {
  const envoi = readFileSync(fileURLToPath(new URL("./envoi.tsx", import.meta.url)), "utf8");
  const page = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf8");
  // L'ancien code remplissait le formulaire avec envoi.propose, calculé au chargement (CHF 0.00 pour un devis neuf).
  assert.doesNotMatch(envoi, /envoi\.propose/);
  assert.doesNotMatch(page, /propose:/);
  assert.match(envoi, /useState\(email\.a\)/);
  // Refait à chaque ouverture, après l'enregistrement, et le panneau remonté à chaque ouverture.
  assert.match(ecran, /apresEnregistrement\(\(\) => \{\n\s*if \(premierSansPrix\(postes\)\) return setPanneau\("prix"\);\n\s*demarrer\(async \(\) => \{\n[^\n]*\n\s*const r = await auReseau\(\(\) => proposerLEnvoi\(devis\.id\)\);/);
  assert.match(ecran, /key=\{email\.ouverture\}/);
  assert.match(ecran, /email=\{email\.saisi\}/);
  assert.match(ecran, /avisEmail=\{email\.avis\}/);
});

function rendreEmail(signatureAvance: string | null) {
  return renderToStaticMarkup(
    createElement(FormulaireEmail, {
      valeurs: { a: "essai@exemple.ch", objet: "Devis n° 2026-001 – Balcons", message: "Bonjour,\n\nPour consulter et accepter ce devis en ligne : [lien d'acceptation]", avance: true },
      onChanger: () => {},
      signatureAvance,
      jour: "17 novembre 2026",
    }),
  );
}

test("envoi réglé : le formulaire de l'e-mail s'affiche (à qui, objet, message, date), et son pied (un seul envoi)", () => {
  const html = rendreEmail("Fabrice Exemple");
  assert.match(html, /value="essai@exemple\.ch"/);
  assert.match(html, /Devis n° 2026-001 – Balcons/);
  assert.match(html, /\[lien d(&#x27;|')acceptation\]/);
  assert.match(html, /Signer d(&#x27;|')avance au nom de Fabrice Exemple/);
  assert.match(html, /daté du jour où il part : <b>17 novembre 2026<\/b>/);
  assert.doesNotMatch(rendreEmail(null), /Signer d/);
  const pied = renderToStaticMarkup(createElement(PiedEmail, { valeurs: { a: "essai@exemple.ch", objet: "x", message: "y", avance: false }, erreur: null, enCours: false, onEnvoyer: () => {} }));
  assert.match(pied, /Envoyer l(&#x27;|')e-mail/);
  assert.match(pied, /Un seul e-mail part/);
  assert.doesNotMatch(pied, /disabled=""/);
});

test("le choix de la manière : « Par e-mail » quand l'envoi est réglé ; sinon où le régler (la fiche v4), sans faux bouton", () => {
  const choix = (expediteur: string | null) =>
    renderToStaticMarkup(createElement(ChoixDeLaManiere, { expediteur, emailClient: "essai@exemple.ch", entreprise: "FS Carrelage", companyId: "c1", quoteId: "q1", jour: "17 novembre 2026", onChoisir: () => {} }));
  assert.match(choix("devis@exemple.ch"), /Par e-mail, avec un lien pour signer/);
  const pasRegle = choix(null);
  assert.match(pasRegle, /Par e-mail : pas encore réglé/);
  assert.match(pasRegle, /href="\/entreprises\/c1#envoi"/);
  assert.match(pasRegle, /Par un lien à partager/);
  assert.match(pasRegle, /Remis en main propre/);
});

test("depuis les écrans du devis, aucun lien vers l'ancienne page du devis ; « Voir comme le client » y ramène par lienDuDevis", () => {
  const racine = fileURLToPath(new URL("../../../../../../", import.meta.url));
  const fichiers = [
    "app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/ecran-devis.tsx",
    "app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/envoi.tsx",
    "app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/envoi-vues.tsx",
    "app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/pour-ce-devis.tsx",
    "app/(app)/(plein-ecran)/chantiers/devis/nouveau/formulaire.tsx",
    "app/(app)/_carnet/fiche-client.tsx",
    "app/(app)/_carnet/carnet.tsx",
    "app/(app)/(coque)/_aujourdhui/vos-devis.tsx",
  ];
  for (const f of fichiers) {
    const texte = readFileSync(`${racine}${f}`, "utf8").replace(/^import .*$/gm, "");
    assert.doesNotMatch(texte, /\/entreprises\/\$\{[^}]+\}\/devis\/\$\{/, f);
    assert.doesNotMatch(texte, /href=\{?["`]\/(suivi|a-valider)/, f);
  }
  const apercu = readFileSync(`${racine}app/apercu/devis/[quoteId]/page.tsx`, "utf8");
  assert.match(apercu, /<ButtonLink href=\{lienDuDevis\(quoteId\)\}/);
});

test("signé sur le papier, remis en cours, fonctions revenues de l'ancienne page : chacune a sa place", () => {
  const envoi = readFileSync(fileURLToPath(new URL("./envoi.tsx", import.meta.url)), "utf8");
  const suivi = readFileSync(fileURLToPath(new URL("./suivi.tsx", import.meta.url)), "utf8");
  // « Remis en main propre » : « Il l'a déjà signé sur le papier » dans « Chez le client » et dans le menu.
  assert.match(envoi, /devis\.sentChannel === "main_propre" && !devis\.acceptedAt[^\n]*\n[^\n]*\n[^\n]*onClick=\{onSignePapier\}/);
  assert.match(ecran, /titre="Il l'a déjà signé sur le papier"/);
  assert.match(suivi, /noterSigneSurPapier\(devis\.id, \{ date, montant: montant\.trim\(\) \|\| null \}\)/);
  // « Le remettre en cours » : tout devis perdu non signé, envoyé ou pas, par l'action du serveur.
  assert.match(ecran, /remettre=\{!devis\.acceptedAt \? abandon\.remettre : null\}/);
  assert.match(envoi, /remettreLeDevisEnCours\(devis\.id\)/);
  assert.doesNotMatch(envoi, /updateQuoteOutcome/);
  // Joindre des plans (menu, « Ce que l'IA a compris » et sous les postes), tout enregistré d'abord ; PDF signé ; notes internes ;
  // lieu ; autres entreprises.
  assert.equal((ecran.match(/apresEnregistrement\(\(\) => setPanneau\("plans"\)\)/g) ?? []).length, 3);
  assert.match(suivi, /joindreDesPlans\(devis\.id, \{ version: version\(\), folder: dossier/);
  assert.match(ecran, /\/api\/devis\/\$\{devis\.id\}\/pdf-signe/);
  assert.match(ecran, /<RepliSuivi devis=\{devis\} \/>/);
  assert.match(ecran, /<LieuDesTravaux devis=\{devis\} verrouille=\{verrouille\} \/>/);
  assert.match(ecran, /<AutresEntreprises devis=\{devis\} \/>/);
  assert.match(envoi, /PDF téléchargé/);
});

test("mineurs : poste neuf commencé protégé en quittant, pas de pile de postes vides, boutons de 44 px, barre qui dit TVA comprise", () => {
  const pour = readFileSync(fileURLToPath(new URL("./pour-ce-devis.tsx", import.meta.url)), "utf8");
  // Quitter par un lien de l'application avec un poste neuf incomplet : on demande (le rechargement, lui, par beforeunload).
  assert.match(ecran, /document\.addEventListener\("click", lien, true\)/);
  assert.match(ecran, /window\.confirm\(`Le poste \$\{i \+ 1\} n'est pas complet/);
  // « Ajouter un poste » retourne au poste neuf vide déjà là ; refermé vide, il s'en va.
  assert.match(ecran, /if \(vide\) return setOuvert\(\{ cle: vide\.cle, prix: false \}\);/);
  assert.match(ecran, /setPostes\(\(liste\) => liste\.filter\(\(x\) => x\.cle !== p\.cle\)\)/);
  // « Réessayer » et « Recharger » : de vrais boutons du kit (48 px), sous le texte ; « Recharger » seulement pour un conflit.
  assert.equal((ecran.match(/<Bouton variante="secondaire" taille="compacte" onClick=\{on(Reessayer|Recharger)\}>\n\s*(Réessayer|Recharger)/g) ?? []).length, 2);
  assert.match(ecran, /etat\.sorte === "conflit" && \(\n\s*<Bouton variante="secondaire" taille="compacte" onClick=\{onRecharger\}>/);
  // Prix manquant : le montant de la barre dit « TVA comprise ».
  assert.match(ecran, /TVA comprise\n\s*<span className="block font-semibold text-presse">\{manquants === 1 \? "Il manque 1 prix"/);
  // « Pour ce devis » refermé après une frappe : enregistré, pas perdu en silence (après un refus : voir plus bas).
  assert.match(pour, /onFermer=\{fermer\}/);
});

test("abandonner un devis pas encore envoyé : proposé dans « ⋯ », dit « Abandonné : classé perdu », et « Le remettre en cours » le ramène", async () => {
  const { phrasePerdu } = await import("@/quotes/etat-devis");
  assert.match(ecran, /\(etat === "a_finir" \|\| etat === "envoye" \|\| etat === "a_relancer"\) && !envoi\.enSuspens && \(\n\s*<Option icone=\{Archive\} titre="Abandonner ce devis"/);
  assert.equal(phrasePerdu(false, "Projet arrêté"), "Abandonné : classé perdu. Raison : Projet arrêté.");
  // Le bouton de la barre d'un devis perdu jamais parti (sentAt nul) : il n'attend plus l'envoi.
  assert.doesNotMatch(ecran, /remettre=\{devis\.sentAt \?/);
});

test("un devis vide ou qui n'a que des options : la barre propose « Ajouter un poste », jamais « Envoyer au client » (YZ018)", async () => {
  const { sansPoste } = await import("@/quotes/garde-envoi");
  // La même règle que le serveur : vide, ou seulement des options.
  assert.match(ecran, /const sansPosteDeBase = postes\.every\(\(p\) => p\.option\);/);
  assert.equal(sansPoste([]), true);
  assert.equal(sansPoste([{ designation: "Option", quantity: 1, unit: null, unit_price: 10, total: 10, option: true }]), true);
  assert.match(ecran, /if \(sansPoste\)\n\s*return \(\n\s*<Bouton icone=\{Plus\} onClick=\{ajouter\}[^>]*>\n\s*Ajouter un poste/);
  assert.match(ecran, /Seulement des options : ajoutez un poste au devis de base pour pouvoir l'envoyer\./);
});

test("signé sur papier : « Signé sur papier le … », verrouillé, « En faire une copie », jamais « Supprimer » ; les refus du serveur s'affichent", () => {
  const suivi = readFileSync(fileURLToPath(new URL("./suivi.tsx", import.meta.url)), "utf8");
  const page = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf8");
  assert.match(page, /signePapierLe: q\.signed_on_paper_on/);
  // Le jour, puis le montant final quand il a été noté (2e passage au navigateur : il ne se lisait que dans « Notes internes »).
  assert.match(ecran, /`Signé sur papier le \$\{longDate\(devis\.signePapierLe\)\}\$\{devis\.outcomeAmount != null \? `, montant final CHF/);
  // Verrouillé comme tout devis signé (outcome « gagne » : etat « signe »), copie dans la barre, pas de suppression.
  assert.match(ecran, /const verrouille = etat === "signe"/);
  // Sans icône dans la barre : au téléphone, à côté d'un total à quatre chiffres, le bouton débordait de 22 px.
  assert.match(ecran, /if \(etat === "signe"\) \{\n\s*return \(\n\s*<Bouton variante="secondaire" enCours=\{enCours\} onClick=\{copier\}[^>]*>\n\s*En faire une copie/);
  assert.match(ecran, /\{devis\.supprimable && <Option icone=\{Trash2\} titre="Supprimer ce devis"/);
  // Le refus en clair du serveur (pas prêt, date future ou avant le devis, déjà signé) reste dans la feuille.
  assert.match(suivi, /if \(r\.error\) return setErreur\(r\.error\);\n\s*onFermer\(\);/);
  assert.match(suivi, /min=\{devis\.creeLe\} max=\{aujourdhui\}/);
  assert.match(suivi, /noterLeSuivi\(devis\.id, patch\)/);
});

test("le rond retour d'un devis ramène d'où l'on vient (recherche rapide, Aujourd'hui, À valider, Suivi), sinon au chantier", async () => {
  const { retourDuDevis } = await import("./cle");
  const projet = { id: "p1", titre: "Bex, VD" };
  assert.deepEqual(retourDuDevis("recherche", projet), { href: "/chercher", label: "la recherche", arriere: true, marque: "recherche:retour" });
  assert.equal(retourDuDevis("accueil", projet).href, "/");
  assert.equal(retourDuDevis("a-valider", null).href, "/lettres-et-offres");
  assert.equal(retourDuDevis("suivi", null).href, "/chantiers?etape=devis");
  assert.equal(retourDuDevis(null, projet).href, "/chantiers/p1");
  assert.equal(retourDuDevis("inconnu", null).href, "/chantiers?etape=devis");
  assert.match(ecran, /const retour = retourDuDevis\(depuis, devis\.projet\);/);
});

test("« Je ne sais pas » retire la question tout de suite, sans « Ce devis est chez le client » ni rechargement ; l'empreinte va au serveur", () => {
  const page = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf8");
  const actions = readFileSync(fileURLToPath(new URL("./actions.ts", import.meta.url)), "utf8");
  assert.match(ecran, /\(choix === null \? \(geste: \(\) => void\) => !verrouille && geste\(\) : modifier\)/);
  assert.match(ecran, /const r = await auReseau\(\(\) => ignorerLaQuestion\(devis\.id, \{ version: enr\.version, poste \}\)\);\n\s*if \(r\.error\) return montrer\(r\.error\);\n\s*enr\.ecritAilleurs\(r\);/);
  assert.match(ecran, /setPostes\(\(liste\) => liste\.map\(\(x\) => \(x\.origin === rang \? \{ \.\.\.x, question: null \} : x\)\)\);/);
  assert.doesNotMatch(ecran, /executer\([^)]*ignorerLaQuestion/);
  // L'empreinte : lue par la page, envoyée avec chaque enregistrement, rendue par saveQuote et la bibliothèque.
  assert.match(page, /empreinte: empreinteDesPostes\(q\.positions\)/);
  assert.match(ecran, /if \(empreinte\) fd\.set\("empreinte", empreinte\);/);
  assert.match(actions, /empreinte: r\.empreinte/);
  assert.match(ecran, /apresBibliotheque=\{\(r\) => \{\n[^\n]*\n\s*enr\.ecritAilleurs\(r\);/);
});

test("joindre des plans : un envoi raté (un fichier, ou la lecture refusée) retire les plans déjà déposés de son dossier", () => {
  const suivi = readFileSync(fileURLToPath(new URL("./suivi.tsx", import.meta.url)), "utf8");
  assert.match(suivi, /retirerLesPlansRates\(devis\.companyId, dossier\)/);
  assert.match(suivi, /if \(r\.error\) \{\n[^\n]*\n[^\n]*\n\s*await nettoyer\(dossier\);/);
  assert.match(suivi, /if \(e\) await nettoyer\(dossier\);/);
});

test("« Pour ce devis » : refermer enregistre ; refusé à la fermeture, la feuille se rouvre, la saisie intacte et le refus affiché", async () => {
  const pour = readFileSync(fileURLToPath(new URL("./pour-ce-devis.tsx", import.meta.url)), "utf8");
  const { aLaFermeture, refusAffiche, NON_GARDES } = await import("./pour-ce-devis-regles");
  // Ce que fait ✕ (comme Échap ou le voile).
  assert.equal(aLaFermeture({ change: false, refusee: false }), "fermer");
  assert.equal(aLaFermeture({ change: true, refusee: false }), "enregistrer");
  assert.equal(aLaFermeture({ change: true, refusee: true }), "fermer_sans_garder");
  // Rabais de 150 %, « C'est noté » refusé : le refus vaut pour cette saisie ; corrigée en 15 %, il s'efface et ✕ enregistre.
  const refus = { texte: "Un rabais ne dépasse pas 100 %.", saisie: JSON.stringify(["pourcent", "150"]) };
  assert.equal(refusAffiche(refus, JSON.stringify(["pourcent", "150"])), "Un rabais ne dépasse pas 100 %.");
  assert.equal(refusAffiche(refus, JSON.stringify(["pourcent", "15"])), null);
  assert.equal(aLaFermeture({ change: true, refusee: refusAffiche(refus, JSON.stringify(["pourcent", "15"])) !== null }), "enregistrer");
  assert.equal(NON_GARDES, "Changements non gardés : le devis reste comme avant.");
  // ✕ a déjà fermé la fenêtre native : cachée pendant l'enregistrement qu'il lance, elle se rouvre sur un refus.
  assert.match(pour, /ouvert=\{ouvert && !cachee\}/);
  assert.match(pour, /setCachee\(true\);\n\s*enregistrer\(true\);/);
  assert.match(pour, /if \(e\) \{\n\s*setRefus\(\{ texte: e, saisie: envoyee \}\);\n[^\n]*\n\s*if \(depuisFermeture\) setCachee\(false\);/);
  // Sans garder (✕ sur la saisie refusée, ou le bouton) : la page le dit.
  assert.match(pour, /if \(geste === "fermer_sans_garder"\) \{\n\s*montrer\(NON_GARDES\);/);
  assert.match(pour, /montrer\(NON_GARDES\);\n\s*onFermer\(\);\n\s*\}\}\n\s*>\n\s*Ne pas garder ces changements/);
  // Monté à chaque ouverture : ce qui n'a pas été gardé ne revient pas à la prochaine.
  assert.match(ecran, /\{panneau === "pour_ce_devis" && <PanneauPourCeDevis ouvert/);
});

// Contrôle d'ensemble (G10) : chaque ligne de « Pour ce devis » ouvre le panneau sur sa partie.
test("« Pour ce devis » : Introduction, Rabais et Conditions ouvrent chacune le panneau sur leur partie", () => {
  const pour = readFileSync(fileURLToPath(new URL("./pour-ce-devis.tsx", import.meta.url)), "utf8");
  for (const partie of ["introduction", "rabais", "conditions"]) assert.match(pour, new RegExp(`onClick=\\{ouvrir\\("${partie}"\\)\\}`));
  assert.match(pour, /\(partie === "introduction" \? partieIntroduction : partieConditions\)\.current\?\.scrollIntoView\(\{ block: "start" \}\)/);
  assert.match(ecran, /partie=\{partiePourCeDevis\} \/>\}/);
});

test("« Corriger, puis le renvoyer » : la seconde tentative (donner le prix, retirer, en faire une option) dit aussi une coupure du réseau", async () => {
  const { auReseau, SANS_RESEAU } = await import("@/lib/au-reseau");
  assert.match(ecran, /void auReseau\(\(\) => action\(true\)\)\.then\(\(r2\) => \(r2\.error \? montrer\(r2\.error\) : succes\(r2\)\)\);/);
  assert.doesNotMatch(ecran, /void action\(true\)/);
  // Ce qu'elle rend alors : le refus dit sur place, pas une page d'erreur.
  const coupe = async (): Promise<{ error?: string }> => {
    throw new TypeError("Failed to fetch");
  };
  assert.deepEqual(await auReseau(coupe), { error: SANS_RESEAU });
});

test("un enregistrement en quittant qui échoue : noté dans la session, dit par la page suivante (PerteDite dans la mise en page)", () => {
  const miseEnPage = readFileSync(fileURLToPath(new URL("../../../../layout.tsx", import.meta.url)), "utf8");
  assert.match(ecran, /void enr\.maintenant\(\)\.then\(\(ok\) => \{\n\s*if \(!ok && enr\.aEnregistrer\(\)\) noterLaPerte\(window\.sessionStorage, \{ id: devis\.id, numero: devis\.numero \}\);/);
  assert.match(miseEnPage, /<PerteDite \/>/);
});

test("moins d'appuis : Entrée passe au champ suivant puis au poste suivant, l'unité suit, l'e-mail s'ouvre droit quand tout est là", () => {
  const poste = readFileSync(fileURLToPath(new URL("./panneau-poste.tsx", import.meta.url)), "utf8");
  const envoi = readFileSync(fileURLToPath(new URL("./envoi.tsx", import.meta.url)), "utf8");
  // Désignation → quantité → prix → poste suivant, au clavier (Maj+Entrée garde le retour à la ligne).
  assert.match(poste, /if \(e\.key === "Enter" && !e\.shiftKey && !e\.nativeEvent\.isComposing\) \{\n\s*e\.preventDefault\(\);\n\s*setPropositions\(\[\]\);\n\s*quantiteRef\.current\?\.focus\(\);/);
  assert.match(poste, /if \(poste\.prix\.trim\(\)\) onSuivant\(\);\n\s*else prixRef\.current\?\.focus\(\);/);
  assert.equal((poste.match(/enterKeyHint="next"/g) ?? []).length, 3);
  // Le panneau reste ouvert d'un poste au suivant : le curseur va à la désignation du poste neuf (ou au prix qui manque).
  assert.match(poste, /const cible = focaliserPrix \? "prix" : designation \? null : "designation";/);
  assert.match(poste, /\}, \[ouvert, cle, cible\]\);/);
  // Le prix demandé avant l'envoi se donne par « OK » du clavier.
  assert.match(envoi, /enterKeyHint="done"\n[\s\S]{0,200}if \(prix\.trim\(\) && !enCours\) donner\(\);/);
  // Un poste neuf reprend l'unité du précédent.
  assert.match(ecran, /const p = \{ \.\.\.posteVide\(\), unite: dernier\?\.unite \?\? "", uniteReprise: Boolean\(dernier\?\.unite\) \};/);
  // L'envoi s'ouvre droit sur l'e-mail quand le client a un e-mail valable et que l'envoi est réglé ; « Autre manière » ramène
  // au choix ; « Envoyer l'e-mail » reste la confirmation, le prix manquant reste demandé avant.
  assert.match(ecran, /vueDEnvoi\(\{ renvoi: modifie, dernierEnvoi: devis\.sentChannel, expediteur: Boolean\(envoi\.expediteur\), emailValable: ESTCOURRIEL\.test\(rempli\.saisi\.a\.trim\(\)\) \}\)/);
  assert.match(ecran, /vueInitiale=\{email\.vue\}/);
  // Toujours un chemin vers le choix (vu au navigateur) : l'e-mail proposé d'office ou choisi.
  assert.match(envoi, /onAutreManiere=\{\(\) => setVue\("maniere"\)\}/);
  assert.match(ecran, /if \(premierSansPrix\(postes\)\) return setPanneau\("prix"\);/);
  const html = renderToStaticMarkup(
    createElement(FormulaireEmail, { valeurs: { a: "essai@exemple.ch", objet: "o", message: "m", avance: false }, onChanger: () => {}, signatureAvance: null, jour: "17 novembre 2026", onAutreManiere: () => {} }),
  );
  assert.match(html, /Autre manière : un lien, en main propre/);
  assert.doesNotMatch(rendreEmail(null), /Autre manière/);
});

test("signé sur papier : « Le PDF remis au client » s'il est parti par l'application, sinon « Le PDF du devis », jamais « PDF signé »", async () => {
  const { lignePdf } = await import("./cle");
  assert.equal(lignePdf({ signePapierLe: "2026-11-17", sentAt: "2026-11-16T09:00:00Z" }).titre, "Le PDF remis au client");
  assert.equal(lignePdf({ signePapierLe: "2026-11-17", sentAt: null }).titre, "Le PDF du devis");
  assert.equal(lignePdf({ signePapierLe: null, sentAt: null }).titre, "Télécharger le PDF");
  assert.match(ecran, /<Option icone=\{FileDown\} \{\.\.\.lignePdf\(devis\)\}/);
  // Le PDF signé en ligne reste réservé au devis signé en ligne.
  assert.match(ecran, /\{devis\.signe && devis\.acceptedAt && \(\n\s*<Option icone=\{FileSignature\} titre="Télécharger le PDF signé"/);
});

test("« Remis en main propre » reste proposé quand l'e-mail de l'entreprise est réglé ; l'écran n'ajoute aucun refus à lui", () => {
  const envoi = readFileSync(fileURLToPath(new URL("./envoi.tsx", import.meta.url)), "utf8");
  const html = renderToStaticMarkup(
    createElement(ChoixDeLaManiere, { expediteur: "devis@exemple.ch", emailClient: "essai@exemple.ch", entreprise: "FS Carrelage", companyId: "c1", quoteId: "q1", jour: "17 novembre 2026", onChoisir: () => {} }),
  );
  assert.match(html, /Remis en main propre/);
  assert.match(html, /Par e-mail, avec un lien pour signer/);
  // Seul le refus rendu par le serveur s'affiche (aucune règle locale), et le panneau, remonté à chaque ouverture, n'en garde
  // aucun d'avant.
  assert.match(envoi, /const r = await auReseau\(\(\) => markQuoteSentAction\(devis\.id, version\(\)\), SANS_RESEAU_ENVOI\);\n\s*gerer\(r,/);
  assert.match(ecran, /key=\{email\.ouverture\}/);
});

test("« Pour ce devis » : un rabais en pour cent vaut aussi pour les options cochées, la règle est dite (décision du 17.11.2026)", () => {
  const pour = readFileSync(fileURLToPath(new URL("./pour-ce-devis.tsx", import.meta.url)), "utf8");
  assert.match(pour, /export const RABAIS_ET_OPTIONS = "Un rabais en pour cent s'applique aussi aux options que le client coche ; c'est écrit sur son devis\.";/);
  assert.match(pour, /\{sorte === "pourcent" && options && \(\n\s*<p[^>]*>\n[^\n]*\n\s*\{RABAIS_ET_OPTIONS\}/);
  assert.doesNotMatch(pour, /À vous de dire si cela vous convient/);
});

test("un devis parti chez le client ne se supprime plus : « Abandonner ce devis » ; un refus du serveur se dit et mène à l'abandon", () => {
  assert.match(ecran, /\{devis\.supprimable && <Option icone=\{Trash2\} titre="Supprimer ce devis"/);
  assert.match(ecran, /\(etat === "a_finir" \|\| etat === "envoye" \|\| etat === "a_relancer"\) && !envoi\.enSuspens && \(\n\s*<Option icone=\{Archive\} titre="Abandonner ce devis"/);
  assert.match(ecran, /montrer\(r\.error\);\n\s*if \(\/abandonnez-le\/i\.test\(r\.error\)\) setPanneau\("abandon"\);/);
});

test("« Supprimer ce devis » seulement pour un devis jamais envoyé, par la même règle et la même donnée que le serveur (YZ019)", async () => {
  const { refusSuppression, DEVIS_ENVOYE_SUPPRESSION } = await import("@/quotes/garde-envoi");
  const page = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf8");
  assert.match(page, /supabase\.from\("quote_envois"\)\.select\("id", \{ count: "exact", head: true \}\)\.eq\("quote_id", q\.id\)/);
  assert.match(page, /supprimable: !journal\.error && refusSuppression\(q, \(journal\.count \?\? 0\) > 0\) === null/);
  assert.match(ecran, /\{devis\.supprimable && <Option icone=\{Trash2\} titre="Supprimer ce devis"/);
  const jamais = { accepted_at: null, signed_on_paper_on: null, outcome: null, sent_at: null };
  assert.equal(refusSuppression(jamais, false), null);
  // Parti un jour sans sent_at (envoi remis à zéro) : le journal suffit, pas de « Supprimer ».
  assert.equal(refusSuppression(jamais, true), DEVIS_ENVOYE_SUPPRESSION);
  assert.equal(refusSuppression({ ...jamais, sent_at: "2026-11-16T09:00:00Z" }, false), DEVIS_ENVOYE_SUPPRESSION);
});

test("après la fusion du lot 4 (refonte-v4) : les écrans du devis dans les pages communes n'ont pas reculé", () => {
  const lire = (chemin: string) => readFileSync(fileURLToPath(new URL(chemin, import.meta.url)), "utf8");
  const chantier = lire("../../[id]/page.tsx");
  const chantiers = lire("../../../../(coque)/chantiers/page.tsx");
  const listes = lire("../../../../(coque)/chantiers/listes.tsx");
  // La page d'un chantier : ses devis avec les mots des listes, chacun ouvre la page v4 ; et le lot 4 y est (hors liste).
  assert.match(chantier, /STATUT_DEVIS\(q, jour\)/);
  assert.match(chantier, /href=\{lienDuDevis\(q\.id\)\}/);
  assert.match(chantier, /phraseHorsListe\(/);
  // Chantiers : la liste d'une commune répond avant tout (lot 7a), puis l'étape Devis et ses nombres.
  assert.ok(chantiers.indexOf("if (communeVue)") < chantiers.indexOf("lireLesDevisParEtat("));
  assert.match(chantiers, /phraseDesNombresDevis\(c\.etapes\.devis, tousLesDevis\(/);
  assert.match(listes, /\$\{formatChf\(l\.montantTTC\)\} TVA comprise/);
});

test("le montant final dit d'où il vient (« saisi le … », « repris du total envoyé », « d'avant : vérifiez-le ») ; sans la trace en base, rien", async () => {
  const { origineDuMontant } = await import("./cle");
  const page = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf8");
  const suivi = readFileSync(fileURLToPath(new URL("./suivi.tsx", import.meta.url)), "utf8");
  assert.equal(origineDuMontant("saisi", "2026-11-17T10:00:00Z"), "Saisi le 17 novembre 2026.");
  assert.equal(origineDuMontant("envoi", null), "Repris du total envoyé.");
  assert.equal(origineDuMontant("avant", null), "Repris d'avant la mise à jour : vérifiez-le.");
  assert.equal(origineDuMontant(null, null), null);
  // Lue par lireSuivi, qui se passe des colonnes tant que la migration n'est pas appliquée ; une erreur ne casse pas la page.
  assert.match(page, /lireSuivi\(supabase, q\.id\)\.catch\(\(\) => null\)/);
  assert.match(page, /origineMontant: suivi\?\.origineMontant \?\? null/);
  assert.match(suivi, /origineDuMontant\(devis\.origineMontant, devis\.montantSaisiLe\)/);
});

test("le refus d'un prix trop élevé s'affiche sous le champ du prix", () => {
  const poste = readFileSync(fileURLToPath(new URL("./panneau-poste.tsx", import.meta.url)), "utf8");
  assert.match(poste, /\{refusDuPrix\(poste\) && \(\n\s*<p id="poste-prix-refus" role="alert"[^>]*>\n\s*\{refusDuPrix\(poste\)\}/);
});

test("le chantier : la règle de ce que lit le client (chantierEcrit) ; sans chantier indiqué, la carte dit qu'il n'en lira pas", async () => {
  const { chantierEcrit } = await import("@/quotes/chantier-ecrit");
  const { LE_CLIENT_NE_LIRA_PAS } = await import("./cle");
  assert.equal(chantierEcrit("[Essai] Marie Exemple", "[Essai] Marie Exemple"), null);
  assert.equal(chantierEcrit("Villa Dupont, Pully", "[Essai] Marie Exemple"), "Villa Dupont, Pully");
  assert.match(ecran, /const ecrit = chantierEcrit\(titre, client\.nom\);/);
  assert.match(ecran, /Pas de chantier indiqué<\/span>\n\s*<span className="block text-second text-encre-2">\{LE_CLIENT_NE_LIRA_PAS\}/);
  assert.match(LE_CLIENT_NE_LIRA_PAS, /^Le client ne lira pas de ligne « Chantier »\./);
  assert.doesNotMatch(ecran, /Chantier au nom du client|"Chantier à indiquer"/);
  assert.match(ecran, /const lieu = devis\.projet\?\.commune \?\? devis\.projet\?\.titre \?\? \(nomLu \? chantierEcrit\(titre, client\.nom\) : null\);/);
});

test("retouches de l'ergonome : phrases du patron, 44 px, unité reprise dite, option en gris, plus de « Facture d'acompte »", () => {
  const lire = (c: string) => readFileSync(fileURLToPath(new URL(c, import.meta.url)), "utf8");
  const poste = lire("./panneau-poste.tsx");
  const envoi = lire("./envoi.tsx");
  const vues = lire("./envoi-vues.tsx");
  const suivi = lire("./suivi.tsx");
  const formulaire = lire("../nouveau/formulaire.tsx");
  assert.match(poste, /placeholder="ex\. 20"/);
  assert.match(poste, /aide="Parlez, le texte s'écrit\."\n\s*classeBouton="h-11"/);
  assert.match(poste, /min-h-12 min-w-12 rounded-full/);
  assert.match(poste, /Reprise du poste précédent : \{uniteEnClair\(poste\.unite\)\}\./);
  assert.match(poste, /Pas comptée dans le total : le client la choisit s&apos;il la veut\. Elle doit avoir un prix\./);
  assert.match(poste, /Prix CHF\{poste\.unite \? ` \$\{parUnite\(poste\.unite\)\}` : ""\}/);
  // parUnite vit dans postes.ts (module pur, repris aussi par la relecture de « Modifier avec l'IA ») ; panneau-poste la reprend.
  assert.match(lire("./postes.ts"), /pce: "la pièce"/);
  assert.match(poste, /export \{ parUnite \};/);
  assert.match(envoi, /Remettez-le, puis touchez « Je l&apos;ai remis » : l&apos;application vous rappellera de le relancer\./);
  assert.match(envoi, /<Bouton large onClick=\{fermer\}>\n\s*Fermer/);
  assert.doesNotMatch(envoi, /C&apos;est envoyé/);
  assert.match(vues, /Laissez « \[lien d'acceptation\] » : il sera remplacé par le lien du client\./);
  assert.match(vues, /Rien n'est envoyé, et votre visite ne compte pas comme une ouverture\./);
  assert.match(suivi, /apercu=\{devis\.outcomeNote \? "1 note" : undefined\}/);
  assert.match(formulaire, /Client de votre carnet : ce devis ira sur sa fiche\./);
  assert.doesNotMatch(ecran, /<Carte titre="Facture d'acompte">/);
  assert.match(ecran, /\{poste\.option && <span className="mb-0\.5 block text-second font-semibold text-encre-2">option<\/span>\}/);
});

test("prix manquant réglé : l'envoi reprend de lui-même une fois le devis relu, seulement si le patron n'a rien touché d'autre", async () => {
  const { repriseDeLEnvoi } = await import("./cle");
  const libre = { libre: true };
  // Avant le geste : version 4. La page relit la 5 et l'écran repart d'elle : l'envoi reprend.
  assert.equal(repriseDeLEnvoi({ avantLeGeste: 4, versionLue: 5, versionEcran: 5, ...libre }), "reprendre");
  // Pas encore relu, ou l'écran pas encore reparti de la nouvelle version : on attend.
  assert.equal(repriseDeLEnvoi({ avantLeGeste: 4, versionLue: 4, versionEcran: 4, ...libre }), "attendre");
  assert.equal(repriseDeLEnvoi({ avantLeGeste: 4, versionLue: 5, versionEcran: 4, ...libre }), "attendre");
  // Aucun geste en attente : rien.
  assert.equal(repriseDeLEnvoi({ avantLeGeste: null, versionLue: 9, versionEcran: 9, ...libre }), "attendre");
  // Relu tard, le patron a ouvert autre chose ou tape encore : l'envoi ne s'ouvre pas par-dessus, la reprise est oubliée.
  assert.equal(repriseDeLEnvoi({ avantLeGeste: 4, versionLue: 5, versionEcran: 5, libre: false }), "abandonner");
  assert.match(ecran, /libre: panneau === null && ouvert === null && enr\.toutEnregistre\(\),/);
  assert.match(ecran, /if \(suite === "reprendre"\) setAReprendre\(true\);/);
  assert.match(ecran, /apres=\{\(message\) => \{\n[^\n]*\n\s*repriseApres\.current = enr\.version;\n\s*apres\(message\);/);
});

test("renvoyer après une correction : la manière du dernier envoi est proposée d'office, « Autre manière » ramène au choix", async () => {
  const { vueDEnvoi } = await import("./cle");
  const base = { renvoi: true, expediteur: true, emailValable: true };
  assert.equal(vueDEnvoi({ ...base, dernierEnvoi: "lien" }), "lien");
  assert.equal(vueDEnvoi({ ...base, dernierEnvoi: "main_propre" }), "main_propre");
  assert.equal(vueDEnvoi({ ...base, dernierEnvoi: "email" }), "email");
  assert.equal(vueDEnvoi({ ...base, dernierEnvoi: "email", expediteur: false }), "maniere");
  // Un premier envoi : l'e-mail quand il est possible, sinon le choix.
  assert.equal(vueDEnvoi({ renvoi: false, dernierEnvoi: null, expediteur: true, emailValable: true }), "email");
  assert.equal(vueDEnvoi({ renvoi: false, dernierEnvoi: null, expediteur: true, emailValable: false }), "maniere");
  const envoi = readFileSync(fileURLToPath(new URL("./envoi.tsx", import.meta.url)), "utf8");
  assert.match(envoi, /<AutreManiere avant=\{vueInitiale === "lien" \? "Comme la dernière fois : par un lien\." : null\}/);
  assert.match(envoi, /<AutreManiere avant=\{vueInitiale === "lien" \? "Comme la dernière fois : par un lien\." : null\}/);
});

test("mineurs : une copie dit d'où elle vient, « Poste retiré » se défait, l'abandon garde son « Annuler » 20 s", () => {
  const page = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf8");
  const envoi = readFileSync(fileURLToPath(new URL("./envoi.tsx", import.meta.url)), "utf8");
  assert.match(page, /q\.copied_from \? supabase\.from\("quotes"\)\.select\("id, number"\)\.eq\("id", q\.copied_from\)\.maybeSingle\(\)/);
  assert.match(ecran, /Copie du devis\{" "\}\n\s*<a href=\{lienDuDevis\(devis\.copieDe\.id\)\}/);
  assert.match(envoi, /duree: 20000,\n\s*partAuToucher: false,\n\s*annuler: async \(\) => \{\n\s*const u = await auReseau\(\(\) => annulerLAbandonDuDevis/);
});

test("une question du client attend : la règle et la phrase du développeur (question-attente.ts), le bouton « Répondre »", () => {
  const page = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf8");
  const cle = readFileSync(fileURLToPath(new URL("./cle.ts", import.meta.url)), "utf8");
  // Une seule règle : celle des listes ; l'état du devis la prend en compte (plus « à relancer »).
  assert.match(page, /const questionAttente = questionQuiAttend\(messages\);/);
  assert.match(page, /questionEnAttente: questionAttente !== null/);
  assert.match(page, /phrase: phraseQuestionQuiAttend\(questionAttente, todayZurich\(\)\)/);
  assert.doesNotMatch(cle, /export function questionQuiAttend/);
  // Une seule phrase : celle du développeur, dans l'en-tête ; « Répondre » remplace « Relancer ».
  assert.match(ecran, /return question\.phrase;/);
  assert.match(ecran, /repondre=\{question \? allerALaQuestion : null\}/);
  assert.match(ecran, /if \(repondre && \(etat === "envoye" \|\| etat === "a_relancer"\)\) \{\n\s*return \(\n\s*<Bouton icone=\{MessageCircle\} onClick=\{repondre\}[^>]*>\n\s*Répondre/);
});

test("listes, fiche du client et accueil : le chantier tapé (l.chantier), et une seule ligne d'accueil par devis à question", () => {
  const listes = readFileSync(fileURLToPath(new URL("../../../../(coque)/chantiers/listes.tsx", import.meta.url)), "utf8");
  const vosDevis = readFileSync(fileURLToPath(new URL("../../../../(coque)/_aujourdhui/vos-devis.tsx", import.meta.url)), "utf8");
  assert.match(listes, /const titre = parClient \? \(l\.client \?\? l\.chantier \?\? l\.titre\) : \(l\.chantier \?\? l\.titre\);/);
  assert.doesNotMatch(listes, /l\.lieu \?\? l\.titre/);
  // Une seule règle avec la phrase du matin (lignesDeVosDevis, développeur).
  assert.match(vosDevis, /const \{ enCours, questions, parti, aFinir, aRelancer, total \} = lignesDeVosDevis\(devis\);/);
  assert.doesNotMatch(vosDevis, /sansQuestion/);
});

test("« Annuler » d'un poste retiré le remet tel qu'il était (remettreLePoste), pour tous les postes", () => {
  // Un poste écrit : retirerLePoste rend le jeton d'annulation ; « Annuler » appelle remettreLePoste avec lui.
  assert.match(ecran, /retirerLePoste\(devis\.id, \{ version: enr\.version, poste, confirmeCorrection: confirme \}\)/);
  assert.match(ecran, /const annulation = \(r as \{ annulation\?: string \}\)\.annulation;/);
  assert.match(ecran, /remettreLePoste\(devis\.id, \{ annulation, confirmeCorrection: correctionRef\.current \}\)/);
  // Plus de recréation en poste neuf, plus de cas sans « Annuler ».
  assert.doesNotMatch(ecran, /retraitSeDefait|origin: null, modifie: true \}/);
  // Un poste neuf jamais écrit : retiré de l'écran seul, et « Annuler » le remet tel quel.
  assert.match(ecran, /if \(retire\.origin === null\) \{[\s\S]{0,400}annuler: \(\) => setPostes\(\(liste\) => \[\.\.\.liste\.slice\(0, place\), retire, \.\.\.liste\.slice\(place\)\]\)/);
});

test("« Pas de chantier indiqué » ouvre la fiche sur le champ du chantier, le nom du client sélectionné", () => {
  // Vu au navigateur : la fiche s'ouvrait en haut, le focus sur « Fermer », le chantier caché en bas et prérempli du nom.
  assert.match(ecran, /setVersLeChantier\(true\);\n\s*setPanneau\("client"\);/);
  assert.match(ecran, /setVersLeChantier\(false\);\n\s*setPanneau\("client"\);/);
  assert.match(ecran, /data-autofocus=\{versLeChantier \|\| undefined\}/);
  assert.match(ecran, /if \(versLeChantier && !chantierEcrit\(titre, client\.nom\)\) e\.currentTarget\.select\(\);/);
});

test("le client a déjà écrit (question traitée), puis la relance arrive : « à relancer », jamais « pas de réponse »", () => {
  // Vu au navigateur (passage du 17.11.2026) : après « Question traitée », l'en-tête disait « pas de réponse ».
  assert.match(ecran, /if \(etat === "a_relancer"\) return envoi\.messages\.length > 0 \? `Envoyé le \$\{longDate\(devis\.sentAt\)\} : à relancer\.` : `Envoyé le \$\{longDate\(devis\.sentAt\)\}, pas de réponse : à relancer\.`;/);
});

test("« Annuler » d'un poste retiré passe par l'attente de l'enregistrement (annulerApresEnregistrement)", () => {
  assert.match(ecran, /const u = await annulerApresEnregistrement\(\{\n\s*enregistrer: enregistrerMaintenant,\n\s*remettre: \(\) => auReseau\(\(\) => remettreLePoste\(/);
});

test("accueil : « Est-il parti ? » reste visible même quand une question du client attend (c'est urgent)", () => {
  const vosDevis = readFileSync(fileURLToPath(new URL("../../../../(coque)/_aujourdhui/vos-devis.tsx", import.meta.url)), "utf8");
  assert.match(vosDevis, /lignesDeVosDevis\(devis\)/);
});

test("devis signé : « Début des travaux », par l'action de toujours (setWorksStart), dans les bornes du serveur", async () => {
  const suivi = readFileSync(fileURLToPath(new URL("./suivi.tsx", import.meta.url)), "utf8");
  const page = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf8");
  // L'action est importée d'où elle est (today/actions), pas déplacée ; la carte est la pièce partagée, appelée avec « devis ».
  const carte = readFileSync(fileURLToPath(new URL("../../../../_outils/debut-travaux.tsx", import.meta.url)), "utf8");
  assert.match(carte, /import \{ effacerWorksStart, remettreWorksStart, setWorksStart \} from "@\/today\/actions";/);
  assert.match(carte, /setWorksStart\(kind, id, date\)/);
  assert.match(suivi, /<CarteDebutDesTravaux kind="devis" id=\{devis\.id\}/);
  assert.match(page, /debutTravaux: q\.works_start_on/);
  assert.match(ecran, /\{etat === "signe" && \(\n\s*<div className="flex flex-col gap-3\.5">\n\s*<CarteSignature [^\n]*\n\s*<DebutDesTravaux devis=\{devis\} \/>/);
  // Vu au téléphone : tout en bas, après le client et « Pour ce devis ». Ils viennent juste sous « Signé, donc verrouillé »,
  // avant ce qui se passe chez le client et les postes (et en tête de la colonne de gauche à l'ordinateur).
  // L'ordre au téléphone d'une carte : celui du dernier « max-xl:order-N » écrit avant elle.
  const ordre = (quoi: string) => Number([...ecran.slice(0, ecran.indexOf(quoi)).matchAll(/max-xl:order-(\d+)/g)].at(-1)?.[1]);
  assert.equal(ordre("<CarteSignature"), 3);
  assert.ok(ordre("<CarteSignature") < ordre("<CarteChezLeClient"));
  assert.ok(ecran.indexOf("<CarteSignature") < ecran.indexOf("<CarteLecture"), "à l'ordinateur, en tête de la colonne de gauche");
});

test("« Pour ce devis » sans changement : ✕ comme « C'est noté » ferment sans rien écrire ni dire « Devis mis à jour »", async () => {
  const pour = readFileSync(fileURLToPath(new URL("./pour-ce-devis.tsx", import.meta.url)), "utf8");
  const { aLaFermeture } = await import("./pour-ce-devis-regles");
  assert.equal(aLaFermeture({ change: false, refusee: false }), "fermer");
  assert.match(pour, /function enregistrer\(depuisFermeture = false\) \{\n[^\n]*\n\s*if \(!change\) return onFermer\(\);/);
});

test("après une correction annulée : l'en-tête dit le vrai (lien qui ne vaut plus) sans dire « corrigé » ; seul « Autre manière » est un lien", async () => {
  const { phraseRenvoi } = await import("./cle");
  assert.match(phraseRenvoi(true), /^Corrigé, à renvoyer : l'ancien lien du client ne vaut plus\./);
  assert.equal(phraseRenvoi(false), "Le devis est comme le client l'a reçu, mais son lien ne vaut plus : renvoyez-le.");
  assert.doesNotMatch(phraseRenvoi(false), /orrigé/);
  assert.match(ecran, /if \(modifie\) return phraseRenvoi\(devis\.renvoiCorrige\);/);
  const envoi = readFileSync(fileURLToPath(new URL("./envoi.tsx", import.meta.url)), "utf8");
  assert.match(envoi, /\{avant && <span>\{avant\}<\/span>\}\n\s*<button type="button" onClick=\{onClick\}[^>]*>\n\s*Autre manière\n\s*<\/button>/);
});
