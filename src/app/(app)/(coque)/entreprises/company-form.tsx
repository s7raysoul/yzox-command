"use client";

import { Check, ChevronDown, MapPin } from "lucide-react";
import { startTransition, useActionState, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field, FormMessage, checkClass, inputClass, textareaClass } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import type { Tables } from "@/lib/database.types";
import { AIDE_FAUX_PLAFONDS, autresMetiers, avertissementFauxPlafonds } from "@/companies/metiers";
import { CANTONS, CFC_GROUPS, PROJECT_SIZES } from "@/lib/referentiels";
import type { CompanyFormState } from "./actions";

type Company = Tables<"companies">;

// Case à cocher en pastille : surlignée en bleu quand elle est cochée, 40 px de haut au doigt.
const chipClass =
  "inline-flex min-h-10 cursor-pointer items-center gap-2.5 rounded-control border border-line-strong bg-surface px-3 py-2 text-left text-small text-fg-2 transition-colors select-none hover:border-faint hover:bg-surface-2 has-checked:border-accent has-checked:bg-accent-soft has-checked:text-fg";

const legendClass = "mb-2 text-small font-medium text-fg-2";

/** Fiche d'une entreprise (création et modification) : sections titrées, bouton d'enregistrement toujours visible en bas. */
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
  // Métiers cochés, suivis pour l'avertissement des faux-plafonds (les cases restent non contrôlées).
  const [metiers, setMetiers] = useState<string[]>(company?.cfc_codes ?? []);
  const avertissement = avertissementFauxPlafonds(metiers);

  return (
    <form
      action={formAction}
      // Soumission manuelle : évite que React vide le formulaire quand la validation échoue.
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        startTransition(() => formAction(formData));
      }}
      className="min-w-0 divide-y divide-line rounded-panel border border-line bg-surface"
    >
      <FormSection id="identite" title="Identité" description="Le nom de l'entreprise (obligatoire) et ce qu'elle fait.">
        <Field label="Nom de l'entreprise">
          <input name="name" required defaultValue={company?.name} className={inputClass} />
        </Field>
        <Field label="Activités" hint="Décrivez ce que fait l'entreprise : l'IA s'en sert pour juger si un projet la concerne.">
          <textarea name="activity_description" rows={3} defaultValue={company?.activity_description ?? ""} className={textareaClass} />
        </Field>
        <CheckRow name="is_active" defaultChecked={company?.is_active ?? true} label="Entreprise active" hint="Elle reçoit des projets." />
      </FormSection>

      <FormSection id="metiers" title="Métiers" description="Cochez les travaux que l'entreprise réalise (codes CFC). Les projets sont triés selon ces métiers.">
        {CFC_GROUPS.map((group) => (
          <fieldset key={group.label} className="min-w-0">
            <legend className={legendClass}>{group.label}</legend>
            <div className="flex flex-wrap gap-2">
              {group.codes.map((cfc) => (
                <label key={cfc.code} className={cn(chipClass, "group")}>
                  <input
                    type="checkbox"
                    name="cfc_codes"
                    value={cfc.code}
                    defaultChecked={company?.cfc_codes.includes(cfc.code)}
                    onChange={(e) => {
                      const { checked, value } = e.currentTarget;
                      setMetiers((prev) => (checked ? [...prev, value] : prev.filter((c) => c !== value)));
                    }}
                    className={checkClass}
                  />
                  <span>
                    <span className="mr-1.5 text-muted tabular-nums group-has-checked:text-fg-2">{cfc.code}</span>
                    {cfc.label}
                  </span>
                </label>
              ))}
            </div>
            {group.codes.some((c) => c.code === "283") && (
              <div className="mt-2 space-y-2">
                <p className="text-small text-muted">{AIDE_FAUX_PLAFONDS}</p>
                {avertissement && <Notice tone="warning">{avertissement}</Notice>}
              </div>
            )}
          </fieldset>
        ))}
        {autresMetiers(company?.cfc_codes).length > 0 && (
          <fieldset className="min-w-0">
            <legend className={legendClass}>Autres métiers de la fiche</legend>
            <div className="flex flex-wrap gap-2">
              {autresMetiers(company?.cfc_codes).map((code) => (
                <label key={code} className={cn(chipClass, "group")}>
                  <input type="checkbox" name="cfc_codes" value={code} defaultChecked className={checkClass} />
                  <span>
                    Autre métier : <span className="tabular-nums">{code}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
      </FormSection>

      <FormSection id="zone" title="Zone d'intervention" description="Les cantons couverts (au moins un), le rayon autour de la localité de base et les communes à privilégier.">
        <fieldset className="min-w-0">
          <legend className={legendClass}>Cantons</legend>
          <div className="flex flex-wrap gap-2">
            {CANTONS.map((c) => (
              <label key={c.code} className={chipClass}>
                <input type="checkbox" name="cantons" value={c.code} defaultChecked={cantons.includes(c.code)} className={checkClass} />
                {c.label}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Localité de base" hint="Commune ou NPA suisse (ex. « Bulle » ou « 1630 ») : point de départ du rayon.">
            <input name="base_locality" defaultValue={company?.base_locality ?? ""} className={inputClass} />
          </Field>
          <Field label="Rayon d'intervention (km)" hint="À vol d'oiseau depuis la localité de base. Laissez vide pour tout le canton.">
            <input name="radius_km" type="number" min={1} inputMode="numeric" defaultValue={company?.radius_km ?? ""} className={inputClass} />
          </Field>
        </div>
        <BasePosition company={company} />
        <Field label="Communes prioritaires" optional hint="Séparées par des virgules. Leurs projets passent en tête de liste.">
          <textarea name="communes" rows={2} defaultValue={company?.communes.join(", ") ?? ""} className={textareaClass} />
        </Field>
        <details className="group">
          <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 rounded-control text-small font-medium text-fg-2 hover:text-fg [&::-webkit-details-marker]:hidden">
            Comment la zone filtre les projets
            <ChevronDown className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
          </summary>
          <p className="mt-1 max-w-[68ch] text-small text-muted">
            Les projets situés au-delà du rayon sont retirés des projets pertinents, de la carte, du récapitulatif et des brouillons automatiques ; les
            projets sans position (appels d&apos;offres simap) restent proposés. Les communes prioritaires passent en premier dans la liste des projets
            et les brouillons automatiques.
          </p>
        </details>
      </FormSection>

      <FormSection id="chantiers" title="Chantiers visés" description="La taille des chantiers qui intéressent l'entreprise et les marchés publics.">
        <fieldset className="min-w-0">
          <legend className={legendClass}>Taille des chantiers</legend>
          <div className="flex flex-wrap gap-2">
            {PROJECT_SIZES.map((s) => (
              <label key={s.code} className={chipClass}>
                <input type="checkbox" name="project_sizes" value={s.code} defaultChecked={sizes.includes(s.code)} className={checkClass} />
                {s.label}
              </label>
            ))}
          </div>
        </fieldset>
        <CheckRow
          name="wants_public_tenders"
          defaultChecked={company?.wants_public_tenders ?? true}
          label="Intéressée par les marchés publics"
          hint="Appels d'offres publiés sur simap.ch."
        />
      </FormSection>

      <FormSection id="coordonnees" title="Coordonnées" description="Comment joindre l'entreprise.">
        <div className="grid gap-5 sm:grid-cols-2">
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
      </FormSection>

      <FormSection id="administratif" title="Renseignements administratifs" description="Repris dans les offres, les devis et les dossiers d'appel d'offres.">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Raison sociale complète" hint="Ex. « MS Charpente et Couverture Sàrl ».">
            <input name="legal_name" defaultValue={company?.legal_name ?? ""} className={inputClass} />
          </Field>
          <Field label="N° IDE" hint="Format CHE-123.456.789.">
            <input name="uid_number" defaultValue={company?.uid_number ?? ""} className={cn(inputClass, "tabular-nums")} />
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
            <input
              name="employees_count"
              type="number"
              min={0}
              inputMode="numeric"
              defaultValue={company?.employees_count ?? ""}
              className={cn(inputClass, "tabular-nums")}
            />
          </Field>
          <Field label="Année de fondation">
            <input
              name="founded_year"
              type="number"
              min={1800}
              max={2100}
              inputMode="numeric"
              defaultValue={company?.founded_year ?? ""}
              className={cn(inputClass, "tabular-nums")}
            />
          </Field>
          <Field label="Validité des devis (jours)" hint="Date limite imprimée sur chaque devis, comptée depuis sa date.">
            <input
              name="quote_validity_days"
              type="number"
              min={1}
              max={365}
              inputMode="numeric"
              defaultValue={company?.quote_validity_days ?? 30}
              className={cn(inputClass, "tabular-nums")}
            />
          </Field>
          <Field label="Conditions de paiement des devis" hint="Imprimées sous les totaux. Laissez vide pour n'en mettre aucune.">
            <input
              name="quote_payment_terms"
              maxLength={500}
              defaultValue={company ? (company.quote_payment_terms ?? "") : "Payable à 30 jours net."}
              className={inputClass}
            />
          </Field>
        </div>
        <Field label="Certifications, labels, CCT, associations">
          <textarea name="certifications" rows={2} defaultValue={company?.certifications ?? ""} className={textareaClass} />
        </Field>
        <Field label="Présentation de l'entreprise" hint="Quelques phrases que l'IA reprendra dans les lettres.">
          <textarea name="presentation" rows={3} defaultValue={company?.presentation ?? ""} className={textareaClass} />
        </Field>
      </FormSection>

      <FormSection id="lettres" title="Lettres d'offre" description="Ce que l'IA reprend pour rédiger chaque offre.">
        <Field label="Références" hint="Chantiers réalisés à citer dans les offres.">
          <textarea name="reference_projects" rows={3} defaultValue={company?.reference_projects ?? ""} className={textareaClass} />
        </Field>
        <Field label="Modèle de lettre" hint="Base que l'IA adaptera à chaque projet.">
          <textarea name="letter_template" rows={6} defaultValue={company?.letter_template ?? ""} className={textareaClass} />
        </Field>
        <Field label="Signature">
          <textarea name="signature" rows={3} defaultValue={company?.signature ?? ""} className={textareaClass} />
        </Field>
      </FormSection>

      {/* Barre d'enregistrement collée en bas de l'écran tant que le formulaire défile (au-dessus de la barre d'onglets au téléphone).
          Son filet du haut recouvre celui de la dernière section (-mt-px) : un seul trait au repos, un séparateur quand elle flotte. */}
      <div className="sticky bottom-[calc(var(--tab-bar-height)+1px+env(safe-area-inset-bottom))] z-10 -mt-px rounded-b-[15px] border-t border-line bg-surface px-5 py-3 lg:bottom-0 lg:px-6">
        {state.error && <FormMessage className="mb-3">{state.error}</FormMessage>}
        <div className="flex items-center justify-end gap-3 sm:justify-between">
          <p className="text-small text-muted max-sm:hidden">Le nom et au moins un canton sont obligatoires.</p>
          <div className="flex items-center gap-2">
            <ButtonLink href="/entreprises" variant="ghost">
              Annuler
            </ButtonLink>
            <Button type="submit" variant="primary" loading={pending} icon={<Check aria-hidden />}>
              {pending ? "Enregistrement…" : submitLabel}
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
}

/** Section du formulaire : titre et aide à gauche sur grand écran, champs à droite ; `id` sert d'ancre (vitrine client). */
function FormSection({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="grid scroll-mt-24 gap-x-10 gap-y-5 px-5 py-6 lg:px-6 lg:py-8 xl:grid-cols-[15rem_minmax(0,1fr)]">
      <div className="min-w-0">
        <h2 className="font-display text-section text-fg">{title}</h2>
        {description && <p className="mt-1 max-w-[60ch] text-small text-muted">{description}</p>}
      </div>
      <div className="min-w-0 space-y-6">{children}</div>
    </section>
  );
}

/** Case à cocher avec un libellé et une phrase d'aide. */
function CheckRow({ name, defaultChecked, label, hint }: { name: string; defaultChecked: boolean; label: string; hint?: string }) {
  return (
    <label className="flex min-h-10 cursor-pointer items-start gap-3">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className={cn(checkClass, "mt-1")} />
      <span>
        <span className="block font-medium text-fg">{label}</span>
        {hint && <span className="block text-small text-muted">{hint}</span>}
      </span>
    </label>
  );
}

/** Position trouvée pour la localité de base (enregistrée), ou avertissement si le rayon ne peut pas s'appliquer. */
function BasePosition({ company }: { company?: Company }) {
  if (!company?.base_locality) {
    return company?.radius_km ? <Warning>Indiquez une localité de base : sans elle, le rayon n&apos;est pas appliqué.</Warning> : null;
  }
  if (company.base_east == null) {
    return <Warning>Localité introuvable : le rayon n&apos;est pas appliqué. Vérifiez l&apos;orthographe ou indiquez le NPA.</Warning>;
  }
  return (
    <p className="flex items-start gap-2 text-small text-muted">
      <MapPin className="mt-px size-4 shrink-0 text-faint" aria-hidden />
      <span>
        Position trouvée : <span className="font-medium text-fg-2">{company.base_label ?? company.base_locality}</span> (geo.admin.ch / swisstopo)
      </span>
    </p>
  );
}

/** Position à vérifier : cadre tireté et triangle du kit. */
function Warning({ children }: { children: React.ReactNode }) {
  return <Notice tone="warning">{children}</Notice>;
}
