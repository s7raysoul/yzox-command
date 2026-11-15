"use client";

import { ArrowLeft, Check, Clock, FileText, Inbox, Mail, Play, Plus, Printer, Send, Upload, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Bouton, BoutonRond, boutonClass } from "@/kit/bouton";
import { BoutonCarte, Carte, TitreSection } from "@/kit/carte";
import { Champ, ChampRecherche, ZoneTexte } from "@/kit/champ";
import { ColonnesEtapes } from "@/kit/colonnes-etapes";
import { ProgressionChantier, RailEtapes } from "@/kit/etapes";
import { EtatVide } from "@/kit/etat-vide";
import { iconeDuMetier } from "@/kit/icone-entreprise";
import { Ligne } from "@/kit/ligne";
import { LigneADecider } from "@/kit/ligne-a-decider";
import { Lueur } from "@/kit/lueur";
import { MessageRetour, useMessage } from "@/kit/message";
import { Option, Panneau } from "@/kit/panneau";
import { Pastille, PastilleEntreprise } from "@/kit/pastille";
import { MotACompleter, TexteLettre } from "@/kit/trou";
import { Raccourci, SousTitreGroupe, Tuile } from "@/kit/tuile";

// Démonstration des pièces v4 : chaque pièce dans ses états, avec des libellés d'interface génériques. Les gestes ne font
// que montrer (message de retour, panneau) : rien n'est enregistré.

function Bloc({ titre, large = false, children }: { titre: string; large?: boolean; children: React.ReactNode }) {
  return (
    <section className={large ? "space-y-3" : "max-w-[720px] space-y-3"}>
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
  const router = useRouter();
  const [panneau, setPanneau] = useState(false);
  // Formulaire d'un seul champ : la touche Entrée pendant l'envoi ne doit pas l'envoyer une seconde fois.
  const [envois, setEnvois] = useState(0);
  const [envoiEnCours, setEnvoiEnCours] = useState(false);
  const [fermetures, setFermetures] = useState(0);
  // Même geste pour la croix, le voile, Échap et les choix : chaque fermeture doit compter une seule fois.
  const fermerPanneau = () => {
    setPanneau(false);
    setFermetures((n) => n + 1);
  };
  // Lignes décidées : elles restent en place tant que le message « Annuler » est affiché, puis sortent de la liste.
  const [decisions, setDecisions] = useState<Record<string, "garde" | "ecarte">>({});
  const [parties, setParties] = useState<string[]>([]);
  const trier = (cle: string, decision: "garde" | "ecarte") => {
    setDecisions((d) => ({ ...d, [cle]: decision }));
    montrer(`Ligne ${cle} ${decision === "garde" ? "gardée" : "écartée"}`, {
      // La ligne « quatre » montre une annulation qui échoue : la décision tient, la ligne sort quand même (onFin).
      annuler: () =>
        cle === "quatre"
          ? { error: "exemple d'échec" }
          : setDecisions((d) => Object.fromEntries(Object.entries(d).filter(([c]) => c !== cle))),
      onFin: () => setParties((p) => [...p, cle]),
    });
  };
  const triees = parties;

  return (
    <div className="space-y-10 pb-10">
      <Lueur />
      <header className="max-w-[720px] px-1">
        <h1 className="text-titre">Pièces v4</h1>
        <p className="mt-2 text-courant text-encre-2">
          Les pièces de base de la maquette D (src/kit), dans leurs états. Page de développement, introuvable en production. La
          lueur verte en haut de cette page est la pièce Lueur.
        </p>
        <p className="mt-3 flex flex-wrap gap-2">
          <Link href="/kit-plein-ecran?vue=chantier" className={boutonClass({ variante: "secondaire", taille: "compacte" })}>
            Plein écran : sous-page et barre d&apos;actions
          </Link>
          <Link href="/kit-plein-ecran?vue=lettre" className={boutonClass({ variante: "secondaire", taille: "compacte" })}>
            Plein écran : lettre et question
          </Link>
          <Link href="/kit-plein-ecran?vue=tour" className={boutonClass({ variante: "secondaire", taille: "compacte" })}>
            Plein écran : tour guidé
          </Link>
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
        <div className="max-w-[300px]">
          <Bouton large>Un libellé très long qui passe à la ligne plutôt que de déborder de la pilule</Bouton>
        </div>
      </Bloc>

      <Bloc titre="Boutons ronds">
        <Rangee>
          <BoutonRond icone={Plus} label="Flottant" variante="flottant" />
          <BoutonRond icone={ArrowLeft} label="Retour" variante="flottant" />
          <BoutonRond icone={Plus} label="Doux" variante="doux" />
          <span className="rounded-tuile bg-carte-2 p-2">
            <BoutonRond icone={X} label="Blanc, sur une tuile" variante="blanc" />
          </span>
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
        <Carte titre="Lignes à trier" compteur={4 - triees.length}>
          <SousTitreGroupe ton="presse">Sous-titre de groupe qui presse</SousTitreGroupe>
          {(["un", "deux", "trois", "quatre"] as const)
            .filter((cle) => !triees.includes(cle))
            .map((cle) => (
              <Ligne
                key={cle}
                pastille="AB"
                titre={cle === "quatre" ? "Ligne dont l'annulation échoue (quatre)" : `Ligne à trier (${cle}), avec un titre assez long pour tenir sur deux lignes`}
                sousTitre="Ligne grise sur deux lignes au plus : elle peut décrire un peu plus longuement ce qu'il y a à décider ici."
                sousTitreLong
                detail="Détail en gras"
                href="/kit"
                decision={decisions[cle] ?? null}
                actions={{
                  ecarter: { label: `Écarter la ligne ${cle}`, onClick: () => trier(cle, "ecarte") },
                  garder: { label: `Garder la ligne ${cle}`, onClick: () => trier(cle, "garde") },
                }}
                              />
            ))}
          {triees.length === 4 && (
            <EtatVide
              icone={Inbox}
              titre="Tout est trié"
              action={
                <Bouton
                  taille="compacte"
                  variante="secondaire"
                  onClick={() => {
                    setParties([]);
                    setDecisions({});
                  }}
                >
                  Remettre les lignes
                </Bouton>
              }
            >
              Les nouvelles lignes arriveront ici.
            </EtatVide>
          )}
        </Carte>
        <Carte ton="presse" titre="Lignes à décider (écran Aujourd'hui), tous les états" compteur={6}>
          {(
            [
              { cle: "a", lieu: "Lieu", etat: {} },
              { cle: "b", lieu: "Lieu gardé", etat: { decision: "garde" as const, apresDecision: <Bouton variante="discret" taille="compacte">Changer</Bouton> } },
              { cle: "c", lieu: "Lieu écarté", etat: { decision: "ecarte" as const } },
              { cle: "d", lieu: "Lieu plus tard", etat: { decision: "plus_tard" as const } },
              { cle: "e", lieu: "Lieu en cours d'écriture", etat: { enCours: true } },
              { cle: "f", lieu: "Lieu en erreur", etat: { erreur: "Garder Lieu en erreur n'a pas pu s'enregistrer : réessayez." } },
            ] as const
          ).map(({ cle, lieu, etat }) => (
            <LigneADecider
              key={cle}
              lieu={lieu}
              canton="VD"
              delai={{ texte: "Demain 12 h", presse: true }}
              objet="Ce qui se fait, sur deux lignes entières au plus : le texte garde toute la largeur de la carte."
              entreprises={cle === "b" ? "Pour Chauffage et Plâtrerie" : "Menuiserie + 4 autres"}
              href="/kit"
              ecarter={{ label: `Écarter ${lieu}`, onClick: () => montrer(`${lieu} : écarter`) }}
              garder={{ label: `Garder ${lieu}`, onClick: () => montrer(`${lieu} : garder`) }}
              {...etat}
            />
          ))}
        </Carte>
        <Carte titre="Lignes décidées (état figé)">
          <SousTitreGroupe>Sous-titre de groupe</SousTitreGroupe>
          <Ligne pastille="AB" titre="Ligne gardée" sousTitre="Les ronds laissent la place à l'état" decision="garde" actions={{ ecarter: { label: "x", onClick: () => {} }, garder: { label: "x", onClick: () => {} } }} />
          <Ligne pastille="AB" titre="Ligne écartée" sousTitre="Pâlie, en place" decision="ecarte" actions={{ ecarter: { label: "x", onClick: () => {} }, garder: { label: "x", onClick: () => {} } }} />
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
        <ProgressionChantier etape={3} depuis={3} libelleDepart="Client" />
        <ProgressionChantier etape={4} />
        <ProgressionChantier etape={2} arret="Perdu" />
        <ProgressionChantier etape={1} arret="Délai passé" />
        <ProgressionChantier etape={0} arret="Écarté" />
        <Carte className="pb-3">
          <ProgressionChantier etape={2} sur="carte" />
        </Carte>
      </Bloc>

      <Bloc titre="Tuiles, raccourcis et colonnes (ordinateur)" large>
        <Rangee>
          <Bouton variante="encre" icone={Play}>
            Geste fort
          </Bouton>
          <Raccourci icone={Mail} titre="Raccourci" detail="Ce qui attend" onClick={() => montrer("Raccourci touché")} />
          <Raccourci icone={FileText} titre="Sans détail" onClick={() => montrer("Raccourci touché")} />
        </Rangee>
        <div>
          <ColonnesEtapes
            colonnes={[
              {
                nombre: 3,
                contenu: (
                  <>
                    <Tuile
                      titre="Titre de la tuile"
                      sousTitre="Ligne grise de la tuile"
                      pastille={<Pastille ton="presse">Ce qui presse</Pastille>}
                      href="/kit"
                      actions={
                        <>
                          <BoutonRond icone={X} label="Écarter" variante="blanc" />
                          <BoutonRond icone={Check} label="Garder" variante="principal" />
                        </>
                      }
                    />
                    <Tuile titre="Tuile simple" sousTitre="Sans pastille" />
                  </>
                ),
              },
              { nombre: 1, contenu: <Tuile titre="Une tuile" sousTitre="Ligne grise" pastille={<Pastille>État</Pastille>} /> },
              { vide: { titre: "Rien encore", texte: "Ce qui arrivera dans cette colonne." } },
              { nombre: 1, contenu: <Tuile titre="Une tuile" sousTitre="Ligne grise" /> },
              { vide: { titre: "Rien encore", texte: "Ce qui arrivera ici." } },
            ]}
          />
        </div>
      </Bloc>

      <Bloc titre="Texte à compléter">
        <TexteLettre destinataire="Destinataire, adresse">
          <p>Madame, Monsieur,</p>
          <p>
            Un paragraphe de lettre avec un mot <MotACompleter etat="courant">à compléter maintenant</MotACompleter>, un autre{" "}
            <MotACompleter etat="vide">encore vide</MotACompleter> et un mot <MotACompleter etat="rempli">déjà rempli</MotACompleter>.
          </p>
        </TexteLettre>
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

      <Bloc titre="Envoi en cours (un seul envoi)">
        <form
          data-envois={envois}
          onSubmit={(event) => {
            event.preventDefault();
            setEnvois((n) => n + 1);
            setEnvoiEnCours(true);
          }}
          className="space-y-3"
        >
          <Champ label="Un seul champ (Entrée envoie)" name="adresse" defaultValue="Texte" />
          <Bouton type="submit" enCours={envoiEnCours}>
            Envoyer
          </Bouton>
          <p className="px-1 text-second text-encre-2">
            Envois : {envois}. Pendant l&apos;envoi, ni le bouton ni la touche Entrée n&apos;envoient une seconde fois.{" "}
            <button
              type="button"
              className="min-h-12 font-bold text-action-texte underline"
              onClick={() => {
                setEnvois(0);
                setEnvoiEnCours(false);
              }}
            >
              Remettre à zéro
            </button>
          </p>
        </form>
      </Bloc>

      <Bloc titre="Message et changement de page">
        <Rangee>
          <Bouton
            variante="secondaire"
            onClick={() => {
              montrer("Montré juste avant de changer de page (suit la page)", { annuler: () => {}, suivre: true });
              router.push("/kit-plein-ecran?vue=chantier");
            }}
          >
            Montrer puis changer de page
          </Bouton>
          <Link href="/kit-plein-ecran?vue=chantier&arrivee=1" className={boutonClass({ variante: "secondaire" })}>
            Arriver sur une page qui montre un message
          </Link>
        </Rangee>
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
        <p className="px-1 text-second text-encre-2" data-fermetures={fermetures}>
          Panneau fermé {fermetures} fois (une seule fois par fermeture).
        </p>
        <MessageRetour texte="Message de retour, tel qu'il paraît" onAnnuler={() => {}} />
        <MessageRetour texte="Message sans Annuler" />
      </Bloc>

      <Panneau
        ouvert={panneau}
        onFermer={fermerPanneau}
        titre="Titre du panneau"
        intro="Une phrase qui dit ce que l'on choisit ici."
      >
        <Champ label="Champ dans le panneau" defaultValue="Sélectionner ce texte puis relâcher sur le voile ne ferme pas" className="mb-3" />
        <Option icone={Mail} titre="Premier choix" detail="Ce qui se passe ensuite" onClick={fermerPanneau} />
        <Option icone={Printer} titre="Deuxième choix" detail="Une autre suite" onClick={fermerPanneau} />
        <Option icone={Upload} titre="Choix indisponible" detail="Grisé" disabled />
        <div className="h-3" />
        <Bouton large onClick={fermerPanneau}>
          Bouton du panneau
        </Bouton>
      </Panneau>
    </div>
  );
}
