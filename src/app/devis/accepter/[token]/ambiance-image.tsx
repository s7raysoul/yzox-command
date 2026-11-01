"use client";

import Image from "next/image";
import { useState } from "react";

/**
 * Photo d'ambiance de la couverture, posée sur la bande hachurée de repli. Elle n'apparaît qu'une fois chargée : un fichier
 * absent laisse la bande seule, sans image cassée ni mention « Image d'illustration ».
 */
export function AmbianceImage({ src }: { src: string }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      <Image
        src={src}
        alt=""
        fill
        sizes="(min-width: 1024px) 680px, 100vw"
        loading="eager"
        fetchPriority="high"
        // Next rappelle onLoad pour une image déjà chargée (ou en échec) avant l'hydratation : la largeur dit si elle existe.
        onLoad={(e) => setLoaded(e.currentTarget.naturalWidth > 0)}
        onError={() => setLoaded(false)}
        className={loaded ? "object-cover" : "object-cover opacity-0"}
      />
      {loaded && (
        // Pastille sur son propre fond, comme « © swisstopo » : la photo n'est ni voilée ni recouverte de texte.
        <span className="absolute top-3 right-3 z-10 rounded-full bg-surface px-2.5 py-0.5 text-micro text-fg-2 lg:top-4 lg:right-4">
          Image d&apos;illustration
        </span>
      )}
    </>
  );
}
