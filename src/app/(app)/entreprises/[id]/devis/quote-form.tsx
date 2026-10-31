"use client";

import { FileText, FileUp, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { DictationButton } from "@/components/ui/dictation-button";
import { Field, FormMessage, inputClass, labelClass, textareaClass } from "@/components/ui/field";
import { storageName } from "@/lib/storage-name";
import { createClient } from "@/lib/supabase/client";
import { isEmail } from "@/lib/validation";
import { MAX_PLAN_BYTES, MAX_PLANS, MAX_PLANS_BYTES, PLAN_EXTENSIONS, planFolder } from "@/quotes/limits";
import { startQuote } from "../../../jobs-actions";

// Les plans arrivent parfois sans type (glisser-déposer depuis certains logiciels) : on le déduit de l'extension.
const TYPES: Record<(typeof PLAN_EXTENSIONS)[number], string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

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

/**
 * Nouveau devis : les plans vont directement dans le stockage (pas de limite de taille de requête), un à la fois,
 * puis le devis est créé et sa page porte l'attente de la lecture par l'IA.
 */
/** Phrase dictée ajoutée à la fin du texte, avec une majuscule en début de phrase. */
function appendDictation(current: string, text: string) {
  const sentenceStart = !current.trim() || /[.!?:]\s*$/.test(current);
  const phrase = sentenceStart ? text.charAt(0).toUpperCase() + text.slice(1) : text;
  return current.trim() ? `${current.replace(/\s+$/, "")} ${phrase}`.slice(0, 10_000) : phrase.slice(0, 10_000);
}

export function QuoteForm({ companyId }: { companyId: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [stage, setStage] = useState<Stage>(null);
  const [error, setError] = useState<string | null>(null);
  const plansLabelId = useId();

  const total = files.reduce((sum, f) => sum + f.size, 0);
  const tooBig = total > MAX_PLANS_BYTES;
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
              : next.length >= MAX_PLANS
                ? `${MAX_PLANS} plans au maximum.`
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

    if (!title) return setError("Indiquez le chantier.");
    if (clientEmail && !isEmail(clientEmail)) return setError("L'e-mail du client n'est pas valide.");
    if (!description) return setError("Décrivez les travaux à faire.");
    if (files.length === 0) return setError("Ajoutez au moins un plan.");
    if (files.length > MAX_PLANS) return setError(`${MAX_PLANS} plans au maximum.`);
    if (tooBig) return setError("Les plans dépassent 100 Mo en tout.");

    // Un fichier à la fois : la progression reste lisible et un échec s'arrête au plan concerné.
    const storage = createClient().storage.from("dossiers");
    const folder = planFolder(companyId, crypto.randomUUID());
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
        return setError(`Envoi de « ${file.name} » impossible : ${uploadError.message}`);
      }
    }

    setStage({ kind: "create" });
    const result = await startQuote(companyId, { title, clientName, clientAddress, clientEmail, description, folder });
    if (!result.quoteId) {
      setStage(null);
      return setError(result.error ?? "Création du devis impossible. Réessayez.");
    }
    router.push(`/entreprises/${companyId}/devis/${result.quoteId}`);
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <Field label="Chantier" hint="Figure en titre du devis. Par exemple : Rénovation de la villa, 1410 Thierrens.">
        <input name="title" required maxLength={200} disabled={busy} className={inputClass} />
      </Field>
      <div className="grid gap-5 sm:grid-cols-2 sm:items-start">
        {/* Nom et e-mail à gauche, adresse sur plusieurs lignes à droite. */}
        <div className="space-y-5">
          <Field label="Client" optional>
            <input name="client_name" maxLength={200} autoComplete="off" disabled={busy} className={inputClass} />
          </Field>
          <Field label="E-mail du client" optional>
            <input name="client_email" type="email" maxLength={320} autoComplete="off" disabled={busy} className={inputClass} />
          </Field>
        </div>
        <Field label="Adresse du client" optional>
          <textarea name="client_address" rows={3} maxLength={500} autoComplete="off" disabled={busy} className={textareaClass} />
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
        </p>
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
          <span className="block font-medium text-fg">Déposez ici les plans du chantier</span>
          <span className="mt-0.5 block max-w-prose text-small text-muted">
            PDF ou images (JPEG, PNG, WebP), 20 fichiers, 50 Mo par fichier et 100 Mo en tout. Déposez seulement la dernière version de chaque
            plan : deux versions du même niveau compteraient les quantités deux fois.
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
          <>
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
            <p className={cn("text-small tabular-nums", tooBig ? "text-danger" : "text-muted")}>
              {files.length} plan{files.length > 1 ? "s" : ""}, {formatSize(total)}
              {tooBig && ". Les plans dépassent 100 Mo en tout."}
            </p>
          </>
        )}
      </div>

      <p className="text-small text-muted">
        Les plans sont lus par le service d&apos;IA (Anthropic), puis supprimés : seuls le devis et les noms des plans sont conservés.
      </p>

      {error && <FormMessage>{error}</FormMessage>}

      <div className="space-y-2">
        <Button type="submit" variant="primary" loading={busy} className="max-sm:w-full">
          {stage?.kind === "upload"
            ? `Envoi des plans (${stage.current} sur ${files.length})…`
            : stage?.kind === "create"
              ? "Création du devis…"
              : "Créer le devis"}
        </Button>
        {busy && <p className="text-small text-muted">Restez sur cette page pendant l&apos;envoi des plans.</p>}
      </div>
    </form>
  );
}
