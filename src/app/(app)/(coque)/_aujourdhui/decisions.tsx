"use client";

import { CalendarClock, History, Layers, X } from "lucide-react";
import type { Material } from "@/brand/material";
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { ajouterJours, jourLong, listeNoms, majuscule } from "@/chantiers/aujourdhui";
import type { LigneChantier } from "@/chantiers/rail";
import { Bouton } from "@/kit/bouton";
import { iconeDuMetier } from "@/kit/icone-entreprise";
import { useMessage } from "@/kit/message";
import { Option, OptionCase, Panneau } from "@/kit/panneau";
import { discardProject, decideLiasse, keepProject, snoozeProject, undoDecision, undoLiasse, type TriageReason, type TriageUndo } from "../tri/actions";
import { lireGroupe, type ChantierDuGroupe } from "./actions";

// Décisions de l'écran Aujourd'hui, partagées par la carte « À trier » du téléphone et la colonne « Nouveaux » de l'ordinateur
// (les deux sont rendues, une seule est visible) : un seul état, un seul jeu de panneaux.
//
// Règles du kit (src/kit/message.tsx) : la décision s'écrit en base au moment du geste, par les actions du Tri ; « Annuler »
// la défait par une action serveur (undoDecision, undoLiasse) ; onFin ne sert qu'à retirer la ligne restée en place. Chaque
// action du Tri rafraîchit la page (revalidatePath) : la phrase et les nombres suivent la décision tout de suite ; la ligne
// décidée, elle, reste à sa place, avec son état, tant que le message est là.

export type EntrepriseCourte = { id: string; court: string; material: Material };

type Decision = "garde" | "ecarte" | "plus_tard";
/** Un groupe à mettre de côté en bloc (chiffres.groupes) : ceux que decide_liasse vise. */
export type Groupe = { groupe: "autre_metier" | "sans_contact"; n: number };
type EnPlace = { ligne: LigneChantier; decision: Decision; index: number; entreprises: string[]; undo: TriageUndo | null };

type Contexte = {
  /** Lignes à montrer : celles de la lecture, avec les lignes décidées restées à leur place. */
  affichees: (lignes: readonly LigneChantier[], max: number) => { ligne: LigneChantier; enPlace: EnPlace | null }[];
  garder: (ligne: LigneChantier, index: number) => void;
  ecarter: (ligne: LigneChantier, index: number) => void;
  changer: (cle: string) => void;
  /** Un seul groupe : son panneau ; plusieurs : d'abord le choix du groupe. */
  mettreDeCote: (groupes: readonly Groupe[]) => void;
  noms: (ids: readonly string[]) => string;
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

/** Libellé en minuscule pour le message (« Neuchâtel écarté : trop loin »). */
const raisonCourte = (r: TriageReason) => (r === "autre" ? null : RAISONS.find((x) => x.value === r)?.label.toLowerCase() ?? null);

/** Nom du chantier dans les messages : sa commune, sinon son titre. */
const nomDe = (l: LigneChantier) => l.commune ?? l.titre ?? "Le chantier";

/** Un message propre d'une action du Tri (« Un autre membre vient de… ») à montrer à la place du nôtre ; sinon null. */
function avisDe(message: string | undefined, motsAttendus: string[]) {
  return message && !motsAttendus.some((m) => message.startsWith(m)) ? message : null;
}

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
  const [aEcarter, setAEcarter] = useState<{ ligne: LigneChantier; index: number; vue: "raisons" | "plus_tard" } | null>(null);
  const [aChanger, setAChanger] = useState<{ ligne: LigneChantier; index: number; undo: TriageUndo | null; coches: string[] } | null>(null);
  const [groupe, setGroupe] = useState<{ groupe: "autre_metier" | "sans_contact"; n: number; lu: { total: number; chantiers: ChantierDuGroupe[] } | null; erreur: string | null } | null>(null);
  const [enCours, setEnCours] = useState(false);

  const parId = useMemo(() => new Map(entreprises.map((e) => [e.id, e])), [entreprises]);
  const noms = useCallback((ids: readonly string[]) => listeNoms(ids.flatMap((id) => (parId.has(id) ? [parId.get(id)!.court] : []))), [parId]);

  const poser = useCallback((cle: string, valeur: EnPlace) => setEnPlace((m) => new Map(m).set(cle, valeur)), []);
  // Retire une ligne décidée ; celles posées après elle remontent d'un cran (rien ne saute de deux places).
  const retirer = useCallback((cle: string) => {
    setEnPlace((m) => {
      const parti = m.get(cle);
      if (!parti) return m;
      const suite = new Map<string, EnPlace>();
      for (const [k, v] of m) if (k !== cle) suite.set(k, v.index > parti.index ? { ...v, index: v.index - 1 } : v);
      return suite;
    });
  }, []);

  const affichees = useCallback<Contexte["affichees"]>(
    (lignes, max) => {
      const restes = lignes.filter((l) => !enPlace.has(l.cle));
      const places = [...enPlace.values()];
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

  /** Garde pour ces entreprises, montre le message avec « Annuler » ; rend false si l'écriture a échoué. */
  const garderPour = useCallback(
    async (ligne: LigneChantier, index: number, ids: string[]) => {
      if (!ligne.projectId) return false;
      poser(ligne.cle, { ligne, decision: "garde", index, entreprises: ids, undo: null });
      let r: Awaited<ReturnType<typeof keepProject>>;
      try {
        r = await keepProject(ligne.projectId, ids);
      } catch {
        r = { error: "Enregistrement impossible. Vérifiez la connexion et réessayez." };
      }
      if (r.error || !r.undo) {
        retirer(ligne.cle);
        montrer(r.error ?? "Enregistrement impossible : réessayez.");
        return false;
      }
      const undo = r.undo;
      poser(ligne.cle, { ligne, decision: "garde", index, entreprises: ids, undo });
      const suite = r.tender ? " : l'offre est à préparer" : "";
      montrer(avisDe(r.message, ["Gardé"]) ?? `${nomDe(ligne)} gardé pour ${noms(ids)}${suite}`, {
        annuler: async () => {
          const res = await undoDecision(undo);
          if (!res.error) retirer(ligne.cle);
          return res;
        },
        onFin: () => retirer(ligne.cle),
      });
      return true;
    },
    [montrer, noms, poser, retirer],
  );

  const garder = useCallback<Contexte["garder"]>(
    (ligne, index) => {
      const ids = ligne.entreprises.filter((id) => parId.has(id));
      // Personne n'est désigné (cas rare) : on demande pour qui.
      if (ids.length === 0) return setAChanger({ ligne, index, undo: null, coches: [] });
      void garderPour(ligne, index, ids);
    },
    [garderPour, parId],
  );

  const changer = useCallback<Contexte["changer"]>(
    (cle) => {
      const p = enPlace.get(cle);
      if (p) setAChanger({ ligne: p.ligne, index: p.index, undo: p.undo, coches: p.entreprises });
    },
    [enPlace],
  );

  async function confirmerChangement() {
    if (!aChanger || aChanger.coches.length === 0) return;
    setEnCours(true);
    const { ligne, index, undo, coches } = aChanger;
    if (undo) {
      // Défaire la première décision (son message commun, ses brouillons), puis garder pour les entreprises choisies.
      const res = await undoDecision(undo).catch(() => ({ error: "Vérifiez la connexion et réessayez." }));
      if (res.error) {
        setEnCours(false);
        setAChanger(null);
        montrer(`Changement impossible : ${res.error}`);
        return;
      }
    }
    setAChanger(null);
    setEnCours(false);
    await garderPour(ligne, index, coches);
  }

  async function decider(ligne: LigneChantier, index: number, decision: "ecarte" | "plus_tard", ecrire: () => ReturnType<typeof discardProject>, texte: string, mots: string[]) {
    setAEcarter(null);
    poser(ligne.cle, { ligne, decision, index, entreprises: [], undo: null });
    let r: Awaited<ReturnType<typeof discardProject>>;
    try {
      r = await ecrire();
    } catch {
      r = { error: "Enregistrement impossible. Vérifiez la connexion et réessayez." };
    }
    if (r.error || !r.undo) {
      retirer(ligne.cle);
      montrer(r.error ?? "Enregistrement impossible : réessayez.");
      return;
    }
    const undo = r.undo;
    poser(ligne.cle, { ligne, decision, index, entreprises: [], undo });
    montrer(avisDe(r.message, mots) ?? texte, {
      annuler: async () => {
        const res = await undoDecision(undo);
        if (!res.error) retirer(ligne.cle);
        return res;
      },
      onFin: () => retirer(ligne.cle),
    });
  }

  function ecarterPour(raison: TriageReason) {
    if (!aEcarter?.ligne.projectId) return;
    const { ligne, index } = aEcarter;
    const court = raisonCourte(raison);
    void decider(ligne, index, "ecarte", () => discardProject(ligne.projectId!, raison), `${nomDe(ligne)} écarté${court ? ` : ${court}` : ""}`, ["Écarté"]);
  }

  function plusTard(choix: { until?: string; permit?: boolean }, quand: string) {
    if (!aEcarter?.ligne.projectId) return;
    const { ligne, index } = aEcarter;
    void decider(ligne, index, "plus_tard", () => snoozeProject(ligne.projectId!, choix), `${nomDe(ligne)} : à revoir ${quand}`, ["Plus tard"]);
  }

  const [choixGroupes, setChoixGroupes] = useState<readonly Groupe[] | null>(null);

  const ouvrirGroupe = useCallback((g: Groupe["groupe"], n: number) => {
    setGroupe({ groupe: g, n, lu: null, erreur: null });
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
    if (!groupe?.lu || groupe.lu.chantiers.length === 0) return;
    setEnCours(true);
    const { groupe: g, lu } = groupe;
    const r = await decideLiasse(g, lu.chantiers.map((c) => c.projectId)).catch(() => ({ error: "Vérifiez la connexion et réessayez." }) as { error: string; liasse?: string; n?: number; message?: string });
    setEnCours(false);
    setGroupe(null);
    if (r.error) return montrer(`Mise de côté impossible : ${r.error}`);
    const n = r.n ?? 0;
    const liasse = r.liasse;
    const s = n > 1 ? "s" : "";
    const texte = n === 0 ? "Rien n'a été mis de côté : ces chantiers ont été décidés entre-temps." : g === "autre_metier" ? `${n} chantier${s} écarté${s}` : `${n} chantier${s} mis de côté`;
    montrer(texte, liasse ? {
      annuler: async () => {
        const res = await undoLiasse(liasse);
        if (res.error) return res;
        const k = res.n ?? 0;
        montrer(k === 0 ? "Rien n'est revenu : ces chantiers ont été décidés depuis." : `${k} chantier${k > 1 ? "s reviennent" : " revient"} à trier.`);
      },
    } : undefined);
  }

  const valeur = useMemo<Contexte>(
    () => ({ affichees, garder, ecarter: (ligne, index) => setAEcarter({ ligne, index, vue: "raisons" }), changer, mettreDeCote, noms }),
    [affichees, garder, changer, mettreDeCote, noms],
  );

  const l = aEcarter?.ligne;
  const demain = ajouterJours(jour, 1);
  const dans180 = ajouterJours(jour, 180);
  const permis = l?.canton === "VD" && l.sorte === "enquete";
  const finEnquete = l?.finEnquete && l.finEnquete >= demain && l.finEnquete <= dans180 ? l.finEnquete : null;
  const avisPartage = entrepriseChoisie ? "La décision vaut pour toutes les entreprises du groupe." : null;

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
          {RAISONS.filter((r) => !r.offreSeulement || l?.sorte === "appel_offres").map((r, i) => (
            <Option key={r.value} icone={X} titre={r.label} onClick={() => ecarterPour(r.value)} data-autofocus={i === 0 ? true : undefined} />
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
            detail={majuscule(jourLong(ajouterJours(jour, 7)))}
            onClick={() => plusTard({ until: ajouterJours(jour, 7) }, `le ${jourLong(ajouterJours(jour, 7))}`)}
            data-autofocus
          />
          {finEnquete && (
            <Option icone={CalendarClock} titre="À la fin de l'enquête" detail={majuscule(jourLong(finEnquete))} onClick={() => plusTard({ until: finEnquete }, `le ${jourLong(finEnquete)}`)} />
          )}
          {permis && <Option icone={CalendarClock} titre="Quand le permis est délivré" detail="Il revient à trier ce jour-là" onClick={() => plusTard({ permit: true }, "au permis délivré")} />}
          {!finEnquete && !permis && (
            <Option icone={CalendarClock} titre="Dans un mois" detail={majuscule(jourLong(ajouterJours(jour, 30)))} onClick={() => plusTard({ until: ajouterJours(jour, 30) }, `le ${jourLong(ajouterJours(jour, 30))}`)} />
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
            return (
              <OptionCase
                key={e.id}
                icone={iconeDuMetier(e.material)}
                titre={e.court}
                detail={aChanger?.ligne.entreprises.includes(e.id) ? "Concernée par ce chantier" : undefined}
                coche={coche}
                onBasculer={() =>
                  setAChanger((a) => (a ? { ...a, coches: coche ? a.coches.filter((id) => id !== e.id) : [...a.coches, e.id] } : a))
                }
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
        intro="Deux sortes de chantiers ne demandent pas de décision un par un. Choisissez laquelle."
      >
        <div className="flex flex-col gap-1">
          {choixGroupes?.map((g, i) => (
            <Option
              key={g.groupe}
              icone={Layers}
              titre={GROUPES_TEXTE[g.groupe].titre(g.n)}
              detail={GROUPES_TEXTE[g.groupe].detail}
              data-autofocus={i === 0 ? true : undefined}
              onClick={() => {
                setChoixGroupes(null);
                ouvrirGroupe(g.groupe, g.n);
              }}
            />
          ))}
        </div>
      </Panneau>

      <PanneauGroupe etat={groupe} enCours={enCours} onFermer={() => setGroupe(null)} onConfirmer={() => void confirmerGroupe()} />
    </Contexte>
  );
}

const GROUPES_TEXTE = {
  sans_contact: {
    titre: (n: number) => `${n} chantier${n > 1 ? "s" : ""} sans personne à joindre`,
    intro: (n: number) =>
      n === 1
        ? "Ni auteur des plans, ni adresse, ni e-mail publiés. Il reviendra à trier quand le permis sera délivré, au plus tard 60 jours après la fin de l'enquête."
        : "Ni auteur des plans, ni adresse, ni e-mail publiés. Ils reviendront à trier quand le permis sera délivré, au plus tard 60 jours après la fin de l'enquête.",
    detail: "Ils reviendront quand le permis sera délivré",
    bouton: (n: number) => (n === 1 ? "Le mettre de côté" : `Mettre les ${n} de côté`),
  },
  autre_metier: {
    titre: (n: number) => `${n} appel${n > 1 ? "s" : ""} d'offres d'un autre métier`,
    intro: (n: number) =>
      n === 1 ? "Son lot n'est pas celui de vos entreprises. Il sera écarté : pas notre métier." : "Leurs lots ne sont pas ceux de vos entreprises. Ils seront écartés : pas notre métier.",
    detail: "Ils seront écartés : pas notre métier",
    bouton: (n: number) => (n === 1 ? "L'écarter" : `Écarter les ${n}`),
  },
} as const;

function PanneauGroupe({
  etat,
  enCours,
  onFermer,
  onConfirmer,
}: {
  etat: { groupe: "autre_metier" | "sans_contact"; n: number; lu: { total: number; chantiers: ChantierDuGroupe[] } | null; erreur: string | null } | null;
  enCours: boolean;
  onFermer: () => void;
  onConfirmer: () => void;
}) {
  const t = etat ? GROUPES_TEXTE[etat.groupe] : null;
  // Le nombre du panneau est celui de sa lecture (le groupe a pu bouger depuis l'affichage de la page).
  const n = etat?.lu ? etat.lu.chantiers.length : (etat?.n ?? 0);
  const premiers = etat?.lu?.chantiers.slice(0, 4) ?? [];
  const autres = n - premiers.length;
  return (
    <Panneau ouvert={Boolean(etat)} onFermer={onFermer} verrouille={enCours} titre={t ? t.titre(n) : ""} intro={t?.intro(n)}>
      {etat?.erreur ? (
        <p className="px-1 text-courant text-erreur">{etat.erreur}</p>
      ) : !etat?.lu ? (
        <p className="px-1 py-6 text-center text-courant text-encre-2">Lecture des chantiers…</p>
      ) : etat.lu.chantiers.length === 0 ? (
        <p className="px-1 text-courant text-encre-2">Ces chantiers ont été décidés entre-temps : il n&apos;y a plus rien à mettre de côté.</p>
      ) : (
        <div className="rounded-tuile bg-carte-2 px-4 py-3">
          <ul className="flex flex-col gap-2.5">
            {premiers.map((c) => (
              <li key={c.projectId} className="min-w-0">
                <span className="block text-courant font-semibold">{c.commune ?? "Sans commune"}</span>
                {c.titre && <span className="block truncate text-second text-encre-2">{c.titre}</span>}
              </li>
            ))}
          </ul>
          {autres > 0 && <p className="mt-2.5 text-second text-encre-2">{`Et ${autres} autre${autres > 1 ? "s" : ""}.`}</p>}
          {etat.lu.total > etat.lu.chantiers.length && (
            <p className="mt-1 text-second text-encre-2">{`${etat.lu.total - etat.lu.chantiers.length} de plus resteront pour une prochaine fois (300 au plus d'un coup).`}</p>
          )}
        </div>
      )}
      <Bouton large icone={Layers} className="mt-4" enCours={enCours} disabled={!etat?.lu || etat.lu.chantiers.length === 0} onClick={onConfirmer}>
        {t ? t.bouton(n) : "Mettre de côté"}
      </Bouton>
    </Panneau>
  );
}
