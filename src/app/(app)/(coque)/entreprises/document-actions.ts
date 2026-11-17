"use server";

import { revalidatePath } from "next/cache";
import { supprimerDuStockage } from "@/lib/stockage";
import { isDocType } from "@/documents/types";
import { requireUser } from "@/lib/auth";
import { UUID_RE, isIsoDay } from "@/lib/validation";

type ActionResult = { error?: string; message?: string };

type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];

/**
 * Enregistre un document du dossier administratif. Le fichier a déjà été déposé par le navigateur
 * dans le stockage (jamais envoyé à cette action) : seuls son chemin et ses informations arrivent ici.
 */
export async function saveCompanyDocument(
  companyId: string,
  input: {
    storage_path: string;
    file_name: string;
    doc_type: string;
    label: string;
    issued_on: string;
    expires_on: string;
    notes: string;
  },
): Promise<ActionResult> {
  const { supabase, user } = await requireUser();
  if (!UUID_RE.test(companyId)) return { error: "Entreprise introuvable." };

  // Chemin attendu : <entreprise>/<uuid>/<nom du fichier sans caractères spéciaux>.
  const path = String(input.storage_path ?? "");
  const [folder, unique, name, ...rest] = path.split("/");
  if (folder !== companyId || !UUID_RE.test(unique ?? "") || !/^[\w.-]+$/.test(name ?? "") || name === "." || name === ".." || rest.length) {
    return { error: "Fichier introuvable : déposez-le à nouveau." };
  }

  const invalid = (error: string) => discardUpload(supabase, path).then(() => ({ error }));
  const fileName = String(input.file_name ?? "").trim();
  const docType = String(input.doc_type ?? "");
  const label = String(input.label ?? "").trim();
  const issuedOn = String(input.issued_on ?? "").trim();
  const expiresOn = String(input.expires_on ?? "").trim();
  const notes = String(input.notes ?? "").trim();

  if (!fileName || fileName.length > 255) return invalid("Nom de fichier invalide.");
  if (!isDocType(docType)) return invalid("Choisissez le type de document.");
  if (label.length > 200) return invalid("Le libellé est trop long (200 caractères au maximum).");
  if (notes.length > 2000) return invalid("Les notes sont trop longues (2000 caractères au maximum).");
  if (issuedOn && !isIsoDay(issuedOn)) return invalid("Date de délivrance invalide.");
  if (expiresOn && !isIsoDay(expiresOn)) return invalid("Date d'échéance invalide.");
  if (issuedOn && expiresOn && expiresOn < issuedOn) return invalid("L'échéance ne peut pas précéder la date de délivrance.");

  const { error } = await supabase.from("company_documents").insert({
    company_id: companyId,
    doc_type: docType,
    label: label || null,
    storage_path: path,
    file_name: fileName,
    issued_on: issuedOn || null,
    expires_on: expiresOn || null,
    notes: notes || null,
    uploaded_by: user.id,
  });
  if (error) return invalid("Enregistrement impossible.");

  revalidatePath(`/entreprises/${companyId}`);
  revalidatePath("/");
  return { message: "Document ajouté." };
}

/** Lien de téléchargement valable 60 secondes, créé à la demande (jamais affiché au chargement de la page). */
export async function getDocumentUrl(documentId: string): Promise<{ url?: string; error?: string }> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(documentId)) return { error: "Document introuvable." };
  const { data: doc } = await supabase
    .from("company_documents")
    .select("storage_path")
    .eq("id", documentId)
    .maybeSingle();
  if (!doc) return { error: "Document introuvable." };

  // Nom du fichier enregistré (sans accents ni espaces) : le stockage encode deux fois les autres caractères.
  const { data, error } = await supabase.storage
    .from("documents")
    .createSignedUrl(doc.storage_path, 60, { download: doc.storage_path.split("/").pop() || true });
  if (error || !data) return { error: "Fichier introuvable dans le stockage." };
  return { url: data.signedUrl };
}

/** Supprime le fichier puis sa fiche. */
export async function deleteCompanyDocument(documentId: string): Promise<ActionResult> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(documentId)) return { error: "Document introuvable." };
  const { data: doc } = await supabase
    .from("company_documents")
    .select("company_id, storage_path")
    .eq("id", documentId)
    .maybeSingle();
  if (!doc) return { error: "Document introuvable." };

  // Le fichier d'abord, en lisant ce qui est vraiment parti : resté, la fiche reste aussi (rien d'orphelin), et c'est dit.
  const { restes } = await supprimerDuStockage(supabase.storage.from("documents"), [doc.storage_path], "supprimer un document");
  if (restes.length > 0) return { error: "Suppression du fichier impossible. Réessayez." };
  const { error } = await supabase.from("company_documents").delete().eq("id", documentId);
  if (error) return { error: "Suppression impossible. Réessayez." };

  revalidatePath(`/entreprises/${doc.company_id}`);
  revalidatePath("/");
  return { message: "Document supprimé." };
}

/** Retire un fichier déposé dont la fiche n'a pas pu être enregistrée (sauf s'il appartient déjà à une fiche). */
async function discardUpload(supabase: Supabase, path: string) {
  const { count } = await supabase
    .from("company_documents")
    .select("id", { count: "exact", head: true })
    .eq("storage_path", path);
  if (count === 0) await supprimerDuStockage(supabase.storage.from("documents"), [path], "dépôt de document non enregistré");
}
