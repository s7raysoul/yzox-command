/** Assemble des classes CSS en ignorant les valeurs vides (copie du kit v4 : aucune dépendance vers src/components/ui). */
export function cn(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}
