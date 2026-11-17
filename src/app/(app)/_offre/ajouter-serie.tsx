"use client";

import { FilePlus2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Bouton } from "@/kit/bouton";
import { useMessage } from "@/kit/message";
import { createClient } from "@/lib/supabase/client";
import { cheminDeLaSerie, refusDuFichierSerie, TYPES_SERIE } from "@/offres/ajout-serie-ecran";
import { phraseDuStockage } from "@/estimates/envoi-fichier";
import { ajouterSerie } from "@/app/(app)/_bordereau/actions";

// « Ajouter une autre série de prix » sur l'offre (dernier tour du lot 4), même après le chiffrage : une série arrivée plus tard
// (un rectificatif) se dépose au même endroit que pour un chiffrage, puis ajouterSerie la garde pour cette entreprise seule, sans
// rien chiffrer. Elle devient « la plus récente » : l'offre propose alors « Chiffrer celle-ci » ou « Garder celle-ci ». Un refus
// (offre déposée, pas d'offre, délai passé) se dit avec la phrase de l'action, et reste à l'écran.

export function AjouterUneSerie({ projectId, companyId }: { projectId: string; companyId: string }) {
  const router = useRouter();
  const montrer = useMessage();
  const input = useRef<HTMLInputElement>(null);
  const [ouvert, setOuvert] = useState(false);
  const [fichier, setFichier] = useState<File | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState<"envoi" | "garde" | null>(null);

  function choisir(f: File | null) {
    setErreur(null);
    if (!f) return setFichier(null);
    const refus = refusDuFichierSerie(f.name, f.size);
    if (refus) {
      setFichier(null);
      if (input.current) input.current.value = "";
      return setErreur(refus);
    }
    setFichier(f);
  }

  async function garder() {
    if (!fichier) return;
    setErreur(null);
    setEnCours("envoi");
    const extension = fichier.name.split(".").pop()?.toLowerCase() ?? "";
    const chemin = cheminDeLaSerie(projectId, crypto.randomUUID(), fichier.name);
    try {
      const { error } = await createClient().storage.from("dossiers").upload(chemin, fichier, { contentType: fichier.type || TYPES_SERIE[extension] });
      if (error) {
        // Jamais le message brut du stockage (souvent en anglais) : sa phrase en clair.
        setErreur(phraseDuStockage(error));
        return;
      }
      setEnCours("garde");
      const r = await ajouterSerie(projectId, companyId, chemin);
      if ("error" in r) {
        setErreur(r.error);
        return;
      }
      setFichier(null);
      setOuvert(false);
      montrer(r.message);
      router.refresh();
    } catch {
      setErreur("Pas de réseau : la série n'a pas été gardée. Réessayez.");
    } finally {
      setEnCours(null);
    }
  }

  if (!ouvert) {
    return (
      <div className="px-3.5 pb-3">
        <Bouton variante="discret" taille="compacte" icone={FilePlus2} onClick={() => setOuvert(true)}>
          Ajouter une autre série de prix
        </Bouton>
      </div>
    );
  }
  return (
    <div className="mx-3.5 mb-3 flex flex-col gap-2 rounded-tuile bg-carte-2 px-4 py-3">
      <p className="text-courant font-semibold">Une autre série de prix (un rectificatif, un autre lot)</p>
      {/* Pour cette entreprise seulement (20261117340000 : dossier_series.company_id) ; « pour le chantier » laissait croire que
          les autres entreprises la verraient (vu au navigateur, étape 16). */}
      <p className="text-second text-encre-2">Elle ne vaut que pour cette offre, sans rien chiffrer&nbsp;: vous choisissez ensuite de la chiffrer ou de garder celle d&apos;avant.</p>
      <label className="flex flex-col gap-1.5">
        <span className="text-second font-semibold text-encre-2">Excel (.xlsx, .xlsm) ou CSV, 20 Mo au plus</span>
        <input
          ref={input}
          type="file"
          accept=".xlsx,.xlsm,.csv"
          disabled={enCours !== null}
          onChange={(e) => choisir(e.target.files?.[0] ?? null)}
          className="min-h-12 text-courant file:mr-3 file:min-h-12 file:rounded-full file:border-0 file:bg-carte file:px-4 file:font-bold file:text-encre"
        />
      </label>
      {erreur && (
        <p role="alert" className="text-second font-semibold text-erreur">
          {erreur}
        </p>
      )}
      <div className="flex flex-col gap-2 min-[480px]:flex-row">
        <Bouton taille="compacte" icone={FilePlus2} disabled={!fichier} enCours={enCours !== null} onClick={garder}>
          {enCours === "envoi" ? "Envoi du fichier…" : enCours === "garde" ? "Lecture de la série…" : "Garder cette série"}
        </Bouton>
        {/* Discret : un bouton secondaire gris disparaissait sur ce fond gris (vu au navigateur, étape 15). */}
        <Bouton
          variante="discret"
          taille="compacte"
          disabled={enCours !== null}
          onClick={() => {
            setOuvert(false);
            setFichier(null);
            setErreur(null);
          }}
        >
          Annuler
        </Bouton>
      </div>
    </div>
  );
}
