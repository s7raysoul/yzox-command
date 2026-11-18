"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import type { ChampCarte } from "@/companies/carte";
import { Bouton } from "@/kit/bouton";
import { Panneau } from "@/kit/panneau";
import { deNom } from "@/lettres/mots";
import { enregistrerCarteEntreprise } from "@/app/(app)/_lettres/actions";
import type { CarteLue } from "./lecture";
import type { Repris } from "@/offers/carte-lettres";

// « La carte de … » (lot 4, capture 02 de la maquette validée) : les seules coordonnées dont une lettre a besoin, saisies une
// fois. L'en-tête de lettre se construit pendant qu'on tape (il reste en haut du panneau) ; « Enregistrer » écrit la carte par
// enregistrerCarteEntreprise (qui la reporte aussi dans les lettres en préparation) ; « Plus tard » ferme sans rien perdre.
// Jamais « les mêmes pour toutes mes entreprises » : le patron ne l'a pas demandé (option écartée, 16.11.2026).
// Étapes 4 et 5 (G4) : d'abord les cinq champs qui signent une lettre et la rendent complète (téléphone, e-mail, qui signe,
// fonction, numéro postal et localité) ; la raison sociale et la rue, qui ne servent qu'à l'en-tête d'une lettre postale, sont
// repliées sous « Pour les lettres par la poste » (ouvertes d'office pour une lettre par la poste).

type Champ = { cle: ChampCarte; label: string; exemple: string; type?: string; aide?: string; auto?: string };

const CHAMPS_EMAIL: readonly Champ[] = [
  { cle: "phone", label: "Téléphone", exemple: "032 000 00 00", type: "tel", auto: "tel" },
  { cle: "email", label: "E-mail de l'entreprise", exemple: "contact@…", type: "email", aide: "Les réponses y arriveront.", auto: "email" },
  { cle: "signatory_name", label: "Qui signe", exemple: "Prénom Nom", auto: "name" },
  { cle: "signatory_role", label: "Fonction", exemple: "Associé-gérant", auto: "organization-title" },
  { cle: "npa_localite", label: "Numéro postal et localité", exemple: "1700 Fribourg", aide: "D'où vous travaillez : il se dit dans les lettres.", auto: "postal-code" },
];

const CHAMPS_POSTE: readonly Champ[] = [
  { cle: "legal_name", label: "Raison sociale", exemple: "Nom exact de l'entreprise", aide: "Le nom exact de l'entreprise, avec « Sàrl » ou « SA ».", auto: "organization" },
  { cle: "address", label: "Rue et numéro", exemple: "Rue et numéro", auto: "address-line1" },
];

/** Les champs de la carte montrés d'abord (ceux qui signent une lettre et la rendent complète). */
export const CHAMPS_CARTE_EMAIL: readonly ChampCarte[] = CHAMPS_EMAIL.map((c) => c.cle);

const CHAMP_CLASSE =
  "min-h-13 w-full rounded-[14px] border-[1.5px] border-filet-fort bg-carte px-3.5 text-[17px] text-encre placeholder:text-encre-3 focus:border-action focus:outline-none";

/** L'en-tête de lettre tel que la carte le construit (mêmes lignes que l'en-tête du PDF : nom, adresse, téléphone, e-mail). */
function EnTete({ v, nom, poste }: { v: Record<ChampCarte, string>; nom: string; poste: boolean }) {
  const vide = (texte: string) => <span className="text-encre-3">{texte}</span>;
  return (
    <div className="rounded-[10px] border border-filet bg-carte px-4 py-3 text-second leading-snug text-encre-2 shadow-carte">
      <p className="text-courant font-bold text-encre">{v.legal_name.trim() || nom}</p>
      {/* L'adresse ne se montre que si elle est là, ou pour une lettre par la poste (où elle compte). */}
      {(poste || v.address.trim()) && <p>{v.address.trim() || vide("Rue et numéro")}</p>}
      <p>{v.npa_localite.trim() || vide("Numéro postal et localité")}</p>
      <p>{v.phone.trim() ? `Tél. ${v.phone.trim()}` : vide("Téléphone")}</p>
      <p>{v.email.trim() || vide("E-mail")}</p>
      <p className="mt-2 border-t border-filet pt-2">{[v.signatory_name.trim(), v.signatory_role.trim()].filter(Boolean).join(", ") || vide("Qui signe, et sa fonction")}</p>
    </div>
  );
}

export function PanneauCarte({
  carte,
  intro,
  suite,
  arreter = null,
  lettreOuverte,
  poste = false,
  onFermer,
  accueille,
  onEnregistree,
}: {
  carte: CarteLue | null;
  /** Ce que dit le panneau sous son titre (au « Garder », depuis la lettre). */
  intro?: string;
  /** « 2 sur 3 » quand plusieurs entreprises viennent d'être gardées. */
  suite?: string | null;
  /** Plusieurs cartes à la suite : « Plus tard pour les 2 autres » arrête là. */
  arreter?: string | null;
  /** La lettre ouverte à l'écran : l'enregistrement rend aussi ce qui vient d'y être repris (reprisDansLaLettre). */
  lettreOuverte?: string;
  /** Une lettre par la poste (ou qui demande l'adresse) : « Pour les lettres par la poste » s'ouvre d'office. */
  /** Règle 6 du message : le nom du message qui peut se poser en tête (le « Garder » qui a ouvert la carte). */
  accueille?: string;
  poste?: boolean;
  onFermer: (raison: "plus_tard" | "arreter") => void;
  onEnregistree: (r: {
    message?: string;
    repris: number;
    manquesRestants: ChampCarte[];
    reprisDansLaLettre?: Repris[];
    valeurs: Record<ChampCarte, string>;
    /** Les lettres que la carte ne touche pas (enregistrerCarteEntreprise) : leur phrase, et la raison pour la lettre ouverte. */
    enAttente?: { phrase: string | null; lettreOuverteEnAttente?: "a_reecrire_au_garder" | "reecriture_en_cours" };
  }) => void;
}) {
  const [valeurs, setValeurs] = useState<Record<ChampCarte, string> | null>(null);
  const [pour, setPour] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // Une autre carte ouverte : ses valeurs repartent de ce que la fiche porte.
  if ((carte?.companyId ?? null) !== pour) {
    setPour(carte?.companyId ?? null);
    setValeurs(carte ? { ...carte.valeurs } : null);
    setErreur(null);
  }
  const v = valeurs ?? carte?.valeurs ?? null;
  // Ouverte pour la poste (N11) : la partie « Pour les lettres par la poste » vient sous les yeux, la rue prête à saisir
  // quand elle manque.
  const partiePoste = useRef<HTMLDetailsElement>(null);
  const ouverte = Boolean(carte);
  const rueManque = !carte?.valeurs.address?.trim();
  // Seulement quand la partie de la poste a vraiment un manque : sinon la carte reste en haut (le signataire, par exemple).
  const posteManque = rueManque || !carte?.valeurs.legal_name?.trim();
  useEffect(() => {
    if (!ouverte || !poste || !posteManque) return;
    const t = window.setTimeout(() => {
      const el = partiePoste.current;
      if (!el) return;
      el.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      if (rueManque) el.querySelector<HTMLInputElement>('input[autocomplete="address-line1"]')?.focus({ preventScroll: true });
    }, 350);
    return () => window.clearTimeout(t);
  }, [ouverte, poste, posteManque, rueManque]);

  function enregistrer() {
    if (!carte || !v) return;
    startTransition(async () => {
      let r;
      try {
        r = await enregistrerCarteEntreprise(carte.companyId, { ...v }, lettreOuverte ? { lettreOuverte } : undefined);
      } catch {
        r = { error: "Pas de réseau : la carte n'est pas enregistrée. Réessayez.", manques: [], repris: 0 };
      }
      if (r.error) {
        setErreur(r.error);
        return;
      }
      const reste = r.manques.find((m) => m.companyId === carte.companyId)?.manques ?? [];
      onEnregistree({ message: r.message, repris: r.repris, manquesRestants: reste, reprisDansLaLettre: r.reprisDansLaLettre, valeurs: { ...v }, enAttente: r.enAttente });
    });
  }

  return (
    <Panneau
      ouvert={carte !== null}
      accueille={accueille}
      onFermer={() => onFermer("plus_tard")}
      verrouille={pending}
      titre={carte ? `La carte ${deNom(carte.court)}${suite ? ` (${suite})` : ""}` : "La carte"}
      intro={intro ?? "Une seule fois : elle signe toutes ses lettres. Ceux qui les reçoivent voient ces coordonnées, jamais le nom de l'application."}
      pied={
        <div className="flex flex-col gap-1.5">
          {erreur && (
            <p role="alert" className="text-second font-semibold text-erreur">
              {erreur}
            </p>
          )}
          <Bouton large onClick={enregistrer} enCours={pending}>
            Enregistrer la carte
          </Bouton>
          <div className="flex flex-wrap justify-center">
            <Bouton variante="discret" taille="compacte" disabled={pending} onClick={() => onFermer("plus_tard")}>
              Plus tard
            </Bouton>
            {arreter && (
              <Bouton variante="discret" taille="compacte" disabled={pending} onClick={() => onFermer("arreter")}>
                {arreter}
              </Bouton>
            )}
          </div>
        </div>
      }
    >
      {carte && v && (
        <div className="flex flex-col gap-3">
          {/* L'en-tête reste en haut pendant qu'on tape : on voit la lettre se signer. Il monte jusqu'au bord de la zone qui
              défile (-top-4 et pt-4 : la marge du haut du panneau), sinon un champ passerait par-dessus en défilant. */}
          <div className="sticky -top-4 z-10 -mx-1 -mt-4 bg-panneau px-1 pt-4 pb-2">
            <p className="px-1 pb-1.5 text-second font-bold text-encre-2">L&apos;en-tête de ses lettres</p>
            <EnTete v={v} nom={carte.nom} poste={poste} />
          </div>
          {CHAMPS_EMAIL.map((c) => (
            <ChampSaisie key={c.cle} c={c} valeur={v[c.cle]} onChange={(x) => setValeurs({ ...v, [c.cle]: x })} />
          ))}
          <details ref={partiePoste} open={poste || undefined} className="group/poste -mx-1 rounded-[14px] px-1">
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-[14px] px-1 text-courant font-bold text-encre hover:bg-carte-2/60 [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 flex-1">
                Pour les lettres par la poste
                <span className="block text-second font-normal text-encre-2">Raison sociale et rue, pour l&apos;en-tête</span>
              </span>
              <ChevronDown aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2 transition-transform group-open/poste:rotate-180 motion-reduce:transition-none" />
            </summary>
            <div className="flex flex-col gap-3 pt-2">
              {CHAMPS_POSTE.map((c) => (
                <ChampSaisie key={c.cle} c={c} valeur={v[c.cle]} onChange={(x) => setValeurs({ ...v, [c.cle]: x })} />
              ))}
            </div>
          </details>
        </div>
      )}
    </Panneau>
  );
}

function ChampSaisie({ c, valeur, onChange }: { c: Champ; valeur: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={`carte-${c.cle}`} className="px-1 text-second font-semibold text-encre-2">
        {c.label}
      </label>
      <input id={`carte-${c.cle}`} type={c.type ?? "text"} autoComplete={c.auto ?? "off"} value={valeur} placeholder={c.exemple} onChange={(e) => onChange(e.target.value)} className={CHAMP_CLASSE} />
      {c.aide && <p className="px-1 text-second text-encre-2">{c.aide}</p>}
    </div>
  );
}
