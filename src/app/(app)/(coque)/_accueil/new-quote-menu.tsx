import { ChevronDown, FilePlus2 } from "lucide-react";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { Menu, menuItemClass } from "@/components/ui/menu";

/**
 * « Nouveau devis » (devis sur plans) : on choisit l'entreprise, ou plusieurs, puis on arrive sur le formulaire du devis.
 * Bouton secondaire : le bouton principal de la page est celui de « Maintenant ». premiere : l'entreprise choisie sur cet
 * appareil, en tête du menu (les autres suivent par nom) ; « Plusieurs entreprises… » ne coche toujours rien d'office.
 */
export function NewQuoteMenu({
  companies: byName,
  premiere = null,
  className,
}: {
  companies: { id: string; name: string }[];
  premiere?: string | null;
  className?: string;
}) {
  if (byName.length === 0) return null;
  const companies = premiere ? [...byName.filter((c) => c.id === premiere), ...byName.filter((c) => c.id !== premiere)] : byName;
  return (
    <Menu
      label="Nouveau devis : choisir l'entreprise"
      className={className}
      triggerClassName={buttonClass({ variant: "secondary" })}
      trigger={
        <>
          <FilePlus2 aria-hidden />
          Nouveau devis
          <ChevronDown aria-hidden />
        </>
      }
      header={<p className="px-3 py-1.5 text-small text-muted">Pour quelle entreprise ?</p>}
    >
      {companies.map((c) => (
        <Link key={c.id} href={`/entreprises/${c.id}/devis`} role="menuitem" className={menuItemClass}>
          {c.name}
        </Link>
      ))}
      {/* Mêmes plans et mêmes travaux, un devis par entreprise cochée : seulement s'il y a de quoi en cocher plusieurs. */}
      {companies.length > 1 && (
        <>
          <div role="separator" className="my-1 border-t border-line" />
          <Link href="/devis/nouveau" role="menuitem" className={menuItemClass}>
            Plusieurs entreprises…
          </Link>
        </>
      )}
    </Menu>
  );
}
