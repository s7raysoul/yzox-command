"use client";

import { Plus, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, fileClass, inputClass, selectClass, textareaClass } from "@/components/ui/field";
import { DOC_TYPES } from "@/documents/types";
import { storageName } from "@/lib/storage-name";
import { createClient } from "@/lib/supabase/client";
import { saveCompanyDocument } from "../document-actions";

const ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,.heic,.heif";
const MAX_BYTES = 10 * 1024 * 1024;
// Les photos HEIC arrivent souvent sans type : on le déduit de l'extension.
const TYPES_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
};
const ALLOWED_TYPES = new Set(Object.values(TYPES_BY_EXTENSION));

/** Ajout d'une attestation : le fichier va directement dans le stockage, puis sa fiche est enregistrée. */
export function DocumentUpload({ companyId }: { companyId: string }) {
  const form = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const file = data.get("file");
    setError(null);
    setMessage(null);

    if (!(file instanceof File) || file.size === 0) return setError("Choisissez le fichier de l'attestation.");
    if (file.size > MAX_BYTES) return setError("Le fichier dépasse 10 Mo.");
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
    const contentType = file.type || TYPES_BY_EXTENSION[extension] || "";
    if (!ALLOWED_TYPES.has(contentType)) return setError("Format non accepté : PDF, JPG, PNG, WebP ou HEIC.");
    const issuedOn = String(data.get("issued_on") ?? "");
    const expiresOn = String(data.get("expires_on") ?? "");
    if (issuedOn && expiresOn && expiresOn < issuedOn) return setError("L'échéance ne peut pas précéder la date de délivrance.");

    setBusy(true);
    const path = `${companyId}/${crypto.randomUUID()}/${storageName(file.name)}`;
    const { error: uploadError } = await createClient().storage.from("documents").upload(path, file, { contentType });
    if (uploadError) {
      setBusy(false);
      return setError(`Envoi du fichier impossible : ${uploadError.message}`);
    }
    const result = await saveCompanyDocument(companyId, {
      storage_path: path,
      file_name: file.name,
      doc_type: String(data.get("doc_type") ?? ""),
      label: String(data.get("label") ?? ""),
      issued_on: issuedOn,
      expires_on: expiresOn,
      notes: String(data.get("notes") ?? ""),
    });
    setBusy(false);
    if (result.error) return setError(result.error);
    form.current?.reset();
    setMessage(result.message ?? "Document ajouté.");
  }

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Button icon={<Plus aria-hidden />} onClick={() => setOpen(true)}>
          Ajouter un document
        </Button>
        {message && (
          <span role="status" className="text-small text-success">
            {message}
          </span>
        )}
      </div>
    );
  }

  return (
    <form ref={form} onSubmit={submit} className="space-y-5 rounded-row border border-line bg-surface-2 p-4 lg:p-5">
      <div>
        <h3 className="font-display text-section text-fg">Nouveau document</h3>
        <p className="mt-0.5 text-small text-muted">
          Uniquement les attestations de l&apos;entreprise (pas de fiches de salaire ni de données personnelles). PDF ou photo, 10 Mo au maximum.
        </p>
      </div>
      <Field label="Fichier">
        <input name="file" type="file" required accept={ACCEPT} className={fileClass} />
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Type de document">
          <select name="doc_type" required defaultValue="" className={selectClass}>
            <option value="" disabled>
              Choisir…
            </option>
            {DOC_TYPES.map((t) => (
              <option key={t.code} value={t.code}>
                {t.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Libellé" optional>
          <input name="label" maxLength={200} placeholder="Ex. Attestation AVS 2026" className={inputClass} />
        </Field>
        <Field label="Délivré le">
          <input name="issued_on" type="date" className={inputClass} />
        </Field>
        <Field label="Valable jusqu'au" hint="Vide si l'attestation n'a pas d'échéance.">
          <input name="expires_on" type="date" className={inputClass} />
        </Field>
      </div>
      <Field label="Notes" optional>
        <textarea name="notes" rows={2} maxLength={2000} className={textareaClass} />
      </Field>
      {error && <FormMessage>{error}</FormMessage>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" loading={busy} icon={<Upload aria-hidden />}>
          {busy ? "Envoi…" : "Enregistrer le document"}
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
        >
          Fermer
        </Button>
        {message && !busy && (
          <span role="status" className="text-small text-success">
            {message}
          </span>
        )}
      </div>
    </form>
  );
}
