"use client";

import { Building2, Contact, Plus, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { chercherDesClients, creerUnClient, reprendreUnArchitecte } from "@/app/(app)/_devis/actions";
import { Bouton } from "@/kit/bouton";
import { BoutonCarte, Carte } from "@/kit/carte";
import { ChampRecherche } from "@/kit/champ";
import { EtatVide } from "@/kit/etat-vide";
import { Ligne } from "@/kit/ligne";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { meilleursClients, type ArchitecteConnu } from "@/quotes/carnet";
import { FormulaireClient, SORTES, type Saisie } from "./formulaire-client";
import { auReseau } from "@/lib/au-reseau";

// Le carnet de clients (lot 5, maquette écran 31) : la liste, une recherche qui trouve aussi les architectes connus (à
// reprendre d'un appui), et « Nouveau client ». Chaque ligne ouvre la fiche (ses coordonnées, ses devis).

export type FicheListe = { id: string; name: string; email: string | null; phone: string | null; address: string | null; kind: string | null; devis: number };

const PAQUET = 50;

export function Carnet({ fiches }: { fiches: FicheListe[] }) {
  const router = useRouter();
  const montrer = useMessage();
  const [texte, setTexte] = useState("");
  const [architectes, setArchitectes] = useState<ArchitecteConnu[]>([]);
  const [montres, setMontres] = useState(PAQUET);
  const [nouveau, setNouveau] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  // Les architectes connus pas encore dans le carnet, pendant la frappe (au moins 2 lettres).
  useEffect(() => {
    if (texte.trim().length < 2) return;
    let actif = true;
    const t = setTimeout(async () => {
      const r = await chercherDesClients(texte, 6).catch(() => ({ clients: [], architectes: [] as ArchitecteConnu[] }));
      if (actif) setArchitectes(r.architectes);
    }, 250);
    return () => {
      actif = false;
      clearTimeout(t);
    };
  }, [texte]);

  const cherche = texte.trim().length >= 2;
  const trouves = cherche ? meilleursClients(fiches, texte, 20) : fiches;
  const visibles = trouves.slice(0, montres);

  function reprendre(a: ArchitecteConnu) {
    demarrer(async () => {
      const r = await auReseau(() => reprendreUnArchitecte(a.id));
      if (r.error || !r.clientId) return montrer(r.error ?? "Reprise impossible. Réessayez.");
      montrer(r.message ?? "Architecte repris dans le carnet.", { suivre: true });
      router.push(`/clients/${r.clientId}`);
    });
  }

  function creer(saisie: Saisie) {
    setErreur(null);
    demarrer(async () => {
      const r = await auReseau(() => creerUnClient(saisie));
      if (r.error || !r.clientId) return setErreur(r.error ?? "Enregistrement impossible. Réessayez.");
      setNouveau(false);
      montrer(r.message ?? "Client ajouté au carnet.", { suivre: true });
      router.push(`/clients/${r.clientId}`);
    });
  }

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-center gap-2.5">
        <ChampRecherche
          label="Chercher un client"
          value={texte}
          onChange={(e) => {
            setTexte(e.target.value);
            if (e.target.value.trim().length < 2) setArchitectes([]);
            setMontres(PAQUET);
          }}
          placeholder="Nom ou commune"
          className="min-w-0 flex-1"
        />
        <Bouton icone={Plus} onClick={() => setNouveau(true)} className="shrink-0">
          Nouveau
        </Bouton>
      </div>

      {fiches.length === 0 && !cherche ? (
        <Carte>
          <EtatVide icone={Contact} titre="Le carnet est vide" action={<Bouton icone={Plus} onClick={() => setNouveau(true)}>Ajouter un client</Bouton>}>
            Chaque client que vous tapez en créant un devis vient ici. Vous pouvez aussi reprendre un architecte connu : cherchez son nom.
          </EtatVide>
        </Carte>
      ) : (
        <Carte titre={cherche ? "Dans le carnet" : "Vos clients"} compteur={trouves.length} className="[&>[data-ligne]+[data-ligne]]:border-t [&>[data-ligne]+[data-ligne]]:border-filet">
          {visibles.length === 0 && <p className="px-[18px] pb-3 text-courant text-encre-2">Personne de ce nom dans le carnet.</p>}
          {visibles.map((f) => (
            <Ligne
              key={f.id}
              pastille={f.kind === "regie" || f.kind === "architecte" || f.kind === "entreprise" ? <Building2 /> : <UserRound />}
              titre={f.name}
              sousTitre={[f.kind ? SORTES[f.kind as keyof typeof SORTES] : null, (f.address ?? "").split(/\r?\n/).at(-1), f.devis > 0 ? `${f.devis} devis` : "aucun devis"].filter(Boolean).join(" · ")}
              href={`/clients/${f.id}`}
              fleche
            />
          ))}
          {trouves.length > visibles.length && <BoutonCarte onClick={() => setMontres((m) => m + PAQUET)}>{`Voir la suite (${trouves.length - visibles.length} de plus)`}</BoutonCarte>}
        </Carte>
      )}

      {cherche && architectes.length > 0 && (
        <Carte titre="Architectes connus" compteur={architectes.length} className="[&>[data-ligne]+[data-ligne]]:border-t [&>[data-ligne]+[data-ligne]]:border-filet">
          <p className="px-[18px] pb-1 text-second text-encre-2">Pas encore dans le carnet. Un appui en fait un client, avec ses coordonnées.</p>
          {architectes.map((a) => (
            <Ligne
              key={a.id}
              pastille={<Building2 />}
              titre={a.name}
              sousTitre={[a.email, a.phone].filter(Boolean).join(" · ") || "Sans coordonnées"}
              actionRonde={{ icone: Plus, label: `Reprendre ${a.name} dans le carnet`, onClick: () => reprendre(a) }}
            />
          ))}
        </Carte>
      )}

      <Panneau ouvert={nouveau} onFermer={() => setNouveau(false)} verrouille={enCours} titre="Nouveau client" intro="Il entre dans le carnet de toute l'équipe.">
        <FormulaireClient key={String(nouveau)} initial={{ name: texte.trim().length >= 2 ? texte.trim() : "" }} erreur={erreur} enCours={enCours} libelle="Ajouter au carnet" onEnregistrer={creer} />
      </Panneau>
    </div>
  );
}
