import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { confirmationRole } from "./changement-role";

test("changement de rôle : la confirmation dit ce qui se perd, plus nettement pour soi-même", () => {
  const soi = confirmationRole({ nom: "Marie", vers: "membre", soiMeme: true });
  assert.match(soi.phrase, /^Vous ne pourrez plus /);
  assert.match(soi.phrase, /Seul un autre administrateur pourra vous rendre ce rôle\./);
  assert.equal(soi.bouton, "Oui, je repasse en membre");
  assert.match(confirmationRole({ nom: "Paul", vers: "membre", soiMeme: false }).phrase, /^Paul ne pourra plus /);
  assert.equal(confirmationRole({ nom: "Paul", vers: "admin", soiMeme: false }).bouton, "Faire de Paul un administrateur");
});

test("changement de rôle : jamais d'un seul appui (l'option ouvre la confirmation, seul son bouton change le rôle)", () => {
  const source = readFileSync(join(process.cwd(), "src/app/(app)/(coque)/equipe/member-row.tsx"), "utf8");
  const appels = source.match(/updateMemberRole\(/g) ?? [];
  assert.equal(appels.length, 1, "un seul appel, dans l'écran de confirmation");
  const ecranRole = source.slice(source.indexOf('ecran === "role"'));
  assert.match(ecranRole, /updateMemberRole\(member\.id, autreRole\)/);
  assert.match(source, /onClick=\{\(\) => setEcran\("role"\)\}/);
});
