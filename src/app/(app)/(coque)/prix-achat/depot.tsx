"use client";

import { Check, CircleDashed, FileUp, FileX2, LoaderCircle, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { DEPOT_MAX_FICHIERS, MOT_DE_L_ETAT, SEAU_ACHATS, cheminDuFichier, etatDeLaLecture, type TacheLue } from "@/achats/depot";
import { preparerFichier, type FichierPrepare } from "@/achats/fichier-navigateur";
import { createClient } from "@/lib/supabase/client";
import { Bouton } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";
import { Ligne } from "@/kit/ligne";
import { Pastille } from "@/kit/pastille";
import { etatDesLectures, lancerLesLectures, preparerLeDepot } from "./actions";

// Déposer des factures (lot « prix-achat », maquette validée le 26.11.2026) : un bouton, plusieurs fichiers à la fois (PDF
// ou photos ; sur ordinateur on peut aussi les glisser sur la carte). Chaque fichier est préparé ici (format, photo HEIC
// convertie, photo trop lourde réduite, empreinte md5), puis envoyé par le navigateur lui-même dans le seau privé (jamais par
// le serveur) ; un fichier déjà connu n'est pas envoyé. Une lecture par fichier ; « Factures en lecture » dit où en est
// chacune (« En file », « Se lit… », « Lue »), jamais un pourcentage inventé.
//
// Le suivi : toutes les cinq secondes, une seule question légère (où en sont ces lectures ? une lecture de table), la suivante
// seulement après la réponse ; l'écran se relit quand une lecture de plus est finie, jamais pendant qu'une relecture est en
// route, et une dernière fois quand tout est fini (comme les lettres qui se rédigent, _aujourdhui/lettres-qui-se-preparent).

const PAUSE_MS = 5_000;
/** 30 minutes de suivi au plus (une lecture prend d'ordinaire moins d'une minute). */
const QUESTIONS_MAX = 360;

type Local = { cle: string; nom: string; etat: "prepare" | "envoie" | "refuse"; raison?: string };

/** Entre deux relectures de l'écran pendant un dépôt, au moins (la dernière lecture finie relit toujours). */
const RELECTURE_MIN_MS = 15_000;

const enVol = (t: TacheLue) => t.status === "queued" || t.status === "running";

const AVANCEE: Record<string, number> = { queued: 0, running: 1, done: 2, error: 2 };

/**
 * Les lectures à montrer : celles que la page a lues, celles créées par ce dépôt, chacune à l'état le plus avancé connu (la
 * page relue, ou le suivi). Les plus anciennes d'abord.
 */
function fusionner(recentes: readonly TacheLue[], nouvelles: readonly TacheLue[], suivi: Record<string, TacheLue>): TacheLue[] {
  const parId = new Map<string, TacheLue>();
  for (const t of [...nouvelles, ...recentes, ...Object.values(suivi)]) {
    const avant = parId.get(t.id);
    if (!avant) {
      if (suivi[t.id] === t && !nouvelles.some((n) => n.id === t.id) && !recentes.some((r) => r.id === t.id)) continue;
      parId.set(t.id, t);
    } else if ((AVANCEE[t.status] ?? 0) >= (AVANCEE[avant.status] ?? 0)) parId.set(t.id, { ...avant, ...t, nom: avant.nom || t.nom });
  }
  return [...parId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export function DepotFactures({ recentes }: { /** Les lectures des dernières minutes, lues par la page (en vol ou juste finies). */ recentes: TacheLue[] }) {
  const router = useRouter();
  const entree = useRef<HTMLInputElement>(null);
  const [locaux, setLocaux] = useState<Local[]>([]);
  // Les lectures créées par ce dépôt, et les états appris par le suivi : ils s'ajoutent à ce que la page a lu.
  const [nouvelles, setNouvelles] = useState<TacheLue[]>([]);
  const [suivi, setSuivi] = useState<Record<string, TacheLue>>({});
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [survol, setSurvol] = useState(false);
  const [enRelecture, relire] = useTransition();
  const relectureEnRoute = useRef(false);
  const derniereRelecture = useRef(0);
  useEffect(() => {
    relectureEnRoute.current = enRelecture;
  }, [enRelecture]);

  const taches = fusionner(recentes, nouvelles, suivi);
  const cle = taches
    .filter(enVol)
    .map((t) => t.id)
    .join(",");
  useEffect(() => {
    if (!cle) return;
    const ids = cle.split(",");
    let arrete = false;
    let questions = 0;
    let finiesVues = 0;
    let minuteur: ReturnType<typeof setTimeout>;
    const relireLEcran = () => {
      relectureEnRoute.current = true;
      derniereRelecture.current = Date.now();
      relire(() => router.refresh());
    };
    const demander = async () => {
      questions += 1;
      const etats = await etatDesLectures(ids).catch(() => null);
      if (arrete) return;
      if (etats) {
        setSuivi((avant) => ({ ...avant, ...Object.fromEntries(etats.map((e) => [e.id, e])) }));
        const finies = etats.filter((e) => !enVol(e)).length;
        // Une relecture de l'écran par lecture finie, au plus une toutes les RELECTURE_MIN_MS (vingt factures ne relancent pas
        // vingt fois les lectures de la page), et toujours à la dernière.
        if (finies === ids.length) {
          relireLEcran();
          return;
        }
        if (finies > finiesVues && !relectureEnRoute.current && Date.now() - derniereRelecture.current >= RELECTURE_MIN_MS) {
          finiesVues = finies;
          relireLEcran();
        }
      }
      if (questions < QUESTIONS_MAX) minuteur = setTimeout(demander, PAUSE_MS);
      else if (!relectureEnRoute.current) relireLEcran();
    };
    minuteur = setTimeout(demander, PAUSE_MS);
    return () => {
      arrete = true;
      clearTimeout(minuteur);
    };
  }, [cle, router]);

  async function deposer(liste: FileList | File[]) {
    const fichiers = Array.from(liste);
    if (fichiers.length === 0 || occupe) return;
    setErreur(null);
    if (fichiers.length > DEPOT_MAX_FICHIERS) {
      setErreur(`${DEPOT_MAX_FICHIERS} fichiers au plus à la fois : déposez le reste ensuite.`);
      return;
    }
    setOccupe(true);
    const depot = Date.now();
    const lignes: Local[] = fichiers.map((f, i) => ({ cle: `${depot}-${i}`, nom: f.name, etat: "prepare" }));
    setLocaux((avant) => [...avant.filter((l) => l.etat === "refuse"), ...lignes]);
    const maj = (cleLigne: string, l: Partial<Local> | null) =>
      setLocaux((avant) => (l === null ? avant.filter((x) => x.cle !== cleLigne) : avant.map((x) => (x.cle === cleLigne ? { ...x, ...l } : x))));
    try {
      // 1. Préparer, un fichier à la fois (une photo réduite tient en mémoire, pas vingt).
      const prets: (FichierPrepare & { cle: string })[] = [];
      for (const [i, f] of fichiers.entries()) {
        const p = await preparerFichier(f);
        if (!p.ok) maj(lignes[i].cle, { etat: "refuse", raison: p.raison, nom: p.nom });
        else {
          prets.push({ ...p, cle: lignes[i].cle });
          maj(lignes[i].cle, { nom: p.nom });
        }
      }
      if (prets.length === 0) return;
      // 2. Ce qui est déjà connu ne s'envoie pas ; ce qui se lit déjà n'est pas relu.
      const avant = await preparerLeDepot(prets.map((p) => ({ md5: p.md5, ext: p.ext, nom: p.nom }))).catch(() => ({ error: "Pas de réseau : rien n'est envoyé, réessayez." }));
      if ("error" in avant) {
        setErreur(avant.error);
        prets.forEach((p) => maj(p.cle, null));
        return;
      }
      const etat = new Map(avant.fichiers.map((f) => [f.md5, f.etat]));
      const stockage = createClient().storage.from(SEAU_ACHATS);
      const aLire: FichierPrepare[] = [];
      for (const p of prets) {
        const e = etat.get(p.md5);
        if (e === "en_lecture") {
          maj(p.cle, { etat: "refuse", raison: "Ce fichier se lit déjà : sa lecture est ci-dessous." });
          continue;
        }
        if (e === "a_envoyer") {
          maj(p.cle, { etat: "envoie" });
          const r = await stockage.upload(cheminDuFichier(p), p.blob, { contentType: p.type, upsert: false }).catch(() => ({ error: { message: "pas de réseau" } }));
          // Déjà dans le seau (un envoi précédent interrompu avant sa lecture) : c'est le même fichier, il sert tel quel.
          if (r.error && !/exist|duplicate/i.test(r.error.message)) {
            maj(p.cle, { etat: "refuse", raison: "Envoi impossible (connexion coupée ?) : déposez-le à nouveau." });
            continue;
          }
        }
        aLire.push(p);
      }
      if (aLire.length === 0) return;
      // 3. Une lecture par fichier (un fichier déjà connu aussi : elle dit « Déjà connue » sans rien lire ni payer).
      const r = await lancerLesLectures(aLire.map((p) => ({ md5: p.md5, ext: p.ext, nom: p.nom }))).catch(() => ({ error: "Pas de réseau : les fichiers sont envoyés, déposez-les à nouveau pour les lire." }));
      if ("error" in r) {
        setErreur(r.error);
        aLire.forEach((p) => maj((p as FichierPrepare & { cle: string }).cle, null));
        return;
      }
      setNouvelles((t) => [...t.filter((x) => !r.taches.some((n) => n.id === x.id)), ...r.taches]);
      aLire.forEach((p) => maj((p as FichierPrepare & { cle: string }).cle, null));
    } finally {
      setOccupe(false);
      if (entree.current) entree.current.value = "";
    }
  }

  // « Factures en lecture » : les lectures de ce dépôt tant qu'une se lit encore (les finies restent dites « Lue » jusqu'au
  // bout), et les fichiers qui se préparent ou ont été refusés.
  const enCours = taches.filter(enVol);
  const seuil = Math.max(...enCours.map((t) => Date.parse(t.created_at))) - 2 * 60_000;
  const montrees = enCours.length > 0 ? taches.filter((t) => enVol(t) || Date.parse(t.created_at) >= seuil) : [];
  const lues = montrees.filter((t) => t.status === "done").length;
  const total = montrees.length + locaux.filter((l) => l.etat !== "refuse").length;

  return (
    <>
      <Carte
        className={cn("px-[18px] py-4 transition-colors", survol && "bg-action-douce")}
        onDragOver={(e) => {
          e.preventDefault();
          setSurvol(true);
        }}
        onDragLeave={() => setSurvol(false)}
        onDrop={(e) => {
          e.preventDefault();
          setSurvol(false);
          void deposer(e.dataTransfer.files);
        }}
      >
        <input
          ref={entree}
          type="file"
          multiple
          accept="application/pdf,.pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => e.target.files && void deposer(e.target.files)}
        />
        <Bouton icone={survol ? Upload : FileUp} large enCours={occupe} onClick={() => entree.current?.click()}>
          Déposer des factures
        </Bouton>
        <p className="mt-2.5 text-center text-second text-encre-2">
          PDF ou photos, plusieurs à la fois. <span className="hidden lg:inline">Ou glissez les fichiers sur cette carte.</span>
        </p>
        {erreur && (
          <p role="alert" className="mt-3 text-center text-second font-semibold text-erreur">
            {erreur}
          </p>
        )}
      </Carte>

      {(montrees.length > 0 || locaux.length > 0) && (
        <Carte titre="Factures en lecture" compteur={total > 0 ? `${lues} sur ${total}` : undefined}>
          {total > 0 && <p className="px-[18px] pb-1 text-courant text-encre-2">Vous pouvez quitter cette page : la lecture continue.</p>}
          {locaux.map((l) => (
            <LigneLocale key={l.cle} l={l} />
          ))}
          {montrees.map((t) => (
            <LigneTache key={t.id} t={t} />
          ))}
        </Carte>
      )}
    </>
  );
}

function LigneLocale({ l }: { l: Local }) {
  if (l.etat === "refuse") {
    return <Ligne pastille={<FileX2 />} titre={l.nom} titreSurDeuxLignes sousTitreEntier sousTitre={l.raison} etat={<Pastille>Pas envoyé</Pastille>} />;
  }
  return (
    <Ligne
      pastille={<LoaderCircle className="animate-spin motion-reduce:animate-none" />}
      titre={l.nom}
      titreSurDeuxLignes
      etat={<Pastille>{l.etat === "prepare" ? "Se prépare…" : "S'envoie…"}</Pastille>}
    />
  );
}

/** Une lecture : en file, se lit, lue ; une lecture en échec se dit (le geste « Relancer » est dans « À vous de voir »). */
function LigneTache({ t }: { t: TacheLue }) {
  const e = etatDeLaLecture(t);
  const Icone = e === "lue" ? Check : e === "lit" ? LoaderCircle : e === "file" ? CircleDashed : FileX2;
  return (
    <Ligne
      pastille={<Icone className={cn(e === "lit" && "animate-spin motion-reduce:animate-none")} />}
      tonPastille={e === "lue" ? "document" : e === "echec" || e === "interrompue" ? "presse" : "neutre"}
      titre={t.nom}
      titreSurDeuxLignes
      etat={<Pastille ton={e === "lue" ? "action" : "neutre"}>{MOT_DE_L_ETAT[e]}</Pastille>}
    />
  );
}
