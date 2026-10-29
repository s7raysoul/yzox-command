"use client";

import Link from "next/link";
import { startTransition, useActionState } from "react";
import type { Tables } from "@/lib/database.types";
import { CANTONS, CFC_GROUPS, PROJECT_SIZES } from "@/lib/referentiels";
import type { CompanyFormState } from "./actions";

type Company = Tables<"companies">;

const inputClass =
  "mt-1 block w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-fg focus:border-accent focus:ring-2 focus:ring-accent/30 focus:outline-none";

export function CompanyForm({
  company,
  action,
  submitLabel,
}: {
  company?: Company;
  action: (state: CompanyFormState, formData: FormData) => Promise<CompanyFormState>;
  submitLabel: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const cantons = company?.cantons ?? CANTONS.map((c) => c.code);
  const sizes = company?.project_sizes ?? PROJECT_SIZES.map((s) => s.code);

  return (
    <form
      action={formAction}
      // Soumission manuelle : évite que React vide le formulaire quand la validation échoue.
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        startTransition(() => formAction(formData));
      }}
      className="space-y-6"
    >
      <Section title="Identité">
        <Field label="Nom de l'entreprise" required>
          <input name="name" required defaultValue={company?.name} className={inputClass} />
        </Field>
        <Field
          label="Activités"
          hint="Décrivez ce que fait l'entreprise : l'IA s'en sert pour juger si un projet la concerne."
        >
          <textarea name="activity_description" rows={3} defaultValue={company?.activity_description ?? ""} className={inputClass} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="is_active" defaultChecked={company?.is_active ?? true} className="size-4 accent-accent" />
          Entreprise active (reçoit des projets)
        </label>
      </Section>

      <Section title="Métiers (codes CFC)">
        <div className="grid gap-5 sm:grid-cols-2">
          {CFC_GROUPS.map((group) => (
            <fieldset key={group.label}>
              <legend className="mb-2 text-sm font-medium text-fg-2">{group.label}</legend>
              <div className="space-y-1.5">
                {group.codes.map((cfc) => (
                  <label key={cfc.code} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      name="cfc_codes"
                      value={cfc.code}
                      defaultChecked={company?.cfc_codes.includes(cfc.code)}
                      className="size-4 accent-accent"
                    />
                    <span className="w-12 shrink-0 font-mono text-xs text-muted">{cfc.code}</span>
                    {cfc.label}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      </Section>

      <Section title="Zone et type de chantiers">
        <fieldset>
          <legend className="text-sm font-medium text-fg-2">Cantons</legend>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
            {CANTONS.map((c) => (
              <label key={c.code} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="cantons" value={c.code} defaultChecked={cantons.includes(c.code)} className="size-4 accent-accent" />
                {c.label}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Localité de base" hint="Commune ou NPA suisse (ex. « Bulle » ou « 1630 ») : point de départ du rayon.">
            <input name="base_locality" defaultValue={company?.base_locality ?? ""} className={inputClass} />
          </Field>
          <Field label="Rayon d'intervention (km)" hint="À vol d'oiseau depuis la localité de base. Laisser vide pour tout le canton.">
            <input name="radius_km" type="number" min={1} inputMode="numeric" defaultValue={company?.radius_km ?? ""} className={inputClass} />
          </Field>
        </div>
        <BasePosition company={company} />
        <Field label="Communes prioritaires" hint="Séparées par des virgules (facultatif). Leurs projets passent en tête de liste.">
          <textarea name="communes" rows={2} defaultValue={company?.communes.join(", ") ?? ""} className={inputClass} />
        </Field>
        <p className="text-xs text-muted">
          Les projets situés au-delà du rayon sont retirés des projets pertinents, de la carte, du récapitulatif et des
          brouillons automatiques ; les projets sans position (appels d&apos;offres simap) restent proposés. Les communes
          prioritaires passent en premier dans la liste des projets et les brouillons automatiques.
        </p>
        <fieldset>
          <legend className="text-sm font-medium text-fg-2">Taille des chantiers visés</legend>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
            {PROJECT_SIZES.map((s) => (
              <label key={s.code} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="project_sizes" value={s.code} defaultChecked={sizes.includes(s.code)} className="size-4 accent-accent" />
                {s.label}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="wants_public_tenders"
            defaultChecked={company?.wants_public_tenders ?? true}
            className="size-4 accent-accent"
          />
          Intéressée par les marchés publics (simap)
        </label>
      </Section>

      <Section title="Coordonnées">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="E-mail">
            <input name="email" type="email" defaultValue={company?.email ?? ""} className={inputClass} />
          </Field>
          <Field label="Téléphone">
            <input name="phone" type="tel" defaultValue={company?.phone ?? ""} className={inputClass} />
          </Field>
          <Field label="Site web">
            <input name="website" defaultValue={company?.website ?? ""} className={inputClass} />
          </Field>
          <Field label="Adresse">
            <input name="address" defaultValue={company?.address ?? ""} className={inputClass} />
          </Field>
        </div>
      </Section>

      <Section title="Renseignements administratifs (repris dans les offres)">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Raison sociale complète" hint="Ex. « MS Charpente et Couverture Sàrl ».">
            <input name="legal_name" defaultValue={company?.legal_name ?? ""} className={inputClass} />
          </Field>
          <Field label="N° IDE" hint="CHE-123.456.789">
            <input name="uid_number" defaultValue={company?.uid_number ?? ""} className={inputClass} />
          </Field>
          <Field label="Personne habilitée à signer">
            <input name="signatory_name" defaultValue={company?.signatory_name ?? ""} className={inputClass} />
          </Field>
          <Field label="Fonction du signataire">
            <input name="signatory_role" defaultValue={company?.signatory_role ?? ""} className={inputClass} />
          </Field>
          <Field label="Interlocuteur pour les offres">
            <input name="contact_name" defaultValue={company?.contact_name ?? ""} className={inputClass} />
          </Field>
          <Field label="Assurance RC" hint="Assureur et montant couvert.">
            <input name="insurance_rc" defaultValue={company?.insurance_rc ?? ""} className={inputClass} />
          </Field>
          <Field label="Effectif">
            <input name="employees_count" type="number" min={0} inputMode="numeric" defaultValue={company?.employees_count ?? ""} className={inputClass} />
          </Field>
          <Field label="Année de fondation">
            <input name="founded_year" type="number" min={1800} max={2100} inputMode="numeric" defaultValue={company?.founded_year ?? ""} className={inputClass} />
          </Field>
        </div>
        <Field label="Certifications, labels, CCT, associations">
          <textarea name="certifications" rows={2} defaultValue={company?.certifications ?? ""} className={inputClass} />
        </Field>
        <Field label="Présentation de l'entreprise" hint="Quelques phrases que l'IA reprendra dans les lettres.">
          <textarea name="presentation" rows={3} defaultValue={company?.presentation ?? ""} className={inputClass} />
        </Field>
      </Section>

      <Section title="Pour les offres">
        <Field label="Références" hint="Chantiers réalisés à citer dans les offres.">
          <textarea name="reference_projects" rows={3} defaultValue={company?.reference_projects ?? ""} className={inputClass} />
        </Field>
        <Field label="Modèle de lettre" hint="Base que l'IA adaptera à chaque projet.">
          <textarea name="letter_template" rows={5} defaultValue={company?.letter_template ?? ""} className={inputClass} />
        </Field>
        <Field label="Signature">
          <textarea name="signature" rows={3} defaultValue={company?.signature ?? ""} className={inputClass} />
        </Field>
      </Section>

      {state.error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      )}

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-accent px-4 py-2.5 font-medium text-white hover:bg-accent-hover disabled:opacity-60"
        >
          {pending ? "Enregistrement…" : submitLabel}
        </button>
        <Link href="/entreprises" className="rounded-lg px-4 py-2.5 text-muted hover:bg-surface-2">
          Annuler
        </Link>
      </div>
    </form>
  );
}

/** Position trouvée pour la localité de base (enregistrée), ou avertissement si le rayon ne peut pas s'appliquer. */
function BasePosition({ company }: { company?: Company }) {
  if (!company?.base_locality) {
    return company?.radius_km ? (
      <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
        Indiquez une localité de base : sans elle, le rayon n&apos;est pas appliqué.
      </p>
    ) : null;
  }
  if (company.base_east == null) {
    return (
      <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
        Localité introuvable : le rayon n&apos;est pas appliqué. Vérifiez l&apos;orthographe ou indiquez le NPA.
      </p>
    );
  }
  return (
    <p className="text-sm text-muted">
      Position trouvée : <span className="font-medium text-fg-2">{company.base_label ?? company.base_locality}</span>{" "}
      (geo.admin.ch / swisstopo)
    </p>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-2xl border border-line bg-surface p-5">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Field({
  label,
  hint,
  required,
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-fg-2">
        {label}
        {required && <span className="text-danger"> *</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}
