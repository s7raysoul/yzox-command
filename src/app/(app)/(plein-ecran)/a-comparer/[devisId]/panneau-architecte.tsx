"use client";

import { Check, Landmark } from "lucide-react";
import { useEffect, useState } from "react";
import { ChampRecherche } from "@/kit/champ";
import { Option, Panneau } from "@/kit/panneau";
import { chercherArchitectes, type ArchitecteTrouve } from "../../../_devis-a-comparer-ecrans/appels";
import { useVerrou } from "@/app/(app)/_devis-a-comparer-ecrans/verrou";

// « Relier à un architecte » (après coup), sur le modèle de « Relier à un chantier » : chercher la fiche du carnet par son nom,
// puis un appui la relie (relierAlArchitecte). La recherche ne part qu'à partir de deux lettres, après un court arrêt de la
// frappe : une lecture de table par recherche, jamais à l'ouverture du panneau.

const ATTENTE_MS = 350;

export function PanneauArchitecte({ actuel, fermer, relier }: { actuel: string | null; fermer: () => void; relier: (id: string, nom: string) => Promise<string | null> }) {
  const [texte, setTexte] = useState("");
  const [trouves, setTrouves] = useState<{ pour: string; liste: ArchitecteTrouve[] } | { pour: string; erreur: string } | null>(null);
  const { enCours, prendre, rendre } = useVerrou();
  const [erreur, setErreur] = useState<string | null>(null);
  const cherche = texte.trim();

  useEffect(() => {
    if (cherche.length < 2) return;
    let arrete = false;
    const minuteur = setTimeout(() => {
      void chercherArchitectes(cherche)
        .then((r) => !arrete && setTrouves("error" in r ? { pour: cherche, erreur: r.error } : { pour: cherche, liste: r }))
        .catch(() => !arrete && setTrouves({ pour: cherche, erreur: "La recherche n'a pas abouti : réessayez." }));
    }, ATTENTE_MS);
    return () => {
      arrete = true;
      clearTimeout(minuteur);
    };
  }, [cherche]);

  async function choisir(a: ArchitecteTrouve) {
    if (enCours) return;
    if (!prendre()) return;
    setErreur(null);
    const e = await relier(a.id, a.nom);
    rendre();
    if (e) setErreur(e);
  }

  const resultat = trouves && trouves.pour === cherche ? trouves : null;
  return (
    <Panneau ouvert onFermer={fermer} titre="Relier à un architecte" intro="Celui qui vous a remis ce devis : il se range aussi sur sa fiche." verrouille={enCours}>
      <ChampRecherche label="Chercher l'architecte" placeholder="Nom du bureau ou de la personne" value={texte} onChange={(e) => setTexte(e.target.value)} autoFocus />
      <div className="mt-3 space-y-1">
        {cherche.length < 2 ? (
          <p className="px-1 py-2 text-second text-encre-2">Tapez au moins deux lettres.</p>
        ) : !resultat ? (
          <p className="px-1 py-2 text-second text-encre-2">Recherche…</p>
        ) : "erreur" in resultat ? (
          <p role="alert" className="px-1 py-2 text-second font-semibold text-erreur">
            {resultat.erreur}
          </p>
        ) : resultat.liste.length === 0 ? (
          <p className="px-1 py-2 text-second text-encre-2">Aucun architecte pour « {cherche} » : essayez un autre mot de son nom.</p>
        ) : (
          resultat.liste.map((a) => (
            <Option
              key={a.id}
              icone={a.id === actuel ? Check : Landmark}
              titre={a.nom}
              detail={[a.lieu, a.id === actuel ? "déjà relié" : null].filter(Boolean).join(" · ") || undefined}
              disabled={enCours || a.id === actuel}
              onClick={() => void choisir(a)}
            />
          ))
        )}
        {erreur && (
          <p role="alert" className="px-1.5 pt-2 text-second font-semibold text-erreur">
            {erreur}
          </p>
        )}
      </div>
    </Panneau>
  );
}
