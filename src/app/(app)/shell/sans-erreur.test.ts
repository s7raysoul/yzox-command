import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SansErreur } from "./sans-erreur";

// Un bloc qui arrive après le reste de la page ne l'emporte jamais avec lui (réponse coupée, lecture qui lève).

test("sans échec, le bloc s'affiche tel quel ; en échec, il est absent ou remplacé par son message", () => {
  assert.equal(renderToStaticMarkup(createElement(SansErreur, null, createElement("p", null, "Aussi à faire"))), "<p>Aussi à faire</p>");
  assert.deepEqual(SansErreur.getDerivedStateFromError(), { echec: true });
  const bloc = new SansErreur({ children: "contenu", secours: "Les chantiers n'ont pas pu être lus" });
  assert.equal(bloc.render(), "contenu");
  bloc.state = { echec: true };
  assert.equal(bloc.render(), "Les chantiers n'ont pas pu être lus");
  const sansMessage = new SansErreur({ children: "contenu" });
  sansMessage.state = { echec: true };
  assert.equal(sansMessage.render(), null);
});

test("après « Réessayer », le bloc repart : un nouveau contenu efface l'échec (essai du 18.11.2026, réponse coupée en route)", () => {
  const bloc = new SansErreur({ children: "nouveau contenu" });
  bloc.state = { echec: true };
  let pose: { echec: boolean } | null = null;
  bloc.setState = ((etat: { echec: boolean }) => {
    pose = etat;
  }) as typeof bloc.setState;
  // Le même contenu (aucune relecture) : l'échec reste, pas de boucle.
  bloc.componentDidUpdate({ children: "nouveau contenu" });
  assert.equal(pose, null);
  // La page a été relue : le contenu a changé, le bloc repart.
  bloc.componentDidUpdate({ children: "ancien contenu" });
  assert.deepEqual(pose, { echec: false });
  // Chaque bloc d'Aujourd'hui et de Chantiers, et la pastille de l'icône, sont protégés.
  assert.match(readFileSync("src/app/(app)/(coque)/_aujourdhui/bloc.tsx", "utf8"), /<SansErreur secours=\{coupe\}>\s*<Suspense fallback=\{attente\}>/);
  assert.match(readFileSync("src/app/(app)/layout.tsx", "utf8"), /<SansErreur>\s*<Suspense key=\{cleDuRendu\(\)\} fallback=\{<AppBadge count=\{null\} \/>\}>\s*<Pastille \/>/);
});
