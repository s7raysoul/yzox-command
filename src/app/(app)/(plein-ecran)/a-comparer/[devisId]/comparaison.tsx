"use client";

import { ArrowDownWideNarrow, ChevronDown, FilePlus2, FileText, Landmark, Layers2, Link2Off, Lock, ListOrdered, LoaderCircle, MoreHorizontal, Trash2, Undo2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BarreActions } from "@/kit/barre-actions";
import { Bouton, BoutonRond } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { useMessage } from "@/kit/message";
import { Option, Panneau } from "@/kit/panneau";
import { adresseDuFichier, effacerUnDevis, etatDuRapprochement, faireUnGeste, relierAlArchitecte, relierAuChantier, retirerUneComparaison, type GesteEcran } from "../../../_devis-a-comparer-ecrans/appels";
import {
  compter,
  filtrer,
  LISTE,
  majuscule,
  nomDeLaCible,
  ordonner,
  parChapitre,
  titreDuVerdict,
  type Filtre,
  type LigneEcran,
  type Ordre,
  type Ouverte,
} from "../../../_devis-a-comparer-ecrans/ecran";
import { FormulaireCible } from "./choix-de-la-cible";
import { CarteDeLigne } from "./ligne";
import { PanneauBrouillon } from "./panneau-brouillon";
import { PanneauArchitecte } from "./panneau-architecte";
import { PanneauChantier } from "./panneau-chantier";
import { PanneauPostes } from "./panneau-postes";
import { PanneauPrix } from "./panneau-prix";
import { useVerrou } from "@/app/(app)/_devis-a-comparer-ecrans/verrou";

// La comparaison d'un devis reçu (maquette validée dans son principe le 11.12.2026, corrigée à la construction) :
//   - en tête, resserré pour qu'une première ligne se voie sans défiler au téléphone : le libellé du devis, le verdict en
//     grand (les mots du patron et l'écart exact), la phrase du moteur (repliée à trois lignes), la cible et « Changer » ;
//   - les signaux du moteur en une ligne repliable (le premier dit combien de lignes sont sans prix, et pour quel montant) ;
//   - les vues (« Toutes », « Sans prix », « À la main », « Comparées ») et l'ordre (du devis, ou ce qui pèse le plus) : aucune
//     ligne n'est cachée dans « Toutes » ;
//   - chaque ligne avec son état et sa raison telle que le moteur l'écrit, et ses gestes ;
//   - « Préparer mon devis » en bas, toujours à portée du pouce.
// Le prix d'achat (champ `interne`) n'est jamais montré ici : il n'est pas lu (une lecture lourde), et l'écran ne le lit pas.
// Pendant le rapprochement (`enRapprochement`), l'écran se relit toutes les cinq secondes (la tâche suivie d'abord, par une
// question légère ; sinon la page entière, 36 fois au plus).

type Entreprise = { id: string; nom: string; active: boolean };
export type Geste = (rang: number, geste: GesteEcran, message?: string) => Promise<string | null>;
type Panneaux =
  | { sorte: "prix"; ligne: LigneEcran; prix: string }
  | { sorte: "postes"; ligne: LigneEcran; composer: boolean }
  | { sorte: "options"; ligne: LigneEcran }
  | { sorte: "cible" }
  | { sorte: "plus" }
  | { sorte: "effacer" }
  | { sorte: "brouillon" }
  | { sorte: "chantier" }
  | { sorte: "architecte" }
  | null;

const PAUSE_MS = 5_000;
/** 30 minutes de suivi au plus (un rapprochement prend d'ordinaire moins d'une minute). */
const QUESTIONS_MAX = 360;

export function EcranComparaison({
  ouverte: depart,
  entreprises,
  chantier,
  architecte = null,
  titreDuDevisCible,
}: {
  ouverte: Ouverte;
  entreprises: Entreprise[];
  chantier: { id: string; titre: string } | null;
  /** L'architecte qui a remis ce devis, s'il est relié. */
  architecte?: { id: string; nom: string } | null;
  titreDuDevisCible: string | null;
}) {
  const router = useRouter();
  const montrer = useMessage();
  // La comparaison montrée : celle de la page, remplacée par celle que rend chaque geste (recalculée par le serveur).
  const [vue, setVue] = useState(depart);
  const [precedente, setPrecedente] = useState(depart);
  if (depart !== precedente) {
    setPrecedente(depart);
    setVue(depart);
  }
  const [filtre, setFiltre] = useState<Filtre>("toutes");
  const [ordre, setOrdre] = useState<Ordre>("devis");
  const [panneau, setPanneau] = useState<Panneaux>(null);
  const [phraseOuverte, setPhraseOuverte] = useState(false);
  const { enCours, prendre, rendre } = useVerrou();
  const [erreurPlus, setErreurPlus] = useState<string | null>(null);
  const [erreurFichier, setErreurFichier] = useState<string | null>(null);
  const lectureSeule = vue.devisEfface;

  const nomEntreprise = entreprises.find((e) => e.id === vue.companyId)?.nom ?? "votre entreprise";
  const c = vue.comparaison;
  const comptes = compter(c.lignes);
  const verdict = titreDuVerdict(c.verdict);
  const montrees = ordonner(filtrer(c.lignes, filtre), ordre);

  // Le rapprochement en tâche de fond : une question légère toutes les cinq secondes (etatDuRapprochement : quatre lectures
  // de tables), puis la comparaison relue une seule fois quand il a fini.
  useEffect(() => {
    if (!vue.enRapprochement) return;
    let arrete = false;
    let fois = 0;
    let minuteur: ReturnType<typeof setTimeout>;
    const tour = async () => {
      fois += 1;
      const r = await etatDuRapprochement(vue.comparaisonId).catch(() => null);
      if (arrete) return;
      if (r && !("error" in r) && !r.enCours) return router.refresh();
      if (fois < QUESTIONS_MAX) minuteur = setTimeout(tour, PAUSE_MS);
    };
    minuteur = setTimeout(tour, PAUSE_MS);
    return () => {
      arrete = true;
      clearTimeout(minuteur);
    };
  }, [vue.enRapprochement, vue.comparaisonId, router]);

  /** « Voir le fichier » : une adresse de 60 secondes, demandée à chaque appui, ouverte aussitôt, jamais gardée. */
  async function voirLeFichier() {
    setErreurFichier(null);
    // L'onglet s'ouvre tout de suite (sinon le navigateur du téléphone le bloque après l'attente), puis reçoit l'adresse.
    const onglet = window.open("", "_blank");
    const r = await adresseDuFichier(vue.devisId).catch(() => ({ error: "Pas de réseau : réessayez." }));
    if ("error" in r) {
      onglet?.close();
      return setErreurFichier(r.error);
    }
    if (onglet) {
      onglet.opener = null;
      onglet.location.href = r.adresse;
    } else window.location.href = r.adresse;
  }

  /** Un geste sur une ligne : la comparaison recalculée remplace l'écran ; rend l'erreur en mots, ou null. */
  const geste: Geste = async (rang, g, message) => {
    const r = await faireUnGeste(vue.comparaisonId, rang, g).catch(() => ({ error: "Pas de réseau : rien n'est enregistré, réessayez." }));
    if ("error" in r) return r.error;
    const { prixPose, ...ouverte } = r;
    setVue({ ...ouverte, rapprochementLance: null } as Ouverte);
    montrer(prixPose ? `${message ?? "Votre prix est posé sur cette ligne."} ${prixPose}` : (message ?? "C'est noté."));
    return null;
  };

  async function gestePlus(action: () => Promise<{ ok: true } | { error: string }>, puis: () => void) {
    setErreurPlus(null);
    if (!prendre()) return;
    const r = await action().catch(() => ({ error: "Pas de réseau : réessayez." }));
    rendre();
    if ("error" in r) return setErreurPlus(r.error);
    setPanneau(null);
    puis();
  }

  const signaux = c.signaux;
  const [premierSignal, ...autresSignaux] = signaux;

  return (
    <>
      <EnTeteSousPage
        retour={{ href: LISTE, label: "Devis à comparer", arriere: true }}
        titre="Devis à comparer"
        action={<BoutonRond icone={MoreHorizontal} label="Plus de gestes sur ce devis" onClick={() => setPanneau({ sorte: "plus" })} />}
      />

      <div className="flex flex-col gap-3 px-3 pt-2 lg:gap-4">
        {/* L'en-tête : le verdict d'abord, en grand ; la phrase du moteur dessous, repliée. */}
        <Carte as="div" className="px-[18px] pt-3 pb-3.5">
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1 pt-px text-second font-semibold text-encre-2">{vue.libelle}</p>
            <button type="button" onClick={() => void voirLeFichier()} className="-mt-2.5 -mr-2 flex min-h-11 shrink-0 items-center gap-1 rounded-full px-2 text-second font-bold text-action-texte hover:bg-carte-2">
              <FileText aria-hidden className="size-4" />
              Voir le fichier
            </button>
          </div>
          {erreurFichier && (
            <p role="alert" className="mt-1 text-second font-semibold text-erreur">
              {erreurFichier}
            </p>
          )}
          {c.verdict.net ? (
            <>
              <h1 className={cn("mt-1 text-phrase leading-tight font-bold", verdict.ton === "presse" ? "text-presse" : "text-action-texte")}>
                {verdict.titre}
                {c.verdict.prudence && <span className="ml-2 align-middle text-second font-semibold text-encre-2">(à confirmer)</span>}
              </h1>
              <p className={cn("mt-1.5 text-second text-encre-2 lg:line-clamp-none", !phraseOuverte && "line-clamp-3")}>{c.verdict.phrase}</p>
            </>
          ) : (
            // Sans verdict net, la phrase du moteur commence déjà par « Pas encore de verdict » : elle est le titre.
            <h1 className={cn("mt-1 text-courant font-bold text-encre lg:line-clamp-none", !phraseOuverte && "line-clamp-3")}>{c.verdict.phrase}</h1>
          )}
          {c.verdict.phrase.length > 150 && (
            <button type="button" onClick={() => setPhraseOuverte((x) => !x)} className="mt-0.5 min-h-11 text-second font-bold text-action-texte underline underline-offset-2 lg:hidden">
              {phraseOuverte ? "Replier" : "Lire tout"}
            </button>
          )}
          <div className="mt-2.5 flex items-center gap-2 border-t border-filet pt-2.5">
            <p className="min-w-0 flex-1 text-second text-encre-2">
              Comparé à <span className="font-semibold text-encre">{nomDeLaCible(vue.cible, nomEntreprise, titreDuDevisCible)}</span>
            </p>
            {!lectureSeule && (
              <Bouton variante="discret" taille="compacte" className="-mr-3 shrink-0" onClick={() => setPanneau({ sorte: "cible" })}>
                Changer
              </Bouton>
            )}
          </div>
        </Carte>

        {lectureSeule && (
          <p role="status" className="flex items-start gap-2.5 rounded-champ bg-carte-2 px-4 py-3 text-second font-semibold text-encre-2">
            <Lock aria-hidden className="mt-px size-[18px] shrink-0" />
            Votre devis a été effacé : cette comparaison se lit seulement. Vous pouvez la retirer (menu ⋯).
          </p>
        )}

        {vue.enRapprochement && (
          <p role="status" className="flex items-center gap-2.5 rounded-champ bg-carte-2 px-4 py-3 text-second font-semibold text-encre-2">
            <LoaderCircle aria-hidden className="size-[18px] shrink-0 animate-spin motion-reduce:animate-none" />
            Chaque ligne cherche son poste dans vos prix. L&apos;écran se met à jour tout seul.
          </p>
        )}

        {/* Les signaux du moteur : le premier en clair (souvent les lignes sans prix, et leur montant), les autres repliés. */}
        {premierSignal && (
          <details className="group rounded-tuile bg-presse-fond px-4 py-1 text-presse open:pb-3">
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 text-second font-semibold [&::-webkit-details-marker]:hidden">
              <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-presse-point" />
              <span className="min-w-0 flex-1">{premierSignal}</span>
              {autresSignaux.length > 0 && (
                <span className="flex shrink-0 items-center gap-0.5 text-second">
                  +{autresSignaux.length}
                  <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                </span>
              )}
            </summary>
            {autresSignaux.length > 0 && (
              <ul className="space-y-1.5 pl-[18px] text-second text-encre">
                {autresSignaux.map((s) => (
                  <li key={s} className="list-disc">
                    {s}
                  </li>
                ))}
              </ul>
            )}
          </details>
        )}

        {/* Les vues : aucune ligne n'est cachée dans « Toutes ». */}
        {/* « relative » : un texte caché (pour les lecteurs d'écran) reste dans le bandeau, il n'élargit jamais la page. */}
        <div className="relative -mx-3 overflow-x-auto px-3 [scrollbar-width:none]">
          <div role="group" aria-label="Lignes à montrer" className="flex w-max items-center gap-2">
            {(
              [
                ["toutes", "Toutes"],
                ["sans_prix", "Sans prix"],
                ["a_la_main", "À la main"],
                ["comparees", "Comparées"],
              ] as const
            ).map(([f, texte]) => (
              <button
                key={f}
                type="button"
                aria-pressed={filtre === f}
                onClick={() => setFiltre(f)}
                className={cn(
                  "inline-flex min-h-12 items-center gap-1.5 rounded-full px-4 text-[15px] font-semibold whitespace-nowrap",
                  "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
                  filtre === f ? "bg-encre text-fond" : f === "sans_prix" && comptes.sans_prix > 0 ? "text-presse shadow-[inset_0_0_0_1.5px_var(--presse-filet)]" : "text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte",
                )}
              >
                {texte}
                <span className={filtre === f ? "opacity-80" : "text-encre-2"}>{comptes[f]}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => setOrdre((o) => (o === "devis" ? "poids" : "devis"))}
              aria-label={`Ordre : ${ordre === "devis" ? "ordre du devis" : "ce qui pèse le plus"}`}
              className="inline-flex min-h-12 items-center gap-1.5 rounded-full px-3 text-[15px] font-semibold whitespace-nowrap text-action-texte hover:bg-carte-2"
            >
              {ordre === "devis" ? <ListOrdered aria-hidden className="size-[18px]" /> : <ArrowDownWideNarrow aria-hidden className="size-[18px]" />}
              {ordre === "devis" ? "Ordre du devis" : "Ce qui pèse le plus"}
            </button>
          </div>
        </div>

        {montrees.length === 0 ? (
          <p className="px-2 py-4 text-courant text-encre-2">Aucune ligne dans cette vue : toutes les lignes sont dans « Toutes ».</p>
        ) : ordre === "devis" ? (
          parChapitre(montrees, vue.chapitres).map((g, i) => (
            <section key={`${i}-${g.titre ?? ""}`} aria-label={g.titre ?? undefined} className="flex flex-col gap-3 lg:gap-4">
              {g.titre && <h2 className="px-2 pt-2 text-courant font-bold text-encre-2">{g.titre}</h2>}
              {g.lignes.map((l) => (
                <CarteDeLigne key={l.rang} l={l} lectureSeule={lectureSeule} geste={geste} ouvrir={(p) => setPanneau(p)} />
              ))}
            </section>
          ))
        ) : (
          montrees.map((l) => <CarteDeLigne key={l.rang} l={l} lectureSeule={lectureSeule} geste={geste} ouvrir={(p) => setPanneau(p)} />)
        )}

        <p className="px-2 pt-1 pb-2 text-second text-encre-2">
          Leurs prix sont ramenés hors TVA, après leurs rabais. Lu par l&apos;IA et contrôlé par les totaux ; ce que vous donnez ici reste à vous seul.
        </p>
      </div>

      {!lectureSeule && (
        <BarreActions
          principal={
            <Bouton icone={FilePlus2} large onClick={() => setPanneau({ sorte: "brouillon" })}>
              Préparer mon devis
            </Bouton>
          }
        />
      )}

      {/* Les panneaux. */}
      {panneau?.sorte === "prix" && (
        <PanneauPrix ligne={panneau.ligne} prixDepart={panneau.prix} entreprise={nomEntreprise} geste={geste} fermer={() => setPanneau(null)} />
      )}
      {panneau?.sorte === "postes" && (
        <PanneauPostes comparaisonId={vue.comparaisonId} ligne={panneau.ligne} composer={panneau.composer} cible={vue.cible} geste={geste} fermer={() => setPanneau(null)} />
      )}
      {panneau?.sorte === "options" && <PanneauOptions ligne={panneau.ligne} ouvrir={setPanneau} geste={geste} />}
      <Panneau ouvert={panneau?.sorte === "cible"} onFermer={() => setPanneau(null)} titre="Comparer à d'autres prix" intro="Une autre entreprise, ou un de vos devis pour ce chantier.">
        <FormulaireCible
          devisId={vue.devisId}
          entreprises={entreprises.filter((e) => e.active)}
          projectId={vue.projectId}
          depart={{ companyId: vue.companyId, cible: vue.cible, quoteId: vue.quoteId }}
        />
      </Panneau>
      <Panneau ouvert={panneau?.sorte === "plus"} onFermer={() => setPanneau(null)} titre="Ce devis reçu" verrouille={enCours}>
        <div className="space-y-1">
          {!lectureSeule && (
            <Option
              icone={Layers2}
              titre={chantier ? "Relier à un autre chantier" : "Relier à un chantier"}
              detail="Il se range sous ce chantier dans Devis à comparer et sur sa fiche."
              disabled={enCours}
              onClick={() => setPanneau({ sorte: "chantier" })}
            />
          )}
          {chantier && !lectureSeule && (
            <Option
              icone={Link2Off}
              titre={`Ne plus le relier à « ${majuscule(chantier.titre)} »`}
              detail="Le devis reste dans Devis à comparer, sans chantier."
              disabled={enCours}
              onClick={() => void gestePlus(() => relierAuChantier(vue.devisId, null), () => router.refresh())}
            />
          )}
          {!lectureSeule && (
            <Option
              icone={Landmark}
              titre={architecte ? "Relier à un autre architecte" : "Relier à un architecte"}
              detail="Celui qui vous a remis ce devis : il se range aussi sur sa fiche."
              disabled={enCours}
              onClick={() => setPanneau({ sorte: "architecte" })}
            />
          )}
          {architecte && !lectureSeule && (
            <Option
              icone={Link2Off}
              titre={`Ne plus le relier à « ${majuscule(architecte.nom)} »`}
              detail="Le devis reste dans Devis à comparer, sans architecte."
              disabled={enCours}
              onClick={() => void gestePlus(() => relierAlArchitecte(vue.devisId, null), () => router.refresh())}
            />
          )}
          <Option
            icone={Undo2}
            titre="Retirer cette comparaison"
            detail="Vos prix donnés ici sont oubliés ; le devis reçu reste, et vos prix posés aussi."
            disabled={enCours}
            onClick={() => void gestePlus(() => retirerUneComparaison(vue.comparaisonId), () => router.push(LISTE))}
          />
          {!lectureSeule && <Option icone={Trash2} titre="Effacer ce devis reçu" detail="Le fichier, sa lecture et ses comparaisons." className="text-erreur" disabled={enCours} onClick={() => setPanneau({ sorte: "effacer" })} />}
          {erreurPlus && (
            <p role="alert" className="px-1.5 pt-2 text-second font-semibold text-erreur">
              {erreurPlus}
            </p>
          )}
        </div>
      </Panneau>
      <Panneau
        ouvert={panneau?.sorte === "effacer"}
        onFermer={() => setPanneau(null)}
        titre="Effacer ce devis reçu ?"
        intro="Le fichier, sa lecture, ses comparaisons et vos prix donnés ici sont effacés. Vos prix posés restent. Cela ne se défait pas."
        verrouille={enCours}
        pied={
          <div className="flex flex-col gap-2">
            <Bouton variante="encre" icone={Trash2} large enCours={enCours} onClick={() => void gestePlus(() => effacerUnDevis(vue.devisId), () => router.push(LISTE))}>
              Effacer
            </Bouton>
            <Bouton variante="secondaire" icone={X} large onClick={() => setPanneau(null)}>
              Garder le devis
            </Bouton>
            {erreurPlus && (
              <p role="alert" className="px-1 text-second font-semibold text-erreur">
                {erreurPlus}
              </p>
            )}
          </div>
        }
      >
        <span />
      </Panneau>
      {panneau?.sorte === "chantier" && (
        <PanneauChantier
          actuel={chantier?.id ?? null}
          fermer={() => setPanneau(null)}
          relier={async (id, titre) => {
            const r = await relierAuChantier(vue.devisId, id).catch(() => ({ error: "Pas de réseau : réessayez." }));
            if ("error" in r) return r.error;
            setPanneau(null);
            montrer(`Relié à « ${titre} ».`);
            router.refresh();
            return null;
          }}
        />
      )}
      {panneau?.sorte === "architecte" && (
        <PanneauArchitecte
          actuel={architecte?.id ?? null}
          fermer={() => setPanneau(null)}
          relier={async (id, nom) => {
            const r = await relierAlArchitecte(vue.devisId, id).catch(() => ({ error: "Pas de réseau : réessayez." }));
            if ("error" in r) return r.error;
            setPanneau(null);
            montrer(`Relié à « ${nom} ».`);
            router.refresh();
            return null;
          }}
        />
      )}
      {panneau?.sorte === "brouillon" && (
        <PanneauBrouillon comparaisonId={vue.comparaisonId} lignes={c.lignes} chantier={chantier?.titre ?? null} entreprise={nomEntreprise} fermer={() => setPanneau(null)} />
      )}
    </>
  );
}

/** Les façons de donner son prix sur une ligne, et de défaire ce qu'il a donné. */
function PanneauOptions({ ligne: l, ouvrir, geste }: { ligne: LigneEcran; ouvrir: (p: Panneaux) => void; geste: Geste }) {
  const { enCours, prendre, rendre } = useVerrou();
  const [erreur, setErreur] = useState<string | null>(null);
  const chapitre = l.niveau === "chapitre";
  const sien = l.vous?.par === "patron";
  const retire = l.etat === "sans_prix" && /retiré le rapprochement/.test(l.raison ?? "");
  const auto = Boolean(l.vous) && !sien;
  async function faire(g: GesteEcran, message: string) {
    if (!prendre()) return;
    setErreur(null);
    const e = await geste(l.rang, g, message);
    rendre();
    if (e) setErreur(e);
    else ouvrir(null);
  }
  return (
    <Panneau ouvert onFermer={() => ouvrir(null)} titre={chapitre ? "Votre prix pour ce chapitre" : "Votre prix pour cette ligne"} verrouille={enCours}>
      <div className="space-y-1">
        <Option titre={chapitre ? "Donner mon total" : "Taper mon prix"} detail="Avec vos mots pour ce travail." disabled={enCours} onClick={() => ouvrir({ sorte: "prix", ligne: l, prix: "" })} />
        {!chapitre && <Option titre="Choisir un de mes postes" detail="Dans vos prix posés, ou dans votre devis." disabled={enCours} onClick={() => ouvrir({ sorte: "postes", ligne: l, composer: false })} />}
        <Option titre="Composer avec mes postes" detail="Plusieurs de vos postes et leurs quantités." disabled={enCours} onClick={() => ouvrir({ sorte: "postes", ligne: l, composer: true })} />
        {chapitre && <Option titre="Depuis un de mes devis" detail="Comparer tout le devis reçu à votre devis pour ce chantier." disabled={enCours} onClick={() => ouvrir({ sorte: "cible" })} />}
        {sien && <Option titre="Effacer ce que j'ai donné" detail="La ligne revient à ce que l'application avait trouvé." disabled={enCours} onClick={() => void faire({ sorte: "effacer" }, "Votre prix est retiré de cette ligne.")} />}
        {auto && <Option titre="Ce n'est pas le bon poste" detail="Retirer ce rapprochement : la ligne devient « sans prix »." disabled={enCours} onClick={() => void faire({ sorte: "aucun" }, "Rapprochement retiré.")} />}
        {retire && <Option titre="Remettre le rapprochement" detail="Le poste trouvé par l'application revient." disabled={enCours} onClick={() => void faire({ sorte: "effacer" }, "Rapprochement remis.")} />}
        {erreur && (
          <p role="alert" className="px-1.5 pt-2 text-second font-semibold text-erreur">
            {erreur}
          </p>
        )}
      </div>
    </Panneau>
  );
}

export type { Panneaux };
