import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { phraseRelanceRetiree, raisonRelanceRetiree, avisDuLien, cleDeLaRelance, ECARTER_RIEN_NE_PART, RELANCE_CHANGEE, relanceChangee, valeursDuServeur, gesteDeLaRelanceDuDevis, LIEN_RETIRE, refusDuDestinataire, remettreLeLien, phraseDeLEnvoi, RENVOI_DOUBLE, REPERE_DU_LIEN, titreDeLaRelance, VueRelance, type EtapeRelance, type RelanceDuDevis } from "./relance-vue";

// La relance d'un devis se relit, se corrige et se valide sur sa page (plus besoin d'« À valider ») : chaque étape se rend
// sans navigateur, et rien ne part sans un geste confirmé.

const relance = (plus: Partial<RelanceDuDevis> = {}): RelanceDuDevis => ({
  id: "f1",
  objet: "Votre devis 2026-004",
  message: "Bonjour,\nAvez-vous pu regarder notre devis ?\n[lien d'acceptation]",
  destinataire: "client@exemple.ch",
  enSuspens: false,
  signature: "Alpha SA\nJean Martin",
  direct: { de: "devis@alpha.ch" },
  messagerie: null,
  crochets: null,
  avecLienDuDevis: true,
  ...plus,
});
const rien = () => {};
const vue = (r: RelanceDuDevis, etape: EtapeRelance = "lire", plus: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(VueRelance, {
      relance: r,
      etape,
      valeurs: { destinataire: r.destinataire ?? "", objet: r.objet, texte: r.message },
      erreur: null,
      enCours: false,
      onValeurs: rien,
      onEtape: rien,
      onEnregistrer: rien,
      onEnvoyer: rien,
      onMessagerie: rien,
      onPartie: rien,
      onEcarter: rien,
      onConfirmerPartie: rien,
      onRenvoyer: rien,
      ...plus,
    }),
  );
const sansEntites = (html: string) => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"');

test("le geste de la relance : l'adresse d'abord, puis les crochets, puis l'envoi d'ici ou la messagerie", () => {
  assert.equal(gesteDeLaRelanceDuDevis(relance({ destinataire: null })), "destinataire");
  assert.equal(gesteDeLaRelanceDuDevis(relance({ destinataire: "  " })), "destinataire");
  assert.equal(gesteDeLaRelanceDuDevis(relance({ crochets: "Il reste « [prénom] » : complétez-le." })), "crochets");
  assert.equal(gesteDeLaRelanceDuDevis(relance()), "envoyer");
  assert.equal(gesteDeLaRelanceDuDevis(relance({ direct: null, messagerie: { href: "mailto:client@exemple.ch?subject=x", copyText: null } })), "messagerie");
  assert.equal(gesteDeLaRelanceDuDevis(relance({ direct: null })), "aucun");
});

test("lire : l'objet, le texte, le repère du lien, la signature ajoutée ; « Corriger le texte », « Envoyer la relance », « Ne pas relancer » ; plus de renvoi vers « À valider »", () => {
  const html = sansEntites(vue(relance()));
  assert.match(html, /Objet : <b[^>]*>Votre devis 2026-004<\/b>/);
  assert.match(html, /Avez-vous pu regarder notre devis \?/);
  assert.ok(html.includes(REPERE_DU_LIEN));
  assert.match(html, /Signature ajoutée à l'envoi/);
  assert.match(html, /Alpha SA\nJean Martin/);
  assert.match(html, /Corriger le texte/);
  assert.match(html, /Envoyer la relance/);
  assert.match(html, /Ne pas relancer/);
  assert.doesNotMatch(html, /À valider/);
  // Sans signature : on le dit.
  assert.match(sansEntites(vue(relance({ signature: "" }))), /Aucune signature : complétez la fiche de l'entreprise\./);
});

test("corriger : destinataire, objet et texte modifiables ; « Enregistrer la relance », « Enregistrer et envoyer » (envoi réglé), « Annuler »", () => {
  const html = sansEntites(vue(relance(), "corriger"));
  assert.match(html, /<label[^>]*>Destinataire<\/label>/);
  assert.match(html, /type="email"[^>]*value="client@exemple\.ch"|value="client@exemple\.ch"[^>]*type="email"/);
  assert.match(html, /<label[^>]*>Objet<\/label>/);
  assert.match(html, /Texte de la relance/);
  assert.match(html, /Enregistrer la relance/);
  assert.match(html, /Enregistrer et envoyer/);
  assert.match(html, /Annuler/);
  // Envoi non réglé : seulement enregistrer (la relance partira de la messagerie, avec le texte gardé).
  const sansEnvoi = sansEntites(vue(relance({ direct: null }), "corriger"));
  assert.doesNotMatch(sansEnvoi, /Enregistrer et envoyer/);
  assert.match(sansEnvoi, /Enregistrer la relance/);
  // Le geste remonte avec ce qui est tapé.
  let enregistre: boolean | null = null;
  const el = VueRelance({
    relance: relance(),
    etape: "corriger",
    valeurs: { destinataire: "x@y.ch", objet: "o", texte: "t" },
    erreur: null,
    enCours: false,
    onValeurs: rien,
    onEtape: rien,
    onEnregistrer: (e) => (enregistre = e),
    onEnvoyer: rien,
    onMessagerie: rien,
    onPartie: rien,
    onEcarter: rien,
    onConfirmerPartie: rien,
    onRenvoyer: rien,
  });
  assert.ok(el);
  assert.equal(enregistre, null, "rien ne part au rendu");
});

test("rien ne part sans confirmation : « Envoyer la relance ? » dit à qui et de quelle adresse ; le refus du serveur se lit tel quel", () => {
  assert.equal(phraseDeLEnvoi("client@exemple.ch", "devis@alpha.ch"), "À client@exemple.ch, de devis@alpha.ch. Elle partira tout de suite.");
  assert.equal(titreDeLaRelance("confirmer_envoi", false), "Envoyer la relance ?");
  const html = sansEntites(vue(relance(), "confirmer_envoi"));
  assert.match(html, /À client@exemple\.ch, de devis@alpha\.ch\. Elle partira tout de suite\./);
  assert.match(html, />Envoyer</);
  assert.match(html, /Pas maintenant/);
  // Devis signé ou perdu : la phrase de la base, telle quelle.
  const refus = "Ce devis est signé : il n'y a plus de relance à envoyer.";
  assert.ok(sansEntites(vue(relance(), "confirmer_envoi", { erreur: refus })).includes(refus));
});

test("par la messagerie : le lien prérempli, puis « La relance est partie ? » ; une correction en attente de la page relue ne rouvre pas l'ancien texte", () => {
  const r = relance({ direct: null, messagerie: { href: "mailto:client@exemple.ch?subject=Votre%20devis", copyText: "le texte entier" } });
  const html = sansEntites(vue(r));
  assert.match(html, /href="mailto:client@exemple\.ch\?subject=Votre%20devis"/);
  assert.match(html, /S'ouvre dans votre messagerie : vous l'envoyez de là\. Le texte est trop long pour le lien : il est copié en touchant, collez-le dans le message\./);
  assert.match(html, /Copier le texte/, "comme « À valider »");
  assert.doesNotMatch(sansEntites(vue(relance({ direct: null, messagerie: { href: "mailto:x@y.ch", copyText: null } }))), /Copier le texte/);
  assert.doesNotMatch(sansEntites(vue(r, "lire", { enAttente: true })), /href="mailto:/, "le lien se refait avec le texte corrigé");
  const partie = sansEntites(vue(r, "partie"));
  assert.match(partie, /Ouverte dans votre messagerie : dites-le une fois envoyée\./);
  assert.match(partie, /Oui, elle est partie/);
  assert.match(partie, /Pas encore/);
});

test("sans adresse ou avec un crochet resté : la raison, et la correction comme seul geste fort", () => {
  const sans = sansEntites(vue(relance({ destinataire: null })));
  assert.match(sans, /Pas encore d'adresse e-mail pour cette relance : ajoutez-la en corrigeant la relance\./);
  assert.match(sans, /Ajouter l'adresse/);
  assert.doesNotMatch(sans, /Envoyer la relance/);
  const crochet = sansEntites(vue(relance({ crochets: "Il reste « [prénom] » dans le texte : complétez-le." })));
  assert.match(crochet, /Il reste « \[prénom\] » dans le texte : complétez-le\./);
  assert.doesNotMatch(crochet, /Envoyer la relance/);
});

test("ne pas relancer : demandé d'abord, rien ne part", () => {
  const html = sansEntites(vue(relance(), "ecarter"));
  assert.ok(html.includes(ECARTER_RIEN_NE_PART));
  assert.match(html, /Ne pas relancer/);
  assert.match(html, /Garder la relance/);
});

test("en doute : « Oui, elle est partie » ou « Renvoyer », confirmé (elle pourrait arriver deux fois) ; pas de correction", () => {
  const html = sansEntites(vue(relance({ enSuspens: true })));
  assert.equal(titreDeLaRelance("lire", true), "La relance est-elle partie ?");
  assert.match(html, /Son envoi n'a pas été confirmé/);
  assert.match(html, /Oui, elle est partie/);
  assert.match(html, /Renvoyer/);
  assert.doesNotMatch(html, /Corriger le texte/);
  const renvoi = sansEntites(vue(relance({ enSuspens: true }), "confirmer_renvoi"));
  assert.equal(titreDeLaRelance("confirmer_renvoi", true), "Renvoyer la relance ?");
  assert.ok(renvoi.includes(RENVOI_DOUBLE));
  assert.match(renvoi, /Pas maintenant/);
});

test("le panneau du devis : les actions des relances (nouvel endroit), la correction gardée, l'envoi corrigé par saveFollowUp, jamais sans confirmation", () => {
  const envoi = readFileSync(fileURLToPath(new URL("./envoi.tsx", import.meta.url)), "utf8");
  assert.match(envoi, /import \{ confirmFollowUpAction, ignoreFollowUp, markFollowUpSent, resendFollowUpAction, saveFollowUp, sendFollowUpAction \} from "@\/app\/\(app\)\/_lettres\/relance-actions";/);
  assert.doesNotMatch(envoi, /a-valider\/followup-actions/);
  assert.doesNotMatch(envoi, /Pour changer son texte/);
  const panneau = envoi.slice(envoi.indexOf("export function PanneauRelance("), envoi.indexOf("/** Ouvert d'office sur la manière du dernier envoi"));
  // Enregistrer : objet, texte, destinataire ; « intent=send » seulement pour « Enregistrer et envoyer » confirmé.
  assert.match(panneau, /form\.set\("recipient_email", valeurs\.destinataire\.trim\(\)\);/);
  assert.match(panneau, /form\.set\("subject", valeurs\.objet\);/);
  assert.match(panneau, /form\.set\("body", valeurs\.texte\);/);
  assert.match(panneau, /if \(envoyer\) form\.set\("intent", "send"\);/);
  assert.match(panneau, /saveFollowUp\(relance\.id, null, form\)/);
  // L'envoi part du geste « Envoyer » de la confirmation, et seulement de là.
  assert.match(panneau, /onEnvoyer=\{\(\) => \(depuisCorrection \? enregistrer\(true\) : geste\(\(\) => sendFollowUpAction\(relance\.id\)/);
  assert.equal((panneau.match(/\bsendFollowUpAction\(/g) ?? []).length, 1);
  assert.equal((panneau.match(/enregistrer\(true\)/g) ?? []).length, 1);
  // Une coupure pendant l'envoi : on ne sait pas encore si c'est parti (rien ne repart deux fois).
  assert.match(panneau, /sendFollowUpAction\(relance\.id\), "La relance est partie\.", SANS_RESEAU_ENVOI\)/);
  assert.match(panneau, /resendFollowUpAction\(relance\.id\), "Relance renvoyée\.", SANS_RESEAU_ENVOI\)/);
  // Un refus du serveur reste dans le panneau, tel quel.
  assert.match(panneau, /if \(r\?\.error\) return refuser\(r\.error\);/);
  assert.match(panneau, /const suite = suiteDuRefus\(message\);\n\s*if \(suite === "dire"\) return setErreur\(message\);/);
  // Un panneau par relance : la page relue ne le remonte pas (une correction en cours reste à l'écran).
  const ecran = readFileSync(fileURLToPath(new URL("./ecran-devis.tsx", import.meta.url)), "utf8");
  assert.match(ecran, /<PanneauRelance\n\s*key=\{envoi\.relance\.id\}/);
});

test("la page lit pour la relance ce que lisait « À valider » : signature, envoi réglé, lien de la messagerie, crochets", () => {
  const page = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf8");
  assert.match(page, /refusDesCrochets\(ecritsDeLaRelance\(relance\.subject, relance\.body, ACCEPT_LINK_MARKER\), signatureRelance\)/);
  assert.match(page, /fillAcceptLink\(relance\.body \?\? "", await followUpAcceptUrl\(q\.id\)\)/);
  assert.match(page, /contactMailto\(relance\.recipient_email, relance\.subject \?\? "", texte\)/);
  assert.match(page, /relance\.status === "a_valider" && !mail && relance\.recipient_email && !crochetsRelance/);
});

test("un destinataire vidé ou mal écrit : refusé à l'écran avant d'enregistrer ou de confirmer ; la confirmation dit l'adresse saisie, jamais l'ancienne", () => {
  assert.match(refusDuDestinataire("") ?? "", /^Indiquez l'adresse e-mail du client/);
  assert.match(refusDuDestinataire("   ") ?? "", /^Indiquez l'adresse e-mail du client/);
  assert.match(refusDuDestinataire("client@exemple") ?? "", /n'est pas valable/);
  assert.equal(refusDuDestinataire(" nouveau@client.ch "), null);

  const corriger = (destinataire: string) =>
    sansEntites(vue(relance({ destinataire: "ancien@client.ch" }), "corriger", { valeurs: { destinataire, objet: "Votre devis", texte: "Bonjour [lien d'acceptation]" } }));
  const vide = corriger("");
  assert.match(vide, /Indiquez l'adresse e-mail du client : sans elle, la relance ne peut pas partir\./);
  assert.match(vide, /aria-invalid="true"/);
  assert.match(vide, /Corrigez d'abord l'adresse du destinataire pour enregistrer la relance\./);
  // Les deux boutons grisés : rien ne s'enregistre, rien ne se confirme.
  assert.match(vide, /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>)[\s\S])*Enregistrer et envoyer/);
  assert.match(vide, /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>)[\s\S])*Enregistrer la relance/);
  const fausse = corriger("ancien@client");
  assert.match(fausse, /Cette adresse e-mail n'est pas valable : vérifiez-la\./);
  const bonne = corriger("nouveau@client.ch");
  assert.doesNotMatch(bonne, /Corrigez d'abord l'adresse/);
  assert.doesNotMatch(bonne, /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>)[\s\S])*Enregistrer la relance/);

  // La confirmation : l'adresse saisie, même si le serveur en garde une autre.
  const confirmer = sansEntites(vue(relance({ destinataire: "ancien@client.ch" }), "confirmer_envoi", { valeurs: { destinataire: "nouveau@client.ch", objet: "o", texte: "t" } }));
  assert.match(confirmer, /À nouveau@client\.ch, de devis@alpha\.ch\./);
  assert.doesNotMatch(confirmer, /ancien@client\.ch/);

  // Le panneau revérifie avant d'enregistrer, et avant d'ouvrir la confirmation depuis la correction.
  const envoi = readFileSync(fileURLToPath(new URL("./envoi.tsx", import.meta.url)), "utf8");
  const enregistrer = envoi.slice(envoi.indexOf("function enregistrer(envoyer: boolean)"), envoi.indexOf("const form = new FormData();", envoi.indexOf("function enregistrer(envoyer: boolean)")));
  assert.match(enregistrer, /const refus = refusDuDestinataire\(valeurs\.destinataire\);\n\s*if \(refus\) \{/);
  assert.match(envoi, /if \(etape === "corriger" && refusDuDestinataire\(valeurs\.destinataire\)\) return setErreur/);
});

test("le repère du lien effacé dans la correction : « Le lien du devis ne sera plus dans la relance. », et un appui le remet", () => {
  assert.equal(avisDuLien("Bonjour\n[lien d'acceptation]", true), "repere");
  assert.equal(avisDuLien("Bonjour", true), "retire");
  assert.equal(avisDuLien("Bonjour", false), null, "une relance qui n'avait pas le lien : rien à dire");
  assert.equal(remettreLeLien("Bonjour,\nÀ bientôt.  \n"), "Bonjour,\nÀ bientôt.\n\n[lien d'acceptation]");

  let remis: string | null = null;
  const r = relance();
  const props = (texte: string) => ({ valeurs: { destinataire: "client@exemple.ch", objet: "o", texte }, onValeurs: (v: { texte: string }) => (remis = v.texte) });
  const retire = sansEntites(vue(r, "corriger", props("Bonjour, avez-vous pu regarder ?")));
  assert.ok(retire.includes(LIEN_RETIRE));
  assert.match(retire, /Remettre le lien/);
  assert.ok(!retire.includes(REPERE_DU_LIEN), "plus la phrase sur le repère quand il n'y est plus");
  const present = sansEntites(vue(r, "corriger", props("Bonjour [lien d'acceptation]")));
  assert.ok(present.includes(REPERE_DU_LIEN));
  assert.ok(!present.includes(LIEN_RETIRE));
  // La lecture suit le texte lu, pas la relance d'origine.
  assert.ok(!sansEntites(vue(r, "lire", props("Bonjour sans lien"))).includes(REPERE_DU_LIEN));
  // « Remettre le lien » remonte le texte avec le repère.
  const el = VueRelance({
    relance: r,
    etape: "corriger",
    valeurs: { destinataire: "client@exemple.ch", objet: "o", texte: "Bonjour" },
    erreur: null,
    enCours: false,
    onValeurs: (v) => (remis = v.texte),
    onEtape: rien,
    onEnregistrer: rien,
    onEnvoyer: rien,
    onMessagerie: rien,
    onPartie: rien,
    onEcarter: rien,
    onConfirmerPartie: rien,
    onRenvoyer: rien,
  });
  const trouver = (n: unknown): { props: { onClick?: () => void; children?: unknown } } | null => {
    if (!n || typeof n !== "object") return null;
    const e = n as { props?: { children?: unknown; onClick?: () => void } };
    if (e.props?.children === "Remettre le lien") return e as { props: { onClick?: () => void } };
    const enfants = e.props?.children;
    for (const c of Array.isArray(enfants) ? enfants : [enfants]) {
      const t = trouver(c);
      if (t) return t;
    }
    return null;
  };
  trouver(el)?.props.onClick?.();
  assert.equal(remis, "Bonjour\n\n[lien d'acceptation]");
});

test("la relance change sur le serveur pendant une correction : la saisie reste, on le dit à l'enregistrement, rien n'est écrasé sans un second appui", () => {
  const avant = valeursDuServeur(relance());
  const base = cleDeLaRelance(avant);
  assert.equal(relanceChangee(null, avant), false, "pas de correction en cours");
  assert.equal(relanceChangee(base, avant), false);
  assert.equal(relanceChangee(base, { ...avant, texte: `${avant.texte}  ` }), false, "des espaces au bout ne comptent pas");
  assert.equal(relanceChangee(base, { ...avant, texte: "Le texte reproposé ce matin" }), true);
  assert.equal(relanceChangee(base, { ...avant, destinataire: "autre@client.ch" }), true);
  assert.match(RELANCE_CHANGEE, /votre saisie est gardée ci-dessous/);

  const envoi = readFileSync(fileURLToPath(new URL("./envoi.tsx", import.meta.url)), "utf8");
  const panneau = envoi.slice(envoi.indexOf("export function PanneauRelance("), envoi.indexOf("/** Ouvert d'office sur la manière du dernier envoi"));
  // La relance lue au début de la correction ; vérifiée avant d'écrire, l'étape reste la correction, la saisie aussi.
  assert.match(panneau, /if \(e === "corriger"\) \{\n\s*setValeurs\(lues\);\n\s*setBase\(cleServeur\);/);
  const enregistrer = panneau.slice(panneau.indexOf("function enregistrer("), panneau.indexOf("saveFollowUp(relance.id"));
  assert.match(enregistrer, /if \(relanceChangee\(base, depart\)\) \{\n\s*setBase\(cleServeur\);\n\s*setEtapeBrute\("corriger"\);\n\s*return setErreur\(RELANCE_CHANGEE\);/);
  assert.doesNotMatch(enregistrer.slice(enregistrer.indexOf("relanceChangee")), /setValeurs\(/, "la saisie n'est pas remplacée");
  // Après l'enregistrement : la correction se lit tant que la page relue n'a pas apporté la nouvelle relance.
  assert.match(panneau, /const enAttente = enregistre !== null && enregistre\.avant === cleServeur;/);
});

test("une relance retirée (refus après coup) : la page se relit et dit pourquoi, d'après le devis, sinon la phrase du serveur sans « rechargez la page »", async () => {
  const { APRES_COUP, relancePlusAValider, sansRechargez } = await import("@/followups/apres-coup");
  assert.equal(raisonRelanceRetiree("signe"), "Le client a signé ce devis : la relance n'a plus lieu d'être.");
  assert.equal(raisonRelanceRetiree("perdu"), "Ce devis est classé perdu : la relance n'a plus lieu d'être.");
  assert.equal(raisonRelanceRetiree("a_relancer"), null);
  // Signé ou perdu : la raison du devis l'emporte, quel que soit le refus.
  assert.equal(phraseRelanceRetiree("signe", APRES_COUP.ecartee), "Le client a signé ce devis : la relance n'a plus lieu d'être.");
  // Sinon, la phrase précise du serveur, sans « rechargez la page » : la page se relit d'elle-même.
  assert.equal(phraseRelanceRetiree("a_relancer", APRES_COUP.ecartee), "Cette relance a été écartée.");
  assert.equal(phraseRelanceRetiree("a_relancer", APRES_COUP.changee), "La relance a changé entre-temps.");
  assert.equal(phraseRelanceRetiree("a_relancer", APRES_COUP.texteDejaParti), APRES_COUP.texteDejaParti);
  // La réservation refusée : une phrase qui se tient (rien n'est parti d'ici ; un autre envoi, peut-être).
  assert.equal(phraseRelanceRetiree("a_relancer", APRES_COUP.reservationRefusee), "Rien n'est parti d'ici : la relance a changé entre-temps (un autre envoi est peut-être en cours). Relisez-la avant de l'envoyer de nouveau.");
  assert.equal(phraseRelanceRetiree("a_relancer", APRES_COUP.plusEnDoute), "Cette relance n'attend plus de confirmation.");
  for (const refus of Object.values(APRES_COUP)) {
    assert.equal(relancePlusAValider(refus), true, refus);
    assert.doesNotMatch(sansRechargez(refus), /rechargez/i, refus);
  }
  // Un refus qui n'est pas « après coup » se dit tel quel (crochet resté, devis signé avant la lecture, réseau).
  for (const autre of ["Le client a signé ce devis : relance caduque.", "Il reste « [prénom] » dans le texte : complétez-le.", "Pas de réseau : réessayez."]) {
    assert.equal(relancePlusAValider(autre), false, autre);
  }

  // Le panneau : chaque geste finit par refuser() (fin, ou l'enregistrement) ; jamais un refus affiché sans être trié.
  const envoi = readFileSync(fileURLToPath(new URL("./envoi.tsx", import.meta.url)), "utf8");
  const panneau = envoi.slice(envoi.indexOf("export function PanneauRelance("), envoi.indexOf("/** Ouvert d'office sur la manière du dernier envoi"));
  assert.match(panneau, /function fin\(r: Resultat \| null, reussite: string\) \{\n\s*if \(r\?\.error\) return refuser\(r\.error\);/);
  assert.doesNotMatch(panneau, /setErreur\(r\.error\)/);
  assert.match(panneau, /setRetiree\(message\);\n\s*setErreur\(null\);\n\s*onRetiree\(message\);\n\s*router\.refresh\(\);/);
  assert.match(panneau, /erreur=\{retiree \? phraseRelanceRetiree\(etatDevis, retiree\) : erreur\}/);
  for (const g of ["sendFollowUpAction", "ignoreFollowUp", "markFollowUpSent", "confirmFollowUpAction", "resendFollowUpAction"]) {
    assert.match(panneau, new RegExp(`geste\\(\\(\\) => ${g}\\(relance\\.id\\)`), g);
  }
  // Disparue de la page relue pendant qu'elle était ouverte : la raison (devis, sinon la phrase gardée du serveur).
  const ecran = readFileSync(fileURLToPath(new URL("./ecran-devis.tsx", import.meta.url)), "utf8");
  assert.match(ecran, /<p className="text-courant">\{phraseRelanceRetiree\(etat, retraitRelance\)\}<\/p>/);
  assert.match(ecran, /onRetiree=\{relanceRetiree\}/);
  // Vu au navigateur : la page relue remonte l'écran (sa clé suit la relance et la signature) ; le panneau se refermait
  // sans rien dire. Le refus gardé le temps de la relecture rouvre « La relance n'a plus lieu d'être ».
  assert.match(ecran, /function relanceRetiree\(refus: string\) \{\n\s*setRetraitRelance\(refus\);\n\s*garderLeRetrait\(devis\.id, refus\);/);
  assert.match(ecran, /useState<string \| null>\(\(\) => \(envoi\.relance \? null : retraitGarde\(devis\.id\)\)\)/);
  assert.match(ecran, /\(ouvrirRelance && envoi\.relance\) \|\| retraitRelance \? "relance"/);
  assert.match(ecran, /useEffect\(\(\) => oublierLeRetrait\(devis\.id\), \[devis\.id\]\);/);
  const { DUREE_DU_RETRAIT_MS, garderLeRetrait, oublierLeRetrait, retraitGarde } = await import("./relance-retrait");
  assert.equal(retraitGarde("q1"), null);
  garderLeRetrait("q1", APRES_COUP.ecartee, 1_000);
  assert.equal(retraitGarde("q1", 1_000 + DUREE_DU_RETRAIT_MS), APRES_COUP.ecartee);
  assert.equal(retraitGarde("q2", 1_000), null, "seulement pour ce devis");
  assert.equal(retraitGarde("q1", 1_001 + DUREE_DU_RETRAIT_MS), null, "un refus ancien ne rouvre rien");
  oublierLeRetrait("q1");
  assert.equal(retraitGarde("q1", 1_000), null);
  assert.match(ecran, /etatDevis=\{etat\}/);
});

test("sans envoi réglé : « Régler l'envoi » mène à la carte de l'entreprise pour un administrateur ; les autres savent qui le règle", () => {
  const messagerie = { href: "mailto:client@exemple.ch", copyText: null };
  const admin = sansEntites(vue(relance({ direct: null, messagerie, reglerLEnvoi: { href: "/entreprises/c1#envoi" } })));
  assert.match(admin, /<a[^>]*href="\/entreprises\/c1#envoi"[^>]*>Régler l'envoi<\/a>/);
  const autre = sansEntites(vue(relance({ direct: null, messagerie, reglerLEnvoi: { href: null } })));
  assert.doesNotMatch(autre, /Régler l'envoi/);
  assert.match(autre, /Un administrateur le règle dans la fiche de l'entreprise\./);
  assert.doesNotMatch(sansEntites(vue(relance())), /Régler l'envoi|pas réglé/, "envoi réglé : rien");
  const page = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf8");
  assert.match(page, /reglerLEnvoi: !mail \? \(admin \? \{ href: `\/entreprises\/\$\{q\.company_id\}#envoi` \} : \{ href: null \}\) : null,/);
  // L'adresse existe dans la nouvelle carte de l'entreprise.
  const carte = readFileSync(fileURLToPath(new URL("../../../entreprises/[id]/page.tsx", import.meta.url)), "utf8");
  assert.match(carte, /<Repli id="envoi" titre="Envoi des e-mails"/);
});

test("un refus après coup où la relance reste là (réservation refusée) : ni tenu pour un retrait ni gardé ; une réussite efface tout refus gardé", async () => {
  const { APRES_COUP, suiteDuRefus } = await import("@/followups/apres-coup");
  const { garderLeRetrait, oublierLeRetrait, retraitGarde } = await import("./relance-retrait");
  // Le tri, une seule source : disparue d'un côté, peut rester de l'autre, le reste tel quel.
  for (const r of [APRES_COUP.introuvable, APRES_COUP.ecartee, APRES_COUP.dejaEcartee, APRES_COUP.texteDejaParti, APRES_COUP.ecarterDejaParti, APRES_COUP.dejaNoteePartie, APRES_COUP.dejaEnvoyee]) {
    assert.equal(suiteDuRefus(r), "retiree", r);
  }
  for (const r of [APRES_COUP.changee, APRES_COUP.reservationRefusee, APRES_COUP.plusEnDoute]) assert.equal(suiteDuRefus(r), "relire", r);
  for (const r of ["Pas de réseau : réessayez.", "Il reste « [prénom] » dans le texte : complétez-le.", null]) assert.equal(suiteDuRefus(r), "dire");

  // Le scénario du relecteur, rejoué avec les mêmes règles que le panneau :
  // 1. « Envoyer la relance » : réservation refusée, la relance reste à valider.
  const garde = (refus: string) => {
    if (suiteDuRefus(refus) === "retiree") garderLeRetrait("q1", refus, 1_000);
  };
  garde(APRES_COUP.reservationRefusee);
  assert.equal(retraitGarde("q1", 1_000), null, "rien de gardé : la relance est toujours là");
  // 2. Un refus suivant (le réseau) se lit : il n'est plus caché derrière la phrase d'avant (retiree remis à zéro au geste).
  // 3. Renvoyée dans les 30 s, elle part : la réussite efface tout refus gardé ; l'écran remonté ne rouvre rien.
  garderLeRetrait("q1", APRES_COUP.ecartee, 1_000); // même un refus de retrait gardé plus tôt
  oublierLeRetrait("q1");
  assert.equal(retraitGarde("q1", 1_500), null, "« La relance n'a plus lieu d'être » ne s'ouvre pas après « La relance est partie. »");

  // Le panneau suit ces règles : remis à zéro à chaque geste, jamais gardé pour « relire », effacé sur toute réussite.
  const envoi = readFileSync(fileURLToPath(new URL("./envoi.tsx", import.meta.url)), "utf8");
  const panneau = envoi.slice(envoi.indexOf("export function PanneauRelance("), envoi.indexOf("/** Ouvert d'office sur la manière du dernier envoi"));
  const refuser = panneau.slice(panneau.indexOf("function refuser("), panneau.indexOf("function fin("));
  const relire = refuser.slice(refuser.indexOf('if (suite === "relire")'), refuser.indexOf("return;", refuser.indexOf('if (suite === "relire")')));
  assert.match(relire, /setRetiree\(null\);/);
  assert.match(relire, /setErreur\(phraseRelanceRetiree\(etatDevis, message\)\);/);
  assert.match(relire, /router\.refresh\(\);/);
  assert.doesNotMatch(relire, /onRetiree|setRetiree\(message\)/, "jamais tenu pour un retrait, jamais gardé");
  assert.match(panneau, /function setEtape\(e: EtapeRelance\) \{\n\s*setErreur\(null\);\n\s*setRetiree\(null\);/);
  assert.match(panneau, /const geste = \(action: [^\n]*\n\s*setErreur\(null\);\n\s*setRetiree\(null\);/);
  assert.match(panneau, /if \(envoyer\) form\.set\("intent", "send"\);\n\s*setErreur\(null\);\n\s*setRetiree\(null\);/);
  const fin = panneau.slice(panneau.indexOf("function fin("), panneau.indexOf("function enregistrer("));
  assert.match(fin, /if \(r\?\.error\) return refuser\(r\.error\);\n(?:\s*\/\/.*\n)*\s*setRetiree\(null\);\n\s*onReussi\(\);/);
  assert.match(panneau, /setEtapeBrute\("lire"\);\n\s*onReussi\(\);\n\s*montrer\("Relance corrigée/, "l'enregistrement réussi aussi");
  const ecran = readFileSync(fileURLToPath(new URL("./ecran-devis.tsx", import.meta.url)), "utf8");
  assert.match(ecran, /onReussi=\{\(\) => \{\n\s*oublierLeRetrait\(devis\.id\);\n\s*setRetraitRelance\(null\);/);
});

// Petites gênes (ordinateur), vu au navigateur à 1280 × 800 : le texte de la relance, devenu haut, poussait « Enregistrer la
// relance » hors de la fenêtre. Les boutons de la correction passent au pied du panneau (pied du kit, toujours visible).
test("corriger : au pied du panneau, les boutons restent visibles quand le texte est long", async () => {
  const { BoutonsDeLaCorrection } = await import("./relance-vue");
  const sansBoutons = sansEntites(vue(relance(), "corriger", { boutonsAuPied: true }));
  assert.match(sansBoutons, /Texte de la relance/);
  assert.doesNotMatch(sansBoutons, /Enregistrer la relance|Enregistrer et envoyer|>Annuler</);
  const pied = sansEntites(renderToStaticMarkup(createElement(BoutonsDeLaCorrection, { relance: relance(), valeurs: valeursDuServeur(relance()), enCours: false, onEtape: rien, onEnregistrer: rien })));
  assert.match(pied, /Enregistrer et envoyer[\s\S]*Enregistrer la relance[\s\S]*Annuler/);
  // Une adresse refusée : les deux enregistrements restent grisés, au pied comme avant.
  const refus = renderToStaticMarkup(createElement(BoutonsDeLaCorrection, { relance: relance(), valeurs: { destinataire: "", objet: "o", texte: "t" }, enCours: false, onEtape: rien, onEnregistrer: rien }));
  assert.equal((refus.match(/disabled=""/g) ?? []).length, 2);
  // Le panneau les pose dans son pied pendant la correction (pas pour une relance en doute).
  const panneau = readFileSync(fileURLToPath(new URL("./envoi.tsx", import.meta.url)), "utf8");
  assert.match(panneau, /const corrigeAuPied = etape === "corriger" && !relance\.enSuspens;/);
  assert.match(panneau, /pied=\{corrigeAuPied \? <BoutonsDeLaCorrection relance=\{relance\} valeurs=\{valeurs\} enCours=\{enCours\} onEtape=\{setEtape\} onEnregistrer=\{enregistrer\} \/> : undefined\}/);
  assert.match(panneau, /boutonsAuPied=\{corrigeAuPied\}/);
});
