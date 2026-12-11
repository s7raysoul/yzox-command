"use client";

import { Check, CircleDashed, FileX2, LoaderCircle, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Bouton } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";
import { Ligne } from "@/kit/ligne";
import { Pastille } from "@/kit/pastille";
import { etatDesLectures, relancerLaLecture, type LectureSuivie } from "./appels";
import { adresseDuDevis } from "./ecran";
import { useVerrou } from "./verrou";

// Les lectures d'un devis déposé, suivies jusqu'à « OK » (même allure que « Factures en lecture ») : des étapes en mots, jamais
// un pourcentage. Le dépôt est gardé dans ce navigateur (identifiants des tâches seulement) : on peut quitter la page, revenir,
// la carte retrouve où en est la lecture. Une question légère toutes les cinq secondes (une lecture de table, `jobs`), la
// suivante seulement après la réponse, 30 minutes au plus ; l'écran se relit quand une lecture se termine.

const CLE = "devis-a-comparer-depot";
const PAUSE_MS = 5_000;
const QUESTIONS_MAX = 360;

let ecoutes: (() => void)[] = [];
let memoire = "";
function lire(): string {
  try {
    return localStorage.getItem(CLE) ?? memoire;
  } catch {
    return memoire;
  }
}
/** Garde les lectures suivies (les plus récentes d'abord, dix au plus). */
export function suivreLesLectures(ids: string[]) {
  const propres = [...new Set(ids)].slice(0, 10);
  memoire = propres.join(",");
  try {
    if (propres.length) localStorage.setItem(CLE, memoire);
    else localStorage.removeItem(CLE);
  } catch {
    // Stockage bloqué : la lecture se suit tant que la page reste ouverte.
  }
  ecoutes.forEach((f) => f());
}
const abonner = (f: () => void) => {
  ecoutes = [...ecoutes, f];
  return () => {
    ecoutes = ecoutes.filter((x) => x !== f);
  };
};

/** Les lectures suivies dans ce navigateur. */
export function useLecturesSuivies(): string[] {
  const lot = useSyncExternalStore(abonner, lire, () => "");
  return lot ? lot.split(",") : [];
}

const enVol = (e: LectureSuivie["etat"]) => e === "file" || e === "lit";

/** Le mot et le ton d'une lecture, et la page où aller quand elle est finie. */
export function verdictDeLaLecture(l: LectureSuivie): { mot: string; ton: "action" | "presse" | "neutre"; detail: string | null; href: string | null } {
  if (l.etat === "file") return { mot: "En file", ton: "neutre", detail: "La lecture attend son tour.", href: null };
  if (l.etat === "lit") return { mot: "Se lit…", ton: "neutre", detail: "L'application lit chaque ligne, puis cherche vos postes pour la comparer.", href: null };
  if (l.etat === "interrompue") return { mot: "Interrompue", ton: "presse", detail: "La lecture s'est arrêtée en route : relancez-la, rien n'est payé deux fois.", href: null };
  if (l.etat === "echec") return { mot: "Pas lu", ton: "presse", detail: l.erreur ? `La lecture n'a pas abouti : ${l.erreur}` : "La lecture n'a pas abouti.", href: null };
  const r = l.resultat;
  const href = r && (r.issue === "lu" || r.issue === "deja") ? adresseDuDevis(r.devisId, { c: r.comparaisonId }) : null;
  const ton = r?.issue === "lu" || r?.issue === "deja" ? "action" : "presse";
  return { mot: l.phrase?.titre ?? "Fini", ton, detail: l.phrase?.detail ?? null, href };
}

/** La carte « Devis en lecture » : une ligne par devis déposé depuis ce navigateur ; rien tant qu'aucun n'est suivi. */
export function LecturesEnCours({ className }: { className?: string }) {
  const verrou = useVerrou();
  const router = useRouter();
  const ids = useLecturesSuivies();
  const [etats, setEtats] = useState<Record<string, LectureSuivie>>({});
  const [erreur, setErreur] = useState<string | null>(null);
  const cle = ids.filter((id) => !etats[id] || enVol(etats[id].etat)).join(",");

  useEffect(() => {
    if (!cle) return;
    const suivies = cle.split(",");
    let arrete = false;
    let questions = 0;
    let minuteur: ReturnType<typeof setTimeout>;
    const demander = async () => {
      questions += 1;
      const r = await etatDesLectures(suivies).catch(() => null);
      if (arrete) return;
      if (r && !("error" in r)) {
        // Une lecture que la base ne connaît plus (effacée) n'est plus suivie.
        const connues = new Set(r.map((e) => e.id));
        if (suivies.some((id) => !connues.has(id))) suivreLesLectures(lire().split(",").filter((id) => id && (connues.has(id) || !suivies.includes(id))));
        setEtats((avant) => ({ ...avant, ...Object.fromEntries(r.map((e) => [e.id, e])) }));
        if (r.some((e) => !enVol(e.etat))) router.refresh();
        if (r.every((e) => !enVol(e.etat))) return;
      }
      if (questions < QUESTIONS_MAX) minuteur = setTimeout(demander, PAUSE_MS);
    };
    minuteur = setTimeout(demander, 0);
    return () => {
      arrete = true;
      clearTimeout(minuteur);
    };
  }, [cle, router]);

  if (ids.length === 0) return null;
  const lignes = ids.map((id) => etats[id]).filter((x): x is LectureSuivie => Boolean(x));
  const enCours = ids.some((id) => !etats[id] || enVol(etats[id].etat));

  async function relancer(id: string) {
    if (!verrou.prendre()) return;
    setErreur(null);
    const r = await relancerLaLecture(id).catch(() => ({ error: "Pas de réseau : réessayez." }));
    verrou.rendre();
    if ("error" in r) setErreur(r.error);
    else setEtats((avant) => ({ ...avant, [id]: { ...avant[id], etat: "file" } }));
  }

  return (
    <Carte titre={enCours ? "Devis en lecture" : "Lecture finie"} className={className}>
      {enCours && <p className="px-[18px] pb-1 text-courant text-encre-2">Vous pouvez quitter cette page : la lecture continue.</p>}
      {lignes.length === 0 && (
        <Ligne pastille={<LoaderCircle className="animate-spin motion-reduce:animate-none" />} titre="Le devis déposé" etat={<Pastille>Se lit…</Pastille>} />
      )}
      {lignes.map((l) => {
        const v = verdictDeLaLecture(l);
        const Icone = l.etat === "lit" ? LoaderCircle : l.etat === "file" ? CircleDashed : v.ton === "action" ? Check : FileX2;
        return (
          <div key={l.id} data-ligne>
            <Ligne
              href={v.href ?? undefined}
              pastille={<Icone className={cn(l.etat === "lit" && "animate-spin motion-reduce:animate-none")} />}
              tonPastille={v.ton === "action" ? "document" : v.ton === "presse" ? "presse" : "neutre"}
              titre={l.nom ?? "Le devis déposé"}
              titreSurDeuxLignes
              sousTitreEntier
              sousTitre={v.detail}
              etat={<Pastille ton={v.ton}>{v.mot}</Pastille>}
              fleche={Boolean(v.href)}
            />
            {(l.etat === "echec" || l.etat === "interrompue") && (
              <div className="px-[18px] pb-2">
                <Bouton variante="secondaire" taille="compacte" icone={RotateCcw} onClick={() => void relancer(l.id)}>
                  Relancer la lecture
                </Bouton>
              </div>
            )}
          </div>
        );
      })}
      {erreur && (
        <p role="alert" className="px-[18px] pb-2 text-second font-semibold text-erreur">
          {erreur}
        </p>
      )}
      {!enCours && (
        <div className="border-t border-filet px-[18px] pt-3 pb-1">
          <Bouton taille="compacte" variante="secondaire" onClick={() => suivreLesLectures([])}>
            OK
          </Bouton>
        </div>
      )}
    </Carte>
  );
}
