"use client";

import { useEffect, useRef, useState } from "react";
import { texteManquesCarte } from "@/companies/carte";
import { todayZurich } from "@/lib/format";
import { useMessage, usePauseMessage } from "@/kit/message";
import { lireCarte, type CarteLue } from "./lecture";
import { deNom } from "@/lettres/mots";
import { CHAMPS_CARTE_EMAIL, PanneauCarte } from "./panneau-carte";
import { texteCarteEnregistree } from "./textes";

// La carte de l'entreprise au premier « Garder » (lot 4, décision du patron du 16.11.2026) : « Garder » s'écrit tout de suite,
// d'un seul appui ; ensuite, pour chaque entreprise gardée dont la carte est incomplète, le panneau « La carte de … » s'ouvre,
// une entreprise à la fois. « Plus tard » passe à la suivante sans rien perdre ; « Plus tard pour les N autres » arrête là.
// Pour ne pas la redemander à chaque « Garder » : une entreprise remise à plus tard ne se redemande pas le même jour sur cet
// appareil (mémoire de l'appareil) ; un rappel discret reste sur ses lettres, qui mènent à la carte.

const CLE = (companyId: string) => `carte:remise:${companyId}`;

/** Remise à plus tard aujourd'hui, sur cet appareil ? (le stockage peut manquer : on demande alors, rien ne casse). */
function remiseAujourdhui(companyId: string): boolean {
  try {
    return localStorage.getItem(CLE(companyId)) === todayZurich();
  } catch {
    return false;
  }
}

function remettre(companyId: string) {
  try {
    localStorage.setItem(CLE(companyId), todayZurich());
  } catch {}
}

/** La file des cartes à demander : ids reçus après un « Garder » réussi (demande : un nouveau numéro à chaque geste). */
export function CartesAuGarder({ demande, fermer = 0 }: { demande: { ids: string[]; numero: number; accueil?: string } | null; /** Un « Garder » annulé (un nouveau numéro) : plus de lettre, la carte demandée « avant sa lettre » se ferme, sans être remise. */ fermer?: number }) {
  const montrer = useMessage();
  const [file, setFile] = useState<CarteLue[]>([]);
  const [total, setTotal] = useState(0);
  const vu = useRef(0);
  const [accueil, setAccueil] = useState<string | undefined>(undefined);
  // « Annuler » (posé en tête de la carte, règle 6 du message) a défait le « Garder » : la file se vide ; rien n'est remis à plus
  // tard, la carte sera redemandée au prochain « Garder ».
  const ferme = useRef(fermer);
  useEffect(() => {
    if (fermer === ferme.current) return;
    ferme.current = fermer;
    setFile([]);
    setTotal(0);
  }, [fermer]);

  useEffect(() => {
    if (!demande || demande.numero === vu.current) return;
    vu.current = demande.numero;
    // Règle 6 du message : la carte ouverte par ce « Garder » accueille son message et son « Annuler ».
    setAccueil(demande.accueil);
    const ids = demande.ids.filter((id) => !remiseAujourdhui(id));
    if (ids.length === 0) return;
    // Lecture après le geste : « Garder » n'attend jamais la carte. (Pas d'annulation : une demande lue l'est une fois, son
    // numéro le garantit, même quand l'effet est rejoué.)
    void Promise.all(ids.map((id) => lireCarte(id).catch(() => null))).then((lues) => {
      const incompletes = lues.filter((c): c is CarteLue => Boolean(c && !("error" in c) && !c.complete));
      if (incompletes.length === 0) return;
      setFile((f) => [...f, ...incompletes.filter((c) => !f.some((x) => x.companyId === c.companyId))]);
      setTotal((t) => t + incompletes.length);
    });
  }, [demande]);

  const courante = file[0] ?? null;
  // Le message du « Garder » (« Annuler », « Voir ») attend pendant que la carte est ouverte : le panneau rend la page inerte,
  // et le message ne doit pas s'en aller sans avoir pu être lu.
  const pause = usePauseMessage();
  const ouverte = courante !== null;
  useEffect(() => {
    if (!ouverte) return;
    pause(true, "panneau");
    return () => pause(false, "panneau");
  }, [ouverte, pause]);
  const rang = total - file.length + 1;
  const suivante = () => {
    if (file.length <= 1) setTotal(0);
    setFile((f) => f.slice(1));
  };

  return (
    <PanneauCarte
      carte={courante}
      accueille={accueil}
      suite={total > 1 ? `${rang} sur ${total}` : null}
      intro={courante ? `Avant sa lettre : une seule fois, les coordonnées qui la signent. Ceux qui la reçoivent voient celles-ci, jamais le nom de l'application.` : undefined}
      arreter={file.length > 1 ? `Plus tard pour ${file.length - 1 > 1 ? `les ${file.length - 1} autres` : "l'autre"}` : null}
      onFermer={(raison) => {
        if (!courante) return;
        if (raison === "arreter") {
          for (const c of file) remettre(c.companyId);
          setFile([]);
          setTotal(0);
          return;
        }
        remettre(courante.companyId);
        suivante();
      }}
      onEnregistree={(r) => {
        if (!courante) return;
        // Seuls les champs montrés d'abord comptent ici (ceux qui signent un e-mail) : l'adresse attend la première lettre postale.
        const reste = texteManquesCarte(r.manquesRestants.filter((m) => CHAMPS_CARTE_EMAIL.includes(m)));
        // Les lettres plus anciennes que la carte ne touche pas (étape 10, N1), en une phrase.
        const attente = r.enAttente?.phrase ?? null;
        montrer([texteCarteEnregistree(deNom(courante.court), reste, r.valeurs, courante.signature), attente].filter(Boolean).join(" "), attente ? { duree: 8000 } : undefined);
        suivante();
      }}
    />
  );
}
