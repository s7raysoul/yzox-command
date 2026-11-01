import assert from "node:assert/strict";
import { test } from "node:test";
import { geocodeAddress } from "@/lib/geocode";
import { addressMatches, addressQuery, pickQuoteSite, resolveQuoteSite } from "./site";

const located = { site_lat: 46.93, site_lon: 6.84, site_label: "Chemin des Vignes 4, 2022 Bevaix", show_site: true };
const unlocated = { site_lat: null, site_lon: null, site_label: null, show_site: true };

test("lieu des travaux : le projet lié l'emporte sur l'adresse du client", () => {
  const project = { lat: 46.52, lon: 6.63, address: null, commune: "Lausanne", canton: "VD" };
  assert.deepEqual(pickQuoteSite({ project, quote: located }), { lat: 46.52, lon: 6.63, label: "Lausanne, VD", source: "projet" });
  assert.equal(pickQuoteSite({ project: { ...project, address: "Rue du Bourg 1" }, quote: located })?.label, "Rue du Bourg 1");
});

test("lieu des travaux : l'adresse du client seulement si l'entreprise montre la vue aérienne", () => {
  assert.deepEqual(pickQuoteSite({ project: null, quote: located }), {
    lat: 46.93,
    lon: 6.84,
    label: "Chemin des Vignes 4, 2022 Bevaix",
    source: "adresse",
  });
  assert.equal(pickQuoteSite({ project: null, quote: { ...located, show_site: false } }), null);
});

test("lieu des travaux : sans coordonnées (ou hors de Suisse), rien", () => {
  assert.equal(pickQuoteSite({ project: null, quote: unlocated }), null);
  assert.equal(pickQuoteSite({ project: { lat: null, lon: null, commune: "Genève", canton: "GE" }, quote: unlocated }), null);
  // Projet sans coordonnées : l'adresse localisée prend le relais.
  assert.equal(pickQuoteSite({ project: { lat: null, lon: null }, quote: located })?.source, "adresse");
  assert.equal(pickQuoteSite({ project: { lat: 48.85, lon: 2.35 }, quote: unlocated }), null);
});

test("géocodage : le résultat doit porter le NPA de l'adresse cherchée", () => {
  const query = "Chemin des Vignes 4, 2022 Bevaix";
  assert.equal(addressMatches(query, "Chemin des Vignes 4 2022 Bevaix"), true);
  assert.equal(addressMatches(query, "Chemin des Vignes 4, 2022 Bevaix"), true);
  assert.equal(addressMatches(query, "Chemin des Vignes 4 1004 Lausanne"), false);
  // Sans NPA dans le texte cherché, aucun résultat n'est accepté.
  assert.equal(addressMatches("Chemin des Vignes 4, Bevaix", "Chemin des Vignes 4 2022 Bevaix"), false);
  // Le NPA est celui de la dernière ligne, pas un numéro de rue à 4 chiffres.
  assert.equal(addressMatches("Route de Lausanne 1234, 1110 Morges", "Route de Lausanne 1234 1110 Morges"), true);
  assert.equal(addressMatches("Route de Lausanne 1234, 1110 Morges", "Route de Lausanne 123, 1110 Morges"), false);
});

test("géocodage : la rue doit être la même, pas seulement commencer pareil", () => {
  assert.equal(addressMatches("Chemin des Vignes 4, 2022 Bevaix", "Chemin des Vignes-Perdues 4, 2022 Bevaix"), false);
  assert.equal(addressMatches("Chemin des Vignes-Perdues 4, 2022 Bevaix", "Chemin des Vignes 4, 2022 Bevaix"), false);
  assert.equal(addressMatches("Chemin des Vignes-Perdues 4, 2022 Bevaix", "Chemin des Vignes-Perdues 4, 2022 Bevaix"), true);
  // Tiret ou espace, majuscules : la même rue.
  assert.equal(addressMatches("chemin des vignes perdues 4, 2022 Bevaix", "Chemin des Vignes-Perdues 4, 2022 Bevaix"), true);
  // Adresse sur une ligne, avec « CH- » devant le NPA, ou précédée d'une case postale.
  assert.equal(addressMatches("Chemin des Vignes-Perdues 4 2022 Bevaix", "Chemin des Vignes-Perdues 4, 2022 Bevaix"), true);
  assert.equal(addressMatches("Chemin des Vignes-Perdues 4, CH-2022 Bevaix", "Chemin des Vignes-Perdues 4, 2022 Bevaix"), true);
  assert.equal(addressMatches("Case postale 12, Chemin des Vignes-Perdues 4, 2022 Bevaix", "Chemin des Vignes-Perdues 4, 2022 Bevaix"), true);
});

test("géocodage : abréviations courantes et accents", () => {
  assert.equal(addressMatches("Ch. des Vignes-Perdues 4, 2022 Bevaix", "Chemin des Vignes-Perdues 4, 2022 Bevaix"), true);
  assert.equal(addressMatches("Av. de la Gare 10, 1003 Lausanne", "Avenue de la Gare 10, 1003 Lausanne"), true);
  assert.equal(addressMatches("Rte de Berne 7, 1700 Fribourg", "Route de Berne 7, 1700 Fribourg"), true);
  assert.equal(addressMatches("Bd de Grancy 5, 1006 Lausanne", "Boulevard de Grancy 5, 1006 Lausanne"), true);
  assert.equal(addressMatches("Pl. du Marché 3, 1800 Vevey", "Place du Marché 3, 1800 Vevey"), true);
  assert.equal(addressMatches("Rue St-Martin 2, 1003 Lausanne", "Rue Saint-Martin 2, 1003 Lausanne"), true);
  assert.equal(addressMatches("Chemin de l'Eglise 3, 1400 Yverdon", "Chemin de l'Église 3, 1400 Yverdon-les-Bains"), true);
  assert.equal(addressMatches("Rue du Marche 3, 1800 Vevey", "Rue du Marché 3, 1800 Vevey"), true);
  assert.equal(addressMatches("Chemin de l’Église 3, 1400 Yverdon", "Chemin de l'Église 3, 1400 Yverdon-les-Bains"), true);
  // Une abréviation développée ne rend pas deux rues différentes semblables.
  assert.equal(addressMatches("Av. de la Gare 10, 1003 Lausanne", "Place de la Gare 10, 1003 Lausanne"), false);
});

test("géocodage : le numéro doit correspondre quand l'adresse en a un", () => {
  const label = "Rue du Simplon 4, 1800 Vevey";
  assert.equal(addressMatches("Rue du Simplon 4, 1800 Vevey", label), true);
  assert.equal(addressMatches("Rue du Simplon 14, 1800 Vevey", label), false);
  assert.equal(addressMatches("Rue du Simplon 5, 1800 Vevey", label), false);
  // Même bâtiment ou son voisin : « 4a » pour « 4 », une entrée « 4.1 » pour « 4 ». Mais pas « 4b » pour « 4a ».
  assert.equal(addressMatches("Rue du Simplon 4a, 1800 Vevey", label), true);
  assert.equal(addressMatches("Rue du Simplon 4, 1800 Vevey", "Rue du Simplon 4.1, 1800 Vevey"), true);
  assert.equal(addressMatches("Rue du Simplon 4 A, 1800 Vevey", "Rue du Simplon 4b, 1800 Vevey"), false);
  assert.equal(addressMatches("Rue du Simplon 12 bis, 1800 Vevey", "Rue du Simplon 12bis, 1800 Vevey"), true);
  // Un résultat sans numéro ne convient pas à une adresse qui en a un.
  assert.equal(addressMatches("Rue du Simplon 4, 1800 Vevey", "Rue du Simplon, 1800 Vevey"), false);
});

test("géocodage : sans numéro, la rue et le NPA suffisent", () => {
  assert.equal(addressMatches("Chemin des Vignes-Perdues, 2022 Bevaix", "Chemin des Vignes-Perdues 1, 2022 Bevaix"), true);
  assert.equal(addressMatches("Chemin des Vignes, 2022 Bevaix", "Chemin des Vignes-Perdues 1, 2022 Bevaix"), false);
});

/** Réponse du SearchServer de geo.admin.ch, sans appel réseau (x est la coordonnée nord, y la coordonnée est). */
async function withSearchResults<T>(labels: string[], run: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  const results = labels.map((label, i) => ({ attrs: { label, x: 1_195_000 + i * 10, y: 2_550_000 + i * 10 } }));
  globalThis.fetch = async () => Response.json({ results });
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
}

test("géocodage : le premier résultat qui correspond, pas le premier tout court", async () => {
  const query = "Chemin des Vignes 4, 2022 Bevaix";
  const accept = (label: string) => addressMatches(query, label);
  const found = await withSearchResults(
    ["Chemin des Vignes-Perdues 4 <b>2022 Bevaix</b>", "Chemin des Vignes 4 <b>2022 Bevaix</b>"],
    () => geocodeAddress(query, { accept }),
  );
  assert.equal(found?.label, "Chemin des Vignes 4, 2022 Bevaix");
  // Le cas qui avait trompé la règle du seul NPA : aucun résultat ne convient, donc aucune position.
  const none = await withSearchResults(
    ["Chemin des Vignes-Perdues 4 <b>2022 Bevaix</b>", "Chemin des Vignes-Perdues 4.1 <b>2022 Bevaix</b>"],
    () => geocodeAddress(query, { accept }),
  );
  assert.equal(none, null);
});

test("géocodage : seule la partie postale de l'adresse part, jamais le nom du client", () => {
  const sent = "Chemin des Vignes 4, 2022 Bevaix";
  assert.equal(addressQuery("Jean Dupont\nChemin des Vignes 4\n2022 Bevaix", "Jean Dupont"), sent);
  // Champ « Client » vide, nom écrit autrement que le champ « Client », adresse sur une ligne : le nom reste chez nous.
  assert.equal(addressQuery("Jean Dupont\nChemin des Vignes 4\n2022 Bevaix", null), sent);
  assert.equal(addressQuery("M. Jean Dupont\nChemin des Vignes 4\n2022 Bevaix", "Jean Dupont"), sent);
  assert.equal(addressQuery("M. et Mme Dupont\r\nChemin des Vignes 4\r\n2022 Bevaix", "Dupont"), sent);
  assert.equal(addressQuery("Jean Dupont, Chemin des Vignes 4, 2022 Bevaix", "Dupont"), sent);
  assert.equal(addressQuery("Jean Dupont\nc/o Régie du Lac\nChemin des Vignes 4\nCH-2022 Bevaix", null), "Chemin des Vignes 4, CH-2022 Bevaix");
  assert.equal(addressQuery("Chemin des Vignes 4\nCase postale 12\n2022 Bevaix", null), "Chemin des Vignes 4, Case postale 12, 2022 Bevaix");
  // Rue sans numéro : gardée, et le résultat correspond encore ; un nom à sa place ne part pas.
  const perdues = addressQuery("Jean Dupont\nChemin des Vignes-Perdues\n2022 Bevaix", null);
  assert.equal(perdues, "Chemin des Vignes-Perdues, 2022 Bevaix");
  assert.equal(addressMatches(perdues, "Chemin des Vignes-Perdues 1, 2022 Bevaix"), true);
  assert.equal(addressQuery("Grand-Rue\n2022 Bevaix", null), "Grand-Rue, 2022 Bevaix");
  assert.equal(addressQuery("Bahnhofstr.\n2502 Biel/Bienne", null), "Bahnhofstr., 2502 Biel/Bienne");
  assert.equal(addressQuery("Jean Dupont\n2022 Bevaix", null), "2022 Bevaix");
  assert.equal(addressQuery("Garage de la Place SA\n2022 Bevaix", null), "2022 Bevaix");
  // Sans NPA, rien ne part.
  assert.equal(addressQuery("Jean Dupont\nChemin des Vignes 4\nBevaix", null), "");
  assert.equal(addressQuery(null, "Jean Dupont"), "");
});

test("géocodage : le texte cherché chez geo.admin.ch ne contient pas le nom du client", async () => {
  const row = { client_name: null, client_address: "Jean Dupont\nChemin des Vignes 4\n2022 Bevaix", site_located_at: null, projects: null };
  // Client admin factice : la lecture renvoie le devis, l'écriture réussit.
  const chain: Record<string, unknown> = {};
  Object.assign(chain, {
    select: () => chain,
    update: () => chain,
    eq: () => chain,
    is: () => chain,
    maybeSingle: async () => ({ data: row, error: null }),
    then: (resolve: (result: { error: null }) => unknown) => resolve({ error: null }),
  });
  const admin = { from: () => chain } as unknown as Parameters<typeof resolveQuoteSite>[0];
  const searched: (string | null)[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => {
    searched.push(new URL(String(input)).searchParams.get("searchText"));
    return Response.json({ results: [] });
  };
  try {
    assert.equal(await resolveQuoteSite(admin, "00000000-0000-4000-8000-000000000000", { force: true }), null);
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(searched, ["Chemin des Vignes 4, 2022 Bevaix"]);
});
