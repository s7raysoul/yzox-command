"use client";

import { CalendarClock, Check, FileX, History, Layers, X } from "lucide-react";
import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import type { Material } from "@/brand/material";
import { ajouterJours, entreprisesCochees, jourLong, listeNoms, majuscule, MOTS_GROUPE, nomClient } from "@/chantiers/aujourdhui";
import { NON_COCHEES, PERTINENCES, type LigneChantier } from "@/chantiers/rail";
import { Bouton } from "@/kit/bouton";
import { iconeDuMetier } from "@/kit/icone-entreprise";
import { useMessage } from "@/kit/message";
import { Option, OptionCase, Panneau } from "@/kit/panneau";
import { dismissReadyQuote, undoDismissReadyQuote } from "@/today/actions";
import { discardProject, decideLiasse, snoozeProject, undoDecision, undoLiasse, type TriageReason, type TriageResult, type TriageUndo } from "../tri/actions";
import { garderChantier, lireGroupe, type ChantierDuGroupe } from "./actions";

// Décisions de l'écran Aujourd'hui, partagées par les cartes du téléphone et les colonnes de l'ordinateur (les deux sont rendues,
// une seule est visible) : un seul état, un seul jeu de panneaux.
//
// Règles du kit (src/kit/message.tsx) : la décision s'écrit en base au moment du geste, par les actions du Tri ; « Annuler »
// la défait par une action serveur (undoDecision, undoLiasse, undoDismissReadyQuote) ; onFin ne sert qu'à retirer la ligne
// restée en place. Comme le Tri (tri/deck.tsx, decide) : le message et « Annuler » paraissent tout de suite, avant la réponse
// du serveur ; « Annuler » touché pendant l'enregistrement attend la réponse puis défait la décision. Chaque action rafraîchit
// la page (revalidatePath) : la phrase et les nombres suivent ; la ligne décidée reste à sa place tant que le message est là.

export type EntrepriseCourte = { id: string; court: string; material: Material };
/** Un groupe à mettre de côté en bloc (chiffres.groupes) : ceux que decide_liasse vise. */
export type Groupe = { groupe: "autre_metier" | "sans_contact"; n: number };
/** Les listes à décider de l'écran : leurs places sont comptées à part. */
export type ListeDecidable = "trier" | "decider";

type Decision = "garde" | "ecarte" | "plus_tard";
type EnPlace = { ligne: LigneChantier; liste: ListeDecidable; decision: Decision; index: number; entreprises: string[]; undo: TriageUndo | null };

type Contexte = {
  /** Lignes à montrer : celles de la lecture, avec les lignes décidées restées à leur place. */
  affichees: (lignes: readonly LigneChantier[], max: number, liste: ListeDecidable) => { ligne: LigneChantier; enPlace: EnPlace | null }[];
  garder: (ligne: LigneChantier, index: number, liste: ListeDecidable) => void;
  ecarter: (ligne: LigneChantier, index: number, liste: ListeDecidable) => void;
  changer: (cle: string) => void;
  mettreDeCote: (groupes: readonly Groupe[]) => void;
  /** « Ne pas l'envoyer » d'un devis prêt jamais envoyé (panneau, puis « Annuler »). */
  nePasEnvoyer: (ligne: LigneChantier) => void;
  noms: (ids: readonly string[]) => string;
  /** Les entreprises que « Garder » coche d'office pour cette ligne (celles que la base coche). */
  cochees: (ligne: LigneChantier) => string[];
};

const Contexte = createContext<Contexte | null>(null);

export function useDecisions() {
  const c = useContext(Contexte);
  if (!c) throw new Error("useDecisions() doit être appelé sous <Decisions>.");
  return c;
}

const RAISONS: { value: TriageReason; label: string; offreSeulement?: boolean }[] = [
  { value: "trop_petit", label: "Trop petit" },
  { value: "trop_loin", label: "Trop loin" },
  { value: "pas_notre_metier", label: "Pas notre métier" },
  { value: "deja_attribue", label: "Déjà attribué" },
  { value: "carnet_plein", label: "Carnet plein" },
  { value: "delai_trop_court", label: "Délai trop court", offreSeulement: true },
  { value: "autre", label: "Une autre raison" },
];

/** Comme le Tri (KEEP_GAP_MS) : un second appui dans la demi-seconde ne décide rien. */
const ECART_APPUIS_MS = 500;
const RESEAU = "Pas de réseau : la décision n'a pas été enregistrée.";

/** Libellé en minuscule pour le message (« Neuchâtel écarté : trop loin »). */
const raisonCourte = (r: TriageReason) => (r === "autre" ? null : RAISONS.find((x) => x.value === r)?.label.toLowerCase() ?? null);

/** Nom du chantier dans les messages : sa commune, sinon son titre. */
const nomDe = (l: LigneChantier) => l.commune ?? l.titre ?? "Le chantier";

/** Un message propre d'une action du Tri (« Un autre membre vient de… ») à montrer à la place du nôtre ; sinon null. */
function avisDe(message: string | undefined, motsAttendus: string[]) {
  return message && !motsAttendus.some((m) => message.startsWith(m)) ? message : null;
}

type EtatGroupe = {
  groupe: Groupe["groupe"];
  n: number;
  lu: { total: number; chantiers: ChantierDuGroupe[] } | null;
  /** Chantiers décochés : laissés à part, toujours à décider. */
  aPart: Set<string>;
  erreur: string | null;
};

export function Decisions({
  jour,
  entreprises,
  entrepriseChoisie,
  children,
}: {
  jour: string;
  entreprises: EntrepriseCourte[];
  /** Nom court de l'entreprise choisie ; null pour toutes. */
  entrepriseChoisie: string | null;
  children: React.ReactNode;
}) {
  const montrer = useMessage();
  const [enPlace, setEnPlace] = useState<Map<string, EnPlace>>(new Map());
  const [aEcarter, setAEcarter] = useState<{ ligne: LigneChantier; index: number; liste: ListeDecidable; vue: "raisons" | "plus_tard" } | null>(null);
  const [aChanger, setAChanger] = useState<{ ligne: LigneChantier; index: number; liste: ListeDecidable; undo: TriageUndo | null; coches: string[] } | null>(null);
  const [groupe, setGroupe] = useState<EtatGroupe | null>(null);
  const [choixGroupes, setChoixGroupes] = useState<readonly Groupe[] | null>(null);
  const [devis, setDevis] = useState<LigneChantier | null>(null);
  const [enCours, setEnCours] = useState(false);
  const dernierAppui = useRef(0);
  // Message remplacé par la même décision (noms complets arrivés avec la réponse) : son onFin ne retire pas la ligne.
  const remplace = useRef<string | null>(null);

  const parId = useMemo(() => new Map(entreprises.map((e) => [e.id, e])), [entreprises]);
  const noms = useCallback((ids: readonly string[]) => listeNoms(ids.flatMap((id) => (parId.has(id) ? [parId.get(id)!.court] : []))), [parId]);
  const cochees = useCallback((ligne: LigneChantier) => entreprisesCochees(ligne).filter((id) => parId.has(id)), [parId]);

  const poser = useCallback((cle: string, valeur: EnPlace) => setEnPlace((m) => new Map(m).set(cle, valeur)), []);
  // Retire une ligne décidée ; celles posées après elle dans la même liste remontent d'un cran.
  const retirer = useCallback((cle: string) => {
    setEnPlace((m) => {
      const parti = m.get(cle);
      if (!parti) return m;
      const suite = new Map<string, EnPlace>();
      for (const [k, v] of m) if (k !== cle) suite.set(k, v.liste === parti.liste && v.index > parti.index ? { ...v, index: v.index - 1 } : v);
      return suite;
    });
  }, []);
  const affichees = useCallback<Contexte["affichees"]>(
    (lignes, max, liste) => {
      const restes = lignes.filter((l) => !enPlace.has(l.cle));
      const places = [...enPlace.values()].filter((p) => p.liste === liste);
      const resultat: { ligne: LigneChantier; enPlace: EnPlace | null }[] = [];
      let i = 0;
      for (let pos = 0; pos < max; pos++) {
        const ici = places.find((p) => p.index === pos);
        if (ici) resultat.push({ ligne: ici.ligne, enPlace: ici });
        else if (i < restes.length) resultat.push({ ligne: restes[i++], enPlace: null });
      }
      return resultat;
    },
    [enPlace],
  );

  /**
   * Une décision sur un chantier : la ligne passe à son état et le message paraît tout de suite, avec « Annuler » ; l'écriture
   * part en même temps. Échec : la ligne revient et le message le dit. « Annuler » avant la réponse : on attend la réponse, puis
   * on défait ce qui a été écrit. texteFinal : le message quand la réponse arrive (les noms de toutes les entreprises gardées).
   */
  const decider = useCallback(
    (args: {
      ligne: LigneChantier;
      liste: ListeDecidable;
      index: number;
      decision: Decision;
      entreprises: string[];
      texte: string;
      ecrire: () => Promise<TriageResult & { entreprises?: string[] }>;
      motsAttendus: string[];
      texteFinal?: (r: TriageResult & { entreprises?: string[] }) => string | null;
      apresEchec?: (erreur: string) => void;
    }) => {
      const { ligne, liste, index, decision, texte } = args;
      poser(ligne.cle, { ligne, liste, decision, index, entreprises: args.entreprises, undo: null });
      const promesse = args.ecrire().catch((): TriageResult & { entreprises?: string[] } => ({ error: RESEAU }));
      let annule = false;
      // Le message est parti (temps écoulé, autre décision) : la ligne est retirée, la réponse ne la remet pas.
      let parti = false;
      const fin = () => {
        if (remplace.current === ligne.cle) {
          remplace.current = null;
          return;
        }
        parti = true;
        retirer(ligne.cle);
      };
      const annuler = async () => {
        annule = true;
        const r = await promesse;
        // Rien n'a été écrit : rien à défaire.
        if (r.error || !r.undo) {
          retirer(ligne.cle);
          return;
        }
        const res = await undoDecision(r.undo).catch(() => ({ error: "Vérifiez la connexion et réessayez." }));
        if (!res.error) retirer(ligne.cle);
        return res;
      };
      montrer(texte, { annuler, onFin: fin });
      void promesse.then((r) => {
        if (annule) return;
        if (r.error || !r.undo) {
          retirer(ligne.cle);
          const erreur = r.error ?? "Enregistrement impossible : réessayez.";
          if (args.apresEchec) args.apresEchec(erreur);
          else montrer(erreur);
          return;
        }
        if (parti) return;
        const gardees = r.entreprises ?? args.entreprises;
        poser(ligne.cle, { ligne, liste, decision, index, entreprises: gardees, undo: r.undo });
        const final = avisDe(r.message, args.motsAttendus) ?? args.texteFinal?.(r) ?? null;
        if (final && final !== texte) {
          // Même décision, mots plus justes : le message est remplacé, la ligne reste, « Annuler » reste possible.
          remplace.current = ligne.cle;
          montrer(final, { annuler, onFin: fin });
        }
      });
    },
    [montrer, poser, retirer],
  );

  const garderPour = useCallback(
    (ligne: LigneChantier, index: number, liste: ListeDecidable, ids: string[], apresEchec?: (erreur: string) => void) => {
      if (!ligne.projectId) return;
      const projectId = ligne.projectId;
      const offre = ligne.sorte === "appel_offres" ? " : l'offre est à préparer" : "";
      decider({
        ligne,
        liste,
        index,
        decision: "garde",
        entreprises: ids,
        texte: `${nomDe(ligne)} gardé pour ${noms(ids)}${offre}`,
        ecrire: () => garderChantier(projectId, ids),
        motsAttendus: ["Gardé"],

        apresEchec,
      });
    },
    [decider, noms],
  );

  const garder = useCallback<Contexte["garder"]>(
    (ligne, index, liste) => {
      // Double appui : une seule décision part.
      const maintenant = performance.now();
      if (maintenant - dernierAppui.current < ECART_APPUIS_MS || enPlace.has(ligne.cle)) return;
      dernierAppui.current = maintenant;
      const ids = cochees(ligne);
      // Personne n'est coché d'office (cas rare) : on demande pour qui.
      if (ids.length === 0) return setAChanger({ ligne, index, liste, undo: null, coches: [] });
      garderPour(ligne, index, liste, ids);
    },
    [cochees, enPlace, garderPour],
  );

  const changer = useCallback<Contexte["changer"]>(
    (cle) => {
      const p = enPlace.get(cle);
      if (p) setAChanger({ ligne: p.ligne, index: p.index, liste: p.liste, undo: p.undo, coches: p.entreprises });
    },
    [enPlace],
  );

  async function confirmerChangement() {
    if (!aChanger || aChanger.coches.length === 0) return;
    setEnCours(true);
    const { ligne, index, liste, undo, coches } = aChanger;
    if (undo) {
      // Défaire la première décision (son message commun, ses brouillons), puis garder pour les entreprises cochées.
      const res = await undoDecision(undo).catch(() => ({ error: "Vérifiez la connexion et réessayez." }));
      if (res.error) {
        setEnCours(false);
        setAChanger(null);
        montrer(`Changement impossible : ${res.error} La première décision tient.`);
        return;
      }
    }
    setAChanger(null);
    setEnCours(false);
    retirer(ligne.cle);
    garderPour(ligne, index, liste, coches, (erreur) =>
      montrer(undo ? `La première décision a été défaite, mais le chantier n'a pas pu être gardé à nouveau (${erreur}) : il est de nouveau à trier.` : erreur),
    );
  }

  function ecarterPour(raison: TriageReason) {
    if (!aEcarter?.ligne.projectId) return;
    const { ligne, index, liste } = aEcarter;
    const projectId = ligne.projectId!;
    const court = raisonCourte(raison);
    setAEcarter(null);
    decider({
      ligne,
      liste,
      index,
      decision: "ecarte",
      entreprises: [],
      texte: `${nomDe(ligne)} écarté${court ? ` : ${court}` : ""}`,
      ecrire: () => discardProject(projectId, raison),
      motsAttendus: ["Écarté"],
    });
  }

  function plusTard(choix: { until?: string; permit?: boolean }, quand: string) {
    if (!aEcarter?.ligne.projectId) return;
    const { ligne, index, liste } = aEcarter;
    const projectId = ligne.projectId!;
    setAEcarter(null);
    decider({
      ligne,
      liste,
      index,
      decision: "plus_tard",
      entreprises: [],
      texte: `${nomDe(ligne)} : à revoir ${quand}`,
      ecrire: () => snoozeProject(projectId, choix),
      motsAttendus: ["Plus tard"],
    });
  }

  const ouvrirGroupe = useCallback((g: Groupe["groupe"], n: number) => {
    setGroupe({ groupe: g, n, lu: null, aPart: new Set(), erreur: null });
    void lireGroupe(g)
      .catch(() => ({ error: "Lecture impossible. Vérifiez la connexion et réessayez." }) as const)
      .then((r) => {
        setGroupe((avant) => {
          if (!avant || avant.groupe !== g) return avant;
          if ("error" in r && r.error) return { ...avant, erreur: r.error };
          const ok = r as { total: number; chantiers: ChantierDuGroupe[] };
          return { ...avant, lu: { total: ok.total, chantiers: ok.chantiers } };
        });
      });
  }, []);

  const mettreDeCote = useCallback<Contexte["mettreDeCote"]>(
    (groupes) => {
      if (groupes.length === 1) ouvrirGroupe(groupes[0].groupe, groupes[0].n);
      else if (groupes.length > 1) setChoixGroupes(groupes);
    },
    [ouvrirGroupe],
  );

  async function confirmerGroupe() {
    if (!groupe?.lu) return;
    const vises = groupe.lu.chantiers.filter((c) => !groupe.aPart.has(c.projectId));
    if (vises.length === 0) return;
    const aPart = groupe.lu.chantiers.length - vises.length;
    setEnCours(true);
    const g = groupe.groupe;
    const r = await decideLiasse(g, vises.map((c) => c.projectId)).catch(
      () => ({ error: "Vérifiez la connexion et réessayez." }) as { error: string; liasse?: string; n?: number; message?: string },
    );
    setEnCours(false);
    setGroupe(null);
    if (r.error) return montrer(`Mise de côté impossible : ${r.error}`);
    const n = r.n ?? 0;
    const liasse = r.liasse;
    const s = n > 1 ? "s" : "";
    const fait = n === 0 ? "Rien n'a été mis de côté : ces chantiers ont été décidés entre-temps." : g === "autre_metier" ? `${n} chantier${s} écarté${s}` : `${n} chantier${s} mis de côté`;
    const reste = aPart > 0 ? ` ; ${aPart} laissé${aPart > 1 ? "s" : ""} à part, toujours à décider` : "";
    montrer(
      `${fait}${reste}`,
      liasse
        ? {
            annuler: async () => {
              const res = await undoLiasse(liasse);
              if (res.error) return res;
              const k = res.n ?? 0;
              montrer(k === 0 ? "Rien n'est revenu : ces chantiers ont été décidés depuis." : `${k} chantier${k > 1 ? "s reviennent" : " revient"} à trier.`);
            },
          }
        : undefined,
    );
  }

  async function confirmerNePasEnvoyer() {
    if (!devis?.quoteId) return;
    const quoteId = devis.quoteId;
    const qui = nomClient(devis.client);
    setEnCours(true);
    const r = await dismissReadyQuote(quoteId).catch(() => ({ error: "Vérifiez la connexion et réessayez." }) as { error: string; avant?: string | null });
    setEnCours(false);
    setDevis(null);
    if (r.error) return montrer(`Impossible : ${r.error}`);
    const avant = r.avant ?? null;
    montrer(qui ? `Devis de ${qui} : ne sera pas envoyé` : "Devis : ne sera pas envoyé", {
      annuler: async () => {
        const res = await undoDismissReadyQuote(quoteId, avant);
        if (res.error) return res;
      },
    });
  }

  const valeur = useMemo<Contexte>(
    () => ({
      affichees,
      garder,
      ecarter: (ligne, index, liste) => setAEcarter({ ligne, index, liste, vue: "raisons" }),
      changer,
      mettreDeCote,
      nePasEnvoyer: (ligne) => setDevis(ligne),
      noms,
      cochees,
    }),
    [affichees, garder, changer, mettreDeCote, noms, cochees],
  );

  const l = aEcarter?.ligne;
  const demain = ajouterJours(jour, 1);
  const dans180 = ajouterJours(jour, 180);
  const permis = l?.canton === "VD" && l.sorte === "enquete";
  const finEnquete = l?.finEnquete && l.finEnquete >= demain && l.finEnquete <= dans180 ? l.finEnquete : null;
  const avisPartage = entrepriseChoisie ? "La décision vaut pour toutes les entreprises du groupe." : null;
  const dansUneSemaine = ajouterJours(jour, 7);
  const dansUnMois = ajouterJours(jour, 30);

  return (
    <Contexte value={valeur}>
      {children}

      <Panneau
        ouvert={Boolean(aEcarter && aEcarter.vue === "raisons")}
        onFermer={() => setAEcarter(null)}
        titre={l ? `Écarter ${nomDe(l)} ?` : "Écarter ?"}
        intro={avisPartage ? `La raison aide à mieux trier les prochains. ${avisPartage}` : "La raison aide à mieux trier les prochains."}
      >
        <div className="flex flex-col gap-1">
          {RAISONS.filter((r) => !r.offreSeulement || l?.sorte === "appel_offres").map((r) => (
            <Option key={r.value} icone={X} titre={r.label} onClick={() => ecarterPour(r.value)} />
          ))}
        </div>
        <Bouton variante="secondaire" large icone={History} className="mt-4" onClick={() => setAEcarter((a) => (a ? { ...a, vue: "plus_tard" } : a))}>
          Plutôt le revoir plus tard
        </Bouton>
      </Panneau>

      <Panneau
        ouvert={Boolean(aEcarter && aEcarter.vue === "plus_tard")}
        onFermer={() => setAEcarter(null)}
        titre={l ? `Revoir ${nomDe(l)} quand ?` : "Revoir quand ?"}
        intro={avisPartage ? `Il revient dans « À trier » ce jour-là. ${avisPartage}` : "Il revient dans « À trier » ce jour-là."}
      >
        <div className="flex flex-col gap-1">
          <Option
            icone={CalendarClock}
            titre="Dans une semaine"
            detail={majuscule(jourLong(dansUneSemaine) ?? "")}
            onClick={() => plusTard({ until: dansUneSemaine }, `le ${jourLong(dansUneSemaine)}`)}
          />
          {finEnquete && jourLong(finEnquete) && (
            <Option icone={CalendarClock} titre="À la fin de l'enquête" detail={majuscule(jourLong(finEnquete)!)} onClick={() => plusTard({ until: finEnquete }, `le ${jourLong(finEnquete)}`)} />
          )}
          {permis && <Option icone={CalendarClock} titre="Quand le permis est délivré" detail="Il revient à trier ce jour-là" onClick={() => plusTard({ permit: true }, "au permis délivré")} />}
          {!finEnquete && !permis && (
            <Option icone={CalendarClock} titre="Dans un mois" detail={majuscule(jourLong(dansUnMois) ?? "")} onClick={() => plusTard({ until: dansUnMois }, `le ${jourLong(dansUnMois)}`)} />
          )}
        </div>
      </Panneau>

      <Panneau
        ouvert={Boolean(aChanger)}
        onFermer={() => setAChanger(null)}
        verrouille={enCours}
        titre={aChanger ? `Garder ${nomDe(aChanger.ligne)} pour` : "Garder pour"}
        intro="Cochez les entreprises qui écriront pour ce chantier."
      >
        <div className="flex flex-col gap-1">
          {entreprises.map((e) => {
            const coche = Boolean(aChanger?.coches.includes(e.id));
            const raison = raisonDe(aChanger?.ligne, e.id);
            return (
              <OptionCase
                key={e.id}
                icone={iconeDuMetier(e.material)}
                titre={e.court}
                detail={raison.texte}
                // Une entreprise qui a déjà écrit pour ce chantier ne se coche pas (keepProject ne lui fait pas écrire deux fois).
                disabled={raison.bloquee && !coche}
                coche={coche}
                onBasculer={() => setAChanger((a) => (a ? { ...a, coches: coche ? a.coches.filter((id) => id !== e.id) : [...a.coches, e.id] } : a))}
              />
            );
          })}
        </div>
        <Bouton large className="mt-4" enCours={enCours} disabled={!aChanger || aChanger.coches.length === 0} onClick={() => void confirmerChangement()}>
          {aChanger && aChanger.coches.length > 0 ? `Garder pour ${noms(aChanger.coches)}` : "Choisissez au moins une entreprise"}
        </Bouton>
      </Panneau>

      <Panneau
        ouvert={Boolean(choixGroupes)}
        onFermer={() => setChoixGroupes(null)}
        titre="Mettre de côté"
        intro="Ces chantiers ne demandent pas de décision un par un. Choisissez lesquels."
      >
        <div className="flex flex-col gap-1">
          {choixGroupes?.map((g) => (
            <Option
              key={g.groupe}
              icone={Layers}
              titre={`${g.n} chantier${g.n > 1 ? "s" : ""} : ${MOTS_GROUPE[g.groupe].court}`}
              detail={g.groupe === "autre_metier" ? "Écartés : pas notre métier" : "Reviendront à trier plus tard"}
              onClick={() => {
                setChoixGroupes(null);
                ouvrirGroupe(g.groupe, g.n);
              }}
            />
          ))}
        </div>
      </Panneau>

      <PanneauGroupe
        etat={groupe}
        enCours={enCours}
        onFermer={() => setGroupe(null)}
        onBasculer={(id) =>
          setGroupe((g) => {
            if (!g) return g;
            const aPart = new Set(g.aPart);
            if (aPart.has(id)) aPart.delete(id);
            else aPart.add(id);
            return { ...g, aPart };
          })
        }
        onConfirmer={() => void confirmerGroupe()}
      />

      <Panneau
        ouvert={Boolean(devis)}
        onFermer={() => setDevis(null)}
        verrouille={enCours}
        titre={devis && nomClient(devis.client) ? `Ne pas envoyer le devis de ${nomClient(devis.client)} ?` : "Ne pas envoyer ce devis ?"}
        intro="Il ne sera plus proposé chaque matin et ne comptera pas dans le suivi. Vous pourrez toujours l'envoyer plus tard depuis sa fiche."
      >
        <Bouton large icone={FileX} enCours={enCours} onClick={() => void confirmerNePasEnvoyer()}>
          Ne pas l&apos;envoyer
        </Bouton>
      </Panneau>
    </Contexte>
  );
}

/**
 * Ce que « Changer » dit d'une entreprise (chantiers_page) : pourquoi elle n'est pas cochée d'office (« Lot d'une autre
 * entreprise », « Déjà contacté par elle »), sinon sa pertinence (« Très pertinent »). bloquee : elle a déjà écrit.
 */
function raisonDe(ligne: LigneChantier | undefined, id: string): { texte: string | undefined; bloquee: boolean } {
  const e = ligne?.entreprisesChantier.find((x) => x.id === id);
  if (!e) return { texte: undefined, bloquee: false };
  if (e.nonCochee && e.nonCochee !== "peu_pertinente") return { texte: NON_COCHEES[e.nonCochee], bloquee: e.nonCochee === "deja_envoye" };
  return { texte: e.pertinence ? PERTINENCES[e.pertinence] : undefined, bloquee: false };
}

/** Ce qui arrivera aux chantiers mis de côté, vrai selon le canton (decide_liasse : le permis ne se suit que pour Vaud). */
function retour(groupe: Groupe["groupe"], chantiers: readonly ChantierDuGroupe[]) {
  if (groupe === "autre_metier") return "Ils seront écartés : pas notre métier.";
  const vaud = chantiers.filter((c) => c.canton === "VD" && c.sorte === "enquete").length;
  if (vaud === chantiers.length) return "Ils reviendront à trier quand le permis sera délivré, au plus tard 60 jours après la fin de l'enquête.";
  if (vaud === 0) return "Ils reviendront à trier 60 jours après la fin de l'enquête.";
  return "Ceux de Vaud reviendront à trier quand le permis sera délivré ; les autres, 60 jours après la fin de l'enquête.";
}

function PanneauGroupe({
  etat,
  enCours,
  onFermer,
  onBasculer,
  onConfirmer,
}: {
  etat: EtatGroupe | null;
  enCours: boolean;
  onFermer: () => void;
  onBasculer: (projectId: string) => void;
  onConfirmer: () => void;
}) {
  const chantiers = etat?.lu?.chantiers ?? [];
  // Le nombre du panneau est celui de sa lecture (le groupe a pu bouger depuis l'affichage de la page).
  const n = etat?.lu ? chantiers.length : (etat?.n ?? 0);
  const vises = chantiers.filter((c) => !etat?.aPart.has(c.projectId)).length;
  const mots = etat ? MOTS_GROUPE[etat.groupe] : null;
  const titre = etat ? `${n} chantier${n > 1 ? "s" : ""} : ${mots!.court}` : "";
  const ou = etat?.groupe === "autre_metier" ? "« Écartés »" : "« Plus tard »";
  const bouton = !etat || vises === 0 ? "Cochez au moins un chantier" : etat.groupe === "autre_metier" ? (vises === 1 ? "Écarter ce chantier" : `Écarter ces ${vises} chantiers`) : vises === 1 ? "Le mettre de côté" : `Mettre ces ${vises} chantiers de côté`;
  return (
    <Panneau
      ouvert={Boolean(etat)}
      onFermer={onFermer}
      verrouille={enCours}
      titre={titre}
      intro={etat?.lu ? `${retour(etat.groupe, chantiers)} Les plus gros sont en tête : décochez ceux que vous voulez garder à part.` : undefined}
    >
      {etat?.erreur ? (
        <p className="px-1 text-courant text-erreur">{etat.erreur}</p>
      ) : !etat?.lu ? (
        <p className="px-1 py-6 text-center text-courant text-encre-2">Lecture des chantiers…</p>
      ) : chantiers.length === 0 ? (
        <p className="px-1 text-courant text-encre-2">Ces chantiers ont été décidés entre-temps : il n&apos;y a plus rien à mettre de côté.</p>
      ) : (
        <>
          <div role="group" aria-label="Chantiers à mettre de côté" className="flex flex-col gap-0.5">
            {chantiers.map((c) => {
              const coche = !etat.aPart.has(c.projectId);
              return (
                <button
                  key={c.projectId}
                  type="button"
                  role="checkbox"
                  aria-checked={coche}
                  onClick={() => onBasculer(c.projectId)}
                  className="flex min-h-14 w-full items-start gap-3 rounded-champ px-1.5 py-2 text-left hover:bg-carte-2"
                >
                  <span
                    aria-hidden
                    className={
                      coche
                        ? "mt-0.5 grid size-7 shrink-0 place-items-center rounded-[8px] bg-action text-sur-action [&_svg]:size-4 [&_svg]:stroke-[3]"
                        : "mt-0.5 size-7 shrink-0 rounded-[8px] shadow-[inset_0_0_0_2px_var(--filet)]"
                    }
                  >
                    {coche && <Check />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-courant font-semibold">
                      {c.commune ?? "Sans commune"}
                      {c.logements ? (
                        <span className="ml-2 inline-block rounded-full bg-presse-fond px-2 text-second font-bold text-presse">{`${c.logements} logement${c.logements > 1 ? "s" : ""}`}</span>
                      ) : (
                        c.taille === "grand" && <span className="ml-2 inline-block rounded-full bg-presse-fond px-2 text-second font-bold text-presse">Gros chantier</span>
                      )}
                    </span>
                    {c.titre && <span className="block text-second text-encre-2">{c.titre}</span>}
                  </span>
                </button>
              );
            })}
          </div>
          {etat.lu.total > chantiers.length && (
            <p className="mt-2 px-1 text-second text-encre-2">{`${etat.lu.total - chantiers.length} de plus resteront pour une prochaine fois (300 au plus d'un coup).`}</p>
          )}
          <p className="mt-3 px-1 text-second text-encre-2">{`Vous les retrouverez dans Projets, ${ou}. « Annuler » juste après, ou cette liste dans Projets, les remet à trier.`}</p>
        </>
      )}
      <Bouton large icone={Layers} className="mt-4" enCours={enCours} disabled={!etat?.lu || vises === 0} onClick={onConfirmer}>
        {bouton}
      </Bouton>
    </Panneau>
  );
}
