"use client";

import Image from "next/image";
import { useState } from "react";

/**
 * Photo d'ambiance de l'en-tête, posée sur le dégradé de repli. Elle n'apparaît qu'une fois chargée : un fichier absent
 * laisse le dégradé seul, sans image cassée ni mention « Image d'illustration ».
 */
export function AmbianceImage({ src }: { src: string }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      <Image
        src={src}
        alt=""
        fill
        sizes="100vw"
        loading="eager"
        fetchPriority="high"
        // Next rappelle onLoad pour une image déjà chargée (ou en échec) avant l'hydratation : la largeur dit si elle existe.
        onLoad={(e) => setLoaded(e.currentTarget.naturalWidth > 0)}
        onError={() => setLoaded(false)}
        className={loaded ? "object-cover" : "object-cover opacity-0"}
      />
      {loaded && (
        // Au téléphone, en bas à droite (entre le titre et le cartouche qui chevauche l'en-tête) : le nom de l'entreprise
        // garde toute la largeur du haut. Fond assez sombre pour rester lisible sur une photo claire.
        <span className="absolute right-3 bottom-11 z-10 rounded-full bg-black/60 px-2.5 py-0.5 text-micro text-white sm:top-3 sm:bottom-auto lg:top-4 lg:right-5">
          Image d&apos;illustration
        </span>
      )}
    </>
  );
}
