"use client";

import { useEffect, useRef, useState } from "react";
import { doitGarderLePrix, prixEnTexte, texteQuitter, type EtatDuPrix } from "@/offres/bordereau-ecran";
import { formatChf } from "@/offers/outcomes";
import { enregistrerPrix } from "@/app/(app)/(coque)/projets/[id]/estimate-actions";

// Chaque prix gardé en quittant sa case (lot 4), pour les postes à chiffrer (téléphone) comme pour le tableau de l'offre
// (ordinateur) : enregistrerPrix du développeur, un prix à la fois, les envois l'un après l'autre, la version rendue repassée au
// prix suivant. Un prix tapé se garde aussi après un court arrêt de la frappe (le « retour » du téléphone ne démonte pas la case
// proprement : la sortie de case n'arrive jamais). Quitter la page avec un prix ni gardé ni en route le demande d'abord.

/** Un arrêt de la frappe : le prix tapé se garde sans attendre la sortie de la case. */
const PAUSE_MS = 1500;

export type PrixGardes = {
  valeur: (cle: string) => string;
  etat: (cle: string) => EtatDuPrix | undefined;
  /** Le total de la ligne rendu par le dernier prix gardé (null : sans prix) ; undefined : pas encore changé ici. */
  totalLigne: (cle: string) => number | null | undefined;
  changer: (cle: string, v: string) => void;
  quitter: (cle: string) => void;
  /** Le total du chiffrage rendu par le dernier prix gardé ; null tant qu'aucun prix n'a été gardé ici. */
  total: number | null;
  apresUnOui: boolean;
  echecs: string[];
  renvoyer: () => void;
};

export function usePrixGardes({ estimateId, lu, initiaux }: { estimateId: string; lu: string; initiaux: readonly { cle: string; prix: number | null }[] }): PrixGardes {
  // Les cases partent du prix déjà gardé : il ne repart que s'il est changé.
  const [depart] = useState(() => Object.fromEntries(initiaux.map((p) => [p.cle, prixEnTexte(p.prix)])));
  const [valeurs, setValeurs] = useState<Record<string, string>>(depart);
  const [etats, setEtats] = useState<Record<string, EtatDuPrix>>({});
  const [lignes, setLignes] = useState<Record<string, number | null>>({});
  const [apresUnOui, setApresUnOui] = useState(false);
  const [total, setTotal] = useState<number | null>(null);

  // Lus au moment de l'envoi (jamais une valeur de rendu périmée) : la version, le dernier texte gardé et le prix connu de chaque
  // poste, ceux qui attendent leur tour, la file des envois.
  const version = useRef(lu);
  const valeursRef = useRef<Record<string, string>>(depart);
  const gardes = useRef<Record<string, string>>({ ...depart });
  const avant = useRef<Record<string, number | null>>(Object.fromEntries(initiaux.map((p) => [p.cle, p.prix])));
  const enFile = useRef<Set<string>>(new Set());
  const file = useRef<Promise<void>>(Promise.resolve());
  const minuteurs = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const derniers = useRef<Record<string, EtatDuPrix>>({});

  function retirerEtat(cle: string, remettre?: EtatDuPrix) {
    setEtats((e) => {
      const reste = Object.fromEntries(Object.entries(e).filter(([k]) => k !== cle));
      return remettre ? { ...reste, [cle]: remettre } : reste;
    });
  }

  function quitter(cle: string) {
    clearTimeout(minuteurs.current[cle]);
    if (enFile.current.has(cle) || !doitGarderLePrix(valeursRef.current[cle] ?? "", gardes.current[cle])) return;
    enFile.current.add(cle);
    setEtats((e) => ({ ...e, [cle]: { sorte: "envoi" } }));
    file.current = file.current.then(async () => {
      enFile.current.delete(cle);
      const valeur = (valeursRef.current[cle] ?? "").trim();
      // Revenu au texte déjà gardé pendant l'attente : rien à envoyer, l'état d'avant revient.
      if (!doitGarderLePrix(valeur, gardes.current[cle])) {
        retirerEtat(cle, derniers.current[cle]);
        return;
      }
      let r: Awaited<ReturnType<typeof enregistrerPrix>>;
      try {
        r = await enregistrerPrix(estimateId, cle, valeur, avant.current[cle] ?? null, version.current);
      } catch {
        r = { error: "Pas de réseau : réessayez." };
      }
      if ("error" in r) {
        // L'ancien prix accepté reste celui du chiffrage (et de son total) : il est dit avec le refus.
        setEtats((e) => ({ ...e, [cle]: { sorte: "echec", raison: r.error, ancien: avant.current[cle] ?? null } }));
        return;
      }
      version.current = r.version;
      gardes.current[cle] = valeur;
      avant.current[cle] = r.prix;
      setTotal(r.total);
      setLignes((l) => ({ ...l, [cle]: r.prix === null ? null : r.totalLigne }));
      if (r.apresUnOui) setApresUnOui(true);
      const garde: EtatDuPrix = { sorte: "garde", totalLigne: r.totalLigne !== null && r.prix !== null ? formatChf(r.totalLigne) : null };
      derniers.current[cle] = garde;
      setEtats((e) => ({ ...e, [cle]: garde }));
      // Tapé de nouveau pendant l'envoi : le texte d'après part à son tour.
      if (doitGarderLePrix(valeursRef.current[cle] ?? "", valeur)) quitter(cle);
    });
  }

  // Ce qui serait perdu en quittant : un prix tapé ni gardé ni en route, ou refusé. Un envoi en route se termine (la demande est
  // partie) ; seule la fermeture de la page peut l'arrêter, d'où la question du navigateur aussi pendant un envoi.
  useEffect(() => {
    const perdus = () =>
      Object.keys(valeursRef.current).filter((cle) => !enFile.current.has(cle) && doitGarderLePrix(valeursRef.current[cle] ?? "", gardes.current[cle])).length;
    const avantDeFermer = (e: BeforeUnloadEvent) => {
      if (perdus() === 0 && enFile.current.size === 0) return;
      e.preventDefault();
      e.returnValue = "";
    };
    const lien = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!a || a.getAttribute("target") === "_blank" || a.hasAttribute("download")) return;
      const n = perdus();
      if (n > 0 && !window.confirm(texteQuitter(n))) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const minuteursEnCours = minuteurs.current;
    window.addEventListener("beforeunload", avantDeFermer);
    document.addEventListener("click", lien, true);
    return () => {
      window.removeEventListener("beforeunload", avantDeFermer);
      document.removeEventListener("click", lien, true);
      for (const t of Object.values(minuteursEnCours)) clearTimeout(t);
    };
  }, []);

  function changer(cle: string, v: string) {
    valeursRef.current = { ...valeursRef.current, [cle]: v };
    setValeurs(valeursRef.current);
    // Une case refusée qu'on retouche : son refus ne vaut plus, elle repart à la prochaine sortie (ou après l'arrêt de la frappe).
    if (etats[cle]?.sorte === "echec") retirerEtat(cle);
    clearTimeout(minuteurs.current[cle]);
    minuteurs.current[cle] = setTimeout(() => quitter(cle), PAUSE_MS);
  }

  const echecs = Object.entries(etats)
    .filter(([, e]) => e.sorte === "echec")
    .map(([cle]) => cle);

  return {
    valeur: (cle) => valeurs[cle] ?? "",
    etat: (cle) => etats[cle],
    totalLigne: (cle) => (cle in lignes ? lignes[cle] : undefined),
    changer,
    quitter,
    total,
    apresUnOui,
    echecs,
    renvoyer: () => {
      for (const cle of echecs) {
        // Un refus ne change pas le dernier texte gardé : on renvoie le texte tapé tel quel.
        retirerEtat(cle);
        quitter(cle);
      }
    },
  };
}
