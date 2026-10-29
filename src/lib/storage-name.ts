/** Nom de fichier sûr pour le stockage (sans accents ni caractères spéciaux). */
export function storageName(name: string) {
  return name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w.-]+/g, "_");
}
