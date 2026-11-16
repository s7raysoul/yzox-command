import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import type { LookupAddress } from "node:dns";
import { NextRequest } from "next/server";
import { GET } from "@/app/verification-adresse-devis/route";
import {
  adresseIpInterdite,
  appelHttps,
  messageDEchec,
  resolutionSure,
  signatureDeVerification,
  signatureJuste,
  verifierDomaine,
  type Appeleur,
} from "./verification-domaine";

// Vérification d'une adresse des devis : aucun appel réel ici. L'appel est remplacé par la route elle-même (comme si le
// domaine menait au site), ou par une réponse fabriquée ; la résolution DNS, par une liste d'adresses donnée.

const cleAvant = process.env.ENCRYPTION_KEY;
beforeEach(() => {
  process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
});
afterEach(() => {
  if (cleAvant === undefined) delete process.env.ENCRYPTION_KEY;
  else process.env.ENCRYPTION_KEY = cleAvant;
});

/** Le domaine mène à ce site : l'appel arrive à la route de vérification, avec l'hôte de l'adresse appelée. */
const versLeSite = (hoteVu?: string): Appeleur => async (adresse) => {
  const reponse = await GET(new NextRequest(adresse, { headers: { host: hoteVu ?? adresse.host } }));
  return { statut: reponse.status, corps: await reponse.text() };
};

test("signature : propre à l'hôte et au défi, et à la clé du serveur", () => {
  const s = signatureDeVerification("devis.exemple.ch", "d".repeat(43))!;
  assert.match(s, /^[0-9a-f]{64}$/);
  assert.notEqual(signatureDeVerification("devis.autre.ch", "d".repeat(43)), s);
  assert.notEqual(signatureDeVerification("devis.exemple.ch", "e".repeat(43)), s);
  process.env.ENCRYPTION_KEY = Buffer.alloc(32, 8).toString("base64");
  assert.notEqual(signatureDeVerification("devis.exemple.ch", "d".repeat(43)), s);
  delete process.env.ENCRYPTION_KEY;
  assert.equal(signatureDeVerification("devis.exemple.ch", "d".repeat(43)), null);
  assert.equal(signatureJuste(` ${"a".repeat(64)}\n`, "a".repeat(64)), true);
  assert.equal(signatureJuste("a".repeat(63), "a".repeat(64)), false);
});

test("route de vérification : signe l'hôte où elle est appelée ; défi mal formé ou serveur sans clé : réponse vide", async () => {
  const defi = "x".repeat(43);
  const reponse = await GET(new NextRequest(`https://devis.exemple.ch/verification-adresse-devis?defi=${defi}`, { headers: { host: "devis.exemple.ch" } }));
  assert.equal(reponse.status, 200);
  assert.equal(await reponse.text(), signatureDeVerification("devis.exemple.ch", defi));
  assert.equal(reponse.headers.get("cache-control"), "private, no-store");
  assert.equal(reponse.headers.get("x-robots-tag"), "noindex, nofollow");
  for (const faux of ["", "court", "x".repeat(65), "x".repeat(42) + "!"]) {
    const r = await GET(new NextRequest(`https://devis.exemple.ch/verification-adresse-devis?defi=${encodeURIComponent(faux)}`, { headers: { host: "devis.exemple.ch" } }));
    assert.equal(r.status, 404, faux);
    assert.equal(await r.text(), "", faux);
  }
  delete process.env.ENCRYPTION_KEY;
  const sansCle = await GET(new NextRequest(`https://devis.exemple.ch/verification-adresse-devis?defi=${defi}`, { headers: { host: "devis.exemple.ch" } }));
  assert.equal(sansCle.status, 404);
});

test("vérification : juste quand le domaine mène au site et que le site y voit ce domaine ; un défi neuf à chaque fois", async () => {
  const defis = new Set<string>();
  const appeleur: Appeleur = async (adresse) => {
    assert.equal(adresse.protocol, "https:");
    assert.equal(adresse.hostname, "devis.exemple.ch");
    assert.equal(adresse.pathname, "/verification-adresse-devis");
    defis.add(adresse.searchParams.get("defi")!);
    return versLeSite()(adresse);
  };
  assert.deepEqual(await verifierDomaine("devis.exemple.ch", appeleur), { ok: true });
  assert.deepEqual(await verifierDomaine("devis.exemple.ch", appeleur), { ok: true });
  assert.equal(defis.size, 2);
  // Derrière Netlify, si le site voyait un autre hôte que celui du client, la vérification le dit : le proxy ne pourrait pas
  // reconnaître ce domaine.
  assert.deepEqual(await verifierDomaine("devis.exemple.ch", versLeSite("erigo-app.netlify.app")), { ok: false, raison: "autre-site" });
});

test("vérification : une réponse recopiée, une page d'un autre site, une redirection ou un échec ne posent rien", async () => {
  const recopiee = signatureDeVerification("devis.exemple.ch", "y".repeat(43))!;
  assert.deepEqual(await verifierDomaine("devis.exemple.ch", async () => ({ statut: 200, corps: recopiee })), { ok: false, raison: "autre-site" });
  assert.deepEqual(await verifierDomaine("devis.exemple.ch", async () => ({ statut: 200, corps: "<html>Site vitrine</html>" })), { ok: false, raison: "autre-site" });
  assert.deepEqual(await verifierDomaine("devis.exemple.ch", async () => ({ statut: 301, corps: "" })), { ok: false, raison: "redirection" });
  assert.deepEqual(await verifierDomaine("devis.exemple.ch", async () => ({ statut: 404, corps: "" })), { ok: false, raison: "autre-site" });
  for (const echec of ["dns", "certificat", "delai", "interdite", "trop-grand"] as const) {
    assert.deepEqual(await verifierDomaine("devis.exemple.ch", async () => ({ echec })), { ok: false, raison: echec });
  }
  delete process.env.ENCRYPTION_KEY;
  let appele = false;
  assert.deepEqual(
    await verifierDomaine("devis.exemple.ch", async () => {
      appele = true;
      return { statut: 200, corps: "" };
    }),
    { ok: false, raison: "cle" },
  );
  assert.equal(appele, false);
});

test("adresses interdites : internes, locales, réservées, IPv6 qui portent une IPv4 ; adresses publiques permises", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1", "::", "::ffff:10.0.0.1", "::ffff:127.0.0.1", "fd00::1", "fe80::1", "64:ff9b::a00:1", "2002:a00:1::", "ff02::1", "pas-une-ip"]) {
    assert.equal(adresseIpInterdite(ip), true, ip);
  }
  for (const ip of ["75.2.60.5", "99.83.231.61", "8.8.8.8", "172.32.0.1", "2a05:d014:58f:6200::1", "2600:1f18::1"]) assert.equal(adresseIpInterdite(ip), false, ip);
});

test("résolution à la connexion : une seule adresse interne suffit à refuser ; sinon les adresses passent telles quelles", async () => {
  const avec = (adresses: LookupAddress[]) =>
    resolutionSure((_hote, _options, rappel) => rappel(null, adresses));
  const resoudre = (lookup: ReturnType<typeof resolutionSure>, all: boolean) =>
    new Promise<{ erreur: NodeJS.ErrnoException | null; adresse: unknown; famille?: number }>((resolve) =>
      lookup("devis.exemple.ch", { all }, (erreur, adresse, famille) => resolve({ erreur, adresse, famille })),
    );
  const publiques = [{ address: "75.2.60.5", family: 4 }, { address: "2a05:d014:58f:6200::1", family: 6 }];
  assert.deepEqual(await resoudre(avec(publiques), true), { erreur: null, adresse: publiques, famille: undefined });
  assert.deepEqual(await resoudre(avec(publiques), false), { erreur: null, adresse: "75.2.60.5", famille: 4 });
  const melangees = await resoudre(avec([{ address: "75.2.60.5", family: 4 }, { address: "10.0.0.8", family: 4 }]), true);
  assert.equal(melangees.erreur?.code, "ADRESSE_INTERDITE");
  assert.equal((await resoudre(avec([]), true)).erreur?.code, "ADRESSE_INTERDITE");
  const introuvable = resolutionSure((_h, _o, rappel) => rappel(Object.assign(new Error("introuvable"), { code: "ENOTFOUND" }), []));
  assert.equal((await resoudre(introuvable, true)).erreur?.code, "ENOTFOUND");
});

test("appel réel : refusé avant tout réseau hors https ou hors port 443", async () => {
  assert.deepEqual(await appelHttps(new URL("http://devis.exemple.ch/verification-adresse-devis")), { echec: "reseau" });
  assert.deepEqual(await appelHttps(new URL("https://devis.exemple.ch:8443/verification-adresse-devis")), { echec: "reseau" });
});

test("messages d'échec : en mots simples, avec le domaine", () => {
  assert.match(messageDEchec("devis.exemple.ch", "dns"), /devis\.exemple\.ch n'existe pas encore.*CNAME/);
  assert.match(messageDEchec("devis.exemple.ch", "certificat"), /cadenas/);
  assert.match(messageDEchec("devis.exemple.ch", "autre-site"), /ne mène pas à ce site/);
  assert.match(messageDEchec("devis.exemple.ch", "cle"), /clé du serveur/);
});
