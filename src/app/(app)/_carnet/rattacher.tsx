"use client";

import { Building2, CircleAlert, Plus, UserRound } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { chercherDesClients, creerUnClient, rattacherLeDevis, reprendreUnArchitecte } from "@/app/(app)/_devis/actions";
import { Bouton } from "@/kit/bouton";
import { ChampRecherche } from "@/kit/champ";
import { Panneau } from "@/kit/panneau";
import type { ArchitecteConnu, FicheDuCarnet } from "@/quotes/carnet";
import { auReseau } from "@/lib/au-reseau";

// Rattacher un ancien devis, dont le client n'est qu'un nom, à une fiche du carnet (lot 5) : proposé, jamais d'office. Ce que le
// client a reçu ne change pas (les coordonnées du devis restent les siennes) ; la fiche montrera ce devis.

export function PanneauRattacher({
  ouvert,
  onFermer,
  quoteId,
  client,
  apres,
}: {
  ouvert: boolean;
  onFermer: () => void;
  quoteId: string;
  client: { nom: string; email: string; telephone: string; adresse: string };
  apres: (message: string) => void;
}) {
  const [texte, setTexte] = useState(client.nom);
  const [trouves, setTrouves] = useState<{ clients: FicheDuCarnet[]; architectes: ArchitecteConnu[] }>({ clients: [], architectes: [] });
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  useEffect(() => {
    if (!ouvert || texte.trim().length < 2) return;
    let actif = true;
    const t = setTimeout(async () => {
      const r = await chercherDesClients(texte, 6).catch(() => ({ clients: [], architectes: [] }));
      if (actif) setTrouves(r);
    }, 250);
    return () => {
      actif = false;
      clearTimeout(t);
    };
  }, [texte, ouvert]);

  function rattacher(clientId: Promise<string | null>) {
    setErreur(null);
    demarrer(async () => {
      const id = await clientId;
      if (!id) return;
      const r = await auReseau(() => rattacherLeDevis(quoteId, id));
      if (r.error) return setErreur(r.error);
      apres(r.message ?? "Devis rattaché au client.");
    });
  }
  const echec = (message: string) => {
    setErreur(message);
    return null;
  };

  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} verrouille={enCours} titre="Rattacher au carnet" intro="Ce que le client a reçu ne change pas. Sa fiche montrera ce devis.">
      <div className="flex flex-col gap-3">
        <ChampRecherche label="Chercher dans le carnet" value={texte} onChange={(e) => setTexte(e.target.value)} placeholder="Nom, e-mail, téléphone…" />
        {texte.trim().length >= 2 && trouves.clients.length === 0 && trouves.architectes.length === 0 && <p className="px-1 text-courant text-encre-2">Personne de ce nom dans le carnet.</p>}
        <div className="flex flex-col">
          {trouves.clients.map((f) => (
            <button key={f.id} type="button" disabled={enCours} onClick={() => rattacher(Promise.resolve(f.id))} className="flex min-h-15 items-start gap-3 rounded-champ px-2 py-2.5 text-left hover:bg-carte-2">
              <UserRound aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
              <span className="min-w-0">
                <b className="block">{f.name}</b>
                <span className="text-second text-encre-2">{[f.address?.split(/\r?\n/).at(-1), f.email].filter(Boolean).join(" · ") || "Sans coordonnées"}</span>
              </span>
            </button>
          ))}
          {trouves.architectes.map((a) => (
            <button
              key={a.id}
              type="button"
              disabled={enCours}
              onClick={() =>
                rattacher(reprendreUnArchitecte(a.id).then((r) => (r.clientId ? r.clientId : echec(r.error ?? "Reprise impossible. Réessayez."))))
              }
              className="flex min-h-15 items-start gap-3 rounded-champ px-2 py-2.5 text-left hover:bg-carte-2"
            >
              <Building2 aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
              <span className="min-w-0">
                <b className="block">{a.name}</b>
                <span className="text-second text-encre-2">Architecte connu : il entre au carnet</span>
              </span>
            </button>
          ))}
        </div>
        {client.nom.trim() && (
          <Bouton
            variante="secondaire"
            icone={Plus}
            large
            enCours={enCours}
            onClick={() =>
              rattacher(
                creerUnClient({ name: client.nom, email: client.email || undefined, phone: client.telephone || undefined, address: client.adresse || undefined }).then((r) =>
                  r.clientId ? r.clientId : echec(r.error ?? "Enregistrement impossible. Réessayez."),
                ),
              )
            }
          >
            Créer sa fiche : {client.nom}
          </Bouton>
        )}
        {erreur && (
          <p role="alert" className="flex items-start gap-1.5 text-second font-semibold text-erreur">
            <CircleAlert aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
            {erreur}
          </p>
        )}
      </div>
    </Panneau>
  );
}
