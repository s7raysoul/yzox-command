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
  - Utilise le code le plus précis possible : 281.6 pour du carrelage au sol, 282.4 pour de la faïence ou du carrelage mural ; garde 281 pour les chapes et les autres revêtements de sol.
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
