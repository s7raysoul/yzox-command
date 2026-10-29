"use client";

import { useRef, useState } from "react";
import { storageName } from "@/lib/storage-name";
import { createClient } from "@/lib/supabase/client";
import { importPriceItems } from "./actions";

const MAX_BYTES = 5 * 1024 * 1024;
const TYPES: Record<string, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
};

/** Import Excel ou CSV : le fichier va directement dans le stockage, puis le serveur le lit et le supprime. */
export function ImportForm({ companyId }: { companyId: string }) {
  const form = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const file = data.get("file");
    const replace = data.get("replace") === "on";
    setError(null);
    setMessage(null);

    if (!(file instanceof File) || file.size === 0) return setError("Choisissez le fichier de la liste de prix.");
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (!TYPES[extension]) {
      return setError(extension === "xls" ? "Ancien format Excel (.xls) : enregistrez le fichier au format .xlsx." : "Format non accepté : Excel (.xlsx) ou CSV.");
    }
    if (file.size > MAX_BYTES) return setError("Le fichier dépasse 5 Mo.");
    if (replace && !confirm("Remplacer toute la bibliothèque de prix de cette entreprise par le contenu du fichier ?")) return;

    setBusy(true);
    const path = `prix/${companyId}/${crypto.randomUUID()}/${storageName(file.name)}`;
    const { error: uploadError } = await createClient()
      .storage.from("dossiers")
      .upload(path, file, { contentType: file.type || TYPES[extension] });
    if (uploadError) {
      setBusy(false);
      return setError(`Envoi du fichier impossible : ${uploadError.message}`);
    }
    const result = await importPriceItems(companyId, path, replace).catch(() => ({ error: "Import impossible : réessayez.", message: undefined }));
    setBusy(false);
    if (result.error) return setError(result.error);
    form.current?.reset();
    setMessage(result.message ?? "Import terminé.");
  }

  return (
    <form ref={form} onSubmit={submit} className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <input
          name="file"
          type="file"
          required
          accept=".xlsx,.csv"
          className="block w-full min-w-0 text-sm text-fg-2 file:mr-3 file:rounded-lg file:border-0 file:bg-surface-2 file:px-3 file:py-2 file:text-sm file:font-medium file:text-fg hover:file:bg-bg sm:w-auto"
        />
        <label className="flex items-center gap-2 text-sm text-fg-2">
          <input name="replace" type="checkbox" className="size-4 accent-accent" />
          Remplacer la bibliothèque
        </label>
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
        >
          {busy ? "Import…" : "Importer"}
        </button>
      </div>
      <p className="text-xs text-muted">
        Sans « Remplacer », les lignes sont ajoutées à la bibliothèque (une ligne identique à un prix existant n&apos;est pas ajoutée deux fois).
      </p>
      {message && (
        <p role="status" className="rounded-lg bg-success-soft px-3 py-2 text-sm text-success">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
