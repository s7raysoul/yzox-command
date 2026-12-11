"use client";

import { Check, Layers2 } from "lucide-react";
import { useEffect, useState } from "react";
import { ChampRecherche } from "@/kit/champ";
import { Option, Panneau } from "@/kit/panneau";
import { searchEverything, type ProjectHit } from "../../../shell/search-actions";
import { useVerrou } from "@/app/(app)/_devis-a-comparer-ecrans/verrou";

// « Relier à un chantier » (après coup) : chercher le chantier comme dans la palette (⌘ K : titre, commune, n° de dossier),
// puis un appui le relie (relierAuChantier). La recherche ne part qu'à partir de deux lettres, après un court arrêt de la
// frappe : une lecture par recherche, jamais à l'ouverture du panneau.

const ATTENTE_MS = 350;

export function PanneauChantier({ actuel, fermer, relier }: { actuel: string | null; fermer: () => void; relier: (id: string, titre: string) => Promise<string | null> }) {
  const [texte, setTexte] = useState("");
  const [trouves, setTrouves] = useState<{ pour: string; liste: ProjectHit[] } | { pour: string; erreur: string } | null>(null);
  const { enCours, prendre, rendre } = useVerrou();
  const [erreur, setErreur] = useState<string | null>(null);
  const cherche = texte.trim();

  useEffect(() => {
    if (cherche.length < 2) return;
    let arrete = false;
    const minuteur = setTimeout(() => {
      void searchEverything(cherche)
        .then((r) => !arrete && setTrouves({ pour: cherche, liste: r.projects }))
        .catch(() => !arrete && setTrouves({ pour: cherche, erreur: "La recherche n'a pas abouti : réessayez." }));
    }, ATTENTE_MS);
    return () => {
      arrete = true;
      clearTimeout(minuteur);
    };
  }, [cherche]);

  async function choisir(p: ProjectHit) {
    if (enCours) return;
    if (!prendre()) return;
    setErreur(null);
    const e = await relier(p.id, p.title);
    rendre();
    if (e) setErreur(e);
  }

  const resultat = trouves && trouves.pour === cherche ? trouves : null;
  return (
    <Panneau ouvert onFermer={fermer} titre="Relier à un chantier" intro="Le devis reçu se range sous ce chantier, et sur sa fiche." verrouille={enCours}>
      <ChampRecherche label="Chercher le chantier" placeholder="Commune, titre, n° de dossier" value={texte} onChange={(e) => setTexte(e.target.value)} autoFocus />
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
          <p className="px-1 py-2 text-second text-encre-2">Aucun chantier pour « {cherche} » : essayez la commune.</p>
        ) : (
          resultat.liste.map((p) => (
            <Option
              key={p.id}
              icone={p.id === actuel ? Check : Layers2}
              titre={p.title}
              detail={[p.commune ? `${p.commune}, ${p.canton}` : p.canton, p.id === actuel ? "déjà relié" : null].filter(Boolean).join(" · ")}
              disabled={enCours || p.id === actuel}
              onClick={() => void choisir(p)}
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
