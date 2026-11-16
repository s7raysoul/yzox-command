import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { MessagesProvider } from "@/kit/message";
import { REGLAGE_RESERVE } from "@/jobs/collecte-du-matin";
import { REGLAGES_ADMIN_SEULEMENT } from "@/mail/reglages-acces";
import { BlocEnvoi } from "../(plein-ecran)/entreprises/[id]/bloc-envoi";
import { BlocSuppression } from "../(plein-ecran)/entreprises/[id]/bloc-suppression";
import { SUPPRESSION_RESERVEE } from "../(coque)/entreprises/suppression";
import { InviterOuPhrase } from "../(coque)/equipe/invite-form";
import { MemberRow } from "../(coque)/equipe/member-row";
import { DigestForm } from "../(coque)/parametres/digest-form";
import { InterrupteurCollecte } from "../(coque)/parametres/interrupteur-collecte";

// La vue d'un membre (lot 7b), dessinée comme le serveur l'enverrait : ce qui est réservé aux administrateurs n'y a pas de
// commande, et une phrase dit pourquoi. Le serveur refuse de toute façon (actions vérifiées ailleurs) ; ici, l'écran.

// Un routeur qui ne fait rien : les pièces l'appellent seulement après un geste, jamais au rendu.
const routeur = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const rendre = (el: ReactElement) =>
  renderToString(createElement(AppRouterContext.Provider, { value: routeur as never }, createElement(MessagesProvider, null, el)));
const sansAccents = (html: string) => html.replace(/&#x27;/g, "'");

test("vue d'un membre : la page d'une entreprise ne montre pas le bouton de suppression, mais pourquoi", () => {
  const membre = sansAccents(rendre(createElement(BlocSuppression, { admin: false, name: "Essai", action: async () => ({}) })));
  assert.ok(membre.includes(SUPPRESSION_RESERVEE));
  assert.ok(!membre.includes("<button"), "aucun bouton pour un membre");
  const admin = sansAccents(rendre(createElement(BlocSuppression, { admin: true, name: "Essai", action: async () => ({}) })));
  assert.ok(admin.includes("Supprimer l'entreprise"));
  assert.ok(!admin.includes(SUPPRESSION_RESERVEE));
});

test("vue d'un membre : la boîte d'envoi se lit (l'adresse d'expédition), sans formulaire ni bouton, avec la phrase", () => {
  const reglee = { smtp_host: "smtp.serveur-essai.invalid", smtp_port: 2525, smtp_user: "offres@entreprise-essai.invalid", from_name: "Essai", verified_at: null };
  const proprietes = { defaultEmail: "contact@entreprise-essai.invalid", defaultName: "Essai", action: async () => null };
  const texte = (html: string) => sansAccents(html).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const membre = rendre(createElement(BlocEnvoi, { admin: false, summary: reglee, ...proprietes }));
  assert.equal(
    texte(membre),
    "Les lettres et les offres validées partent de offres@entreprise-essai.invalid , avec une copie dans cette boîte. Seul un administrateur peut régler la boîte d'envoi.",
  );
  assert.equal(REGLAGES_ADMIN_SEULEMENT, "Seul un administrateur peut régler la boîte d'envoi.");
  for (const balise of ["<form", "<input", "<button", "<select", "<textarea"]) assert.ok(!membre.includes(balise), `aucun ${balise} pour un membre`);
  assert.ok(!membre.includes("smtp.serveur-essai.invalid") && !membre.includes("2525"), "ni serveur ni port");
  const pasReglee = rendre(createElement(BlocEnvoi, { admin: false, summary: null, ...proprietes }));
  assert.equal(texte(pasReglee), "La boîte d'envoi n'est pas encore réglée. Seul un administrateur peut régler la boîte d'envoi.");
  assert.ok(!pasReglee.includes("<form") && !pasReglee.includes("<input"));
  const admin = sansAccents(rendre(createElement(BlocEnvoi, { admin: true, summary: reglee, ...proprietes })));
  assert.ok(admin.includes("<form"));
  for (const champ of ["smtp_user", "from_name", "smtp_password", "smtp_host", "smtp_port"]) assert.ok(admin.includes(`name="${champ}"`), champ);
  assert.ok(!admin.includes(REGLAGES_ADMIN_SEULEMENT));
});

test("vue d'un membre : la collecte du matin se lit sans interrupteur, avec la phrase", () => {
  const membre = rendre(createElement(InterrupteurCollecte, { active: true, arreteeLe: null, illisible: false, peutChanger: false }));
  assert.ok(!membre.includes('role="switch"'));
  assert.ok(membre.includes("En marche"));
  assert.ok(sansAccents(membre).includes(REGLAGE_RESERVE));
  const admin = rendre(createElement(InterrupteurCollecte, { active: true, arreteeLe: null, illisible: false, peutChanger: true }));
  assert.ok(admin.includes('role="switch"'));
});

test("vue d'un membre : le récapitulatif du matin se lit, ses champs sont fermés, pas de bouton Enregistrer", () => {
  const membre = sansAccents(rendre(createElement(DigestForm, { enabled: true, recipients: ["a@exemple.invalid"], senderId: null, senders: [], readOnly: true })));
  assert.match(membre, /<fieldset[^>]*disabled/);
  assert.ok(membre.includes("Seul un administrateur peut changer ces réglages."));
  assert.ok(!membre.includes('type="submit"'));
});

test("vue d'un membre : l'équipe se lit sans « Inviter », et une autre personne ne s'ouvre pas", () => {
  const phrase = sansAccents(rendre(createElement(InviterOuPhrase, { peutGerer: false })));
  assert.ok(phrase.includes("Seul un administrateur invite une personne"));
  assert.ok(!phrase.includes("Inviter une personne"));
  const autre = { id: "1", name: "Marie Dubois", email: "marie@exemple.invalid", role: "admin" as const, status: null, pending: false };
  const ligne = rendre(createElement(MemberRow, { member: autre, isSelf: false, canManage: false }));
  assert.ok(!ligne.includes("<button"), "la ligne d'une autre personne ne s'ouvre pas pour un membre");
  // Sa propre ligne s'ouvre (changer son nom), sans les gestes d'administrateur.
  const soi = rendre(createElement(MemberRow, { member: { ...autre, role: "membre" as const }, isSelf: true, canManage: false }));
  assert.ok(soi.includes("<button"));
  assert.ok(!soi.includes("Retirer de l"));
  assert.ok(!soi.includes("Faire administrateur"));
});
