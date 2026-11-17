"use client";

import { FileCheck2, FileText, FileUp, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { DictationButton } from "@/components/ui/dictation-button";
import { Field, FormMessage, checkClass, inputClass, labelClass, textareaClass } from "@/components/ui/field";
import { storageName } from "@/lib/storage-name";
import { createClient } from "@/lib/supabase/client";
import { isEmail } from "@/lib/validation";
import type { QuoteCompanyChoice } from "@/quotes/companies";
import { MAX_PLAN_BYTES, MAX_PLANS, MAX_PLANS_BYTES, MAX_QUOTE_COMPANIES, PLAN_EXTENSIONS, pageApresCreation, planFolder } from "@/quotes/limits";
import type { QuotePrefill } from "@/quotes/prefill";
import { retirerLesPlansRates } from "@/app/(app)/_devis/actions";
import { startQuotes } from "../../../jobs-actions";

/** Plan gardé du dossier d'appel d'offres du projet, proposé avec les plans déposés ; checked : coché d'avance. */
export type DossierPlanChoice = { id: string; name: string; size: number; checked: boolean };

// Les plans arrivent parfois sans type (glisser-déposer depuis certains logiciels) : on le déduit de l'extension.
const TYPES: Record<(typeof PLAN_EXTENSIONS)[number], string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

// Cases des entreprises, à l'allure de celles de la fiche entreprise ; une entreprise sans prix reste visible mais grisée.
const chipClass =
  "inline-flex min-h-(--control-h) max-w-full cursor-pointer items-center gap-2.5 rounded-control border border-line-strong bg-surface px-3 py-2 text-left text-small text-fg-2 transition-colors select-none hover:border-faint hover:bg-surface-2 has-checked:border-accent has-checked:bg-accent-soft has-checked:text-fg has-disabled:cursor-not-allowed has-disabled:opacity-60 has-disabled:hover:border-line-strong has-disabled:hover:bg-surface";

type Stage = { kind: "upload"; current: number } | { kind: "create" } | null;

function extensionOf(name: string) {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

function isPlanExtension(extension: string): extension is (typeof PLAN_EXTENSIONS)[number] {
  return (PLAN_EXTENSIONS as readonly string[]).includes(extension);
}

/** Taille lisible : « 850 ko », « 12.4 Mo ». */
function formatSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} ko` : `${(bytes / 1024 / 1024).toFixed(1)} Mo`;
}

/** Phrase dictée ajoutée à la fin du texte, avec une majuscule en début de phrase. */
function appendDictation(current: string, text: string) {
  const sentenceStart = !current.trim() || /[.!?:]\s*$/.test(current);
  const phrase = sentenceStart ? text.charAt(0).toUpperCase() + text.slice(1) : text;
  return current.trim() ? `${current.replace(/\s+$/, "")} ${phrase}`.slice(0, 10_000) : phrase.slice(0, 10_000);
}

/**
 * Nouveau devis : les plans vont directement dans le stockage (pas de limite de taille de requête), un à la fois,
 * puis un devis est créé par entreprise cochée et la page du premier porte l'attente de la lecture par l'IA.
 * companyId : entreprise de la page, cochée d'avance et placée en tête (absente sur la page « Nouveau devis » de l'accueil).
 * prefill : champs tirés d'un projet trouvé (« Devis sur plans » de la fiche projet), tous modifiables ; le devis reste relié au projet.
 * publishedPlan : ce projet de Neuchâtel a un plan publié par le SITN, que le serveur peut joindre lui-même (dépôt alors facultatif).
 * dossierPlans : plans gardés du dossier d'appel d'offres du projet, copiés par le serveur s'ils sont cochés.
 */
export function QuoteForm({
  companies,
  companyId,
  prefill,
  publishedPlan = false,
  dossierPlans = [],
}: {
  companies: QuoteCompanyChoice[];
  companyId?: string;
  prefill?: QuotePrefill;
  publishedPlan?: boolean;
  dossierPlans?: DossierPlanChoice[];
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [description, setDescription] = useState(prefill?.description ?? "");
  const [checked, setChecked] = useState<string[]>(companyId ? [companyId] : (prefill?.companyIds ?? []));
  const [files, setFiles] = useState<File[]>([]);
  // Plan publié joint d'office ; il compte parmi les plans du devis.
  const sitnPlan = publishedPlan && Boolean(prefill?.projectId);
  const [attach, setAttach] = useState(sitnPlan);
  const attaching = sitnPlan && attach;
  // Plans du dossier d'appel d'offres cochés : comptés avec les plans déposés dans les limites du devis.
  const [dossierChecked, setDossierChecked] = useState<string[]>(
    prefill?.projectId ? dossierPlans.filter((p) => p.checked).map((p) => p.id) : [],
  );
  const fromDossier = prefill?.projectId ? dossierPlans.filter((p) => dossierChecked.includes(p.id)) : [];
  const maxFiles = MAX_PLANS - (attaching ? 1 : 0) - fromDossier.length;
  const tooMany =
    fromDossier.length > 0
      ? `${MAX_PLANS} plans au maximum, plans du dossier${attaching ? " et plan publié" : ""} compris.`
      : `${maxFiles} plans au maximum${attaching ? " en plus du plan publié" : ""}.`;
  // Plans déjà fournis sans rien déposer : le dépôt devient facultatif.
  const provided = attaching || fromDossier.length > 0;
  const [dragging, setDragging] = useState(false);
  const [stage, setStage] = useState<Stage>(null);
  const [error, setError] = useState<string | null>(null);
  // Un nom tapé entre au carnet de clients (décision du patron du 17.11.2026) : cochée d'avance, décochable.
  const [auCarnet, setAuCarnet] = useState(true);
  const plansLabelId = useId();
  const companiesLabelId = useId();

  // L'entreprise de la page d'abord (on ouvre son devis à la fin), puis les autres dans l'ordre de la liste.
  const selected = companies
    .filter((c) => checked.includes(c.id))
    .map((c) => c.id)
    .sort((a, b) => Number(b === companyId) - Number(a === companyId));
  // Seule entreprise de l'équipe, sur sa propre page : rien à choisir.
  const showCompanies = !companyId || companies.length > 1;

  const total = [...files, ...fromDossier].reduce((sum, f) => sum + f.size, 0);
  const count = files.length + fromDossier.length;
  // Taille du plan publié inconnue avant sa récupération par le serveur : la place d'un plan de 50 Mo lui est réservée.
  const tooBig = total > MAX_PLANS_BYTES - (attaching ? MAX_PLAN_BYTES : 0);
  const tooBigMessage = attaching
    ? "Les plans dépassent 50 Mo en tout, la place du plan publié étant réservée : retirez des plans ou décochez « Joindre le plan publié »."
    : "Les plans dépassent 100 Mo en tout.";
  const busy = stage !== null;

  /** Ajoute les plans valables à la liste ; le premier refus est signalé. */
  function add(list: FileList | File[]) {
    setError(null);
    const next = [...files];
    let refusal: string | null = null;
    for (const file of list) {
      const extension = extensionOf(file.name);
      const problem =
        extension === "heic" || extension === "heif"
          ? "Photo HEIC : enregistrez-la en JPEG."
          : !isPlanExtension(extension)
            ? "Format non accepté : PDF, JPEG, PNG ou WebP."
            : file.size > MAX_PLAN_BYTES
              ? `« ${file.name} » dépasse 50 Mo.`
              : next.length >= maxFiles
                ? tooMany
                : null;
      if (problem) {
        refusal ??= problem;
        continue;
      }
      // Le même fichier déposé deux fois n'est gardé qu'une fois.
      if (!next.some((f) => f.name === file.name && f.size === file.size && f.lastModified === file.lastModified)) next.push(file);
    }
    setFiles(next);
    if (refusal) setError(refusal);
  }

  function remove(index: number) {
    setError(null);
    setFiles(files.filter((_, i) => i !== index));
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget);
    const title = String(data.get("title") ?? "").trim();
    const clientName = String(data.get("client_name") ?? "").trim();
    const clientAddress = String(data.get("client_address") ?? "").trim();
    const clientEmail = String(data.get("client_email") ?? "").trim();
    const description = String(data.get("description") ?? "").trim();
    setError(null);

    if (selected.length === 0) return setError("Cochez au moins une entreprise.");
    if (selected.length > MAX_QUOTE_COMPANIES) return setError(`${MAX_QUOTE_COMPANIES} entreprises au maximum.`);
    if (!title) return setError("Indiquez le chantier.");
    if (clientEmail && !isEmail(clientEmail)) return setError("L'e-mail du client n'est pas valide.");
    if (!description) return setError("Décrivez les travaux à faire.");
    if (files.length === 0 && !provided) return setError("Ajoutez au moins un plan.");
    if (files.length > maxFiles) return setError(tooMany);
    if (tooBig) return setError(tooBigMessage);

    // Un fichier à la fois : la progression reste lisible et un échec s'arrête au plan concerné. Les plans sont déposés
    // une seule fois, dans le dossier de la première entreprise ; le serveur les copie pour les autres et y ajoute le plan publié.
    const storage = createClient().storage.from("dossiers");
    const folder = planFolder(selected[0], crypto.randomUUID());
    for (const [index, file] of files.entries()) {
      setStage({ kind: "upload", current: index + 1 });
      const extension = extensionOf(file.name);
      const base = file.name.slice(0, file.name.length - extension.length - 1);
      const path = `${folder}/${String(index + 1).padStart(2, "0")}-${storageName(base)}.${extension}`;
      const { error: uploadError } = await storage.upload(path, file, {
        contentType: file.type || (isPlanExtension(extension) ? TYPES[extension] : "application/octet-stream"),
      });
      if (uploadError) {
        setStage(null);
        // Les plans déjà partis de cet essai ne seront jamais lus : le serveur les retire (sans attendre la réponse).
        void retirerLesPlansRates(selected[0], folder).catch(() => undefined);
        return setError(`Envoi de « ${file.name} » impossible : ${uploadError.message}`);
      }
    }

    setStage({ kind: "create" });
    // Panne réseau ou du serveur : message affiché au lieu d'un formulaire bloqué sur « Création… ».
    const result = await startQuotes(selected, { title, clientName, clientAddress, clientEmail, description, folder, projectId: prefill?.projectId, publishedPlan: attaching, dossierPlans: fromDossier.map((p) => p.id), auCarnet }).catch(() => ({
      quoteIds: undefined,
      error: "Création du devis impossible : vérifiez votre connexion, puis réessayez.",
      publishedPlanUnavailable: false,
    }));
    if (!result.quoteIds?.length) {
      setStage(null);
      // Plan publié impossible à obtenir : case décochée, l'envoi suivant ne le redemande pas au SITN.
      if (result.publishedPlanUnavailable) setAttach(false);
      return setError(result.error ?? "Création du devis impossible. Réessayez.");
    }
    // La nouvelle page du devis (pageApresCreation), qui suit la lecture des plans jusqu'à la fin ; plusieurs devis : la page
    // du premier dit les autres. Le formulaire est remplacé dans l'historique : le retour ne ramène pas à un formulaire envoyé.
    router.replace(pageApresCreation(result.quoteIds));
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      {showCompanies && (
        <div role="group" aria-labelledby={companiesLabelId} aria-describedby={`${companiesLabelId}-hint`}>
          <p id={companiesLabelId} className={labelClass}>
            Entreprises
          </p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {companies.map((c) => (
              <label key={c.id} className={chipClass}>
                <input
                  type="checkbox"
                  checked={checked.includes(c.id)}
                  disabled={busy || !c.priced}
                  onChange={(e) => {
                    setError(null);
                    setChecked((current) => (e.target.checked ? [...current, c.id] : current.filter((id) => id !== c.id)));
                  }}
                  className={checkClass}
                />
                <span className="min-w-0 break-words">
                  {c.name}
                  {!c.priced && <span className="text-muted">, aucun prix</span>}
                </span>
              </label>
            ))}
          </div>
          <p id={`${companiesLabelId}-hint`} className="mt-1.5 text-small text-muted">
            Un devis par entreprise cochée, avec les mêmes plans et les mêmes travaux : chacune ne chiffre que ce qui relève de son métier.
          </p>
        </div>
      )}
      <Field label="Chantier" hint="Figure en titre du devis. Par exemple : Rénovation de la villa, 1410 Thierrens.">
        <input name="title" required maxLength={200} defaultValue={prefill?.title} disabled={busy} className={inputClass} />
      </Field>
      <div className="grid gap-5 sm:grid-cols-2 sm:items-start">
        {/* Nom et e-mail à gauche, adresse sur plusieurs lignes à droite. */}
        <div className="space-y-5">
          <Field label="Client" optional>
            <input name="client_name" maxLength={200} autoComplete="off" defaultValue={prefill?.clientName} disabled={busy} className={inputClass} />
          </Field>
          <Field label="E-mail du client" optional>
            <input name="client_email" type="email" maxLength={320} autoComplete="off" disabled={busy} className={inputClass} />
          </Field>
          <label className="flex items-center gap-2 text-body">
            <input type="checkbox" checked={auCarnet} disabled={busy} onChange={(e) => setAuCarnet(e.target.checked)} className={checkClass} />
            Le mettre dans mon carnet de clients
          </label>
        </div>
        <Field label="Adresse du client" optional>
          <textarea
            name="client_address"
            rows={3}
            maxLength={500}
            autoComplete="off"
            defaultValue={prefill?.clientAddress}
            disabled={busy}
            className={textareaClass}
          />
        </Field>
      </div>
      <div className="space-y-2">
        <Field
          label="Travaux à faire"
          hint="Seuls ces travaux sont chiffrés. Écrivez-les ou dictez-les. Par exemple : démolition de la véranda, isolation de la toiture, nouvelle pergola."
        >
          <textarea
            name="description"
            required
            rows={4}
            maxLength={10_000}
            disabled={busy}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className={textareaClass}
          />
        </Field>
        <DictationButton disabled={busy} onText={(text) => setDescription((current) => appendDictation(current, text))} />
      </div>

      <div role="group" aria-labelledby={plansLabelId} className="space-y-3">
        <p id={plansLabelId} className={labelClass}>
          Plans
          {provided && <span className="font-normal text-muted"> (facultatif)</span>}
        </p>
        {sitnPlan && (
          <div className="space-y-1 rounded-control bg-surface-2 px-3 py-2.5 text-small text-fg-2">
            <p className="flex items-start gap-2.5 [&_.lucide]:mt-px [&_.lucide]:size-4">
              <FileCheck2 className="shrink-0 text-muted" aria-hidden />
              <span className="min-w-0">
                {attach ? "Plan publié par le SITN : il sera joint au devis." : "Plan publié par le SITN : il ne sera pas joint au devis."}
              </span>
            </p>
            <label className="flex min-h-10 cursor-pointer items-center gap-2.5 pl-6.5 font-medium text-fg select-none">
              <input
                type="checkbox"
                checked={attach}
                disabled={busy}
                onChange={(e) => {
                  setError(null);
                  setAttach(e.target.checked);
                }}
                className={checkClass}
              />
              Joindre le plan publié
            </label>
          </div>
        )}
        {prefill?.projectId && dossierPlans.length > 0 && (
          <div role="group" aria-labelledby={`${plansLabelId}-dossier`} aria-describedby={`${plansLabelId}-dossier-hint`} className="space-y-2">
            <p id={`${plansLabelId}-dossier`} className="text-small font-medium text-fg">
              Plans du dossier d&apos;appel d&apos;offres
            </p>
            <p id={`${plansLabelId}-dossier-hint`} className="text-small text-muted">
              Gardés lors du dépôt du dossier sur la fiche du projet. Les PDF dont le nom évoque un plan sont cochés : vérifiez la liste, le
              cahier des charges ou la série de prix ne servent pas au devis.
            </p>
            <ul className="divide-y divide-line rounded-row border border-line">
              {dossierPlans.map((p) => (
                <li key={p.id}>
                  <label className="flex min-h-10 min-w-0 cursor-pointer items-center gap-3 py-1 pr-3 pl-3 select-none">
                    <input
                      type="checkbox"
                      checked={dossierChecked.includes(p.id)}
                      disabled={busy}
                      onChange={(e) => {
                        setError(null);
                        setDossierChecked((current) => (e.target.checked ? [...current, p.id] : current.filter((id) => id !== p.id)));
                      }}
                      className={checkClass}
                    />
                    <span className="min-w-0 flex-1 truncate text-fg-2" title={p.name}>
                      {p.name}
                    </span>
                    <span className="shrink-0 text-small text-muted tabular-nums">{formatSize(p.size)}</span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        )}
        {/* Toute la zone ouvre le choix des fichiers ; le bouton la rend accessible au clavier. */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!busy) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!busy) add([...e.dataTransfer.files]);
          }}
          onClick={() => {
            if (!busy) input.current?.click();
          }}
          className={cn(
            "flex cursor-pointer flex-col items-center rounded-row border-2 border-dashed px-5 py-8 text-center transition-colors",
            dragging ? "border-accent bg-accent-soft" : "border-line-strong bg-surface-2 hover:border-faint",
            busy && "pointer-events-none opacity-60",
          )}
        >
          <span className="mb-3 grid size-11 shrink-0 place-items-center rounded-full bg-surface text-muted ring-1 ring-line ring-inset [&_.lucide]:size-5">
            <FileUp aria-hidden />
          </span>
          <span className="block font-medium text-fg">{provided ? "Déposez ici d'autres plans du chantier" : "Déposez ici les plans du chantier"}</span>
          <span className="mt-0.5 block max-w-prose text-small text-muted">
            PDF ou images (JPEG, PNG, WebP), 20 fichiers, 50 Mo par fichier et 100 Mo en tout
            {attaching && ", dont 50 Mo réservés au plan publié"}. Déposez seulement la dernière version de chaque plan : deux versions du même
            niveau compteraient les quantités deux fois.
          </span>
          <Button size="sm" disabled={busy} className="mt-4">
            Choisir les plans
          </Button>
        </div>
        {/* Hors de la zone : son clic ne remonte pas jusqu'à elle. */}
        <input
          ref={input}
          type="file"
          multiple
          accept=".pdf,.jpg,.jpeg,.png,.webp"
          className="hidden"
          onChange={(e) => {
            add([...(e.target.files ?? [])]);
            // Champ vidé : choisir à nouveau le même fichier après l'avoir retiré déclenche bien le changement.
            e.target.value = "";
          }}
        />

        {files.length > 0 && (
          <ul className="divide-y divide-line rounded-row border border-line">
            {files.map((file, i) => (
              <li key={`${file.name}-${file.size}-${file.lastModified}`} className="flex min-w-0 items-center gap-3 py-1 pr-1 pl-3">
                <FileText className="shrink-0 text-muted" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-fg-2" title={file.name}>
                  {file.name}
                </span>
                <span className="shrink-0 text-small text-muted tabular-nums">{formatSize(file.size)}</span>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => remove(i)}
                  aria-label={`Retirer « ${file.name} »`}
                  className="w-10 px-0"
                  icon={<X aria-hidden />}
                />
              </li>
            ))}
          </ul>
        )}
        {count > 0 && (
          <p className={cn("text-small tabular-nums", tooBig ? "text-danger" : "text-muted")}>
            {count} plan{count > 1 ? "s" : ""}
            {fromDossier.length > 0 && files.length > 0 && ` (dont ${fromDossier.length} du dossier)`}, {formatSize(total)}
            {tooBig && `. ${tooBigMessage}`}
          </p>
        )}
      </div>

      <p className="text-small text-muted">
        Les plans sont lus par le service d&apos;IA (Anthropic), puis supprimés : seuls le devis et les noms des plans sont conservés.
        {fromDossier.length > 0 && " Les plans du dossier d'appel d'offres restent gardés sur la fiche du projet jusqu'à 120 jours après son dépôt."}
      </p>

      {error && <FormMessage>{error}</FormMessage>}

      <div className="space-y-2">
        <Button type="submit" variant="primary" loading={busy} className="max-sm:w-full">
          {stage?.kind === "upload"
            ? `Envoi des plans (${stage.current} sur ${files.length})…`
            : stage?.kind === "create"
              ? selected.length > 1
                ? "Création des devis…"
                : "Création du devis…"
              : selected.length > 1
                ? `Créer les ${selected.length} devis`
                : "Créer le devis"}
        </Button>
        {busy && <p className="text-small text-muted">Restez sur cette page pendant l&apos;envoi des plans.</p>}
      </div>
    </form>
  );
}
