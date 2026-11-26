"use client";

import { FileQuestion, FileWarning, FileX2, ScanLine } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { MOT_DE_L_ETAT, etatDeLaLecture, type TacheLue } from "@/achats/depot";
import { adresseDuDocument, etatDocument, lignesAVoir, titreDuDocument, type DocumentLu, type LigneDeCote } from "@/achats/prix-achat";
import { Bouton, BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";
import { Champ } from "@/kit/champ";
import { garderLeDocument, ligneDeCote, relancerLaLecture } from "./actions";

// « À vous de voir » (maquette validée le 26.11.2026) : seulement ce qui attend un choix du patron. Un total différent (rien
// n'est entré tant qu'il n'a pas choisi : « Voir les lignes », « Garder quand même ») ; une ligne mise de côté, telle
// qu'imprimée (« Taper le prix », « Laisser de côté ») ; une lecture qui n'a pas pu se faire (« Relancer »).

export function AVousDeVoir({ docs, echecs }: { docs: DocumentLu[]; echecs: TacheLue[] }) {
  const n = docs.length + echecs.length;
  if (n === 0) return null;
  return (
    <Carte titre="À vous de voir" compteur={n}>
      <p className="px-[18px] pb-1 text-courant text-encre-2">Seulement ce qui attend votre choix : un total qui ne tombe pas juste, une ligne que la lecture a mise de côté.</p>
      {echecs.map((t) => (
        <Echec key={t.id} t={t} />
      ))}
      {docs.map((d) => (
        <DocumentAVoir key={d.id} d={d} />
      ))}
    </Carte>
  );
}

function DocumentAVoir({ d }: { d: DocumentLu }) {
  const deCote = lignesAVoir(d);
  const etat = etatDocument(d);
  if (deCote.length > 0) {
    return (
      <Resultat
        icone={ScanLine}
        titre={titreDuDocument(d)}
        etat={`${deCote.length === 1 ? "1 ligne mise de côté" : `${deCote.length} lignes mises de côté`}`}
        detail={
          d.compte === false
            ? "Le total ne tombe pas juste non plus : rien n'est entré pour l'instant. La lecture n'a pas pu lire cette ligne ; la voici telle qu'imprimée :"
            : `Les autres lignes sont entrées. ${deCote.length === 1 ? "Celle-ci n'a pas pu être lue ; la voici telle qu'imprimée :" : "Celles-ci n'ont pas pu être lues ; les voici telles qu'imprimées :"}`
        }
      >
        {deCote.map((l) => (
          <GesteLigneDeCote key={l.rang} documentId={d.id} ligne={l} />
        ))}
      </Resultat>
    );
  }
  if (d.verdict === "écart") {
    return (
      <Resultat icone={FileWarning} titre={titreDuDocument(d)} etat={etat.titre} detail={`${(etat.detail ?? "").replace("le document dit", "la facture dit").replace(/\.$/, "")}. Rien n'est entré pour l'instant.`}>
        <div className="flex flex-wrap gap-2">
          <BoutonLien href={adresseDuDocument(d.id)} variante="secondaire" taille="compacte">
            Voir les lignes
          </BoutonLien>
          <GarderQuandMeme id={d.id} />
        </div>
      </Resultat>
    );
  }
  return (
    <Resultat icone={FileQuestion} titre={titreDuDocument(d)} etat={etat.titre} detail="Ni total ni ligne n'a pu être compté : rien n'est entré.">
      <BoutonLien href={adresseDuDocument(d.id)} variante="secondaire" taille="compacte">
        Voir le document
      </BoutonLien>
    </Resultat>
  );
}

function GarderQuandMeme({ id }: { id: string }) {
  const router = useRouter();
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
            if ("error" in r) setErreur(r.error);
            else router.refresh();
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
 * Une ligne mise de côté : son texte tel qu'imprimé, puis « Taper le prix » (quantité, prix et montant tels qu'imprimés,
 * contrôlés comme une ligne lue) ou « Laisser de côté ».
 */
export function GesteLigneDeCote({ documentId, ligne }: { documentId: string; ligne: LigneDeCote }) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [enCours, demarrer] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const [champs, setChamps] = useState({ designation: "", quantite: "", unite: "", prix: "", prixPour: "", montant: "" });
  const envoyer = (action: "laisser" | "saisir") =>
    demarrer(async () => {
      setErreur(null);
      const r = await ligneDeCote(documentId, ligne.rang, action, action === "saisir" ? { ...champs, designation: champs.designation || ligne.texte.slice(0, 200) } : undefined).catch(() => ({
        error: "Pas de réseau : rien n'a changé, réessayez.",
      }));
      if ("error" in r) setErreur(r.error);
      else router.refresh();
    });
  const champ = (cle: keyof typeof champs, label: string, aide?: string) => (
    <Champ label={label} aide={aide} value={champs[cle]} inputMode={cle === "designation" || cle === "unite" ? undefined : "decimal"} onChange={(e) => setChamps((c) => ({ ...c, [cle]: e.target.value }))} />
  );
  return (
    <div className="w-full space-y-2.5">
      <p className="rounded-tuile bg-carte-2 px-3.5 py-2.5 text-second text-encre [overflow-wrap:anywhere]">{ligne.texte}</p>
      {ouvert ? (
        <div className="space-y-2.5 rounded-tuile border border-filet p-3">
          {champ("designation", "Désignation", "Comme sur la facture ; vide : le texte ci-dessus.")}
          <div className="grid grid-cols-2 gap-2.5">
            {champ("quantite", "Quantité")}
            {champ("unite", "Unité")}
            {champ("prix", "Prix net", "Par unité, ou pour 100 si la facture le dit.")}
            {champ("prixPour", "Prix pour", "1, 100 ou 1000 ; vide : 1.")}
          </div>
          {champ("montant", "Montant", "Le montant de la ligne, tel qu'imprimé.")}
          <div className="flex flex-wrap gap-2">
            <Bouton taille="compacte" enCours={enCours} onClick={() => envoyer("saisir")}>
              Entrer ce prix
            </Bouton>
            <Bouton variante="discret" taille="compacte" onClick={() => setOuvert(false)}>
              Annuler
            </Bouton>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Bouton variante="secondaire" taille="compacte" onClick={() => setOuvert(true)}>
            Taper le prix
          </Bouton>
          <Bouton variante="discret" taille="compacte" enCours={enCours} onClick={() => envoyer("laisser")}>
            Laisser de côté
          </Bouton>
        </div>
      )}
      {erreur && <Erreur>{erreur}</Erreur>}
    </div>
  );
}

function Echec({ t }: { t: TacheLue }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const e = etatDeLaLecture(t);
  const detail =
    e === "interrompue"
      ? "La lecture a été interrompue avant la fin."
      : e === "attente"
        ? "La lecture n'est pas encore partie."
        : (t.error ?? "La lecture n'a pas pu se faire.");
  return (
    <Resultat icone={FileX2} titre={t.nom} etat={MOT_DE_L_ETAT[e]} detail={detail}>
      <Bouton
        variante="secondaire"
        taille="compacte"
        enCours={enCours}
        onClick={() =>
          demarrer(async () => {
            setErreur(null);
            const r = await relancerLaLecture(t.id).catch(() => ({ error: "Pas de réseau : réessayez." }));
            if ("error" in r) setErreur(r.error);
            else router.refresh();
          })
        }
      >
        Relancer
      </Bouton>
      {erreur && <Erreur>{erreur}</Erreur>}
    </Resultat>
  );
}

/** Un résultat qui attend un choix : ce qui ne va pas, en mots, puis les gestes (la pièce de la maquette). */
function Resultat({ icone: Icone, titre, etat, detail, children }: { icone: typeof FileWarning; titre: string; etat: string; detail: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-filet px-[18px] py-3 first-of-type:border-t-0">
      <div className="flex items-start gap-3.5">
        <span aria-hidden className={cn("grid size-11 shrink-0 place-items-center rounded-full bg-presse-point text-sur-presse-point [&_svg]:size-[22px] [&_svg]:stroke-2")}>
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
