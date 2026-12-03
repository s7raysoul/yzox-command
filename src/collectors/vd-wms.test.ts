import assert from "node:assert/strict";
import { test } from "node:test";
import { TempsEcoule } from "./http";
import { PHRASE_DU_SECOURS_VD, collecteVaudoise, projetVaudois, vdCamac } from "./vd-camac";
import { ReponseWmsChangee, VD_CAMAC_LAYER, VD_WMS, adresseWms, interrogerLeWms, lireLaCoucheVd, lireReponseWms } from "./vd-wms";

// Secours de la couche vaudoise par le service de carte (WMS) : lecture de la réponse, choix du chemin, et le même projet
// quel que soit le chemin. Aucun appel réseau : les lectures sont remplacées.

const champ = (nom: string, valeur: string) =>
  `      <esri_wms:Field><esri_wms:FieldName><![CDATA[${nom}]]></esri_wms:FieldName><esri_wms:FieldValue><![CDATA[${valeur}]]></esri_wms:FieldValue></esri_wms:Field>`;

function objet(valeurs: Record<string, string>, point: string | null) {
  return `    <esri_wms:FeatureInfo>
<esri_wms:CRS>2056</esri_wms:CRS>
${Object.entries(valeurs).map(([n, v]) => champ(n, v)).join("\n")}
${point ? `      <esri_wms:Field>
        <esri_wms:FieldName>Shape</esri_wms:FieldName>
        <esri_wms:FieldValue><![CDATA[Point]]></esri_wms:FieldValue>
        <esri_wms:FieldGeometry>
<esri_wms:Point>${point}</esri_wms:Point>
        </esri_wms:FieldGeometry>
      </esri_wms:Field>` : ""}
    </esri_wms:FeatureInfo>`;
}

const reponse = (...objets: string[]) => `<?xml version="1.0" encoding="UTF-8"?>
<esri_wms:FeatureInfoResponse version="1.3.0"
	xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
	xmlns:esri_wms="http://www.esri.com/wms"
	xmlns="http://www.esri.com/wms">
  <esri_wms:FeatureInfoCollection layername="vd.demande_permis_construire">
${objets.join("\n")}
  </esri_wms:FeatureInfoCollection>
</esri_wms:FeatureInfoResponse>`;

// Deux objets réels de la réponse du 3.12.2026 (enquêtes en cours, tout le canton), réduits à eux seuls ; aucun nom de personne.
const ACCORDE = objet(
  {
    OBJECTID: "159379",
    "N° CAMAC": "254477",
    "N° FAO": "P-10-88-1-2026-ME",
    "Date enquête": "Du 04.11.2026 au 03.12.2026",
    Nature: "Transformation(s)",
    Description: "Construction de deux lucarnes en toiture, une terrasse et un auvent d'entrée.",
    "Décision communale": "Accordé",
    "Date décision": "01.12.2026",
    "Avis d’enquête": "https://www.actis.vd.ch/rest/exp/idqry/9008/param/254477",
    "Statut demande": "Enquête publique en cours",
  },
  "2570337.000000,1134147.000000",
);
const EN_COURS = objet(
  {
    OBJECTID: "159101",
    "N° CAMAC": "253449",
    "N° FAO": "P-139-92-1-2026-ME",
    "Date enquête": "Du 18.11.2026 au 17.12.2026",
    Nature: "Construction nouvelle",
    Description: "Construction d'un couvert à voiture au-dessus de la place pour handicapé.",
    "Décision communale": "Null",
    "Date décision": "Null",
    "Avis d’enquête": "https://www.actis.vd.ch/rest/exp/idqry/9008/param/253449",
    "Statut demande": "Enquête publique en cours",
  },
  "2504910.000000,1134650.000000",
);

test("WMS : chaque objet sous les noms du service REST, « Null » vaut null, le point en LV95", () => {
  assert.deepEqual(lireReponseWms(reponse(ACCORDE, EN_COURS)), [
    {
      attributes: {
        NO_CAMAC: 254477,
        NO_FAO: "P-10-88-1-2026-ME",
        DATE_ENQUETE: "Du 04.11.2026 au 03.12.2026",
        NATURE: "Transformation(s)",
        DESCRIPTION: "Construction de deux lucarnes en toiture, une terrasse et un auvent d'entrée.",
        DECISION_COMMUNALE: "Accordé",
        DATE_DECISION: "01.12.2026",
        ETAT: "Enquête publique en cours",
      },
      geometry: { x: 2570337, y: 1134147 },
    },
    {
      attributes: {
        NO_CAMAC: 253449,
        NO_FAO: "P-139-92-1-2026-ME",
        DATE_ENQUETE: "Du 18.11.2026 au 17.12.2026",
        NATURE: "Construction nouvelle",
        DESCRIPTION: "Construction d'un couvert à voiture au-dessus de la place pour handicapé.",
        DECISION_COMMUNALE: null,
        DATE_DECISION: null,
        ETAT: "Enquête publique en cours",
      },
      geometry: { x: 2504910, y: 1134650 },
    },
  ]);
});

/** Un objet complet (tous les champs lus), aux valeurs vides sauf celles données. */
const complet = (valeurs: Record<string, string>, point: string | null) =>
  objet(
    {
      "N° CAMAC": "1",
      "N° FAO": "Null",
      "Date enquête": "Null",
      Nature: "Null",
      Description: "Null",
      "Décision communale": "Null",
      "Date décision": "Null",
      "Statut demande": "Null",
      ...valeurs,
    },
    point,
  );

test("WMS : réponse vide, erreur du service, réponse changée de forme", () => {
  assert.deepEqual(lireReponseWms(reponse()), []);
  assert.throws(
    () => lireReponseWms(`<?xml version="1.0"?><ServiceExceptionReport><ServiceException code="LayerNotDefined">Couche inconnue</ServiceException></ServiceExceptionReport>`),
    /Service de carte vaudois : Couche inconnue/,
  );
  assert.throws(() => lireReponseWms("<html><body>Maintenance</body></html>"), ReponseWmsChangee);
  assert.throws(() => lireReponseWms(reponse(objet({ "Numéro": "254477" }, "1,2"))), /sans n° CAMAC lisible/);
});

test("WMS : l'adresse demande tout le canton, le format qui porte le point, et le filtre du statut", () => {
  const url = new URL(adresseWms("ETAT = 'Enquête publique en cours'", 1500));
  assert.equal(`${url.origin}${url.pathname}`, VD_WMS);
  const p = url.searchParams;
  assert.equal(p.get("REQUEST"), "GetFeatureInfo");
  assert.equal(p.get("INFO_FORMAT"), "application/vnd.esri.wms_raw_xml");
  assert.equal(p.get("CRS"), "EPSG:2056");
  assert.equal(p.get("FEATURE_COUNT"), "1500");
  assert.deepEqual(JSON.parse(p.get("LAYERDEFS")!), { "vd.demande_permis_construire": "ETAT = 'Enquête publique en cours'" });
});

test("WMS : une réponse qui atteint le plafond est refusée (jamais une liste coupée présentée comme entière)", async () => {
  await assert.rejects(interrogerLeWms("x", 2, async () => reponse(ACCORDE, EN_COURS)), /plafond de 2 est atteint/);
  assert.equal((await interrogerLeWms("x", 3, async () => reponse(ACCORDE, EN_COURS))).length, 2);
});

const CHAMPS = ["NO_CAMAC", "NO_FAO", "DATE_ENQUETE", "NATURE", "DESCRIPTION", "ETAT"] as const;
const rien = async () => {};

test("chemin : l'adresse habituelle répond, le service de carte n'est pas appelé", async () => {
  const appels: string[] = [];
  const lue = await lireLaCoucheVd("ETAT = 'x'", CHAMPS, {
    max: 10,
    lireRest: (async (layer: string, params: Record<string, string>) => {
      appels.push(`${layer} ${params.where} ${params.outFields}`);
      return [];
    }) as never,
    lireWms: async (url) => (appels.push(url), reponse()),
    pause: rien,
  });
  assert.equal(lue.chemin, "rest");
  assert.deepEqual(appels, [`${VD_CAMAC_LAYER} ETAT = 'x' NO_CAMAC,NO_FAO,DATE_ENQUETE,NATURE,DESCRIPTION,ETAT`]);
});

test("chemin : adresse habituelle en panne → service de carte, avec la panne ; les deux en panne → les deux dans l'erreur", async () => {
  const panne = (async () => {
    throw new Error("HTTP 404 sur www.ogc.vd.ch");
  }) as never;
  let pauses = 0;
  const lue = await lireLaCoucheVd("ETAT = 'x'", CHAMPS, { max: 10, lireRest: panne, lireWms: async () => reponse(EN_COURS), pause: async () => void pauses++ });
  assert.equal(lue.chemin, "wms");
  assert.equal(lue.panne, "HTTP 404 sur www.ogc.vd.ch");
  assert.equal(pauses, 1, "une pause entre les deux requêtes");
  assert.deepEqual(Object.keys(lue.features[0].attributes), [...CHAMPS], "seulement les champs demandés");

  await assert.rejects(
    lireLaCoucheVd("ETAT = 'x'", CHAMPS, {
      max: 10,
      lireRest: panne,
      lireWms: async () => {
        throw new Error("HTTP 503 sur www.ogc.vd.ch");
      },
      pause: rien,
    }),
    /Adresse habituelle de l'État : HTTP 404 sur www\.ogc\.vd\.ch ; service de carte : HTTP 503 sur www\.ogc\.vd\.ch/,
  );
});

test("chemin : le temps de la collecte écoulé n'est pas une panne (pas de secours) ; essayerRest false va droit au secours", async () => {
  let wms = 0;
  await assert.rejects(
    lireLaCoucheVd("x", CHAMPS, {
      max: 10,
      lireRest: (async () => {
        throw new TempsEcoule("www.ogc.vd.ch");
      }) as never,
      lireWms: async () => (wms++, reponse()),
      pause: rien,
    }),
    TempsEcoule,
  );
  assert.equal(wms, 0);

  let rest = 0;
  let pauses = 0;
  const lue = await lireLaCoucheVd("x", CHAMPS, {
    max: 10,
    essayerRest: false,
    lireRest: (async () => (rest++, [])) as never,
    lireWms: async () => reponse(ACCORDE),
    pause: async () => void pauses++,
  });
  assert.equal(lue.chemin, "wms");
  assert.equal(rest, 0);
  assert.equal(pauses, 0);
});

test("le même projet, que l'objet vienne de l'adresse habituelle ou du service de carte", () => {
  // Tel que le rend le service REST (outFields de l'ancien collecteur).
  const parRest = projetVaudois({
    attributes: {
      NO_CAMAC: 253449,
      NO_FAO: "P-139-92-1-2026-ME",
      DATE_ENQUETE: "Du 18.11.2026 au 17.12.2026",
      NATURE: "Construction nouvelle",
      DESCRIPTION: "Construction d'un couvert à voiture au-dessus de la place pour handicapé.",
      ETAT: "Enquête publique en cours",
    },
    geometry: { x: 2504910, y: 1134650 },
  });
  const parWms = projetVaudois(lireReponseWms(reponse(EN_COURS))[0]);
  assert.deepEqual(parWms, parRest);
  assert.deepEqual(JSON.stringify(parWms.raw), JSON.stringify(parRest.raw), "raw : mêmes champs, même ordre");
  assert.equal(parWms.source_ref, "253449");
  assert.equal(parWms.inquiry_start, "2026-11-18");
  assert.equal(parWms.inquiry_end, "2026-12-17");
  assert.equal(parWms.published_on, "2026-11-18");
  assert.equal(parWms.lv95_east, 2504910);
  assert.equal((parWms.raw as Record<string, unknown>).DECISION_COMMUNALE, undefined, "rien de plus que l'ancien collecteur");
});

test("collecteur vaudois : sa phrase de secours dit la vérité en mots simples", () => {
  assert.equal(vdCamac.source, "vd_camac");
  assert.match(PHRASE_DU_SECOURS_VD, /^lu par le service de carte de l'État de Vaud, parce que son adresse habituelle est en panne\./);
  assert.doesNotMatch(PHRASE_DU_SECOURS_VD, /HTTP|WMS|REST/);
});

test("collecteur vaudois : par le secours, la phrase est donnée ; un dossier d'un autre statut (filtre ignoré) arrête tout", async () => {
  const panne = (async () => {
    throw new Error("HTTP 404 sur www.ogc.vd.ch");
  }) as never;
  const phrases: string[] = [];
  const projets = await collecteVaudoise(() => {}, (p) => phrases.push(p), { lireRest: panne, lireWms: async () => reponse(ACCORDE, EN_COURS), pause: rien });
  assert.deepEqual(projets.map((p) => p.source_ref), ["254477", "253449"]);
  assert.deepEqual(phrases, [PHRASE_DU_SECOURS_VD]);

  const REALISE = complet({ "N° CAMAC": "195022", "Statut demande": "Réalisé" }, "2537900,1151940");
  await assert.rejects(
    collecteVaudoise(() => {}, undefined, { lireRest: panne, lireWms: async () => reponse(EN_COURS, REALISE), pause: rien }),
    /1 dossier qui n'est pas en enquête publique ; le filtre n'a pas été appliqué, rien n'est enregistré/,
  );

  const sansSecours: string[] = [];
  await collecteVaudoise(() => {}, (p) => sansSecours.push(p), { lireRest: (async () => []) as never, pause: rien });
  assert.deepEqual(sansSecours, [], "adresse habituelle : aucune phrase");
});


test("WMS : un champ renommé ou un point illisible refuse la réponse (rien n'efface les dates ni la position en base)", () => {
  // Tous les champs lus sont exigés, même vides : « Null » vaut null, un champ absent est une réponse changée.
  const vide = lireReponseWms(reponse(complet({ Nature: "Adjonction" }, "2537900,1151940")));
  assert.equal(vide[0].attributes.NATURE, "Adjonction");
  assert.equal(vide[0].attributes.DATE_ENQUETE, null);
  assert.deepEqual(vide[0].geometry, { x: 2537900, y: 1151940 });
  // L'État renomme « Date enquête » : sans cette garde, les dates de tous les projets vaudois passeraient à vide.
  const renomme = objet(
    { "N° CAMAC": "254477", "N° FAO": "x", "Date d'enquête": "Du 04.11.2026 au 03.12.2026", Nature: "x", Description: "x", "Décision communale": "Null", "Date décision": "Null", "Statut demande": "Enquête publique en cours" },
    "2570337,1134147",
  );
  assert.throws(() => lireReponseWms(reponse(EN_COURS, renomme)), /l'objet 254477 n'a plus le champ « Date enquête »/);
  assert.throws(() => lireReponseWms(reponse(objet({ "N° CAMAC": "1", Nature: "Adjonction" }, "1,2"))), ReponseWmsChangee);
  // Le point : exigé pour la collecte (la commune et les notes en dépendent), pas pour le suivi des décisions.
  assert.throws(() => lireReponseWms(reponse(complet({}, null))), /l'objet 1 n'a pas de point lisible/);
  assert.throws(() => lireReponseWms(reponse(complet({}, "2 537 900 ; 1 151 940"))), /n'a pas de point lisible/);
  const sansPoint = lireReponseWms(reponse(complet({}, null)), { point: false });
  assert.equal(sansPoint[0].geometry, undefined);
  assert.equal(sansPoint[0].attributes.NO_CAMAC, 1);
});

test("collecteur vaudois : une réponse vide du service de carte est une erreur, jamais une collecte réussie sans nouveauté", async () => {
  const panne = (async () => {
    throw new Error("HTTP 404 sur www.ogc.vd.ch");
  }) as never;
  const phrases: string[] = [];
  await assert.rejects(
    collecteVaudoise(() => {}, (p) => phrases.push(p), { lireRest: panne, lireWms: async () => reponse(), pause: rien }),
    /aucune enquête en cours dans la réponse.*rien n'est enregistré/,
  );
  assert.deepEqual(phrases, [], "pas de phrase de secours pour une lecture refusée");
});
