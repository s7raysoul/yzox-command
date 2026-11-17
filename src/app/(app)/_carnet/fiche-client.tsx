"use client";

import { FileText, Mail, MapPin, NotebookPen, Phone, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { modifierUnClient } from "@/app/(app)/_devis/actions";
import { LignesDevis } from "@/app/(app)/(coque)/chantiers/listes";
import { BarreActions } from "@/kit/barre-actions";
import { BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { EtatVide } from "@/kit/etat-vide";
import { Ligne } from "@/kit/ligne";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { adresseNouveauDevis } from "@/quotes/etat-devis";
import type { LigneDevis } from "@/quotes/par-etat";
import { FormulaireClient, SORTES, type Saisie } from "./formulaire-client";
import { auReseau } from "@/lib/au-reseau";

// La fiche d'un client (lot 5) : appeler, écrire, ses coordonnées (modifier), ses notes, ses devis, et « Nouveau devis pour ce
// client ». Corriger la fiche vaut pour les prochains devis ; un devis déjà fait garde le client tel qu'il l'a reçu.

const COLONNE =
  "min-[760px]:right-[calc(50%-380px)] min-[760px]:left-[calc(50%-380px)] min-[760px]:px-4! lg:right-[calc((100%-var(--menu-largeur)-760px)/2)] lg:left-[calc(var(--menu-largeur)+(100%-var(--menu-largeur)-760px)/2)]";

type Client = { id: string; nom: string; sorte: string | null; email: string | null; telephone: string | null; adresse: string | null; notes: string | null; architecte: boolean };

export function FicheClient({ client, devis, jour, noms, pour }: { client: Client; devis: LigneDevis[]; jour: string; noms: Record<string, string>; pour: string | null }) {
  const router = useRouter();
  const montrer = useMessage();
  const [modifier, setModifier] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const sorte = client.sorte ? SORTES[client.sorte as keyof typeof SORTES] : null;
  const tel = client.telephone?.replace(/[^\d+]/g, "") ?? "";

  function enregistrer(s: Saisie) {
    setErreur(null);
    demarrer(async () => {
      const r = await auReseau(() => modifierUnClient(client.id, s));
      if (r.error) return setErreur(r.error);
      setModifier(false);
      montrer(r.message ?? "Fiche enregistrée.");
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col pb-4">
      <EnTeteSousPage retour={{ href: "/clients", label: "Clients", arriere: true }} titre="Client" />
      <div className="px-5 pt-2.5">
        <h1 className="text-titre [overflow-wrap:anywhere]">{client.nom}</h1>
        <p className="mt-1 text-courant text-encre-2">{[sorte, client.architecte ? "repris du carnet des architectes" : null].filter(Boolean).join(" · ") || "Client du carnet"}</p>
      </div>
      <div className="flex flex-col gap-3.5 px-3 pt-4">
        {(tel || client.email) && (
          <div className="grid grid-cols-2 gap-2 px-1">
            {tel && (
              <BoutonLien href={`tel:${tel}`} variante="secondaire" taille="compacte" icone={Phone}>
                Appeler
              </BoutonLien>
            )}
            {client.email && (
              <BoutonLien href={`mailto:${client.email}`} variante="secondaire" taille="compacte" icone={Mail}>
                Écrire
              </BoutonLien>
            )}
          </div>
        )}
        <Carte titre="Coordonnées" className="[&>[data-ligne]+[data-ligne]]:border-t [&>[data-ligne]+[data-ligne]]:border-filet">
          {/* Chaque coordonnée dit ce qu'un appui fait (maquette écran 32) : « Modifier », ou « Ajouter » quand elle manque. */}
          <Ligne pastille={<MapPin />} titre={client.adresse?.replace(/\s*\n\s*/g, ", ") || "Adresse pas encore connue"} titreSurDeuxLignes etat={<Geste a={Boolean(client.adresse)} />} onClick={() => setModifier(true)} />
          <Ligne pastille={<Mail />} titre={client.email || "Pas d'e-mail"} sousTitre={client.email ? undefined : "Nécessaire pour lui envoyer un devis par e-mail"} sousTitreLong etat={<Geste a={Boolean(client.email)} />} onClick={() => setModifier(true)} />
          <Ligne pastille={<Phone />} titre={client.telephone || "Pas de téléphone"} etat={<Geste a={Boolean(client.telephone)} />} onClick={() => setModifier(true)} />
          {client.notes && <Ligne pastille={<NotebookPen />} titre="Notes" sousTitre={client.notes} sousTitreEntier onClick={() => setModifier(true)} />}
          <p className="px-[18px] pt-1 pb-2 text-second text-encre-2">Une correction vaut pour les prochains devis ; un devis déjà fait garde ce que le client a reçu.</p>
        </Carte>
        <Carte titre="Ses devis" compteur={devis.length || undefined} className="[&>[data-ligne]+[data-ligne]]:border-t [&>[data-ligne]+[data-ligne]]:border-filet">
          {pour && <p className="px-[18px] pb-1 text-second text-encre-2">Seulement ceux de {pour}, l&apos;entreprise choisie en haut.</p>}
          {devis.length === 0 ? (
            <EtatVide icone={FileText} titre="Aucun devis">
              Ses devis apparaîtront ici. Un ancien devis où il n&apos;est qu&apos;un nom se rattache à cette fiche depuis la page du devis.
            </EtatVide>
          ) : (
            <LignesDevis lignes={devis} jour={jour} noms={noms} />
          )}
        </Carte>
      </div>

      <BarreActions
        className={COLONNE}
        principal={
          <BoutonLien href={adresseNouveauDevis({ client: client.id })} icone={Plus} large>
            Nouveau devis pour ce client
          </BoutonLien>
        }
      />

      <Panneau ouvert={modifier} onFermer={() => setModifier(false)} verrouille={enCours} titre="Modifier la fiche">
        <FormulaireClient
          key={String(modifier)}
          initial={{ name: client.nom, kind: client.sorte ?? "", email: client.email ?? "", phone: client.telephone ?? "", address: client.adresse ?? "", notes: client.notes ?? "" }}
          erreur={erreur}
          enCours={enCours}
          libelle="Enregistrer la fiche"
          onEnregistrer={enregistrer}
        />
      </Panneau>
    </div>
  );
}

/** Ce qu'un appui sur une coordonnée fait : la corriger, ou l'ajouter. */
function Geste({ a }: { a: boolean }) {
  return <span className="text-second font-bold text-action-texte">{a ? "Modifier" : "Ajouter"}</span>;
}
