import { Check, FileText, Handshake, Inbox, Minus, Send, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { cn } from "./cn";

// Les cinq étapes d'un chantier (maquette D) : Nouveau, Gardé, Contacté, Devis, Signé. Deux formes :
// - RailEtapes, le sélecteur de la page Chantiers : cinq ronds reliés d'un trait, chacun avec son nombre (ou son icône quand
//   l'étape est vide), l'étape choisie en encre ;
// - ProgressionChantier, l'avancement d'un chantier : étapes franchies cochées en vert, étape en cours en encre, le trait vert
//   s'arrête à l'étape en cours.

export type Etape = { cle: "nouveau" | "garde" | "contacte" | "devis" | "signe"; libelle: string; pluriel: string; icone: LucideIcon };

export const ETAPES: readonly Etape[] = [
  { cle: "nouveau", libelle: "Nouveau", pluriel: "Nouveaux", icone: Inbox },
  { cle: "garde", libelle: "Gardé", pluriel: "Gardés", icone: Check },
  { cle: "contacte", libelle: "Contacté", pluriel: "Contactés", icone: Send },
  { cle: "devis", libelle: "Devis", pluriel: "Devis", icone: FileText },
  { cle: "signe", libelle: "Signé", pluriel: "Signés", icone: Handshake },
];

type RailProps = {
  /** Nombre de chantiers par étape, dans l'ordre d'ETAPES ; 0 ou null : l'icône de l'étape, dans un rond vide. */
  nombres: readonly (number | null)[];
  /** Étape choisie (0 à 4) ; absente : le rail ne fait que montrer. */
  choisie?: number;
  /** Adresse de chaque étape (sélecteur par l'adresse) ; sinon onChoisir (sélecteur sur place). */
  lien?: (index: number) => string;
  onChoisir?: (index: number) => void;
  className?: string;
};

/** Sélecteur des cinq étapes. Chaque rond fait 48 px, son libellé est dessous ; le nom lu dit l'étape et son nombre. */
export function RailEtapes({ nombres, choisie, lien, onChoisir, className }: RailProps) {
  return (
    <div role="group" aria-label="Étapes des chantiers" className={cn("relative flex justify-between px-1.5 pt-2 pb-1", className)}>
      {/* Trait qui relie les ronds, à mi-hauteur des ronds (8 px de marge + 24 px). */}
      <span aria-hidden className="absolute top-[31px] right-[34px] left-[34px] h-0.5 bg-filet" />
      {ETAPES.map((etape, index) => {
        const nombre = nombres[index] ?? 0;
        const plein = nombre > 0;
        const pris = choisie === index;
        const Icone = etape.icone;
        const contenu = (
          <>
            <span
              aria-hidden
              className={cn(
                "grid size-12 place-items-center rounded-full border-3 border-carte font-extrabold [&_svg]:size-5 [&_svg]:stroke-2",
                // Quatre chiffres (« 1317 » avis dans Nouveau, lot 13) tiennent dans le rond : un corps un peu plus petit.
                nombre >= 1000 ? "text-[15px] tracking-tight" : "text-lg",
                pris
                  ? plein
                    ? "bg-encre text-fond"
                    : "bg-carte text-encre shadow-[inset_0_0_0_2px_var(--encre)]"
                  : plein
                    ? "bg-carte-2 text-encre"
                    : "bg-carte text-encre-2 shadow-[inset_0_0_0_2px_var(--filet)]",
              )}
            >
              {plein ? nombre : <Icone />}
            </span>
            <span className={cn("text-second font-semibold", pris || plein ? "text-encre" : "text-encre-2", pris && "font-bold")}>{etape.libelle}</span>
            <span className="sr-only">{`, ${nombre === 0 ? "aucun" : nombre}`}</span>
          </>
        );
        const classe =
          "relative flex w-16 flex-col items-center gap-1.5 rounded-tuile pb-1 focus-visible:outline-offset-0 [&:hover>span:first-child]:brightness-95";
        if (lien) {
          return (
            <Link key={etape.cle} href={lien(index)} aria-current={pris ? "true" : undefined} className={classe}>
              {contenu}
            </Link>
          );
        }
        if (onChoisir) {
          return (
            <button key={etape.cle} type="button" aria-pressed={pris} onClick={() => onChoisir(index)} className={classe}>
              {contenu}
            </button>
          );
        }
        return (
          <span key={etape.cle} className={classe}>
            {contenu}
          </span>
        );
      })}
    </div>
  );
}

type ProgressionProps = {
  /** Étape atteinte, 0 à 4 (les valeurs hors de cet intervalle sont ramenées dedans). À 4, le chantier est signé : tout est fait. */
  etape: number;
  /** Première étape suivie (un client venu sans annonce commence à « Devis ») : celles d'avant sont pâlies. */
  depuis?: number;
  /** Libellé de la première étape suivie quand depuis > 0 (« Client »). */
  libelleDepart?: string;
  /**
   * Chantier sorti des étapes (« Perdu », « Écarté », « Délai passé ») : il s'est arrêté à l'étape atteinte, qui prend ce
   * libellé et une croix ; la suite est pâlie.
   */
  arret?: string;
  /**
   * Étapes franchies qui n'ont pas eu lieu (un devis fait sans que le chantier ait été gardé ni contacté) : un rond gris avec un
   * trait, le libellé pâli, lu « sautée ». Jamais coché.
   */
  sautees?: readonly number[];
  /** Fond sur lequel la progression est posée : le liseré des ronds le reprend. */
  sur?: "fond" | "carte";
  className?: string;
};

const borne = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number.isFinite(n) ? n : min)));

/** Avancement d'un chantier sur les cinq étapes : en cours, signé (tout coché) ou arrêté en route. */
export function ProgressionChantier({ etape: brute, depuis: depuisBrut = 0, libelleDepart, arret, sautees = [], sur = "fond", className }: ProgressionProps) {
  const etape = borne(brute, 0, 4);
  const depuis = borne(depuisBrut, 0, etape);
  const signe = etape === 4 && !arret;
  const quart = (n: number) => `calc((100% - 76px) * ${Math.max(0, n) / 4})`;
  return (
    <div className={cn("relative px-5 pt-[18px] pb-0.5", className)}>
      <span aria-hidden className="absolute top-[35px] right-[38px] left-[38px] h-[3px] rounded-full bg-carte-2" />
      <span
        aria-hidden
        className={cn("absolute top-[35px] h-[3px] rounded-full", arret ? "bg-encre-3" : "bg-action")}
        // Le trait vert s'arrête avant la première étape sautée : il ne relie que ce qui a eu lieu.
        style={{ left: `calc(38px + ${quart(depuis)})`, width: quart(Math.min(etape, ...sautees.filter((i) => i > depuis).map((i) => i - 1)) - depuis) }}
      />
      <ol aria-label={arret ? `Avancement du chantier, arrêté : ${arret}` : signe ? "Avancement du chantier, signé" : "Avancement du chantier"} className="relative flex justify-between">
        {ETAPES.map((e, index) => {
          const saute = index < depuis || (sautees.includes(index) && index < etape);
          const arreteIci = Boolean(arret) && index === etape;
          const fait = !saute && (index < etape || (signe && index === etape));
          const enCours = !signe && !arret && index === etape;
          const apres = index > etape;
          const libelle = arreteIci ? arret : index === depuis && depuis > 0 && libelleDepart ? libelleDepart : e.libelle;
          return (
            <li
              key={e.cle}
              aria-current={enCours || arreteIci || (signe && index === 4) ? "step" : undefined}
              className={cn(
                "flex w-[62px] flex-col items-center gap-2 text-center text-second font-semibold",
                enCours || arreteIci || (signe && index === 4) ? "font-bold text-encre" : "text-encre-2",
                // Avant le départ du suivi : pâli. Une étape sautée garde un libellé lisible (son rond porte le trait).
                (index < depuis || (arret && apres)) && "opacity-45",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "grid size-9 place-items-center rounded-full border-3 [&_svg]:size-[18px] [&_svg]:stroke-[2.6]",
                  sur === "fond" ? "border-fond" : "border-carte",
                  arreteIci ? "bg-encre-2 text-fond" : fait ? (arret ? "bg-encre-3 text-fond" : "bg-action text-sur-action") : enCours ? "bg-encre" : "bg-carte-2",
                )}
              >
                {arreteIci ? <X /> : fait ? <Check /> : saute && index >= depuis && <Minus className="text-encre-2" />}
                {enCours && <span className="size-2.5 rounded-full bg-fond" />}
              </span>
              <span>
                {libelle}
                {/* Une étape sautée le dit en mots, pas seulement par un trait. */}
                {saute && index >= depuis && <span className="block font-medium">pas fait</span>}
              </span>
              <span className="sr-only">
                {saute ? (index >= depuis ? " : sautée, pas faite" : " : sans objet") : arreteIci ? " : arrêté ici" : fait ? " : fait" : enCours ? " : en cours" : arret ? " : non atteint" : " : à venir"}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
