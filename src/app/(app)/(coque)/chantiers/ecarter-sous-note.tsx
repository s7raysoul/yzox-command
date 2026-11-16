"use client";

import { FileX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { Bouton } from "@/kit/bouton";
import { cn } from "@/kit/cn";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import type { Compte } from "@/triage/sous-note";
import { annulerEcartSousNote, compterEcartSousNote, ecarterSousNoteAction } from "../../_decisions/sous-note-actions";

// « Écarter les avis notés 2 ou moins… » (lot 13, étape 2) : pour l'entreprise choisie en haut seulement. Le panneau dit
// d'abord combien d'avis, par note, et combien de lettres en préparation seraient mises de côté ; le bouton écarte exactement
// cet ensemble (empreinte du compte) ; si la liste a changé entre-temps, il le dit et relit le nombre. Après : un message
// « 654 avis écartés pour Carrelage · Annuler », qui reste 20 secondes ; le geste s'annule aussi depuis Autres listes › Écartés.

export type EntrepriseDuGeste = { id: string; nom: string; court: string };

/** Les seuils, dits comme le patron les lit : « notés 2 ou moins » = sous 3. */
const SEUILS = [
  { note: 1, texte: "0" },
  { note: 2, texte: "1 ou moins" },
  { note: 3, texte: "2 ou moins" },
  { note: 4, texte: "3 ou moins" },
  { note: 5, texte: "4 ou moins" },
] as const;

/** « notés 2 ou moins » pour le seuil 3 ; « notés 0 » pour le seuil 1. */
export function texteSeuil(note: number) {
  return note === 1 ? "notés 0" : `notés ${note - 1} ou moins`;
}

/** « 387 notés 0, 248 notés 1, 19 notés 2 » (les notes sans avis ne sont pas dites). */
export function repartition(parNote: Record<string, number>) {
  return Object.entries(parNote)
    .filter(([, n]) => n > 0)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([k, n]) => `${n} noté${n > 1 ? "s" : ""} ${k}`)
    .join(", ");
}

export function EcarterSousNote({ choisie }: { choisie: EntrepriseDuGeste | null }) {
  const router = useRouter();
  const montrer = useMessage();
  const [ouvert, setOuvert] = useState(false);
  const [seuil, setSeuil] = useState(3);
  const [compte, setCompte] = useState<Compte | null>(null);
  const [lecture, setLecture] = useState(false);
  const [ecriture, setEcriture] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const compter = useCallback(
    async (note: number, avis: string | null = null) => {
      if (!choisie) return;
      setLecture(true);
      setCompte(null);
      setErreur(avis);
      const r = await compterEcartSousNote(choisie.id, note).catch(() => ({ ok: false as const, error: "La lecture n'a pas abouti : réessayez.", code: null }));
      setLecture(false);
      if (r.ok) setCompte(r);
      else setErreur(r.error);
    },
    [choisie],
  );

  function ouvrir() {
    setOuvert(true);
    void compter(seuil);
  }

  function choisirSeuil(note: number) {
    setSeuil(note);
    void compter(note);
  }

  async function ecarter() {
    if (!choisie || !compte) return;
    setEcriture(true);
    setErreur(null);
    const r = await ecarterSousNoteAction(choisie.id, compte.note, compte.empreinte).catch(() => ({ ok: false as const, error: "La réponse n'est pas arrivée : rechargez la page avant de recommencer.", code: null }));
    setEcriture(false);
    if (!r.ok) {
      // La liste a changé entre le compte et le clic : on le dit, et le panneau relit le nombre (rien n'a été écarté).
      if ("listeChangee" in r && r.listeChangee) return void compter(compte.note, r.error);
      return setErreur(r.error);
    }
    setOuvert(false);
    setCompte(null);
    router.refresh();
    if (!r.geste || r.n === 0) return montrer(`Rien à écarter pour ${choisie.court} : aucun avis ${texteSeuil(r.note)}.`);
    const geste = r.geste;
    montrer(`${r.n} avis écarté${r.n > 1 ? "s" : ""} pour ${choisie.court}`, {
      duree: 20_000,
      annuler: async () => {
        const a = await annulerEcartSousNote(geste);
        router.refresh();
        return a.error ? { error: a.error } : undefined;
      },
    });
  }

  const lettres = compte?.brouillons ?? 0;
  return (
    <>
      <Bouton variante="discret" taille="compacte" icone={FileX} onClick={ouvrir} className="self-start px-2">
        Écarter les avis {texteSeuil(3)}…
      </Bouton>
      <Panneau
        ouvert={ouvert}
        onFermer={() => setOuvert(false)}
        verrouille={ecriture}
        titre={choisie ? `Écarter des avis pour ${choisie.court} ?` : "Écarter des avis ?"}
        intro={
          choisie
            ? `Pour ${choisie.nom}. Ils ne seront plus dans Nouveau pour elle. Les autres entreprises ne changent pas. Vous pouvez annuler.`
            : "Ce geste vaut pour une seule entreprise : choisissez-la d'abord en haut de l'écran (Carrelage, Plâtrerie…)."
        }
      >
        {choisie && (
          <div className="flex flex-col gap-3">
            <fieldset>
              <legend className="px-1.5 pb-1.5 text-second font-semibold text-encre-2">Écarter les avis notés :</legend>
              <div className="flex flex-wrap gap-2">
                {SEUILS.map((s) => (
                  <button
                    key={s.note}
                    type="button"
                    aria-pressed={seuil === s.note}
                    disabled={ecriture}
                    onClick={() => choisirSeuil(s.note)}
                    className={cn(
                      "inline-flex min-h-12 items-center rounded-full px-4 text-[15px] font-semibold whitespace-nowrap",
                      seuil === s.note ? "bg-encre text-fond" : "text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte-2",
                    )}
                  >
                    {s.texte}
                  </button>
                ))}
              </div>
            </fieldset>
            <div role="status" aria-live="polite" className="min-h-[4.5rem] rounded-tuile bg-carte-2 px-3.5 py-3 text-courant">
              {lecture ? (
                <p className="text-encre-2">Je compte les avis…</p>
              ) : compte ? (
                compte.total === 0 ? (
                  <p className="font-semibold">{`Aucun avis ${texteSeuil(compte.note)} pour ${choisie.court} dans Nouveau.`}</p>
                ) : (
                  <>
                    <p className="text-[17px] font-bold">{`${compte.total} avis ${texteSeuil(compte.note)}`}</p>
                    <p className="text-second text-encre-2">{repartition(compte.parNote)}</p>
                    <p className="mt-1.5 text-second font-semibold">
                      {lettres === 0
                        ? "Aucune lettre en préparation n'est touchée."
                        : `${lettres} lettre${lettres > 1 ? "s" : ""} en préparation ${lettres > 1 ? "seront mises" : "sera mise"} de côté.`}
                    </p>
                  </>
                )
              ) : null}
            </div>
            {erreur && <p className="px-1.5 text-second font-semibold text-erreur">{erreur}</p>}
            {compte && compte.total > 0 && (
              <Bouton large variante="encre" icone={FileX} enCours={ecriture} onClick={() => void ecarter()}>
                {ecriture ? "Écart en cours…" : `Écarter ces ${compte.total} avis`}
              </Bouton>
            )}
          </div>
        )}
      </Panneau>
    </>
  );
}

export type EcartAffiche = { geste: string; entreprise: string; note: number | null; n: number; le: string };

/**
 * Les écarts en bloc encore en place, en tête d'« Autres listes › Écartés » : une ligne par geste (« Écartés en bloc le
 * 16 novembre : notes sous 3 », combien d'avis, pour quelle entreprise) et « Annuler » (tout le geste revient dans Nouveau).
 */
export function EcartsEnBloc({ ecarts, noms }: { ecarts: EcartAffiche[]; noms: Record<string, string> }) {
  const router = useRouter();
  const montrer = useMessage();
  const [enCours, setEnCours] = useState<string | null>(null);
  const [erreur, setErreur] = useState<{ geste: string; texte: string } | null>(null);
  if (ecarts.length === 0) return null;
  async function annuler(e: EcartAffiche) {
    setEnCours(e.geste);
    setErreur(null);
    const r = await annulerEcartSousNote(e.geste).catch(() => ({ error: "La réponse n'est pas arrivée : rechargez la page." }) as { error?: string; n?: number });
    setEnCours(null);
    if (r.error) return setErreur({ geste: e.geste, texte: r.error });
    montrer(`Écart annulé : ${r.n ?? e.n} avis reviennent dans Nouveau pour ${noms[e.entreprise] ?? "l'entreprise"}`);
    router.refresh();
  }
  return (
    <ul className="border-b border-filet">
      {ecarts.map((e) => (
        <li key={e.geste} data-ligne className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-[18px] py-2.5">
          <div className="min-w-0">
            <p className="text-courant font-semibold">{`Écartés en bloc le ${jourLong(e.le)}${e.note ? ` : notes sous ${e.note}` : ""}`}</p>
            <p className="text-second text-encre-2">{`${e.n} avis${noms[e.entreprise] ? ` pour ${noms[e.entreprise]}` : ""}`}</p>
            {erreur?.geste === e.geste && <p className="text-second font-semibold text-erreur">{erreur.texte}</p>}
          </div>
          <Bouton variante="secondaire" taille="compacte" enCours={enCours === e.geste} onClick={() => void annuler(e)}>
            Annuler
          </Bouton>
        </li>
      ))}
    </ul>
  );
}

/** « 16 novembre » (heure de Zurich). */
function jourLong(instant: string) {
  return new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", timeZone: "Europe/Zurich" }).format(new Date(instant)).replace(/^1 /, "1er ");
}
