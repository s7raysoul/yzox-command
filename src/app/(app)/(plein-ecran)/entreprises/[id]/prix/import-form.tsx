"use client";

import { Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Bouton } from "@/kit/bouton";
import { Avis } from "@/app/(app)/_outils/avis";
import { CaseLigne } from "@/app/(app)/_outils/champs";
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
    if (replace && !confirm("Remplacer toute la liste de prix de cette entreprise par le contenu du fichier ?")) return;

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
    <form ref={form} onSubmit={submit} className="space-y-4">
      <div>
        <label htmlFor="prix-fichier" className="mx-1 mb-1.5 block text-second font-semibold text-encre-2">
          Fichier Excel ou CSV
        </label>
        <input
          id="prix-fichier"
          name="file"
          type="file"
          required
          accept=".xlsx,.csv"
          className="block w-full min-w-0 text-courant text-encre file:mr-3 file:min-h-12 file:cursor-pointer file:rounded-full file:border-0 file:bg-carte-2 file:px-[18px] file:text-courant file:font-bold file:text-encre"
        />
      </div>
      <CaseLigne
        name="replace"
        label="Remplacer toute la liste"
        aide="Sans cette case, les lignes s'ajoutent à la liste (une ligne identique à un prix existant n'est pas ajoutée deux fois)."
      />
      {message && <Avis ton="fait">{message}</Avis>}
      {error && <Avis ton="erreur">{error}</Avis>}
      <Bouton type="submit" large enCours={busy} icone={Upload}>
        {busy ? "Import…" : "Importer"}
      </Bouton>
    </form>
  );
}
