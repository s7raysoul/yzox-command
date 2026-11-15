"use client";

import Link from "next/link";
import { useState } from "react";
import { Sheet } from "@/components/ui/dialog";
import type { FeuVertItem } from "@/offers/readiness";

const linkClass =
  "flex min-h-11 min-w-0 items-center text-small font-medium text-accent hover:underline pointer-fine:min-h-8";

/**
 * « Débloquer » (ligne de « Mes brouillons ») et la feuille « Feu vert » : les gestes qui rendent le plus de lettres prêtes, le plus
 * utile d'abord (feuVert), dont « Remplir la feuille ». Un lien vers une lettre de la page ferme la feuille et y fait défiler.
 * waiting : lettres qui ne sont pas encore prêtes.
 */
export function FeuVert({ items, waiting }: { items: FeuVertItem[]; waiting: number }) {
  const [open, setOpen] = useState(false);
  const description =
    waiting > 1
      ? `${waiting} lettres ne sont pas encore prêtes. Voici ce qui les débloque, le plus utile d'abord.`
      : "1 lettre n'est pas encore prête. Voici ce qui la débloque, le plus utile d'abord.";

  function goTo(event: React.MouseEvent<HTMLAnchorElement>, hash: string) {
    event.preventDefault();
    setOpen(false);
    // Après la fermeture de la feuille (la page défile de nouveau) : la lettre, puis le focus sur son titre.
    window.requestAnimationFrame(() => {
      const target = document.getElementById(hash.slice(1));
      if (!target) return;
      window.history.replaceState(null, "", hash);
      target.scrollIntoView({ block: "start" });
      target.querySelector<HTMLElement>("[data-letter-title]")?.focus({ preventScroll: true });
    });
  }

  return (
    <>
      {/* Sur la ligne de « Mes brouillons » : un lien de texte, 44 px au doigt, sans icône (la ligne tient à 390 px). */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-(--control-h) items-center text-small font-medium text-fg-2 hover:text-fg pointer-fine:min-h-0"
      >
        Débloquer
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Feu vert" description={description}>
        <ul className="min-h-0 divide-y divide-line overflow-y-auto px-5 pb-4">
          {items.map((item) => (
            <li key={item.key} className="min-h-12 py-3">
              <p className="font-medium text-fg">{item.title}</p>
              <p className="mt-0.5 text-small text-muted">{item.detail}</p>
              {item.links.length > 0 && (
                <ul className="mt-1">
                  {item.links.map((link) => (
                    <li key={link.href} className="min-w-0">
                      {link.href.startsWith("#") ? (
                        <a href={link.href} onClick={(event) => goTo(event, link.href)} className={linkClass}>
                          <span className="truncate">{link.label}</span>
                        </a>
                      ) : (
                        <Link href={link.href} className={linkClass}>
                          <span className="truncate">{link.label}</span>
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </Sheet>
    </>
  );
}
