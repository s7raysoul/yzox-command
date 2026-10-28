import { CFC_CODES } from "@/analysis/prompt";

const stringList = { type: "array", items: { type: "string" } };

function objectList(fields: Record<string, object>) {
  return {
    type: "array",
    items: { type: "object", additionalProperties: false, required: Object.keys(fields), properties: fields },
  };
}

const text = { type: "string" };

// Valeurs inconnues : chaîne vide ou liste vide (jamais d'invention).
export const DOSSIER_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "summary",
    "object",
    "contracting_authority",
    "procedure",
    "lots",
    "key_dates",
    "award_criteria",
    "participation_conditions",
    "documents_to_provide",
    "guarantees_insurance",
    "key_quantities",
    "technical_requirements",
    "attention_points",
    "offer_checklist",
    "contacts",
    "trades",
    "company_fit",
  ],
  properties: {
    summary: text,
    object: text,
    contracting_authority: text,
    procedure: text,
    lots: objectList({ name: text, description: text, estimated_value: text }),
    key_dates: objectList({
      label: text,
      date: { type: "string", description: "Format AAAA-MM-JJ, ou vide si inconnue" },
      time: text,
      mandatory: { type: "boolean" },
      note: text,
    }),
    award_criteria: objectList({ criterion: text, weight: text, details: text }),
    participation_conditions: stringList,
    documents_to_provide: stringList,
    guarantees_insurance: stringList,
    key_quantities: stringList,
    technical_requirements: stringList,
    attention_points: stringList,
    offer_checklist: stringList,
    contacts: objectList({ role: text, name: text, email: text, phone: text }),
    trades: objectList({ cfc: { type: "string", enum: CFC_CODES }, reason: text }),
    company_fit: objectList({
      company: text,
      fit: { type: "string", enum: ["forte", "moyenne", "faible"] },
      comment: text,
    }),
  },
};

export type DossierExtraction = {
  summary: string;
  object: string;
  contracting_authority: string;
  procedure: string;
  lots: { name: string; description: string; estimated_value: string }[];
  key_dates: { label: string; date: string; time: string; mandatory: boolean; note: string }[];
  award_criteria: { criterion: string; weight: string; details: string }[];
  participation_conditions: string[];
  documents_to_provide: string[];
  guarantees_insurance: string[];
  key_quantities: string[];
  technical_requirements: string[];
  attention_points: string[];
  offer_checklist: string[];
  contacts: { role: string; name: string; email: string; phone: string }[];
  trades: { cfc: string; reason: string }[];
  company_fit: { company: string; fit: "forte" | "moyenne" | "faible"; comment: string }[];
};
