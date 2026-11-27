"use client";

import { LoaderCircle, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { cn } from "@/kit/cn";
import { adresseAvecTexte, adresseChercher, frappeEnvoyee, suivreAdresse, type SuiviAdresse } from "./resultats";

const ATTENTE_MS = 300;

/**
 * Le champ de Chercher (maquette D) : on tape, les résultats arrivent dessous (l'adresse suit le texte : ?q=, que le retour
 * d'un chantier retrouve). Entrée cherche tout de suite et range le clavier du téléphone ; la croix vide le champ et ramène les
 * outils. La roue tourne le temps que la page réponde.
 */
export function ChampChercher({
  depart,
  className,
  chemin,
  garder,
  label = "Chercher un chantier, une commune, un architecte, un client ou un devis",
  placeholder = "Commune, architecte, client, devis",
}: {
  depart: string;
  className?: string;
  /** Une autre page qui cherche avec ce champ (Prix d'achat) : son adresse, et ce qu'elle garde de son adresse (ses filtres). */
  chemin?: string;
  garder?: Record<string, string>;
  label?: string;
  placeholder?: string;
}) {
  const router = useRouter();
  const minuteur = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [texte, setTexte] = useState(depart);
  // Ce que le champ sait de l'adresse : le dernier texte vu, et ses frappes encore sans réponse. Quand l'adresse change
  // d'ailleurs (recherche rapide, retour arrière) et qu'aucune frappe n'est partie depuis, le champ reprend son texte ; la
  // réponse en retard d'une ancienne frappe ne fait jamais revenir l'ancien texte (suivreAdresse, motif « état réglé au rendu »).
  const [suivi, setSuivi] = useState<SuiviAdresse>({ vu: depart, enAttente: [] });
  const [reprises, setReprises] = useState(0);
  const suite = suivreAdresse(suivi, depart);
  if (suite) {
    setSuivi(suite.suivi);
    if (suite.reprendre !== null) {
      setTexte(suite.reprendre);
      setReprises((n) => n + 1);
    }
  }
  const [enCours, startTransition] = useTransition();
  const champ = useRef<HTMLInputElement>(null);

  useEffect(() => () => clearTimeout(minuteur.current), []);
  // Texte repris de l'adresse : une recherche encore en attente (frappe d'avant) ne doit plus partir par-dessus.
  useEffect(() => {
    if (reprises > 0) clearTimeout(minuteur.current);
  }, [reprises]);

  function aller(valeur: string) {
    clearTimeout(minuteur.current);
    setSuivi((s) => frappeEnvoyee(s, valeur));
    startTransition(() => router.replace(chemin ? adresseAvecTexte(chemin, valeur, garder) : adresseChercher(valeur), { scroll: false }));
  }

  function changer(valeur: string) {
    setTexte(valeur);
    clearTimeout(minuteur.current);
    minuteur.current = setTimeout(() => aller(valeur), ATTENTE_MS);
  }

  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        aller(texte);
        champ.current?.blur();
      }}
      className={cn(
        "flex min-h-14 items-center gap-2.5 rounded-full bg-carte pr-1.5 pl-[18px] shadow-carte transition-shadow has-[input:focus-visible]:shadow-[inset_0_0_0_2px_var(--encre)]",
        className,
      )}
    >
      <Search aria-hidden className="size-[22px] shrink-0 stroke-2 text-encre-2" />
      <input
        ref={champ}
        type="search"
        name="q"
        value={texte}
        onChange={(event) => changer(event.target.value)}
        aria-label={label}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="search"
        className="min-h-13 min-w-0 flex-1 bg-transparent text-[17px] text-encre placeholder:text-encre-2 focus-visible:outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      {enCours && <LoaderCircle aria-hidden className="size-5 shrink-0 animate-spin stroke-2 text-encre-2 motion-reduce:animate-none" />}
      {texte && (
        <button
          type="button"
          onClick={() => {
            setTexte("");
            aller("");
            champ.current?.focus();
          }}
          aria-label="Vider la recherche"
          className="grid size-11 shrink-0 place-items-center rounded-full text-encre-2 hover:bg-carte-2 hover:text-encre"
        >
          <X aria-hidden className="size-5 stroke-2" />
        </button>
      )}
      <span role="status" className="sr-only">
        {enCours ? "Recherche en cours" : ""}
      </span>
    </form>
  );
}
