"use client";

import { ChevronDown } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Panneau } from "@/kit/panneau";
import { nomCourt } from "@/companies/nom-court";
import { cn } from "@/kit/cn";
import { iconeDuMetier } from "@/kit/icone-entreprise";
import { useEntreprise } from "../../shell/entreprise-choix";

// Nouveau au téléphone (ergonome, 16.11.2026 : au milieu de 1 317 avis, on ne sait plus pour qui on regarde ni à quelle note
// on en est). Dès que le haut de la liste est passé, une barre fine reste collée en haut de l'écran : « Pour FS Carrelage ·
// notés 4 ». Un appui ouvre les pastilles d'entreprise dans un panneau, sans remonter toute la liste.

/** « notés 4 » d'après le titre de groupe passé (« 443 avis notés 4 ») ; « pas encore notés » ; null avant le premier. */
export function noteDuTitre(titre: string | null | undefined): string | null {
  if (!titre) return null;
  if (/pas encore not/i.test(titre)) return "pas encore notés";
  const m = /not[ée]s?\s+(\d)/i.exec(titre);
  return m ? `notés ${m[1]}` : null;
}

export function BarreCollee({ pour, liste = "liste-nouveau" }: { pour: string; liste?: string }) {
  const [visible, setVisible] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [ouvert, setOuvert] = useState(false);
  const chemin = usePathname();
  const recherche = useSearchParams().toString();
  const choix = useEntreprise().choix?.id ?? null;

  // Une autre entreprise touchée dans le panneau (le choix ou l'adresse change) : le panneau se ferme.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fermer le panneau quand l'adresse change (choix fait)
    setOuvert(false);
  }, [chemin, recherche, choix]);

  useEffect(() => {
    let image = 0;
    const mesurer = () => {
      image = 0;
      const carte = document.getElementById(liste);
      if (!carte) return setVisible(false);
      const haut = carte.getBoundingClientRect();
      // Visible quand le haut de la carte est passé, et tant qu'il en reste à l'écran.
      setVisible(haut.top < 0 && haut.bottom > 120);
      // Le dernier titre de note passé sous la barre (48 px) dit où l'on en est.
      let passe: string | null = null;
      for (const h of carte.querySelectorAll("h3")) {
        if (h.getBoundingClientRect().top < 56) passe = h.textContent;
        else break;
      }
      setNote(noteDuTitre(passe));
    };
    const demander = () => {
      if (!image) image = requestAnimationFrame(mesurer);
    };
    demander();
    window.addEventListener("scroll", demander, { passive: true });
    window.addEventListener("resize", demander);
    return () => {
      window.removeEventListener("scroll", demander);
      window.removeEventListener("resize", demander);
      if (image) cancelAnimationFrame(image);
    };
  }, [liste, recherche]);

  return (
    <>
      <div
        aria-hidden={!visible}
        inert={!visible}
        className={
          "fixed inset-x-0 top-0 z-30 border-b border-filet bg-fond/95 pt-[env(safe-area-inset-top)] backdrop-blur transition-transform duration-200 motion-reduce:transition-none lg:hidden " +
          (visible ? "translate-y-0" : "-translate-y-full")
        }
      >
        <button
          type="button"
          onClick={() => setOuvert(true)}
          aria-label={`Pour ${pour}${note ? `, avis ${note}` : ""}. Changer d'entreprise`}
          className="flex min-h-12 w-full items-center gap-2 pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] text-left text-[15px]"
        >
          <span className="min-w-0 flex-1 truncate">
            {"Pour "}
            <b className="font-bold">{pour}</b>
            {note && <span className="text-encre-2">{` · ${note}`}</span>}
          </span>
          <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-action-texte">
            Changer
            <ChevronDown aria-hidden className="size-[18px]" />
          </span>
        </button>
      </div>
      <Panneau ouvert={ouvert} onFermer={() => setOuvert(false)} titre="Pour quelle entreprise ?" intro="La liste repart du début pour celle que vous touchez.">
        <ChoixDansPanneau pour={pour} />
      </Panneau>
    </>
  );
}

/**
 * Les entreprises en grille (toutes visibles, sans rangée qui défile) : le même choix que les pastilles du haut (choisir, qui
 * retire aussi un lien ?entreprise= de l'adresse). Celle qu'on regarde est en encre.
 */
function ChoixDansPanneau({ pour }: { pour: string }) {
  const { entreprises, choisir } = useEntreprise();
  const lignes = [{ id: null as string | null, nom: "Toutes", nomLong: "toutes vos entreprises", Icone: null }, ...entreprises.map((c) => ({ id: c.id as string | null, nom: nomCourt(c), nomLong: c.name, Icone: iconeDuMetier(c.material) }))];
  return (
    <div role="group" aria-label="Pour quelle entreprise" className="grid grid-cols-2 gap-2">
      {lignes.map(({ id, nom, nomLong, Icone }) => {
        const pris = nomLong === pour;
        return (
          <button
            key={id ?? "toutes"}
            type="button"
            aria-pressed={pris}
            onClick={() => choisir(id)}
            className={cn(
              "flex min-h-12 items-center gap-2 rounded-full px-4 text-[15px] font-semibold [&_svg]:size-[18px]",
              pris ? "bg-encre text-fond" : "text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte-2",
            )}
          >
            {Icone && <Icone aria-hidden />}
            {nom}
          </button>
        );
      })}
    </div>
  );
}
