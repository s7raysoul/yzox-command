"use client";

import { useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { startDossier } from "../../jobs-actions";
import { useJob } from "../../use-job";

const ACCEPT = ".pdf,.zip,.docx,.xlsx,.txt,.csv";
const MAX_BYTES = 50 * 1024 * 1024;

/** Nom de fichier sûr pour le stockage (sans accents ni caractères spéciaux). */
function storageName(name: string) {
  return name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w.-]+/g, "_");
}

export function DossierUpload({ projectId, replace = false }: { projectId: string; replace?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const { run, running, error } = useJob(() => setFiles([]));

  const total = files.reduce((sum, f) => sum + f.size, 0);
  const tooBig = total > MAX_BYTES;
  const busy = uploading || running;

  async function submit() {
    if (files.length === 0 || tooBig) return;
    setUploading(true);
    setUploadError(null);
    // Les fichiers vont directement dans le stockage (pas de limite de taille de requête), puis sont lus en arrière-plan.
    const storage = createClient().storage.from("dossiers");
    const folder = `${projectId}/${crypto.randomUUID()}`;
    const paths: string[] = [];
    for (const file of files) {
      const path = `${folder}/${storageName(file.name)}`;
      const { error: uploadErr } = await storage.upload(path, file, { contentType: file.type || "application/octet-stream" });
      if (uploadErr) {
        setUploading(false);
        setUploadError(`Envoi de « ${file.name} » impossible : ${uploadErr.message}`);
        return;
      }
      paths.push(path);
    }
    setUploading(false);
    run(() => startDossier(projectId, paths));
  }

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          setFiles([...e.dataTransfer.files]);
        }}
        onClick={() => input.current?.click()}
        className={`cursor-pointer rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
          dragging ? "border-amber-500 bg-amber-50" : "border-slate-300 bg-slate-50 hover:border-slate-400"
        }`}
      >
        <p className="font-medium text-slate-700">
          {replace ? "Déposer un nouveau dossier" : "Déposez ici le dossier d'appel d'offres"}
        </p>
        <p className="mt-1 text-sm text-slate-500">
          ZIP téléchargé sur simap, ou fichiers PDF, Word, Excel — 50 Mo au maximum. Cliquez pour choisir.
        </p>
        <input
          ref={input}
          type="file"
          multiple
          accept={ACCEPT}
          className="hidden"
          onChange={(e) => setFiles([...(e.target.files ?? [])])}
        />
      </div>

      {files.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <p className={`text-sm ${tooBig ? "text-red-700" : "text-slate-600"}`}>
            {files.length} fichier{files.length > 1 ? "s" : ""} · {(total / 1024 / 1024).toFixed(1)} Mo
            {tooBig && " — trop volumineux"}
          </p>
          <button
            type="button"
            onClick={submit}
            disabled={busy || tooBig}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {uploading ? "Envoi des fichiers…" : running ? "Lecture du dossier par l'IA…" : "Analyser le dossier"}
          </button>
          {running && <span className="text-sm text-slate-500">En arrière-plan : de une à plusieurs minutes.</span>}
        </div>
      )}

      {(uploadError || error) && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {uploadError ?? error}
        </p>
      )}
    </div>
  );
}
