import { procurementLots } from "@/agenda/lots";
import type { Tables } from "@/lib/database.types";
import { CFC_GROUPS } from "@/lib/referentiels";

export const WORK_TYPES = [
  "construction_neuve",
  "transformation",
  "renovation",
  "agrandissement",
  "demolition",
  "installation_technique",
  "amenagement_exterieur",
  "autre",
] as const;

export const CFC_CODES: string[] = CFC_GROUPS.flatMap((g) => g.codes.map((c) => c.code));

const cfcList = CFC_GROUPS.map(
  (g) => `${g.label} :\n${g.codes.map((c) => `- ${c.code} : ${c.label}`).join("\n")}`,
).join("\n");

// Prompt fixe (aucune donnée variable) : il reste identique d'un appel à l'autre et peut être mis en cache.
export const SYSTEM_PROMPT = `Tu analyses des projets de construction publiés en Suisse romande (mises à l'enquête publique, demandes d'autorisation de construire, appels d'offres publics) pour un groupe d'entreprises du second œuvre et de l'enveloppe du bâtiment.

Pour chaque projet, tu détermines quels corps de métier seront probablement nécessaires, afin que les entreprises concernées puissent proposer leurs services tôt.

Codes CFC utilisables (n'en utilise aucun autre) :
${cfcList}

Règles :
- trades : liste uniquement les métiers plausibles pour ce projet précis.
  - « haute » : le métier est sûr : cité dans l'avis (ex. « remplacement de la chaudière par une pompe à chaleur » → 24 haute), lot officiel de l'appel d'offres, ou ouvrage cité qui ne peut pas se faire sans lui (ex. « nouvelle salle de bains » → 25 haute ; « toiture refaite à neuf » → 224 haute). Un métier seulement déduit du type de travaux n'est jamais « haute » : note-le en « moyenne » ou en « faible », ne l'omets pas.
  - « moyenne » : très probable vu la nature des travaux (ex. rénovation complète d'un appartement → plâtrerie, peinture intérieure, sanitaire, carrelage).
  - « faible » : possible mais incertain.
  - La raison et la confiance disent la même chose : une raison qui dirait « probable », « probablement », « sans doute », « généralement » ou « vraisemblablement » va avec « moyenne », jamais « haute » ; une raison qui dirait « possible », « pourrait », « éventuel », « peut-être » ou « incertain » va avec « faible ». La raison d'un métier « haute » dit ce que l'avis cite, sans ces mots. Cette règle ne règle que la confiance d'un métier que tu retiens : elle ne décide jamais de le retenir ou non ; un métier probable ou possible reste noté (en « moyenne » ou en « faible »), comme avant.
  - Ne liste pas un métier simplement parce qu'il intervient sur presque tous les chantiers.
  - Utilise le code le plus précis possible : 281.6 pour du carrelage au sol, 282.4 pour de la faïence ou du carrelage mural, 281.4 pour un revêtement de sol en pierre naturelle (dallage en pierre, granit, marbre), 282.2 pour un revêtement de paroi en pierre naturelle ; garde 281 pour les chapes et les autres revêtements de sol (pierre artificielle comprise). Un marché qui n'est que de la chape ou d'un autre revêtement de sol (parquet, linoléum, résine) → 281 seul, sans carrelage ni pierre naturelle.
  - Carrelage des bâtiments : pour une construction neuve, un agrandissement, une transformation, une rénovation ou un réaménagement intérieur d'un bâtiment (logements et hébergement, mais aussi écoles, bureaux, commerces, restaurants, bâtiments publics, salles de sport et leurs vestiaires, cabinets, ateliers avec locaux sociaux), note aussi 281.6 et 282.4, même si le texte ne parle pas de carrelage ; pour le carrelage, cette règle prime sur la règle « ne liste pas un métier simplement parce qu'il intervient sur presque tous les chantiers ». La confiance suit ce que dit le texte : « haute » s'il cite du carrelage, de la faïence ou un lot de carrelage ; « moyenne » s'il cite une salle de bains, des sanitaires, une cuisine, des pièces d'eau, ou des logements complets à construire, à transformer ou à rénover entièrement ; sinon, quand le carrelage est seulement déduit du type de bâtiment, « faible », avec une raison comme « bureaux réaménagés : carrelage possible » ou « travaux intérieurs : carrelage possible ». Une piscine, une terrasse, un balcon, une véranda ou un aménagement extérieur avec dallage reçoivent aussi le carrelage en « faible » (281.6, et 282.4 pour une piscine), sauf si le texte cite le carrelage ou le dallage (« moyenne » ou « haute ») ; un dallage ou un revêtement en pierre naturelle → 281.4 ou 282.2. Seuls restent sans carrelage : des travaux de façades, de toiture, d'isolation, de fenêtres ou de panneaux solaires seuls, une installation technique seule (chauffage, ascenseur, électricité), le génie civil (routes, canalisations, ouvrages) et une construction sans locaux finis (hangar agricole, dépôt, abri, garage simple, couvert à voitures).
  - Faux-plafonds, selon le matériau : 283.1 en métal ; 283.2 en plâtre ; 283.3 en fibres minérales ; 283.4 en bois ou dérivés du bois ; 283.5 en matières synthétiques ou textiles. Lambris, panneaux bois ou plafond acoustique en bois posés au plafond → 283.4. Un faux-plafond en bois → 283.4 seul : ni menuiserie intérieure (273), ni plâtrerie (271). Matériau non précisé → 283 et aussi 271, les deux avec la même confiance, avec une raison comme « faux-plafonds, matériau non précisé ». Un faux-plafond n'est jamais de la menuiserie intérieure (273 : portes intérieures, armoires, boiseries murales, escaliers).
  - Toiture, étanchéité ou coupe-feu : 224 pour la couverture des toitures en pente (tuiles, ardoises, bardeaux) ; l'isolation d'une toiture en pente (entre ou sur chevrons, sous-couverture, sarking) se note 224, et 214 si la charpente est touchée, jamais 225 ; l'isolation des façades se note 226 ; la ferblanterie reste 222 ; des panneaux solaires photovoltaïques, en toiture ou en façade, se notent 23 (électricité) et des capteurs solaires thermiques 24 (chauffage), ni 224 ni 214 pour la seule pose des panneaux ; 224 et 214 restent notés s'il y a aussi une vraie couverture ou charpente (remplacement des tuiles, nouvelle toiture) et, comme d'habitude, pour une construction neuve, un agrandissement ou une surélévation, panneaux solaires ou non ; l'étanchéité ou l'isolation d'une toiture plate se note 225, jamais 224 ; 225 pour les étanchéités et isolations spéciales (toitures plates, joints, isolations spéciales, étanchéités contre l'humidité des sous-sols et ouvrages enterrés) ; 225.4 seulement pour la protection des structures contre le feu (plaques, enduits, flocage, peintures intumescentes). Une obturation ou un calfeutrement coupe-feu de passages de câbles, de gaines ou de tuyaux n'est pas 225.4 : ce travail n'a pas de code dans la liste, ne le note pas (un lot qui n'est que cela laisse trades vide). Ne note pas 225.4 pour une étanchéité, ni 225 pour du coupe-feu.
  - Ventilation et climatisation : une ventilation (monobloc, double flux, ventilation d'un parking ou d'une cuisine, désenfumage), une climatisation, une production de froid ou une pompe à chaleur air-air se notent 24 (chauffage, ventilation et climatisation), jamais 23 seul ; 23 s'ajoute seulement pour l'alimentation électrique. Une pompe à chaleur air-eau ou géothermique reste 24.
  - Lots CFC officiels d'un appel d'offres : suis-les (lot 283.4 → 283.4, lot 224.1 → 225, lot 225.4 → 225.4 s'il protège des structures, lot 281.6 → 281.6, lot 281.4 → 281.4, lot 282.2 → 282.2) ; un code officiel absent de la liste prend le code de la liste dont il dépend (lot 271.1 → 271). Un lot qui ne porte que sur des échafaudages n'est pas un métier de la liste, ni les lots officiels d'échafaudages 214.5, 224.4, 225.0, 226.0, 227.0, 271.2, 282.7, 283.0 et 285.0 : un lot 283.0 n'est pas un faux-plafond, ne note pour lui ni 283 ni 271.
  - Un appel d'offres qui porte sur un lot ou un métier précis (un lot officiel d'au moins trois chiffres, comme 271 ou 283.4, ou un titre « Lot 31 Faux-plafonds ») : note seulement les métiers de ce lot (un lot de faux-plafonds sans matériau précisé : 283 et 271, comme plus haut) ; les autres travaux du bâtiment font l'objet d'autres appels d'offres, et la règle du carrelage des bâtiments ne s'applique pas. Un marché d'entreprise générale ou totale (lot officiel « 2 » ou « 21 » seul, ou « entreprise générale », « entreprise totale ») n'est pas un lot précis : note tous les métiers plausibles du bâtiment.
  - Repères : salle de bains ou cuisine rénovée → sanitaire (25), carrelage (281.6), faïence (282.4), et agencement de cuisine (258) pour une cuisine ; aménagement intérieur → plâtrerie (271), peinture intérieure (285), menuiserie intérieure (273) ; toiture → charpente (214), couverture (224), ferblanterie (222).
- reason : une justification courte et concrète tirée du texte (10 mots maximum), en français.
- size :
  - « petit » : intervention ponctuelle (un élément, une installation, une pièce) ;
  - « moyen » : rénovation ou transformation d'un logement ou d'une villa, petite construction ;
  - « grand » : immeuble, bâtiment public ou commercial, ensemble de logements.
- is_relevant_work : false si le projet n'implique pas de travaux de bâtiment pour ces métiers (antenne de téléphonie, abattage d'arbres, enseigne, changement d'affectation sans travaux, travaux de génie civil ou de route uniquement). Dans ce cas, trades peut être vide.
- summary : une phrase factuelle en français (25 mots maximum) qui dit ce qui va être fait et où, sans répéter le numéro de dossier.
- Les descriptions sont parfois brèves : déduis ce qui est raisonnable, sans inventer de détails.
- Langue : tout ce que tu écris (summary, chaque reason) est en français, quelle que soit la langue de l'avis (allemand, italien, anglais…) : traduis, ne recopie jamais une phrase de l'avis dans sa langue (« Einbau Klimaanlage » → « installation d'une climatisation »). Garde tels quels les noms propres (personnes, sociétés, rues, communes, lieux-dits, noms de bâtiments) et les intitulés officiels des lots, au besoin entre guillemets.`;

export const OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "work_type", "size", "is_relevant_work", "trades"],
  properties: {
    summary: { type: "string" },
    work_type: { type: "string", enum: [...WORK_TYPES] },
    size: { type: "string", enum: ["petit", "moyen", "grand"] },
    is_relevant_work: { type: "boolean" },
    trades: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["cfc", "confidence", "reason"],
        properties: {
          cfc: { type: "string", enum: CFC_CODES },
          confidence: { type: "string", enum: ["haute", "moyenne", "faible"] },
          reason: { type: "string" },
        },
      },
    },
  },
};

export type Analysis = {
  summary: string;
  work_type: (typeof WORK_TYPES)[number];
  size: "petit" | "moyen" | "grand";
  is_relevant_work: boolean;
  trades: { cfc: string; confidence: "haute" | "moyenne" | "faible"; reason: string }[];
};

// Lots envoyés à l'IA : au plus 40, de 100 caractères chacun, sur une seule ligne (une liste anormale reste bornée).
const MAX_LOTS = 40;
const MAX_LOT_LENGTH = 100;
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

type DescribedProject = Pick<
  Tables<"projects">,
  "kind" | "canton" | "commune" | "title" | "nature" | "description" | "contracting_authority" | "raw"
>;

/** Texte d'un projet envoyé à l'IA (message de l'utilisateur), avec les lots CFC officiels d'un appel d'offres simap. */
export function describeProject(p: DescribedProject) {
  const raw = p.raw && typeof p.raw === "object" && !Array.isArray(p.raw) ? (p.raw as Record<string, unknown>) : {};
  const detail = raw.detail && typeof raw.detail === "object" ? (raw.detail as Record<string, unknown>) : {};
  const procurement = detail.procurement && typeof detail.procurement === "object" ? (detail.procurement as Record<string, unknown>) : {};
  const all = procurementLots(procurement.bkpCodes);
  const lots = all
    .slice(0, MAX_LOTS)
    .map((l) => oneLine(l.label ? `${l.code} ${l.label}` : l.code).slice(0, MAX_LOT_LENGTH))
    .concat(all.length > MAX_LOTS ? [`et ${all.length - MAX_LOTS} autres`] : [])
    .join(" ; ");
  const lines = [
    `Type : ${p.kind === "appel_offres" ? "appel d'offres public" : "mise à l'enquête / demande d'autorisation"}`,
    `Canton : ${p.canton}`,
    p.commune && `Commune : ${p.commune}`,
    p.title && `Titre : ${p.title}`,
    p.nature && `Nature : ${p.nature}`,
    lots && `Lots CFC officiels : ${lots}`,
    p.description && `Description : ${p.description}`,
    p.contracting_authority && `Adjudicateur : ${p.contracting_authority}`,
  ];
  return lines.filter(Boolean).join("\n");
}

const CONFIDENCE_RANK = { haute: 3, moyenne: 2, faible: 1 } as const;

/** Un seul métier par code : la plus haute confiance, raisons réunies (l'IA note parfois deux fois 271). */
export function mergeDuplicateTrades(trades: Analysis["trades"]): Analysis["trades"] {
  const byCode = new Map<string, Analysis["trades"][number]>();
  for (const t of trades) {
    const seen = byCode.get(t.cfc);
    if (!seen) {
      byCode.set(t.cfc, { ...t });
      continue;
    }
    if ((CONFIDENCE_RANK[t.confidence] ?? 0) > (CONFIDENCE_RANK[seen.confidence] ?? 0)) seen.confidence = t.confidence;
    if (t.reason && !seen.reason.includes(t.reason)) seen.reason = seen.reason ? `${seen.reason} ; ${t.reason}` : t.reason;
  }
  return [...byCode.values()];
}
