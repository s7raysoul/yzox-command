"use client";

import { ArrowLeft, Clock, FileText, Inbox, Mail, Plus, Printer, Send, Upload } from "lucide-react";
import { useState } from "react";
import { Bouton, BoutonRond } from "@/kit/bouton";
import { BoutonCarte, Carte, TitreSection } from "@/kit/carte";
import { Champ, ChampRecherche, ZoneTexte } from "@/kit/champ";
import { ProgressionChantier, RailEtapes } from "@/kit/etapes";
import { EtatVide } from "@/kit/etat-vide";
import { iconeDuMetier } from "@/kit/icone-entreprise";
import { Ligne } from "@/kit/ligne";
import { MessageRetour, useMessage } from "@/kit/message";
import { Option, Panneau } from "@/kit/panneau";
import { Pastille, PastilleEntreprise } from "@/kit/pastille";

// Démonstration des pièces v4 : chaque pièce dans ses états, avec des libellés d'interface génériques. Les gestes ne font
// que montrer (message de retour, panneau) : rien n'est enregistré.

function Bloc({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="px-1 text-titre-carte font-bold">{titre}</h2>
      {children}
    </section>
  );
}

function Rangee({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap items-center gap-3">{children}</div>;
}

export function KitDemo() {
  const montrer = useMessage();
  const [etape, setEtape] = useState(0);
  const [panneau, setPanneau] = useState(false);
  const [triees, setTriees] = useState<string[]>([]);
  const trier = (cle: string, geste: string) => {
    setTriees((t) => [...t, cle]);
    montrer(`Ligne ${geste}`, { annuler: () => setTriees((t) => t.filter((c) => c !== cle)) });
  };

  return (
    <div className="max-w-[720px] space-y-10 pb-10">
      <header className="px-1">
        <h1 className="text-titre">Pièces v4</h1>
        <p className="mt-2 text-courant text-encre-2">
          Les pièces de base de la maquette D (src/kit), dans leurs états. Page de développement, introuvable en production.
        </p>
      </header>

      <Bloc titre="Police et tailles">
        <Carte className="space-y-3 px-[18px] py-4">
          <p className="text-titre">Titre de page, 30 px</p>
          <p className="text-phrase font-semibold">Phrase du matin, 24 px, avec un <b className="font-extrabold">mot fort</b>.</p>
          <p className="text-titre-panneau font-bold">Titre de panneau, 22 px</p>
          <p className="text-titre-carte font-bold">Titre de carte, 18 px</p>
          <p className="text-courant">Texte courant, 16 px : ce qu&apos;on lit.</p>
          <p className="text-second text-encre-2">Ligne grise, 14 px : ce qui précise.</p>
          <p className="text-courant font-semibold">Spécimen des chiffres (zéro sans barre ni point) : 0123456789 · CHF{"\u00a0"}136.80 · 16{"\u00a0"}h{"\u00a0"}30 · 20{"\u00a0"}chantiers</p>
        </Carte>
      </Bloc>

      <Bloc titre="Boutons">
        <Rangee>
          <Bouton>Principal</Bouton>
          <Bouton variante="secondaire">Secondaire</Bouton>
          <Bouton variante="discret">Discret</Bouton>
          <Bouton variante="encre" icone={Send}>
            Encre
          </Bouton>
        </Rangee>
        <Rangee>
          <Bouton taille="compacte" icone={Plus}>
            Compact, 48 px
          </Bouton>
          <Bouton taille="compacte" variante="secondaire">
            Compact secondaire
          </Bouton>
          <Bouton disabled>Indisponible</Bouton>
          <Bouton enCours>En cours</Bouton>
        </Rangee>
        <Bouton large icone={Send}>
          Toute la largeur
        </Bouton>
      </Bloc>

      <Bloc titre="Boutons ronds">
        <Rangee>
          <BoutonRond icone={Plus} label="Flottant" variante="flottant" />
          <BoutonRond icone={ArrowLeft} label="Retour" variante="flottant" />
          <BoutonRond icone={Plus} label="Doux" variante="doux" />
          <BoutonRond icone={Send} label="Principal" variante="principal" />
          <BoutonRond icone={Mail} label="Nu" variante="nu" />
          <BoutonRond icone={Upload} label="Grand" variante="flottant" grand />
          <BoutonRond icone={Plus} label="Indisponible" variante="doux" disabled />
        </Rangee>
      </Bloc>

      <Bloc titre="Pastilles">
        <Rangee>
          <Pastille>État</Pastille>
          <Pastille ton="presse">Ce qui presse</Pastille>
          <Pastille ton="action">Fait</Pastille>
          <Pastille ton="presse" icone={Clock}>
            Avec icône
          </Pastille>
        </Rangee>
        <Rangee>
          <PastilleEntreprise nom="Entreprise" icone={iconeDuMetier("conduite")} />
          <PastilleEntreprise nom="Mise en avant" icone={iconeDuMetier("carreau")} enAvant />
          <PastilleEntreprise nom="Sans icône" />
        </Rangee>
      </Bloc>

      <Bloc titre="Cartes et lignes">
        <Carte ton="presse" titre="Carte qui presse" compteur={2}>
          <Ligne pastille={<Clock />} titre="Titre de la ligne" sousTitre="Ligne grise qui précise" chiffre="12 h 00" sousChiffre="demain" href="/kit" />
          <Ligne pastille={<Clock />} titre="Deuxième ligne, avec un titre assez long pour être coupé" sousTitre="Ligne grise, elle aussi assez longue pour être coupée" chiffre="16 h 30" sousChiffre="demain" href="/kit" />
        </Carte>
        <Carte titre="Carte" compteur={4}>
          <Ligne pastille={<FileText />} tonPastille="document" titre="Ligne avec pastille document" sousTitre="Chiffre à droite" chiffre="1" sousChiffre="petite ligne" href="/kit" />
          <Ligne pastille={<Mail />} titre="Ligne avec état" sousTitre="Pastille à droite" etat={<Pastille ton="presse">3 questions</Pastille>} href="/kit" />
          <Ligne pastille="AB" titre="Ligne avec flèche" sousTitre="Deux lettres dans la pastille" fleche href="/kit" />
          <Ligne pastille={<Inbox />} titre="Ligne sans lien" sousTitre="Rien ne s'ouvre" />
          <BoutonCarte onClick={() => montrer("Pied de carte touché")}>Voir les autres</BoutonCarte>
        </Carte>
        <Carte titre="Lignes à trier" compteur={3 - triees.length}>
          {(["un", "deux", "trois"] as const)
            .filter((cle) => !triees.includes(cle))
            .map((cle) => (
              <Ligne
                key={cle}
                pastille="AB"
                titre={`Ligne à trier (${cle})`}
                sousTitre="Ligne grise sur deux lignes au plus : elle peut décrire un peu plus longuement ce qu'il y a à décider ici."
                sousTitreLong
                detail="Détail en gras"
                href="/kit"
                actions={{
                  ecarter: { label: `Écarter la ligne ${cle}`, onClick: () => trier(cle, "écartée") },
                  garder: { label: `Garder la ligne ${cle}`, onClick: () => trier(cle, "gardée") },
                }}
              />
            ))}
          {triees.length === 3 && (
            <EtatVide icone={Inbox} titre="Tout est trié" action={<Bouton taille="compacte" variante="secondaire" onClick={() => setTriees([])}>Remettre les lignes</Bouton>}>
              Les nouvelles lignes arriveront ici.
            </EtatVide>
          )}
        </Carte>
        <Carte>
          <TitreSection niveau={3}>Titre de section seul, sans compteur</TitreSection>
          <TitreSection niveau={3} ton="presse" compteur={1}>
            Titre de section qui presse
          </TitreSection>
        </Carte>
      </Bloc>

      <Bloc titre="Étapes">
        <Carte className="px-1 py-1.5">
          <RailEtapes nombres={[20, 10, 0, 1, 0]} choisie={etape} onChoisir={setEtape} />
        </Carte>
        <Carte className="px-1 py-1.5">
          <RailEtapes nombres={[3, 0, 0, 0, 0]} />
        </Carte>
        <ProgressionChantier etape={0} />
        <ProgressionChantier etape={1} />
        <ProgressionChantier etape={3} />
        <ProgressionChantier etape={4} depuis={3} libelleDepart="Client" />
        <Carte className="pb-3">
          <ProgressionChantier etape={2} sur="carte" />
        </Carte>
      </Bloc>

      <Bloc titre="Champs">
        <Carte className="space-y-4 px-[18px] py-4">
          <Champ label="Champ" placeholder="Texte d'exemple" />
          <Champ label="Champ avec aide" aide="Une phrase qui dit à quoi sert le champ." />
          <Champ label="Champ en erreur" defaultValue="valeur" erreur="Ce qui ne va pas, et comment le corriger." />
          <Champ label="Champ indisponible" disabled defaultValue="Ne se modifie pas" />
          <ZoneTexte label="Zone de texte" placeholder="Plusieurs lignes" />
        </Carte>
        <ChampRecherche label="Recherche" placeholder="Chercher" />
      </Bloc>

      <Bloc titre="États vides">
        <Carte>
          <EtatVide icone={Send} titre="Rien n'est encore parti">
            Une phrase dit ce qui arrivera ici, et quand.
          </EtatVide>
        </Carte>
        <Carte>
          <EtatVide icone={FileText} titre="Avec un geste" action={<Bouton taille="compacte" variante="secondaire">Faire le geste</Bouton>}>
            Le bouton dit exactement ce qu&apos;il fait.
          </EtatVide>
        </Carte>
      </Bloc>

      <Bloc titre="Panneau et message">
        <Rangee>
          <Bouton variante="secondaire" onClick={() => setPanneau(true)}>
            Ouvrir le panneau
          </Bouton>
          <Bouton variante="secondaire" onClick={() => montrer("Message simple")}>
            Message simple
          </Bouton>
          <Bouton variante="secondaire" onClick={() => montrer("Geste fait", { annuler: () => montrer("Geste annulé") })}>
            Message avec Annuler
          </Bouton>
        </Rangee>
        <MessageRetour texte="Message de retour, tel qu'il paraît" onAnnuler={() => {}} />
        <MessageRetour texte="Message sans Annuler" />
      </Bloc>

      <Panneau ouvert={panneau} onFermer={() => setPanneau(false)} titre="Titre du panneau" intro="Une phrase qui dit ce que l'on choisit ici.">
        <Option icone={Mail} titre="Premier choix" detail="Ce qui se passe ensuite" onClick={() => setPanneau(false)} />
        <Option icone={Printer} titre="Deuxième choix" detail="Une autre suite" onClick={() => setPanneau(false)} />
        <Option icone={Upload} titre="Choix indisponible" detail="Grisé" disabled />
        <div className="h-3" />
        <Bouton large onClick={() => setPanneau(false)}>
          Bouton du panneau
        </Bouton>
      </Panneau>
    </div>
  );
}
