"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { LIEN_TOUTES, LISTES_A_LIEN } from "@/companies/choix";
import { useEntrepriseDuLien } from "@/kit/entreprise-du-lien";
import { nomCourt } from "@/companies/nom-court";
import { cn } from "@/kit/cn";
import { iconeDuMetier } from "@/kit/icone-entreprise";
import { useEntreprise } from "../shell/entreprise-choix";

// Pastilles d'entreprise de la coque v4 : « Toutes » (fixe à gauche au téléphone), puis chaque entreprise active, un appui suffit. Même mécanique que
// l'ancien sélecteur (cookie de l'appareil, src/app/(app)/shell/entreprise-actions.ts), état optimiste. Rien quand il n'y a
// qu'une entreprise. La pastille choisie est en encre ; jamais une couleur d'entreprise.

const PASTILLE =
  "flex min-h-12 shrink-0 items-center gap-1.5 rounded-full px-4 lg:px-3.5 text-[15px] font-semibold whitespace-nowrap transition-colors motion-reduce:transition-none [&_svg]:size-[18px] [&_svg]:stroke-2";

/**
 * forme « defile » (téléphone) : une rangée qui défile, avec un fondu au bord qui montre la suite ; forme « ligne » (ordinateur)
 * : les pastilles passent à la ligne, toutes visibles et atteignables à la souris.
 */
export function ChoixEntreprise({ forme = "defile", className }: { forme?: "defile" | "ligne"; className?: string }) {
  const { entreprises, choix, choisir } = useEntreprise();
  const rangee = useRef<HTMLDivElement>(null);
  // Une seule vérité par écran : sur une liste ouverte par un lien ?entreprise= (§ 2.9, sans changer le choix de l'appareil),
  // la pastille en avant est celle du lien ; un appui reprend le choix de l'appareil (choisir retire le lien de l'adresse).
  const lien = useEntrepriseDuLien();
  const surListeALien = LISTES_A_LIEN.includes(usePathname());
  const duLien = surListeALien && lien ? (lien === LIEN_TOUTES ? null : (entreprises.find((c) => c.id.toLowerCase() === lien.toLowerCase())?.id ?? undefined)) : undefined;
  const choisie = duLien !== undefined ? duLien : (choix?.id ?? null);
  // Le fondu au bord ne montre la suite que s'il y en a une : à droite quand la rangée déborde, à gauche quand elle a défilé.
  const [bords, setBords] = useState({ gauche: false, droite: false });
  useEffect(() => {
    const r = rangee.current;
    if (!r) return;
    const mesurer = () => setBords({ gauche: r.scrollLeft > 1, droite: r.scrollLeft + r.clientWidth < r.scrollWidth - 1 });
    // Première mesure au prochain dessin (jamais d'état posé pendant l'effet lui-même).
    const image = requestAnimationFrame(mesurer);
    const observateur = new ResizeObserver(mesurer);
    observateur.observe(r);
    r.addEventListener("scroll", mesurer, { passive: true });
    return () => {
      cancelAnimationFrame(image);
      observateur.disconnect();
      r.removeEventListener("scroll", mesurer);
    };
  }, []);

  useEffect(() => {
    // Téléphone : la pastille choisie est ramenée au milieu de la rangée qui défile, sans faire bouger la page (calcul sur les
    // boîtes à l'écran : juste quel que soit le parent positionné).
    const conteneur = rangee.current;
    if (!conteneur) return;
    // Retour à « Toutes » : la rangée des entreprises revient au début.
    if (choisie === null) {
      conteneur.scrollLeft = 0;
      return;
    }
    const pastille = conteneur.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!pastille || conteneur.scrollWidth <= conteneur.clientWidth) return;
    const c = conteneur.getBoundingClientRect();
    const p = pastille.getBoundingClientRect();
    conteneur.scrollLeft += p.left - c.left - (c.width - p.width) / 2;
  }, [choisie, forme]);

  if (entreprises.length < 2) return null;
  const lignes = [{ id: null, nom: "Toutes", Icone: null }, ...entreprises.map((c) => ({ id: c.id, nom: nomCourt(c), Icone: iconeDuMetier(c.material) }))];

  const pastille = ({ id, nom, Icone }: (typeof lignes)[number]) => {
    const pris = choisie === id;
    return (
      <button
        key={id ?? "toutes"}
        type="button"
        aria-pressed={pris}
        title={id ? entreprises.find((c) => c.id === id)?.name : "Toutes les entreprises"}
        onClick={() => choisir(id)}
        className={cn(PASTILLE, pris ? "bg-encre text-fond" : "bg-pastille-fond text-encre-2 shadow-carte hover:text-encre")}
      >
        {Icone && <Icone aria-hidden />}
        {nom}
        {!id && <span className="sr-only"> les entreprises</span>}
      </button>
    );
  };
  const [toutes, ...autres] = lignes;

  // « Toutes » reste fixe à gauche ; seules les entreprises défilent à côté, sur une seule ligne (téléphone, et ordinateur
  // quand la place manque, à 1280 px par exemple). On revient à toutes les entreprises d'un appui, même quand la pastille
  // choisie est loin à droite.
  return (
    <div role="group" aria-label="Pour quelle entreprise" className={cn("flex gap-2", className)}>
      {pastille(toutes)}
      <div
        ref={rangee}
        // La rangée garde 6 px autour des pastilles pour l'anneau de focus (3 px + 2 px d'écart) ; elle va jusqu'au bord droit de
        // l'écran, avec un fondu qui montre la suite.
        // Ordinateur (« ligne ») : la rangée s'arrête avant la recherche, sans aller jusqu'au bord de l'écran.
        className={cn(
          "-my-1.5 flex min-w-0 flex-1 gap-2 overflow-x-auto py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
          forme === "ligne" ? "pr-1 pl-2" : "-mr-4 pr-4 pl-3",
          bords.gauche && bords.droite
            ? "[mask-image:linear-gradient(to_right,transparent,black_20px,black_calc(100%-28px),transparent)]"
            : bords.droite
              ? "[mask-image:linear-gradient(to_right,black_calc(100%-28px),transparent)]"
              : bords.gauche
                ? "[mask-image:linear-gradient(to_right,transparent,black_20px)]"
                : undefined,
        )}
      >
        {autres.map(pastille)}
      </div>
    </div>
  );
}
