import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { cheminDevis, ENTETE_ESPACE_CLIENT, ICONE_D_OFFICE, LIEN_INTROUVABLE } from "@/lib/chemins-client";
import { proxy } from "./proxy";

// Le proxy lui-même, appelé comme Next l'appelle, sur des chemins qui ne touchent pas la base (adresse et clé lues à l'appel :
// sans cookie de session, la connexion ne fait aucune requête).
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:9";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= "cle-d-essai";

/** En-têtes transmis à la page par le proxy (NextResponse.next/rewrite avec { request }). */
function transmis(reponse: Response, nom: string) {
  return reponse.headers.get(`x-middleware-request-${nom}`);
}

test("icônes demandées d'office (/favicon.ico, /apple-touch-icon…) : réponse vide en 404, jamais la page de l'outil", async () => {
  for (const chemin of ["/favicon.ico", "/apple-touch-icon.png", "/apple-touch-icon-precomposed.png", "/apple-touch-icon-120x120.png", "/apple-touch-icon-152x152-precomposed.png"]) {
    const reponse = await proxy(new NextRequest(`http://localhost${chemin}`));
    assert.equal(reponse.status, 404, chemin);
    assert.equal(await reponse.text(), "", chemin);
    assert.equal(reponse.headers.get("x-middleware-rewrite"), null, chemin);
  }
  // L'icône de l'équipe est un fichier de public/, jamais confondu avec elles.
  assert.equal(ICONE_D_OFFICE.test("/apple-icon.png"), false);
  assert.equal(ICONE_D_OFFICE.test("/icon.png"), false);
});

test("adresse mal recopiée sous /devis : réécrite vers la page neutre, marque posée par le proxy (jamais celle reçue)", async () => {
  for (const recue of [null, "0", "outil"]) {
    const requete = new NextRequest("http://localhost/Devis/accepte/abc", recue ? { headers: { [ENTETE_ESPACE_CLIENT]: recue } } : undefined);
    const reponse = await proxy(requete);
    assert.equal(new URL(reponse.headers.get("x-middleware-rewrite")!).pathname, LIEN_INTROUVABLE);
    assert.equal(transmis(reponse, ENTETE_ESPACE_CLIENT), "1");
  }
});

test("hors des pages du client, une marque reçue du dehors est effacée avant tout (y compris /favicon.ico et la connexion)", async () => {
  const reponse = await proxy(new NextRequest("http://localhost/login", { headers: { [ENTETE_ESPACE_CLIENT]: "1" } }));
  assert.equal(transmis(reponse, ENTETE_ESPACE_CLIENT), null);
  assert.doesNotMatch(reponse.headers.get("x-middleware-override-headers") ?? "", new RegExp(`(^|,)${ENTETE_ESPACE_CLIENT}(,|$)`));
});

test("chemins sous /devis : page et fichiers d'un lien bien formé, page de l'équipe, sinon la page neutre", () => {
  const jeton = "A".repeat(43);
  assert.deepEqual(cheminDevis(`/devis/accepter/${jeton}`), { type: "page-devis", jeton });
  for (const fichier of ["pdf", "vue", "icone"]) assert.deepEqual(cheminDevis(`/devis/accepter/${jeton}/${fichier}`), { type: "fichier-devis", jeton });
  assert.deepEqual(cheminDevis("/devis/nouveau"), { type: "equipe" });
  for (const faute of ["/devis", "/devis/", "/devis/accepter", "/devis/accepter/abc", `/devis/accepter/${jeton}/autre`, `/devis/accepter/${jeton}/pdf/x`, "/devis/accepte/abc", "/Devis/accepter/abc", "/DEVIS", "/devis-accepter/abc", "/devisx", "/Devis/nouveau", "/devis/nouveau/x", "/devis/x.png"]) {
    assert.deepEqual(cheminDevis(faute), { type: "lien-introuvable" }, faute);
  }
  for (const autre of ["/", "/login", "/entreprises/x/devis/y", "/apercu/devis/x", "/api/devis/x/pdf", "/tri"]) {
    assert.deepEqual(cheminDevis(autre), { type: "hors-devis" }, autre);
  }
});
