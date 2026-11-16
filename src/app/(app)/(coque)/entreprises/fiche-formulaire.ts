import type { TablesInsert, TablesUpdate } from "@/lib/database.types";
import { metiersAEnregistrer } from "@/companies/metiers";
import { CANTON_CODES, PROJECT_SIZE_CODES } from "@/lib/referentiels";

// Lecture du formulaire de la fiche d'une entreprise (lot 7b), module pur : createCompany et updateCompany le lisent, les tests
// aussi. Depuis la carte de l'entreprise, la fiche ne porte plus les coordonnées : leur enregistrement ne les écrit jamais.

/**
 * Champs que porte la carte de l'entreprise ((plein-ecran)/carte-entreprise, enregistrerCarteEntreprise) : seule la carte les
 * change. La fiche ne les envoie pas, et son enregistrement ne les touche pas, même si un formulaire les envoyait.
 */
export const CHAMPS_DE_LA_CARTE = ["legal_name", "address", "phone", "email", "signatory_name", "signatory_role"] as const;

function text(formData: FormData, key: string) {
  const value = String(formData.get(key) ?? "").trim();
  return value === "" ? null : value;
}

/** Fiche lue du formulaire. metiersDeLaFiche : codes déjà enregistrés (modification), conservés s'ils restent cochés. */
export function parseCompany(formData: FormData, metiersDeLaFiche: readonly string[] = []): TablesInsert<"companies"> | string {
  const name = text(formData, "name");
  if (!name) return "Le nom de l'entreprise est obligatoire.";

  const cantons = formData.getAll("cantons").map(String).filter((c) => CANTON_CODES.includes(c));
  if (cantons.length === 0) return "Choisissez au moins un canton.";

  const radiusRaw = text(formData, "radius_km");
  const radius = radiusRaw === null ? null : Number(radiusRaw);
  if (radius !== null && (!Number.isInteger(radius) || radius <= 0)) {
    return "Le rayon doit être un nombre entier de kilomètres.";
  }

  const email = text(formData, "email");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "L'adresse e-mail n'est pas valide.";

  const employees = optionalInteger(text(formData, "employees_count"));
  const founded = optionalInteger(text(formData, "founded_year"));
  if (Number.isNaN(employees)) return "L'effectif doit être un nombre entier.";
  if (Number.isNaN(founded) || (founded !== null && (founded < 1800 || founded > 2100))) {
    return "L'année de fondation n'est pas valide.";
  }

  // Vide : 30 jours, comme à la création de la colonne.
  const validity = optionalInteger(text(formData, "quote_validity_days")) ?? 30;
  if (Number.isNaN(validity) || validity < 1 || validity > 365) return "La validité des devis doit être un nombre de jours entre 1 et 365.";
  const paymentTerms = text(formData, "quote_payment_terms");
  if (paymentTerms && paymentTerms.length > 500) return "Les conditions de paiement sont trop longues (500 caractères au maximum).";

  return {
    name,
    activity_description: text(formData, "activity_description"),
    cfc_codes: metiersAEnregistrer(formData.getAll("cfc_codes").map(String), metiersDeLaFiche),
    cantons,
    communes: (text(formData, "communes") ?? "")
      .split(/[,\n]/)
      .map((c) => c.trim())
      .filter(Boolean),
    base_locality: text(formData, "base_locality"),
    radius_km: radius,
    project_sizes: formData.getAll("project_sizes").map(String).filter((s) => PROJECT_SIZE_CODES.includes(s)),
    wants_public_tenders: formData.get("wants_public_tenders") === "on",
    email,
    phone: text(formData, "phone"),
    website: text(formData, "website"),
    address: text(formData, "address"),
    signature: text(formData, "signature"),
    reference_projects: text(formData, "reference_projects"),
    letter_template: text(formData, "letter_template"),
    legal_name: text(formData, "legal_name"),
    uid_number: text(formData, "uid_number"),
    signatory_name: text(formData, "signatory_name"),
    signatory_role: text(formData, "signatory_role"),
    contact_name: text(formData, "contact_name"),
    employees_count: employees,
    founded_year: founded,
    insurance_rc: text(formData, "insurance_rc"),
    certifications: text(formData, "certifications"),
    presentation: text(formData, "presentation"),
    quote_validity_days: validity,
    quote_payment_terms: paymentTerms,
    is_active: formData.get("is_active") === "on",
  };
}

/** Entier facultatif : null si vide, NaN si invalide. */
function optionalInteger(value: string | null) {
  if (value === null) return null;
  const n = Number(value);
  return Number.isInteger(n) ? n : NaN;
}


/**
 * Ce que l'enregistrement de la fiche écrit : la fiche lue, sans les champs de la carte. Une carte changée entre-temps (autre
 * onglet, autre personne) garde ainsi ses valeurs ; rien d'ancien ne repart chez les clients.
 */
export function ficheSansLaCarte(fiche: TablesInsert<"companies">): TablesUpdate<"companies"> {
  const copie: Record<string, unknown> = { ...fiche };
  for (const champ of CHAMPS_DE_LA_CARTE) delete copie[champ];
  return copie as TablesUpdate<"companies">;
}

/**
 * Où revenir après l'enregistrement de la fiche : sur la page de l'entreprise, avec de quoi dire « Fiche enregistrée » et,
 * s'il y en a, combien de lettres en préparation ont repris ses informations (ou que ce report a échoué).
 */
export function adresseApresEnregistrement(companyId: string, report: { error?: unknown; total: number; lettres: readonly unknown[] } | null): string {
  const page = `/entreprises/${companyId}`;
  if (report?.error) return `${page}?reprises=erreur`;
  if (report && report.total > 0) return `${page}?reprises=${report.total}&lettres=${report.lettres.length}`;
  return `${page}?enregistree=1`;
}

/** Le message montré à l'arrivée sur la page de l'entreprise, d'après son adresse ; null s'il n'y a rien à dire. */
export function messageApresEnregistrement(params: { enregistree?: string | string[]; reprises?: string | string[]; lettres?: string | string[] }, texteReprises: string | null): string | null {
  if (texteReprises) return texteReprises;
  const e = Array.isArray(params.enregistree) ? params.enregistree[0] : params.enregistree;
  return e === "1" ? "Fiche enregistrée." : null;
}
