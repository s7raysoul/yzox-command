"use client";

import { TrafficCone } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/dialog";
import type { FeuVertItem } from "@/offers/readiness";

const linkClass =
  "flex min-h-11 min-w-0 items-center text-small font-medium text-accent hover:underline pointer-fine:min-h-8";

/**
 * « Débloquer » (en-tête de « Bloqués ») et la feuille « Feu vert » : les réglages et les gestes qui débloquent le plus de
 * brouillons, le plus utile d'abord (feuVert). Un lien vers une lettre de la page ferme la feuille et y fait défiler.
 */
export function FeuVert({ items, blocked }: { items: FeuVertItem[]; blocked: number }) {
  const [open, setOpen] = useState(false);
  const description =
    blocked > 1
      ? `${blocked} brouillons bloqués. Voici ce qui les débloque, le plus utile d'abord.`
      : "1 brouillon bloqué. Voici ce qui le débloque, le plus utile d'abord.";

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
      <Button size="sm" icon={<TrafficCone aria-hidden />} onClick={() => setOpen(true)}>
        Débloquer
      </Button>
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
