"use client";

import { Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { formatQuantity } from "@/estimates/numbers";
import { BarreActions } from "@/kit/barre-actions";
import { Bouton } from "@/kit/bouton";
import { useMessage } from "@/kit/message";
import type { PosteVu } from "@/offres/bordereau";
import { texteAEnregistrer } from "@/offres/bordereau-ecran";
import { updateEstimatePrices } from "@/app/(app)/(coque)/projets/[id]/estimate-actions";

// Les postes sans prix, chiffrés sur place (updateEstimatePrices : seuls ces prix-là sont envoyés ; le chiffrage seul change).
// Étape 14 (G4) : dès qu'un prix est tapé, une barre collée en bas dit combien sont à enregistrer et les enregistre ; quitter la
// page sans enregistrer demande confirmation (le navigateur le demande à la fermeture ou au rechargement).

export function PostesSansPrix({
  estimateId,
  lu,
  postes,
}: {
  estimateId: string;
  /** La date du chiffrage affiché : s'il a été refait entre-temps, rien n'est écrit. */
  lu: string;
  postes: PosteVu[];
}) {
  const router = useRouter();
  const montrer = useMessage();
  const [valeurs, setValeurs] = useState<Record<string, string>>({});
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const remplis = Object.entries(valeurs).filter(([, v]) => v.trim() !== "");

  // Des prix tapés et pas enregistrés : le navigateur demande avant de fermer ou de recharger la page.
  const enAttente = remplis.length > 0;
  useEffect(() => {
    if (!enAttente) return;
    const avant = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", avant);
    return () => window.removeEventListener("beforeunload", avant);
  }, [enAttente]);

  function enregistrer() {
    const form = new FormData();
    // Chaque prix se rattache à son poste par sa clé (feuille et ligne), jamais par son rang ; « lu » date le chiffrage affiché.
    form.set("lu", lu);
    for (const [cle, v] of remplis) form.set(`price_${cle}`, v.trim());
    startTransition(async () => {
      let r;
      try {
        r = await updateEstimatePrices(estimateId, null, form);
      } catch {
        r = { error: "Pas de réseau : les prix ne sont pas enregistrés. Réessayez." };
      }
      if (r?.error) {
        setErreur(r.error);
        return;
      }
      setErreur(null);
      setValeurs({});
      montrer(`${remplis.length} prix enregistré${remplis.length > 1 ? "s" : ""} pour cette offre.`);
      router.refresh();
    });
  }

  return (
    <div>
      <ul className="rounded-carte bg-carte shadow-carte">
        {postes.map((p) => {
          const tape = (valeurs[p.cle] ?? "").trim() !== "";
          return (
            <li key={p.cle} className="border-b border-filet px-[18px] py-2.5 last:border-b-0">
              <p className="text-courant font-semibold">{[p.position, p.designation].filter(Boolean).join(" · ")}</p>
              <div className="mt-1 flex items-center justify-between gap-3">
                <span className="text-second text-encre-2">{`${formatQuantity(p.quantity)} ${p.unit ?? ""}`.trim()}</span>
                <label className="flex items-center gap-2">
                  <span className="sr-only">{`Prix unitaire de ${p.position ?? `la ligne ${p.row}`}`}</span>
                  <input
                    inputMode="decimal"
                    placeholder="Prix CHF"
                    value={valeurs[p.cle] ?? ""}
                    onChange={(e) => setValeurs({ ...valeurs, [p.cle]: e.target.value })}
                    // Entrée enregistre les prix saisis (étape 9, N12).
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.nativeEvent.isComposing && remplis.length > 0) {
                        e.preventDefault();
                        enregistrer();
                      }
                    }}
                    enterKeyHint="done"
                    className="min-h-12 w-32 rounded-[12px] border-[1.5px] border-presse-point bg-carte px-3 text-right text-[16px] text-encre"
                  />
                </label>
              </div>
              <p className="mt-0.5 text-second text-presse">{tape ? "Pas encore enregistré." : "Rien d'équivalent dans votre bibliothèque : à chiffrer."}</p>
            </li>
          );
        })}
      </ul>
      {erreur && (
        <p role="alert" className="mt-2 px-1 text-second font-semibold text-erreur">
          {erreur}
        </p>
      )}
      {remplis.length > 0 && (
        <BarreActions
          principal={
            <Bouton large icone={Check} onClick={enregistrer} enCours={pending}>
              {texteAEnregistrer(remplis.length)}
            </Bouton>
          }
        />
      )}
    </div>
  );
}
