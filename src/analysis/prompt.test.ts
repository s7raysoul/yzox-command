import assert from "node:assert/strict";
import { test } from "node:test";
import { CFC_CODES, OUTPUT_SCHEMA, SYSTEM_PROMPT, describeProject, mergeDuplicateTrades } from "./prompt";

test("consigne : la liste des codes proposés à l'IA, faux-plafonds par matériau compris", () => {
  assert.deepEqual(CFC_CODES, [
    "112", "201", "211", "214", "221", "222", "224", "225", "225.4", "226", "227", "228", "23", "24", "25", "258", "26",
    "271", "272", "273", "281", "281.4", "281.6", "282.2", "282.4", "283", "283.1", "283.2", "283.3", "283.4", "283.5", "285", "287", "421",
  ]);
  for (const line of [
    "- 283 : Faux-plafonds",
    "- 283.1 : Faux-plafonds en métal",
    "- 283.5 : Faux-plafonds en matières synthétiques ou textiles",
    "- 283.2 : Faux-plafonds en plâtre",
    "- 283.3 : Faux-plafonds en fibres minérales",
    "- 283.4 : Faux-plafonds en bois",
    "- 225.4 : Revêtements coupe-feu",
    "- 281.4 : Revêtements de sol en pierre naturelle",
    "- 282.2 : Revêtements de paroi en pierre naturelle",
  ]) {
    assert.ok(SYSTEM_PROMPT.includes(line), line);
  }
  assert.deepEqual(OUTPUT_SCHEMA.properties.trades.items.properties.cfc.enum, CFC_CODES);
  assert.deepEqual(OUTPUT_SCHEMA.required, ["summary", "work_type", "size", "is_relevant_work", "trades"], "format de sortie inchangé");
});

test("consigne A : le carrelage classe juste — cité « haute », pièces d'eau ou logements complets « moyenne », déduit « faible »", () => {
  assert.match(SYSTEM_PROMPT, /- Carrelage des bâtiments : pour une construction neuve, un agrandissement, une transformation, une rénovation ou un réaménagement intérieur d'un bâtiment \(logements et hébergement, mais aussi écoles, bureaux, commerces, restaurants, bâtiments publics, salles de sport et leurs vestiaires, cabinets, ateliers avec locaux sociaux\), note aussi 281\.6 et 282\.4, même si le texte ne parle pas de carrelage/);
  assert.match(SYSTEM_PROMPT, /pour le carrelage, cette règle prime sur la règle « ne liste pas un métier simplement parce qu'il intervient sur presque tous les chantiers »/);
  assert.match(SYSTEM_PROMPT, /La confiance suit ce que dit le texte : « haute » s'il cite du carrelage, de la faïence ou un lot de carrelage ; « moyenne » s'il cite une salle de bains, des sanitaires, une cuisine, des pièces d'eau, ou des logements complets à construire, à transformer ou à rénover entièrement ; sinon, quand le carrelage est seulement déduit du type de bâtiment, « faible », avec une raison comme « bureaux réaménagés : carrelage possible »/);
  assert.match(SYSTEM_PROMPT, /Une piscine, une terrasse, un balcon, une véranda ou un aménagement extérieur avec dallage reçoivent aussi le carrelage en « faible » \(281\.6, et 282\.4 pour une piscine\), sauf si le texte cite le carrelage ou le dallage/);
  assert.match(SYSTEM_PROMPT, /un dallage ou un revêtement en pierre naturelle → 281\.4 ou 282\.2/);
  assert.match(SYSTEM_PROMPT, /Seuls restent sans carrelage : des travaux de façades, de toiture, d'isolation, de fenêtres ou de panneaux solaires seuls/);
  assert.doesNotMatch(SYSTEM_PROMPT, /note aussi 281\.6 et 282\.4 même si le texte ne parle pas de carrelage, en « moyenne »/, "plus de « moyenne » d'office");
  assert.match(SYSTEM_PROMPT, /n'est que de la chape .* → 281 seul, sans carrelage ni pierre naturelle/);
  assert.match(SYSTEM_PROMPT, /la règle du carrelage des bâtiments ne s'applique pas/, "un lot précis ne note toujours que son métier");
});

test("consigne : les repères d'avant ce lot sont inchangés, mot pour mot (refonte-v4)", () => {
  for (const ligne of [
    "  - « moyenne » : très probable vu la nature des travaux (ex. rénovation complète d'un appartement → plâtrerie, peinture intérieure, sanitaire, carrelage).",
    "  - Repères : salle de bains ou cuisine rénovée → sanitaire (25), carrelage (281.6), faïence (282.4), et agencement de cuisine (258) pour une cuisine ; aménagement intérieur → plâtrerie (271), peinture intérieure (285), menuiserie intérieure (273) ; toiture → charpente (214), couverture (224), ferblanterie (222).",
  ]) {
    assert.ok(SYSTEM_PROMPT.split("\n").includes(ligne), ligne);
  }
});

test("consigne B : faux-plafonds selon le matériau (codes officiels), jamais de la menuiserie", () => {
  assert.match(SYSTEM_PROMPT, /283\.1 en métal ; 283\.2 en plâtre ; 283\.3 en fibres minérales ; 283\.4 en bois ou dérivés du bois ; 283\.5 en matières synthétiques ou textiles/);
  assert.match(SYSTEM_PROMPT, /Lambris, panneaux bois ou plafond acoustique en bois posés au plafond → 283\.4/);
  assert.match(SYSTEM_PROMPT, /Un faux-plafond en bois → 283\.4 seul : ni menuiserie intérieure \(273\), ni plâtrerie \(271\)/);
  assert.match(SYSTEM_PROMPT, /Matériau non précisé → 283 et aussi 271, les deux avec la même confiance, avec une raison comme « faux-plafonds, matériau non précisé »/);
  assert.match(SYSTEM_PROMPT, /Un faux-plafond n'est jamais de la menuiserie intérieure \(273 : portes intérieures, armoires, boiseries murales, escaliers\)/);
});

test("consigne : toiture plate en 225 (jamais 224), coupe-feu des structures seulement, échafaudages", () => {
  assert.match(SYSTEM_PROMPT, /224 pour la couverture des toitures en pente \(tuiles, ardoises, bardeaux\) ; l'isolation d'une toiture en pente/);
  assert.match(SYSTEM_PROMPT, /l'isolation des façades se note 226 ; la ferblanterie reste 222 ;/);
  assert.match(SYSTEM_PROMPT, /panneaux solaires ou non ; l'étanchéité ou l'isolation d'une toiture plate se note 225, jamais 224/);
  assert.doesNotMatch(SYSTEM_PROMPT, /ferblanterie de toiture\)/, "la ferblanterie n'est pas de la couverture");
  assert.match(SYSTEM_PROMPT, /Un lot qui ne porte que sur des échafaudages n'est pas un métier de la liste, ni les lots officiels d'échafaudages 214\.5, 224\.4, 225\.0, 226\.0, 227\.0, 271\.2, 282\.7, 283\.0 et 285\.0/);
  assert.match(SYSTEM_PROMPT, /225\.4 seulement pour la protection des structures contre le feu \(plaques, enduits, flocage, peintures intumescentes\)/);
  assert.match(SYSTEM_PROMPT, /Une obturation ou un calfeutrement coupe-feu de passages de câbles, de gaines ou de tuyaux n'est pas 225\.4 : ce travail n'a pas de code dans la liste, ne le note pas/);
  assert.match(SYSTEM_PROMPT, /Ne note pas 225\.4 pour une étanchéité, ni 225 pour du coupe-feu/);
  assert.match(SYSTEM_PROMPT, /lot 283\.4 → 283\.4, lot 224\.1 → 225, lot 225\.4 → 225\.4 s'il protège des structures/);
  assert.match(SYSTEM_PROMPT, /un lot 283\.0 n'est pas un faux-plafond, ne note pour lui ni 283 ni 271/);
  assert.doesNotMatch(SYSTEM_PROMPT, /lot 224\.1 → 224|224 comprend l'étanchéité|lot 283\.0 → 283/);
});

test("consigne : un lot précis ne note que son métier ; une entreprise générale ou totale n'est pas un lot précis", () => {
  assert.match(SYSTEM_PROMPT, /un lot officiel d'au moins trois chiffres, comme 271 ou 283\.4, ou un titre « Lot 31 Faux-plafonds »\) : note seulement les métiers de ce lot \(un lot de faux-plafonds sans matériau précisé : 283 et 271, comme plus haut\)/);
  assert.match(SYSTEM_PROMPT, /la règle du carrelage des bâtiments ne s'applique pas/);
  assert.match(SYSTEM_PROMPT, /Un marché d'entreprise générale ou totale \(lot officiel « 2 » ou « 21 » seul, ou « entreprise générale », « entreprise totale »\) n'est pas un lot précis : note tous les métiers plausibles du bâtiment/);
});

const base = { kind: "enquete", canton: "VD", commune: null, title: null, nature: null, description: null, contracting_authority: null, raw: null };

test("description envoyée à l'IA : les lots CFC officiels d'un appel d'offres simap, libellé français", () => {
  const text = describeProject({
    ...base,
    kind: "appel_offres",
    commune: "Pully",
    title: "Collège principal de Pully - Lot 31 Faux-plafonds en bois",
    description: "Fourniture et pose de faux-plafonds en bois.",
    raw: {
      detail: {
        procurement: {
          bkpCodes: [{ code: "283.4", label: { de: "Deckenbekleidungen aus Holz", fr: "Faux-plafonds en bois, dérivés du bois" } }],
        },
      },
    },
  });
  assert.equal(
    text,
    [
      "Type : appel d'offres public",
      "Canton : VD",
      "Commune : Pully",
      "Titre : Collège principal de Pully - Lot 31 Faux-plafonds en bois",
      "Lots CFC officiels : 283.4 Faux-plafonds en bois, dérivés du bois",
      "Description : Fourniture et pose de faux-plafonds en bois.",
    ].join("\n"),
  );
});

test("description envoyée à l'IA : sans lots, rien de plus qu'avant", () => {
  assert.equal(describeProject({ ...base, title: "Villa", raw: { NO_FAO: "1" } }), "Type : mise à l'enquête / demande d'autorisation\nCanton : VD\nTitre : Villa");
  assert.equal(describeProject({ ...base, raw: { detail: { procurement: { bkpCodes: "?" } } } }), "Type : mise à l'enquête / demande d'autorisation\nCanton : VD");
});

test("description envoyée à l'IA : lots bornés (40 au plus, 100 caractères, une ligne)", () => {
  const bkpCodes = Array.from({ length: 45 }, (_, i) => ({ code: `2${String(i).padStart(2, "0")}`, label: { fr: `Lot\n${"x".repeat(200)}` } }));
  const line = describeProject({ ...base, kind: "appel_offres", raw: { detail: { procurement: { bkpCodes } } } }).split("\n").find((l) => l.startsWith("Lots"))!;
  const lots = line.replace("Lots CFC officiels : ", "").split(" ; ");
  assert.equal(lots.length, 41);
  assert.equal(lots[40], "et 5 autres");
  assert.ok(lots.slice(0, 40).every((l) => l.length <= 100 && !l.includes("\n")));
  assert.ok(lots[0].startsWith("200 Lot xxx"));
});

test("un seul métier par code : la plus haute confiance, raisons réunies", () => {
  assert.deepEqual(
    mergeDuplicateTrades([
      { cfc: "271", confidence: "moyenne", reason: "plâtrerie" },
      { cfc: "283", confidence: "haute", reason: "lot" },
      { cfc: "271", confidence: "haute", reason: "faux-plafonds, matériau non précisé" },
      { cfc: "271", confidence: "faible", reason: "plâtrerie" },
    ]),
    [
      { cfc: "271", confidence: "haute", reason: "plâtrerie ; faux-plafonds, matériau non précisé" },
      { cfc: "283", confidence: "haute", reason: "lot" },
    ],
  );
});

test("consigne : la pierre naturelle sous 281.4 et 282.2, jamais sous 281 seul ; la chape seule reste 281 seul", () => {
  assert.match(SYSTEM_PROMPT, /281\.4 pour un revêtement de sol en pierre naturelle \(dallage en pierre, granit, marbre\), 282\.2 pour un revêtement de paroi en pierre naturelle ; garde 281 pour les chapes et les autres revêtements de sol \(pierre artificielle comprise\)/);
  assert.match(SYSTEM_PROMPT, /n'est que de la chape ou d'un autre revêtement de sol \(parquet, linoléum, résine\) → 281 seul, sans carrelage ni pierre naturelle/);
  assert.match(SYSTEM_PROMPT, /un dallage ou un revêtement en pierre naturelle → 281\.4 ou 282\.2/);
  assert.match(SYSTEM_PROMPT, /lot 281\.4 → 281\.4, lot 282\.2 → 282\.2\)/);
});

test("consigne : les panneaux solaires vont à l'électricité (23) ou au chauffage (24), pas à la couverture ni à la charpente", () => {
  assert.match(SYSTEM_PROMPT, /des panneaux solaires photovoltaïques, en toiture ou en façade, se notent 23 \(électricité\) et des capteurs solaires thermiques 24 \(chauffage\), ni 224 ni 214 pour la seule pose des panneaux ; 224 et 214 restent notés s'il y a aussi une vraie couverture ou charpente \(remplacement des tuiles, nouvelle toiture\) et, comme d'habitude, pour une construction neuve, un agrandissement ou une surélévation, panneaux solaires ou non/);
  // Les règles voisines tiennent toujours.
  assert.match(SYSTEM_PROMPT, /la ferblanterie reste 222 ; des panneaux solaires/);
  assert.match(SYSTEM_PROMPT, /l'étanchéité ou l'isolation d'une toiture plate se note 225, jamais 224/);
  assert.match(SYSTEM_PROMPT, /des travaux de façades, de toiture, d'isolation, de fenêtres ou de panneaux solaires seuls/);
  assert.ok(CFC_CODES.includes("23") && CFC_CODES.includes("24"), "codes de la liste, aucun inventé");
});

test("consigne : l'isolation d'une toiture en pente à la couverture ou la charpente ; toiture plate en 225 ; façades en 226", () => {
  assert.match(SYSTEM_PROMPT, /l'isolation d'une toiture en pente \(entre ou sur chevrons, sous-couverture, sarking\) se note 224, et 214 si la charpente est touchée, jamais 225/);
  assert.match(SYSTEM_PROMPT, /l'étanchéité ou l'isolation d'une toiture plate se note 225, jamais 224/);
  assert.match(SYSTEM_PROMPT, /l'isolation des façades se note 226/);
  assert.match(SYSTEM_PROMPT, /ni 224 ni 214 pour la seule pose des panneaux/, "la règle des panneaux solaires tient");
});

test("consigne : ventilation, climatisation, froid et pompe à chaleur air-air en 24, jamais 23 seul", () => {
  assert.match(SYSTEM_PROMPT, /- Ventilation et climatisation : une ventilation \(monobloc, double flux, ventilation d'un parking ou d'une cuisine, désenfumage\), une climatisation, une production de froid ou une pompe à chaleur air-air se notent 24 \(chauffage, ventilation et climatisation\), jamais 23 seul ; 23 s'ajoute seulement pour l'alimentation électrique\. Une pompe à chaleur air-eau ou géothermique reste 24\./);
  assert.ok(CFC_CODES.includes("24") && CFC_CODES.includes("226"), "codes de la liste, aucun inventé");
});

test("consigne : tout texte de l'analyse est en français, quelle que soit la langue de l'avis (noms propres et lots tels quels)", () => {
  assert.match(SYSTEM_PROMPT, /- Langue : tout ce que tu écris \(summary, chaque reason\) est en français, quelle que soit la langue de l'avis \(allemand, italien, anglais…\) : traduis, ne recopie jamais une phrase de l'avis dans sa langue/);
  assert.match(SYSTEM_PROMPT, /« Einbau Klimaanlage » → « installation d'une climatisation »/);
  assert.match(SYSTEM_PROMPT, /Garde tels quels les noms propres \(personnes, sociétés, rues, communes, lieux-dits, noms de bâtiments\) et les intitulés officiels des lots/);
  // Les deux textes produits (le titre court de l'écran est tiré du résumé) restent dits « en français ».
  assert.match(SYSTEM_PROMPT, /- reason : une justification courte et concrète tirée du texte \(10 mots maximum\), en français\./);
  assert.match(SYSTEM_PROMPT, /- summary : une phrase factuelle en français/);
});

test("consigne : la confiance suit le barème du patron, et la raison dit la même chose qu'elle", () => {
  // 5 = sûr ou lot officiel → « haute » ; 4 = probable → « moyenne » ; 3 = possible → « faible ».
  assert.match(SYSTEM_PROMPT, /- « haute » : le métier est sûr : cité dans l'avis \(ex\. « remplacement de la chaudière par une pompe à chaleur » → 24 haute\), lot officiel de l'appel d'offres, ou ouvrage cité qui ne peut pas se faire sans lui/);
  assert.match(SYSTEM_PROMPT, /Un métier seulement déduit du type de travaux n'est jamais « haute » : note-le en « moyenne » ou en « faible », ne l'omets pas\./);
  assert.match(SYSTEM_PROMPT, /une raison qui dirait « probable », « probablement », « sans doute », « généralement » ou « vraisemblablement » va avec « moyenne », jamais « haute »/);
  assert.match(SYSTEM_PROMPT, /une raison qui dirait « possible », « pourrait », « éventuel », « peut-être » ou « incertain » va avec « faible »/);
  assert.match(SYSTEM_PROMPT, /La raison d'un métier « haute » dit ce que l'avis cite, sans ces mots\./);
  // Elle ne touche que la confiance d'un métier retenu : jamais moins de métiers « possibles » (le patron ne veut pas moins de chantiers).
  assert.match(SYSTEM_PROMPT, /Cette règle ne règle que la confiance d'un métier que tu retiens : elle ne décide jamais de le retenir ou non ; un métier probable ou possible reste noté \(en « moyenne » ou en « faible »\), comme avant\./);
  // Les niveaux « moyenne » et « faible » ne changent pas de sens.
  assert.ok(SYSTEM_PROMPT.split("\n").includes("  - « faible » : possible mais incertain."));
  assert.doesNotMatch(SYSTEM_PROMPT, /explicitement mentionné ou indispensable/, "l'ancienne définition de « haute » a disparu");
});
