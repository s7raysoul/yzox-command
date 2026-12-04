"use client";

import { Building2, CircleAlert, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { BoutonRond } from "@/kit/bouton";
import { cn } from "@/kit/cn";
import { chercherBureaux, type BureauTrouve } from "@/app/(app)/(coque)/architectes/actions";

/**
 * « Son bureau » : chercher parmi les bureaux du carnet. Rien n'est lu à l'ouverture ; la recherche part quand on a tapé deux
 * lettres et qu'on s'arrête un instant (une lecture par recherche). Un appui choisit ; le bureau choisi se montre en tuile avec
 * une croix pour le retirer. La valeur part dans le formulaire par un champ caché (`name`), ou par `onChoisir`.
 */
export function ChoixDuBureau({
  name,
  label = "Son bureau",
  aide,
  erreur,
  initial = null,
  onChoisir,
  desactive = false,
}: {
  name?: string;
  label?: string;
  aide?: React.ReactNode;
  erreur?: string | null;
  initial?: BureauTrouve | null;
  onChoisir?: (bureau: BureauTrouve | null) => void;
  desactive?: boolean;
}) {
  const id = useId();
  const [choisi, setChoisi] = useState<BureauTrouve | null>(initial);
  const [texte, setTexte] = useState("");
  const [trouves, setTrouves] = useState<BureauTrouve[] | null>(null);
  const [probleme, setProbleme] = useState<string | null>(null);
  const [cherche, setCherche] = useState(false);
  const champ = useRef<HTMLInputElement>(null);
  const tour = useRef(0);

  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Plus de minuteur en attente quand le champ disparaît.
  useEffect(() => () => clearTimeout(minuteur.current ?? undefined), []);

  // La recherche part quand on s'arrête de taper (300 ms), à partir de deux lettres.
  const taper = (valeur: string) => {
    setTexte(valeur);
    clearTimeout(minuteur.current ?? undefined);
    const t = valeur.trim();
    const n = ++tour.current;
    if (t.length < 2) {
      setTrouves(null);
      setCherche(false);
      setProbleme(null);
      return;
    }
    minuteur.current = setTimeout(async () => {
      setCherche(true);
      let r: Awaited<ReturnType<typeof chercherBureaux>>;
      try {
        r = await chercherBureaux(t);
      } catch {
        // Réseau coupé, serveur injoignable : « Recherche… » ne reste jamais affiché.
        r = { error: "La recherche n'a pas pu se faire (connexion ?). Réessayez." };
      }
      // Une réponse plus ancienne que la dernière frappe est ignorée (une nouvelle recherche est déjà partie, ou plus rien).
      if (n !== tour.current) return;
      setCherche(false);
      if ("error" in r) {
        setProbleme(r.error);
        setTrouves(null);
      } else {
        setProbleme(null);
        setTrouves(r);
      }
    }, 300);
  };

  const choisir = (b: BureauTrouve | null) => {
    setChoisi(b);
    setProbleme(null);
    taper("");
    onChoisir?.(b);
    if (!b) requestAnimationFrame(() => champ.current?.focus());
  };

  const decrit = [aide ? `${id}-aide` : null, erreur ? `${id}-erreur` : null].filter(Boolean).join(" ") || undefined;

  return (
    <div>
      {name && <input type="hidden" name={name} value={choisi?.id ?? ""} />}
      {choisi ? (
        <p id={`${id}-label`} className="mx-1 mb-1.5 block text-second font-semibold text-encre-2">
          {label}
        </p>
      ) : (
        <label htmlFor={`${id}-champ`} className="mx-1 mb-1.5 block text-second font-semibold text-encre-2">
          {label}
        </label>
      )}
      {choisi ? (
        <div role="group" aria-labelledby={`${id}-label`} className="flex min-h-13 items-center gap-3 rounded-champ border-2 border-filet-fort bg-carte py-1.5 pr-1.5 pl-3">
          <Building2 aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />
          <span className="min-w-0 flex-1">
            <span className="block text-[17px] font-semibold [overflow-wrap:anywhere]">
              {choisi.nom}
            </span>
            {choisi.lieu && <span className="block text-second text-encre-2">{choisi.lieu}</span>}
          </span>
          <BoutonRond icone={X} label={`Retirer ${choisi.nom}`} variante="nu" disabled={desactive} onClick={() => choisir(null)} />
        </div>
      ) : (
        <>
          <input
            ref={champ}
            id={`${id}-champ`}
            value={texte}
            onChange={(e) => taper(e.target.value)}
            disabled={desactive}
            autoComplete="off"
            autoCapitalize="none"
            enterKeyHint="search"
            // La touche Entrée ne doit pas envoyer tout le formulaire pendant qu'on cherche un bureau.
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault();
            }}
            placeholder="Tapez une partie de son nom"
            aria-describedby={decrit}
            aria-invalid={erreur ? true : undefined}
            className={cn(
              "min-h-13 w-full rounded-champ border-2 bg-carte px-4 text-[17px] text-encre placeholder:text-encre-3 focus:border-encre focus-visible:outline-none",
              erreur ? "border-erreur" : "border-filet-fort",
            )}
          />
          <div aria-live="polite" className="mt-1.5">
            {cherche && <p className="mx-1 text-second text-encre-2">Recherche…</p>}
            {!cherche && trouves && trouves.length === 0 && <p className="mx-1 text-second text-encre-2">Aucun bureau de ce nom dans le carnet. Vous pourrez l&apos;ajouter ensuite.</p>}
            {!cherche && trouves && trouves.length > 0 && <p className="sr-only">{trouves.length} bureaux trouvés.</p>}
            {probleme && <p className="mx-1 text-second font-semibold text-erreur">{probleme}</p>}
          </div>
          {trouves && trouves.length > 0 && (
            <ul className="mt-1 overflow-hidden rounded-champ border border-filet bg-carte">
              {trouves.map((b) => (
                <li key={b.id} className="border-b border-filet last:border-b-0">
                  <button type="button" onClick={() => choisir(b)} className="flex min-h-12 w-full flex-col items-start justify-center px-4 py-2 text-left hover:bg-carte-2 focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus">
                    <span className="text-courant font-semibold [overflow-wrap:anywhere]">{b.nom}</span>
                    {b.lieu && <span className="text-second text-encre-2">{b.lieu}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {aide && (
        <p id={`${id}-aide`} className="mx-1 mt-1.5 text-second text-encre-2">
          {aide}
        </p>
      )}
      {erreur && (
        <p id={`${id}-erreur`} className="mx-1 mt-1.5 flex items-start gap-1.5 text-second font-semibold text-erreur">
          <CircleAlert aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
          {erreur}
        </p>
      )}
    </div>
  );
}
