"use client";

import { Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field, FormMessage, checkClass, fileClass } from "@/components/ui/field";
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
    <form ref={form} onSubmit={submit} className="max-w-2xl space-y-5">
      <Field label="Fichier Excel ou CSV">
        <input name="file" type="file" required accept=".xlsx,.csv" className={fileClass} />
      </Field>
      <label className="flex min-h-10 cursor-pointer items-start gap-3">
        <input name="replace" type="checkbox" className={cn(checkClass, "mt-1")} />
        <span>
          <span className="block font-medium text-fg">Remplacer la bibliothèque</span>
          <span className="block text-small text-muted">
            Sans cette option, les lignes sont ajoutées à la bibliothèque (une ligne identique à un prix existant n&apos;est pas ajoutée deux fois).
          </span>
        </span>
      </label>
      <Button type="submit" variant="primary" loading={busy} icon={<Upload aria-hidden />}>
        {busy ? "Import…" : "Importer"}
      </Button>
      {message && <FormMessage tone="success">{message}</FormMessage>}
      {error && <FormMessage>{error}</FormMessage>}
    </form>
  );
}
