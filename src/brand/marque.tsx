import Image from "next/image";
import Link from "next/link";
import logo from "./signe-provisoire.png";
import { cn } from "@/kit/cn";

// La marque de l'application, dans la coque v4 : un signe et un nom, écrits ici et nulle part ailleurs dans la coque. Le nom
// et le logo vont changer (nom provisoire, logo fait vite) : on remplacera NOM_APPLICATION et le contenu de Signe, et l'en-tête
// comme le menu suivront. La place prévue est celle d'une marque libre (signe à gauche, nom à côté), pas d'une tuile carrée.
// Le signe affiché est une copie à l'identique du logo actuel (src/brand/signe-provisoire.png, même contenu octet pour octet
// que src/components/ui/brand-logo.png, qui n'est pas modifié) : le ménage pourra supprimer src/components/ui sans casser la
// marque, et le nouveau logo remplacera cette copie.

export const NOM_APPLICATION = "Yzox Command";

/** Le signe de la marque. Pour l'instant, le logo actuel. */
export function Signe({ className }: { className?: string }) {
  return <Image src={logo} alt="" aria-hidden loading="eager" className={cn("size-9 shrink-0 rounded-[10px]", className)} />;
}

/** Signe et nom, lien vers Aujourd'hui. taille : « entete » (téléphone) ou « menu » (ordinateur, signe un peu plus grand). */
export function Marque({ taille = "entete", className }: { taille?: "entete" | "menu"; className?: string }) {
  return (
    <Link
      href="/"
      aria-label={`${NOM_APPLICATION}, aujourd'hui`}
      className={cn("inline-flex min-h-12 min-w-0 items-center gap-2.5 rounded-menu pr-2", className)}
    >
      <Signe className={taille === "menu" ? "size-10" : "size-9"} />
      <span className="truncate text-[18px] leading-tight font-extrabold tracking-[-0.01em] text-encre">{NOM_APPLICATION}</span>
    </Link>
  );
}
