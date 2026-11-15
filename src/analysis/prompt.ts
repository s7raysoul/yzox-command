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
  - « haute » : le métier est explicitement mentionné ou indispensable (ex. « remplacement de la chaudière par une pompe à chaleur » → 24 haute).
  - « moyenne » : très probable vu la nature des travaux (ex. rénovation complète d'un appartement → plâtrerie, peinture intérieure, sanitaire, carrelage).
  - « faible » : possible mais incertain.
  - Ne liste pas un métier simplement parce qu'il intervient sur presque tous les chantiers.
  - Utilise le code le plus précis possible : 281.6 pour du carrelage au sol, 282.4 pour de la faïence ou du carrelage mural ; garde 281 pour les chapes et les autres revêtements de sol. Un marché qui n'est que de la chape ou d'un autre revêtement de sol (parquet, linoléum, résine) → 281 seul, sans carrelage.
  - Carrelage des logements : pour une construction neuve, un agrandissement ou une transformation lourde de logements (villa, immeuble d'habitation, appartements, EMS, hôtel : partout où il y a des salles d'eau), note aussi 281.6 et 282.4 même si le texte ne parle pas de carrelage, en « moyenne », avec une raison comme « logements neufs : salles d'eau carrelées probables ». Jamais pour un bâtiment sans salles d'eau (hangar, halle, dépôt, garage, route, toiture ou façade seule).
  - Faux-plafonds, selon le matériau : 283.4 en bois ou dérivés du bois ; 283.2 en plâtre ; 283.3 en fibres minérales. Un faux-plafond en bois → 283.4 seul : ni menuiserie intérieure (273), ni plâtrerie (271). En métal, en autre matériau ou matériau non précisé → 283 et aussi 271, avec une raison comme « faux-plafonds, matériau non précisé ». Un faux-plafond n'est jamais de la menuiserie intérieure (273 : portes intérieures, armoires, boiseries, escaliers).
  - Étanchéité ou coupe-feu : 225 pour l'étanchéité (toitures plates, terrasses, sous-sols, ouvrages enterrés) ; 225.4 pour les revêtements et obturations coupe-feu (protection incendie des structures, flocage, peinture intumescente, plaques ou calfeutrements coupe-feu). Ne note pas 225.4 pour une étanchéité, ni 225 pour du coupe-feu.
  - Lots CFC officiels d'un appel d'offres : suis-les (lot 283.4 → 283.4, lot 225.4 → 225.4, lot 281.6 → 281.6) ; un code officiel absent de la liste prend le code de la liste dont il dépend (lot 271.1 → 271, lot 283.1 → 283).
  - Un appel d'offres qui porte sur un lot ou un métier précis (lots CFC officiels, « Lot 31 Faux-plafonds ») : note seulement les métiers de ce lot (un lot de faux-plafonds en métal ou sans matériau précisé : 283 et 271, comme plus haut) ; les autres travaux du bâtiment font l'objet d'autres appels d'offres. La règle du carrelage des logements ne s'applique pas à un tel appel d'offres.
  - Repères : salle de bains ou cuisine rénovée → sanitaire (25), carrelage (281.6), faïence (282.4), et agencement de cuisine (258) pour une cuisine ; aménagement intérieur → plâtrerie (271), peinture intérieure (285), menuiserie intérieure (273) ; toiture → charpente (214), couverture (224), ferblanterie (222).
- reason : une justification courte et concrète tirée du texte (10 mots maximum), en français.
- size :
  - « petit » : intervention ponctuelle (un élément, une installation, une pièce) ;
  - « moyen » : rénovation ou transformation d'un logement ou d'une villa, petite construction ;
  - « grand » : immeuble, bâtiment public ou commercial, ensemble de logements.
- is_relevant_work : false si le projet n'implique pas de travaux de bâtiment pour ces métiers (antenne de téléphonie, abattage d'arbres, enseigne, changement d'affectation sans travaux, travaux de génie civil ou de route uniquement). Dans ce cas, trades peut être vide.
- summary : une phrase factuelle en français (25 mots maximum) qui dit ce qui va être fait et où, sans répéter le numéro de dossier.
- Les descriptions sont parfois brèves : déduis ce qui est raisonnable, sans inventer de détails.`;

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

type DescribedProject = Pick<
  Tables<"projects">,
  "kind" | "canton" | "commune" | "title" | "nature" | "description" | "contracting_authority" | "raw"
>;

/** Texte d'un projet envoyé à l'IA (message de l'utilisateur), avec les lots CFC officiels d'un appel d'offres simap. */
export function describeProject(p: DescribedProject) {
  const raw = p.raw && typeof p.raw === "object" && !Array.isArray(p.raw) ? (p.raw as Record<string, unknown>) : {};
  const detail = raw.detail && typeof raw.detail === "object" ? (raw.detail as Record<string, unknown>) : {};
  const procurement = detail.procurement && typeof detail.procurement === "object" ? (detail.procurement as Record<string, unknown>) : {};
  const lots = procurementLots(procurement.bkpCodes)
    .map((l) => (l.label ? `${l.code} ${l.label}` : l.code))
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
