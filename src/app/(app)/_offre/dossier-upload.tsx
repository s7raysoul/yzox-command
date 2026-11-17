"use client";

import { FileUp, ScanText } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { FormMessage } from "@/components/ui/field";
import { storageName } from "@/lib/storage-name";
import { createClient } from "@/lib/supabase/client";
import { startDossier } from "@/app/(app)/(coque)/jobs-actions";
import { useJob } from "@/app/(app)/(coque)/use-job";

const ACCEPT = ".pdf,.zip,.docx,.xlsx,.txt,.csv,.jpg,.jpeg,.png,.webp";
const MAX_BYTES = 50 * 1024 * 1024;
// Même limite que MAX_DOSSIER_FILES côté serveur (src/dossiers/process.ts), qui refuse au-delà.
const MAX_FILES = 100;

export function DossierUpload({ projectId, replace = false }: { projectId: string; replace?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const { run, running, error } = useJob(() => setFiles([]));

  const total = files.reduce((sum, f) => sum + f.size, 0);
  const tooBig = total > MAX_BYTES || files.length > MAX_FILES;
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
      {/* Toute la zone ouvre le choix des fichiers ; le bouton la rend accessible au clavier. */}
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
        className={cn(
          "flex cursor-pointer flex-col items-center rounded-row border-2 border-dashed text-center transition-colors",
          replace ? "gap-2 px-5 py-5 sm:flex-row sm:text-left" : "px-5 py-8",
          dragging ? "border-accent bg-accent-soft" : "border-line-strong bg-surface-2 hover:border-faint",
        )}
      >
        <span
          className={cn(
            "grid size-11 shrink-0 place-items-center rounded-full bg-surface text-muted ring-1 ring-line ring-inset [&_.lucide]:size-5",
            !replace && "mb-3",
          )}
        >
          <FileUp aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-fg">{replace ? "Déposer un nouveau dossier" : "Déposez ici le dossier d'appel d'offres"}</span>
          <span className="mt-0.5 block text-small text-muted">
            ZIP téléchargé sur simap, ou fichiers PDF, Word, Excel. 50 Mo au maximum.
          </span>
        </span>
        {/* 44 px au moins, au doigt comme à la souris (vu à l'écran, lot 8) : une hauteur minimale posée ici (le bouton principal garde ses 48 px au doigt), la pièce ne bouge pas. */}
        <Button size="sm" className={cn("min-h-11", !replace && "mt-4")}>
          Choisir les fichiers
        </Button>
        {/* Le message d'hydratation « caret-color » (vu au navigateur, lot 4) : ce champ caché n'a aucun style ; c'est le navigateur
            (une extension, l'outil de capture) qui lui en pose un avant React. L'avertissement est retenu pour ce seul champ. */}
        <input ref={input} type="file" multiple accept={ACCEPT} className="hidden" suppressHydrationWarning onChange={(e) => setFiles([...(e.target.files ?? [])])} />
      </div>
      <p className="text-small text-muted">Les plans du dossier (PDF et images) sont gardés 120 jours pour vos devis sur plans.</p>

      {files.length > 0 && (
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <p className={cn("text-small tabular-nums", tooBig ? "text-danger" : "text-muted")}>
            {files.length} fichier{files.length > 1 ? "s" : ""}, {(total / 1024 / 1024).toFixed(1)} Mo
            {tooBig && (files.length > MAX_FILES ? `. Trop de fichiers : ${MAX_FILES} au maximum.` : ". Trop volumineux : 50 Mo au maximum.")}
          </p>
          <Button variant="primary" className="min-h-11" icon={<ScanText aria-hidden />} loading={busy} disabled={tooBig} onClick={submit}>
            {uploading ? "Envoi des fichiers…" : running ? "Lecture du dossier par l'IA…" : "Analyser le dossier"}
          </Button>
          {running && <span className="text-small text-muted">En arrière-plan : de une à plusieurs minutes.</span>}
        </div>
      )}

      {(uploadError || error) && <FormMessage>{uploadError ?? error}</FormMessage>}
    </div>
  );
}
