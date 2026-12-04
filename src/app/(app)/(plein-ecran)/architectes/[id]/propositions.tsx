"use client";

import { Check, Globe, Mail, Phone, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { phraseDuDoute } from "@/architects/motifs";
import { Bouton } from "@/kit/bouton";
import { useMessage } from "@/kit/message";
import { Avis } from "@/app/(app)/_outils/avis";
import { ecarterProposition, garderProposition } from "@/app/(app)/(coque)/architectes/actions";

export type Proposition = { id: string; sorte: "email" | "telephone" | "site"; valeur: string; source_url: string | null; raison: string };

/** Le domaine d'une adresse, sans « www. ». */
function domaine(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

const ICONES = { email: Mail, telephone: Phone, site: Globe } as const;
const QUOI = { email: "E-mail", telephone: "Téléphone", site: "Site" } as const;

/**
 * « Trouvé, à vérifier » (20261213100000) : les coordonnées que la recherche a vues mais que l'application n'a pas pu confirmer.
 * Chacune dit où elle a été vue (lien vers la page) et pourquoi elle est douteuse ; « Garder » l'écrit sur la fiche (validée par
 * vous), « Écarter » la fait disparaître pour de bon. Rien n'est utilisé pour un envoi tant qu'elle n'est pas gardée.
 */
export function Propositions({ propositions }: { propositions: Proposition[] }) {
  const router = useRouter();
  const montrer = useMessage();
  const [enCours, setEnCours] = useState<{ id: string; geste: "garder" | "ecarter" } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [, demarrer] = useTransition();

  const agir = (id: string, geste: "garder" | "ecarter") => {
    setErreur(null);
    setEnCours({ id, geste });
    demarrer(async () => {
      const r = await (geste === "garder" ? garderProposition(id) : ecarterProposition(id)).catch(() => ({ error: "Rien n'a changé : réessayez." }) as { error?: string; message?: string });
      setEnCours(null);
      if (r.error) {
        setErreur(r.error);
        return;
      }
      if (r.message) montrer(r.message);
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col">
      <p className="px-[18px] pb-2 text-second text-encre-2">
        Vu par la recherche, mais l&apos;application n&apos;a pas pu le confirmer. Rien n&apos;est utilisé tant que vous ne l&apos;avez pas gardé.
      </p>
      <ul className="flex flex-col">
        {propositions.map((p) => {
          const Icone = ICONES[p.sorte];
          const occupe = enCours?.id === p.id;
          return (
            <li key={p.id} data-ligne className="flex flex-col gap-2 border-t border-filet px-[18px] py-3">
              <div className="flex items-start gap-3">
                <span aria-hidden className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-carte-2 text-encre-2 [&>svg]:size-[18px]">
                  <Icone />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-courant font-semibold [overflow-wrap:anywhere]">
                    <span className="sr-only">{QUOI[p.sorte]} : </span>
                    {p.sorte === "site" ? domaine(p.valeur) : p.valeur}
                  </p>
                  {p.source_url ? (
                    <p className="text-second text-encre-2">
                      {QUOI[p.sorte]} vu sur{" "}
                      <a href={p.source_url} target="_blank" rel="noopener noreferrer" className="font-semibold text-action-texte underline [overflow-wrap:anywhere]">
                        {domaine(p.source_url)}
                      </a>
                    </p>
                  ) : (
                    <p className="text-second text-encre-2">{QUOI[p.sorte]} donné par votre assistant, sans page citée</p>
                  )}
                  <p className="text-second text-encre-2">{phraseDuDoute(p.raison)}</p>
                </div>
              </div>
              <div className="flex gap-2 pl-12">
                <Bouton variante="secondaire" taille="compacte" icone={Check} enCours={occupe && enCours?.geste === "garder"} disabled={Boolean(enCours) && !occupe} onClick={() => agir(p.id, "garder")}>
                  Garder
                </Bouton>
                <Bouton variante="discret" taille="compacte" icone={X} enCours={occupe && enCours?.geste === "ecarter"} disabled={Boolean(enCours) && !occupe} onClick={() => agir(p.id, "ecarter")}>
                  Écarter
                </Bouton>
              </div>
            </li>
          );
        })}
      </ul>
      {erreur && (
        <div className="px-[18px] pt-2">
          <Avis ton="erreur">{erreur}</Avis>
        </div>
      )}
    </div>
  );
}
