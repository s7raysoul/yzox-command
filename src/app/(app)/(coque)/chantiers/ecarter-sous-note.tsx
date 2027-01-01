"use client";

import { FileX } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { lienListe } from "@/chantiers/chantiers";
import { lireTypeChantier, type FiltresChantiers } from "@/chantiers/type-chantier";
import { Bouton } from "@/kit/bouton";
import { cn } from "@/kit/cn";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { ECART_INCERTAIN, type Compte, type EcartEnBloc, type Refus } from "@/triage/sous-note";
import { annulerEcartSousNote, compterEcartSousNote, ecarterSousNoteAction, verifierEcartSousNote } from "../../_decisions/sous-note-actions";

// « Écarter les avis notés 2 ou moins… » (lot 13, étape 2) : pour une seule entreprise, celle choisie en haut ou, en « Toutes »,
// celle touchée dans le panneau (chacune avec son nombre d'avis notés 2 ou moins ; jamais tout le groupe d'un coup). Le panneau dit
// d'abord combien d'avis, par note, et combien de lettres en préparation seraient mises de côté ; le bouton écarte exactement
// cet ensemble (empreinte du compte) ; si la liste a changé entre-temps, il le dit et relit le nombre. Après : un message
// « 654 avis écartés pour Carrelage · Annuler », qui reste 20 secondes ; le geste s'annule aussi depuis Autres listes › Écartés.

export type EntrepriseDuGeste = { id: string; nom: string; court: string };
/** En « Toutes » : une entreprise proposée dans le panneau, avec ses avis notés 2 ou moins (sous 3) dans Nouveau. */
export type EntrepriseProposee = EntrepriseDuGeste & { sousTrois: number };

/** Les seuils, dits comme le patron les lit : « notés 2 ou moins » = sous 3. */
const SEUILS = [
  { note: 1, texte: "0" },
  { note: 2, texte: "1 ou moins" },
  { note: 3, texte: "2 ou moins" },
] as const;
// Seulement sous 3 (ergonome, 16.11.2026) : écarter d'un geste des avis notés 3 ou 4, c'est jeter des chantiers possibles.

/** Le seuil que le bouton annonce, et sur lequel le panneau s'ouvre toujours : « notés 2 ou moins » (sous 3). */
export const SEUIL_ANNONCE = 3;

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

/** Ce que le panneau dit pour annuler, avant le geste. */
export const TEXTE_ANNULER_ECART = "Ce geste concerne les appels d’offres et les mises à l’enquête. Vous pourrez annuler pendant 20 secondes, ou plus tard dans Tout › Autres listes › Écartés.";

export function EcarterSousNote({ choisie: choisieEnHaut, proposees = [], note }: { choisie: EntrepriseDuGeste | null; proposees?: readonly EntrepriseProposee[]; note: FiltresChantiers["note"] }) {
  // En « Toutes », l'entreprise touchée dans le panneau (oubliée à chaque ouverture).
  const [prise, setPrise] = useState<EntrepriseDuGeste | null>(null);
  const choisie = choisieEnHaut ?? prise;
  const router = useRouter();
  const montrer = useMessage();
  const [ouvert, setOuvert] = useState(false);
  const [seuil, setSeuil] = useState<number>(SEUIL_ANNONCE);
  const [compte, setCompte] = useState<(Compte & { gestesAvant: string[] | null; compteLe: number }) | null>(null);
  const [lecture, setLecture] = useState(false);
  const [ecriture, setEcriture] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [incertain, setIncertain] = useState(false);
  const enVol = useRef(false);

  // Numéro du dernier compte demandé : la réponse d'un compte périmé (deux seuils touchés vite) est ignorée.
  const dernierCompte = useRef(0);
  const compter = useCallback(
    async (note: number, avis: string | null = null, pour: EntrepriseDuGeste | null = choisie) => {
      if (!pour) return;
      const numero = ++dernierCompte.current;
      setLecture(true);
      setCompte(null);
      setErreur(avis);
      const r = await compterEcartSousNote(pour.id, note).catch(() => ({ ok: false as const, error: "La lecture n'a pas abouti : réessayez.", code: null }));
      if (numero !== dernierCompte.current) return;
      setLecture(false);
      if (r.ok) setCompte(r);
      else setErreur(r.error);
    },
    [choisie],
  );

  // Le panneau se rouvre toujours sur le seuil que le bouton annonce (« notés 2 ou moins »).
  function ouvrir() {
    setOuvert(true);
    setSeuil(SEUIL_ANNONCE);
    setIncertain(false);
    setErreur(null);
    setCompte(null);
    setPrise(null);
    if (choisieEnHaut) void compter(SEUIL_ANNONCE, null, choisieEnHaut);
  }

  function prendre(e: EntrepriseDuGeste) {
    setPrise(e);
    setSeuil(SEUIL_ANNONCE);
    setIncertain(false);
    void compter(SEUIL_ANNONCE, null, e);
  }

  function choisirSeuil(note: number) {
    setSeuil(note);
    void compter(note);
  }

  async function ecarter() {
    // Un seul envoi, même pour deux appuis dans le même instant (avant que le bouton ne passe « en cours »).
    if (!choisie || !compte || enVol.current) return;
    enVol.current = true;
    setEcriture(true);
    setErreur(null);
    setIncertain(false);
    const gestesAvant = compte.gestesAvant;
    // Réponse perdue en route : l'écart a pu avoir lieu ; on le cherche (un geste en bloc qui n'était pas là au compte) avant
    // de dire quoi que ce soit.
    const r = await ecarterSousNoteAction(choisie.id, compte.note, compte.empreinte).catch(() =>
      verifierEcartSousNote(choisie.id, compte.note, gestesAvant, compte.compteLe).catch((): Refus => ({ ok: false, error: ECART_INCERTAIN, code: null, incertain: true })),
    );
    setEcriture(false);
    enVol.current = false;
    if (!r.ok) {
      // La liste a changé entre le compte et le clic : rien n'a été écrit ; on le dit et le panneau relit le nombre.
      if (r.listeChangee) return void compter(compte.note, r.error);
      // Issue inconnue : jamais de second bouton « Écarter » sans relecture ; on renvoie vers Écartés.
      if (r.incertain) {
        setCompte(null);
        setIncertain(true);
      }
      return setErreur(r.error);
    }
    setOuvert(false);
    setCompte(null);
    router.refresh();
    if (!r.geste || r.n === 0) return montrer(`Rien à écarter pour ${choisie.court} : aucun avis ${texteSeuil(r.note)}.`);
    const geste = r.geste;
    // Retrouvé dans la relecture (la réponse n'était pas arrivée) : « ont été écartés », le même « Annuler ».
    const texte = r.relu ? `${r.n} avis ont été écartés pour ${choisie.court}` : `${r.n} avis écarté${r.n > 1 ? "s" : ""} pour ${choisie.court}`;
    montrer(texte, {
      // La promesse du panneau (TEXTE_ANNULER_ECART : « pendant 20 secondes ») se tient : 20 s pleines, un appui ailleurs ne
      // fait pas partir le message (règle 5 du kit, exception voulue).
      duree: 20_000,
      partAuToucher: false,
      annuler: async () => {
        // Le message de la coque peut rester après un changement de filtre sur la même page.
        const types = new URLSearchParams(window.location.search).getAll("type");
        if (types.length === 1 && lireTypeChantier(types[0])) {
          return { error: "cet écart concerne les deux types d’avis. Revenez à « Tout » dans Écartés.", voir: lienEcartes(choisie.id, note) };
        }
        const a = await annulerEcartSousNote(geste);
        router.refresh();
        return a.error ? { error: a.error } : undefined;
      },
    });
  }

  const lettres = compte?.brouillons ?? 0;
  return (
    <>
      {/* Au téléphone, « Écarter… » tient à côté du filtre ; le nom entier est lu partout et visible sur plus grand écran. */}
      <Bouton variante="discret" taille="compacte" icone={FileX} onClick={ouvrir} aria-label={`Écarter les avis ${texteSeuil(SEUIL_ANNONCE)}…`} className="px-1.5! sm:px-2! [&_svg]:size-[18px]">
        <span className="sm:hidden">Écarter…</span>
        <span className="hidden sm:inline">Écarter les avis {texteSeuil(SEUIL_ANNONCE)}…</span>
      </Bouton>
      <Panneau
        ouvert={ouvert}
        onFermer={() => setOuvert(false)}
        verrouille={ecriture}
        titre={choisie ? `Écarter des avis pour ${choisie.court} ?` : "Écarter des avis ?"}
        intro={
          choisie
            ? `Pour ${choisie.nom}. Ils ne seront plus dans Nouveau pour elle. Les autres entreprises ne changent pas. ${TEXTE_ANNULER_ECART}`
            : proposees.length > 0
              ? "Ce geste vaut pour une seule entreprise à la fois. Choisissez-la :"
              : "Ce geste vaut pour une seule entreprise : choisissez-la d'abord en haut de l'écran (Carrelage, Plâtrerie…)."
        }
      >
        {!choisieEnHaut && proposees.length > 0 && (
          // En « Toutes » : les entreprises en boutons, avec leurs avis notés 2 ou moins ; celle touchée reste marquée.
          <fieldset className={cn(prise && "mb-3")}>
            <legend className="sr-only">Pour quelle entreprise</legend>
            <div className="grid grid-cols-2 gap-2">
              {proposees.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  aria-pressed={prise?.id === e.id}
                  disabled={ecriture}
                  onClick={() => prendre(e)}
                  className={cn(
                    "flex min-h-12 flex-col items-start justify-center rounded-tuile px-3 py-1.5 text-left",
                    prise?.id === e.id ? "bg-encre text-fond" : "text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte-2",
                  )}
                >
                  <span className="text-courant leading-tight font-bold">{e.court}</span>
                  <span className={cn("text-second leading-tight", prise?.id === e.id ? "text-fond" : "text-encre-2")}>{`${e.sousTrois} ${texteSeuil(SEUIL_ANNONCE)}`}</span>
                </button>
              ))}
            </div>
          </fieldset>
        )}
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
            {erreur && (
              <p className="px-1.5 text-second font-semibold text-erreur">
                {erreur}
                {incertain && (
                  <>
                    {" "}
                    <Link href={lienEcartes(choisie.id, note)} prefetch={false} className="inline-flex min-h-12 items-center underline underline-offset-4">
                      Ouvrir Écartés
                    </Link>
                  </>
                )}
              </p>
            )}
            {compte && compte.total > 0 && (
              // Moins voyant que les gestes de chaque jour : un contour, pas un aplat noir.
              <Bouton large variante="secondaire" icone={FileX} enCours={ecriture} onClick={() => void ecarter()}>
                {ecriture ? "Écart en cours…" : `Écarter ces ${compte.total} avis`}
              </Bouton>
            )}
          </div>
        )}
      </Panneau>
    </>
  );
}

/** Autres listes › Écartés, pour l'entreprise du geste. */
export function lienEcartes(entreprise: string, note: FiltresChantiers["note"] = null) {
  return lienListe({ liste: "ecarte", note }, entreprise);
}

export type EcartAffiche = EcartEnBloc;

/** « 654 avis » ; « 640 avis encore écartés sur 654 » quand une partie a été retriée depuis. */
export function texteRestants(e: Pick<EcartEnBloc, "n" | "restants">) {
  return e.restants === e.n ? `${e.n} avis` : `${e.restants} avis encore écartés sur ${e.n}`;
}

/** Le bouton dit ce qu'il défera : « Annuler : remettre 640 avis à trier ». */
export function texteAnnuler(restants: number) {
  return `Annuler : remettre ${restants} avis à trier`;
}

/**
 * Les écarts en bloc encore en place (tri_ecarts_en_bloc), en tête d'« Autres listes › Écartés » : une ligne par geste
 * (« Écartés en bloc le 16 novembre : avis notés 2 ou moins », combien d'avis encore écartés, pour quelle entreprise, par qui)
 * et « Annuler », qui dit ce qu'il défera (restants : ce que tri_annuler_geste remet à trier).
 */
export function EcartsEnBloc({ ecarts, noms }: { ecarts: EcartAffiche[]; noms: Record<string, string> }) {
  const router = useRouter();
  const montrer = useMessage();
  const [enCours, setEnCours] = useState<string | null>(null);
  const [erreur, setErreur] = useState<{ geste: string; texte: string } | null>(null);
  // Un seul envoi par geste, même pour deux appuis dans le même instant (le second dirait « Rien à annuler »).
  const enVol = useRef(new Set<string>());
  if (ecarts.length === 0) return null;
  async function annuler(e: EcartAffiche) {
    if (enVol.current.has(e.geste)) return;
    enVol.current.add(e.geste);
    setEnCours(e.geste);
    setErreur(null);
    const r = await annulerEcartSousNote(e.geste).catch(() => ({ error: "La réponse n'est pas arrivée : rechargez la page." }) as { error?: string; n?: number });
    setEnCours(null);
    enVol.current.delete(e.geste);
    if (r.error) return setErreur({ geste: e.geste, texte: r.error });
    montrer(`Écart annulé : ${r.n ?? e.restants} avis reviennent dans Nouveau pour ${noms[e.entreprise] ?? "l'entreprise"}`);
    router.refresh();
  }
  return (
    <ul className="border-b border-filet">
      {ecarts.map((e) => (
        <li key={e.geste} data-ligne className="flex flex-col gap-1.5 px-[18px] py-2.5">
          <div className="min-w-0">
            <p className="text-courant font-semibold">{`Écartés en bloc le ${jourLong(e.le)} : avis ${texteSeuil(e.note)}`}</p>
            <p className="text-second text-encre-2">
              {[texteRestants(e), noms[e.entreprise] ? `pour ${noms[e.entreprise]}` : null, e.par ? `par ${e.par}` : null].filter(Boolean).join(" · ")}
            </p>
            {erreur?.geste === e.geste && <p className="text-second font-semibold text-erreur">{erreur.texte}</p>}
          </div>
          <Bouton variante="secondaire" taille="compacte" enCours={enCours === e.geste} onClick={() => void annuler(e)} className="self-start">
            {texteAnnuler(e.restants)}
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
