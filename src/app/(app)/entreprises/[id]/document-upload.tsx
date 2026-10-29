"use client";

import { useRef, useState } from "react";
import { DOC_TYPES } from "@/documents/types";
import { storageName } from "@/lib/storage-name";
import { createClient } from "@/lib/supabase/client";
import { saveCompanyDocument } from "../document-actions";

const inputClass =
  "mt-1 block w-full min-w-0 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-fg focus:border-accent focus:ring-2 focus:ring-accent/30 focus:outline-none";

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
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover"
        >
          Ajouter un document
        </button>
        {message && (
          <span role="status" className="text-sm text-success">
            {message}
          </span>
        )}
      </div>
    );
  }

  return (
    <form ref={form} onSubmit={submit} className="space-y-4 rounded-xl border border-line bg-surface-2 p-4">
      <p className="text-xs text-muted">
        Uniquement les attestations de l&apos;entreprise (pas de fiches de salaire ni de données personnelles). PDF ou photo, 10 Mo au maximum.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block min-w-0">
          <span className="text-sm font-medium text-fg-2">Type de document</span>
          <select name="doc_type" required defaultValue="" className={inputClass}>
            <option value="" disabled>
              Choisir…
            </option>
            {DOC_TYPES.map((t) => (
              <option key={t.code} value={t.code}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block min-w-0">
          <span className="text-sm font-medium text-fg-2">Libellé (facultatif)</span>
          <input name="label" maxLength={200} placeholder="Ex. Attestation AVS 2026" className={inputClass} />
        </label>
        <label className="block min-w-0">
          <span className="text-sm font-medium text-fg-2">Délivré le</span>
          <input name="issued_on" type="date" className={inputClass} />
        </label>
        <label className="block min-w-0">
          <span className="text-sm font-medium text-fg-2">Valable jusqu&apos;au</span>
          <input name="expires_on" type="date" className={inputClass} />
          <span className="mt-1 block text-xs text-muted">Vide si l&apos;attestation n&apos;a pas d&apos;échéance.</span>
        </label>
      </div>
      <label className="block">
        <span className="text-sm font-medium text-fg-2">Notes (facultatif)</span>
        <textarea name="notes" rows={2} maxLength={2000} className={inputClass} />
      </label>
      <label className="block">
        <span className="text-sm font-medium text-fg-2">Fichier</span>
        <input
          name="file"
          type="file"
          required
          accept={ACCEPT}
          className="mt-1 block w-full min-w-0 text-sm text-fg-2 file:mr-3 file:rounded-lg file:border-0 file:bg-surface file:px-3 file:py-2 file:text-sm file:font-medium file:text-fg hover:file:bg-bg"
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
        >
          {busy ? "Envoi…" : "Enregistrer le document"}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
          className="rounded-lg px-3 py-2 text-sm font-medium text-muted hover:bg-surface hover:text-fg"
        >
          Fermer
        </button>
        {message && !busy && (
          <span role="status" className="text-sm text-success">
            {message}
          </span>
        )}
      </div>
      {error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
