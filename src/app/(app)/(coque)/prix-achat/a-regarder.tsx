"use client";

import { CircleCheck, FileQuestion, FileWarning, FileX2, ScanLine } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { MOT_DE_L_ETAT, etatDeLaLecture, type TacheLue } from "@/achats/depot";
import {
  adresseDuDocument,
  champsImprimes,
  etatDocument,
  lignesAVoir,
  montantEnClair,
  titreDuDocument,
  type ChampsTapes,
  type DocumentLu,
  type LigneDeCote,
} from "@/achats/prix-achat";
import { Bouton, BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { Champ } from "@/kit/champ";
import { cn } from "@/kit/cn";
import { useMessage } from "@/kit/message";
import { garderLeDocument, laisserTomberLaLecture, ligneDeCote, relancerLaLecture } from "./actions";

// « À regarder » (Factures déposées) : seulement ce qui attend un choix du patron. Un total différent, ou un doute sur la nature
// du document (rien n'est entré tant qu'il n'a pas choisi : « Voir les lignes », « Garder quand même ») ; une ligne mise de
// côté, telle qu'imprimée (« Taper le prix », « Laisser de côté ») ; une lecture qui n'a pas pu se faire (« Relancer »,
// « Laisser tomber ce fichier »). Après un geste, un court message, et la carte reste à sa place, réglée, en neutre : la liste
// ne remonte pas sous le pouce ; elle disparaît au prochain passage sur la page.

type Element = { cle: string; doc?: DocumentLu; tache?: TacheLue };

export function ARegarder({ docs, echecs }: { docs: DocumentLu[]; echecs: TacheLue[] }) {
  const elements: Element[] = [...echecs.map((t) => ({ cle: `t:${t.id}`, tache: t })), ...docs.map((d) => ({ cle: `d:${d.id}`, doc: d }))];
  // Les éléments réglés depuis l'arrivée sur la page : gardés à leur place (même rang), avec leur phrase.
  const [regles, setRegles] = useState<Record<string, { rang: number; element: Element; phrase: string }>>({});
  const montrees = [...elements];
  for (const [cle, r] of Object.entries(regles).sort((a, b) => a[1].rang - b[1].rang)) {
    if (!montrees.some((e) => e.cle === cle)) montrees.splice(Math.min(r.rang, montrees.length), 0, r.element);
  }
  if (montrees.length === 0) return null;
  const regler = (e: Element, phrase: string) => setRegles((avant) => ({ ...avant, [e.cle]: { rang: montrees.findIndex((x) => x.cle === e.cle), element: e, phrase } }));
  return (
    <Carte titre="À regarder" compteur={elements.length}>
      <p className="px-[18px] pb-1 text-second text-encre-2">
        Seulement ce qui attend votre choix : un total qui ne tombe pas juste, un doute sur la facture, une ligne que la lecture a mise de côté.
      </p>
      {montrees.map((e) =>
        regles[e.cle] && !elements.some((x) => x.cle === e.cle) ? (
          <Regle key={e.cle} titre={e.doc ? titreDuDocument(e.doc) : (e.tache?.nom ?? "")} phrase={regles[e.cle].phrase} />
        ) : e.tache ? (
          <Echec key={e.cle} t={e.tache} regler={(p) => regler(e, p)} />
        ) : e.doc ? (
          <DocumentARegarder key={e.cle} d={e.doc} regler={(p) => regler(e, p)} />
        ) : null,
      )}
    </Carte>
  );
}

/** Un élément réglé : en neutre, sans geste à faire. */
function Regle({ titre, phrase }: { titre: string; phrase: string }) {
  return (
    <div className="flex items-start gap-3.5 border-t border-filet px-[18px] py-3 first-of-type:border-t-0">
      <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-carte-2 text-encre-2 [&_svg]:size-[22px] [&_svg]:stroke-2">
        <CircleCheck />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-courant leading-[1.3] font-semibold [overflow-wrap:anywhere]">{titre}</p>
        <p className="mt-0.5 text-second text-encre-2">{phrase}</p>
      </div>
    </div>
  );
}

/** La phrase de l'écart d'un document, avec les deux nombres. */
function phraseEcart(d: DocumentLu): string | null {
  if (d.total_ht_imprime === null || d.verdict !== "écart") return null;
  return `Les lignes font ${montantEnClair(d.somme_des_lignes)}, la facture dit ${montantEnClair(d.total_ht_imprime)}.`;
}

function DocumentARegarder({ d, regler }: { d: DocumentLu; regler: (phrase: string) => void }) {
  const deCote = lignesAVoir(d);
  const etat = etatDocument(d);
  const ecart = phraseEcart(d);
  const rienEntre = "Rien n'est entré pour l'instant.";
  const gestes = (
    <div className="flex flex-wrap gap-2">
      <BoutonLien href={adresseDuDocument(d.id)} variante="secondaire" taille="compacte">
        Voir les lignes
      </BoutonLien>
      {!d.compte && <GarderQuandMeme id={d.id} regler={regler} />}
    </div>
  );
  if (d.doute && !d.compte) {
    return (
      <Resultat icone={FileQuestion} titre={titreDuDocument(d)} etat="Un doute sur ce document" detail={`${d.doute} ${rienEntre}`}>
        {gestes}
      </Resultat>
    );
  }
  if (deCote.length > 0) {
    const n = deCote.length;
    return (
      <Resultat
        icone={ScanLine}
        titre={titreDuDocument(d)}
        etat={[n === 1 ? "1 ligne mise de côté" : `${n} lignes mises de côté`, d.verdict === "écart" ? etat.titre.replace(/^Total différent/, "total différent") : null].filter(Boolean).join(", ")}
        detail={[ecart, d.compte ? "Les autres lignes sont entrées." : rienEntre, n === 1 ? "La lecture n'a pas pu lire celle-ci ; la voici telle qu'imprimée :" : "La lecture n'a pas pu lire celles-ci ; les voici telles qu'imprimées :"]
          .filter(Boolean)
          .join(" ")}
      >
        {deCote.map((l) => (
          <GesteLigneDeCote key={l.rang} documentId={d.id} ligne={l} ecart={d.ecart} regler={regler} />
        ))}
        {!d.compte && gestes}
      </Resultat>
    );
  }
  if (d.verdict === "écart") {
    return (
      <Resultat icone={FileWarning} titre={titreDuDocument(d)} etat={etat.titre} detail={`${ecart ?? ""} ${rienEntre}`.trim()}>
        {gestes}
      </Resultat>
    );
  }
  return (
    <Resultat icone={FileQuestion} titre={titreDuDocument(d)} etat={etat.titre} detail={`Ni total ni ligne n'a pu être compté. ${rienEntre}`}>
      {gestes}
    </Resultat>
  );
}

function GarderQuandMeme({ id, regler }: { id: string; regler: (phrase: string) => void }) {
  const router = useRouter();
  const montrer = useMessage();
  const [enCours, demarrer] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  return (
    <>
      <Bouton
        variante="discret"
        taille="compacte"
        enCours={enCours}
        onClick={() =>
          demarrer(async () => {
            setErreur(null);
            const r = await garderLeDocument(id).catch(() => ({ error: "Pas de réseau : rien n'a changé, réessayez." }));
            if ("error" in r) return setErreur(r.error);
            regler("Gardée quand même : ses prix comptent.");
            montrer("Facture gardée : ses prix comptent.");
            router.refresh();
          })
        }
      >
        Garder quand même
      </Bouton>
      {erreur && <Erreur>{erreur}</Erreur>}
    </>
  );
}

function Erreur({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="w-full text-second font-semibold text-erreur">
      {children}
    </p>
  );
}

/**
 * Une ligne mise de côté : son texte tel qu'imprimé, puis « Taper le prix » (pré-rempli de ce qui est imprimé quand la lecture
 * l'a ; contrôlé comme une ligne lue) ou « Laisser de côté ». Une ligne dont le montant explique l'écart du total le dit.
 */
export function GesteLigneDeCote({ documentId, ligne, ecart, regler }: { documentId: string; ligne: LigneDeCote; ecart: number | null; regler?: (phrase: string) => void }) {
  const router = useRouter();
  const montrer = useMessage();
  const [ouvert, setOuvert] = useState(false);
  const [pour100, setPour100] = useState(false);
  const [enCours, demarrer] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const [fautes, setFautes] = useState<Partial<Record<keyof ChampsTapes, string>>>({});
  const [champs, setChamps] = useState<ChampsTapes>(() => champsImprimes(ligne.texte, ligne.montant));
  const expliqueLEcart = ligne.montant !== undefined && ecart !== null && Math.abs(ligne.montant - ecart) <= 0.05;
  const fini = (phrase: string, message: string) => {
    regler?.(phrase);
    montrer(message);
    router.refresh();
  };
  const laisser = () =>
    demarrer(async () => {
      setErreur(null);
      const r = await ligneDeCote(documentId, ligne.rang, "laisser").catch(() => ({ error: "Pas de réseau : rien n'a changé, réessayez." }));
      if ("error" in r) return setErreur(r.error);
      fini("1 ligne laissée de côté.", "Ligne laissée de côté.");
    });
  const entrer = () => {
    // Les cases obligatoires d'abord, marquées une à une ; rien n'est complété à la place du patron.
    const manque: Partial<Record<keyof ChampsTapes, string>> = {};
    if (!champs.designation.trim()) manque.designation = "Tapez la désignation, comme sur la facture.";
    if (!champs.quantite.trim()) manque.quantite = "Tapez la quantité.";
    if (!champs.prix.trim()) manque.prix = "Tapez le prix.";
    if (!champs.montant.trim()) manque.montant = "Tapez le montant de la ligne.";
    setFautes(manque);
    if (Object.keys(manque).length > 0) return;
    demarrer(async () => {
      setErreur(null);
      const r = await ligneDeCote(documentId, ligne.rang, "saisir", { ...champs, prixPour: pour100 ? champs.prixPour : "" }).catch(() => ({
        error: "Pas de réseau : rien n'a changé, réessayez.",
      }));
      if ("error" in r) {
        // Une ligne qui ne tombe pas juste : les trois nombres en cause sont marqués.
        // (la phrase sous le formulaire, en entier : dans une case étroite, elle se lirait mal).
        if (/ne tombe pas juste/.test(r.error)) setFautes({ quantite: " ", prix: " ", montant: " " });
        setErreur(r.error);
        return;
      }
      fini("Prix tapé à la main.", "Prix entré.");
    });
  };
  const champ = (cle: keyof ChampsTapes, label: string, aide?: string, decimal = true) => (
    <Champ
      label={label}
      aide={aide}
      erreur={fautes[cle]?.trim() ? fautes[cle] : null}
      aria-invalid={fautes[cle] ? true : undefined}
      className={cn(fautes[cle] && "[&_input]:border-erreur")}
      value={champs[cle]}
      inputMode={decimal ? "decimal" : undefined}
      onChange={(e) => setChamps((c) => ({ ...c, [cle]: e.target.value }))}
    />
  );
  return (
    <div className="w-full space-y-2.5">
      <p className="rounded-tuile bg-carte-2 px-3.5 py-2.5 text-second text-encre [overflow-wrap:anywhere]">{ligne.texte}</p>
      {expliqueLEcart && <p className="text-second text-encre-2">Cette ligne explique l&apos;écart (un rabais ?) : vous pouvez la laisser de côté.</p>}
      {ouvert ? (
        <div className="space-y-2.5 rounded-tuile border border-filet p-3">
          {champ("designation", "Désignation", undefined, false)}
          <div className="grid grid-cols-2 gap-2.5">
            {champ("quantite", "Quantité")}
            {champ("unite", "Unité", undefined, false)}
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {champ("prix", pour100 ? `Prix pour ${champs.prixPour || "100"}` : "Prix par unité")}
            {champ("montant", "Montant")}
          </div>
          {pour100 ? (
            champ("prixPour", "Prix pour", "100 ou 1000 unités, comme imprimé.")
          ) : (
            <button type="button" className="text-second font-semibold text-action-texte" onClick={() => (setPour100(true), setChamps((c) => ({ ...c, prixPour: c.prixPour || "100" })))}>
              Prix pour 100 ?
            </button>
          )}
          <div className="flex flex-wrap gap-2">
            <Bouton taille="compacte" enCours={enCours} onClick={entrer}>
              Entrer ce prix
            </Bouton>
            <Bouton variante="discret" taille="compacte" onClick={() => setOuvert(false)}>
              Annuler
            </Bouton>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Bouton
            variante="secondaire"
            taille="compacte"
            onClick={() => {
              setOuvert(true);
              setPour100(Boolean(champs.prixPour && champs.prixPour !== "1"));
            }}
          >
            Taper le prix
          </Bouton>
          <Bouton variante="discret" taille="compacte" enCours={enCours} onClick={laisser}>
            Laisser de côté
          </Bouton>
        </div>
      )}
      {erreur && <Erreur>{erreur}</Erreur>}
    </div>
  );
}

function Echec({ t, regler }: { t: TacheLue; regler: (phrase: string) => void }) {
  const router = useRouter();
  const montrer = useMessage();
  const [enCours, demarrer] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const e = etatDeLaLecture(t);
  const detail =
    e === "interrompue" ? "La lecture a été interrompue avant la fin." : e === "attente" ? "La lecture n'est pas encore partie." : (t.error ?? "La lecture n'a pas pu se faire.");
  const agir = (geste: () => Promise<{ ok: true } | { error: string }>, phrase: string, message: string) =>
    demarrer(async () => {
      setErreur(null);
      const r = await geste().catch(() => ({ error: "Pas de réseau : réessayez." }));
      if ("error" in r) return setErreur(r.error);
      regler(phrase);
      montrer(message);
      router.refresh();
    });
  return (
    <Resultat icone={FileX2} titre={t.nom} etat={MOT_DE_L_ETAT[e]} detail={detail}>
      <div className="flex flex-wrap gap-2">
        <Bouton variante="secondaire" taille="compacte" enCours={enCours} onClick={() => agir(() => relancerLaLecture(t.id), "Relancée : sa lecture reprend.", "Lecture relancée.")}>
          Relancer
        </Bouton>
        <Bouton variante="discret" taille="compacte" onClick={() => agir(() => laisserTomberLaLecture(t.id), "Laissé tomber : le fichier est retiré.", "Fichier laissé tomber.")}>
          Laisser tomber ce fichier
        </Bouton>
      </div>
      {erreur && <Erreur>{erreur}</Erreur>}
    </Resultat>
  );
}

/** Un élément qui attend un choix : ce qui ne va pas, en mots, puis les gestes (la pièce de la maquette). */
function Resultat({ icone: Icone, titre, etat, detail, children }: { icone: typeof FileWarning; titre: string; etat: string; detail: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-filet px-[18px] py-3 first-of-type:border-t-0">
      <div className="flex items-start gap-3.5">
        <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-presse-point text-sur-presse-point [&_svg]:size-[22px] [&_svg]:stroke-2">
          <Icone />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-courant leading-[1.3] font-semibold [overflow-wrap:anywhere]">{titre}</p>
          <p className="mt-0.5 text-second font-semibold text-presse">{etat}</p>
          <p className="mt-0.5 text-second text-encre-2">{detail}</p>
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-2 pl-[58px]">{children}</div>
    </div>
  );
}
