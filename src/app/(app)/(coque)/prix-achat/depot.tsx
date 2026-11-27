"use client";

import { Check, CircleDashed, FileUp, FileX2, LoaderCircle, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { DEPOT_MAX_FICHIERS, SEAU_ACHATS, cheminDuFichier, etatDeLaLecture, type TacheLue } from "@/achats/depot";
import { preparerFichier, type FichierPrepare } from "@/achats/fichier-navigateur";
import { adresseDuDocument, fournisseurCourt } from "@/achats/prix-achat";
import { createClient } from "@/lib/supabase/client";
import { Bouton } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";
import { Ligne } from "@/kit/ligne";
import { Pastille } from "@/kit/pastille";
import { etatDesLectures, lancerLesLectures, preparerLeDepot } from "./actions";

// Déposer des factures (lot « prix-achat », maquette validée le 26.11.2026, corrigée après le parcours de l'ergonome) : un
// bouton compact, plusieurs fichiers à la fois (PDF ou photos) ; sur ordinateur, on peut lâcher les fichiers n'importe où sur
// la page (« Lâchez pour déposer » ; un fichier lâché à côté ne fait jamais quitter l'application). Chaque fichier est préparé
// ici (format, photo HEIC convertie, photo trop lourde réduite, empreinte md5), puis envoyé par le navigateur lui-même dans
// le seau privé (jamais par le serveur) ; un fichier déjà connu n'est pas envoyé.
//
// « Factures en lecture » : seulement les fichiers de ce dépôt, le plus récent en haut, chacun avec son verdict final (Lue,
// Déjà connue, Pas une facture, Illisible, À regarder, Pas lue), jamais un pourcentage inventé ; la carte reste jusqu'à « OK »,
// même après être parti et revenu (le dépôt est gardé dans ce navigateur).
//
// Le suivi : toutes les cinq secondes, une seule question légère (où en sont ces lectures ? une lecture de table), la suivante
// seulement après la réponse ; l'écran se relit quand une lecture de plus est finie (au plus toutes les quinze secondes),
// jamais pendant qu'une relecture est en route, et toujours à la dernière.

const PAUSE_MS = 5_000;
/** 30 minutes de suivi au plus (une lecture prend d'ordinaire moins d'une minute). */
const QUESTIONS_MAX = 360;
/** Entre deux relectures de l'écran pendant un dépôt, au moins (la dernière lecture finie relit toujours). */
const RELECTURE_MIN_MS = 15_000;

// Le dépôt en cours, gardé dans ce navigateur (sessionStorage n'irait pas : un nouvel onglet ne le verrait pas) : les
// identifiants de ses lectures, jusqu'à « OK ». Un magasin minuscule, lu sans effet (useSyncExternalStore).
const CLE = "prix-achat-depot";
let ecoutes: (() => void)[] = [];
function lireLot(): string {
  try {
    return localStorage.getItem(CLE) ?? "";
  } catch {
    return "";
  }
}
function ecrireLot(ids: string[]) {
  try {
    if (ids.length) localStorage.setItem(CLE, ids.join(","));
    else localStorage.removeItem(CLE);
  } catch {
    // Stockage bloqué : le dépôt se suit tant que la page reste ouverte.
  }
  memoire = ids.join(",");
  ecoutes.forEach((f) => f());
}
let memoire = "";
const abonner = (f: () => void) => {
  ecoutes = [...ecoutes, f];
  return () => {
    ecoutes = ecoutes.filter((x) => x !== f);
  };
};
const instantane = () => lireLot() || memoire;

type Local = { cle: string; nom: string; etat: "prepare" | "envoie" | "refuse"; raison?: string };

const enVol = (t: TacheLue) => t.status === "queued" || t.status === "running";

export function DepotFactures({ recentes }: { /** Les lectures en vol, lues par la page (un dépôt d'un autre appareil). */ recentes: TacheLue[] }) {
  const router = useRouter();
  const entree = useRef<HTMLInputElement>(null);
  const lot = useSyncExternalStore(abonner, instantane, () => "");
  const ids = lot ? lot.split(",") : recentes.map((t) => t.id);
  const [locaux, setLocaux] = useState<Local[]>([]);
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

  const taches = ids
    .map((id) => suivi[id] ?? recentes.find((t) => t.id === id))
    .filter((t): t is TacheLue => Boolean(t))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  // À suivre : celles qui se lisent, et celles du dépôt gardé dont on ne sait encore rien (la page vient d'être rouverte).
  const aSuivre = ids.filter((id) => {
    const t = suivi[id] ?? recentes.find((x) => x.id === id);
    return !t || enVol(t);
  });
  const cle = aSuivre.join(",");
  const inconnues = ids.some((id) => !suivi[id] && !recentes.some((x) => x.id === id));

  useEffect(() => {
    if (!cle) return;
    const suivies = cle.split(",");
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
      const etats = await etatDesLectures(suivies).catch(() => null);
      if (arrete) return;
      if (etats) {
        setSuivi((avant) => ({ ...avant, ...Object.fromEntries(etats.map((e) => [e.id, e])) }));
        const finies = etats.filter((e) => !enVol(e)).length;
        if (finies === suivies.length) {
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
    // Un dépôt gardé dont on ne sait rien : la première question part tout de suite.
    minuteur = setTimeout(demander, inconnues ? 0 : PAUSE_MS);
    return () => {
      arrete = true;
      clearTimeout(minuteur);
    };
  }, [cle, inconnues, router]);

  // Sur ordinateur, toute la page accepte les fichiers ; un fichier lâché à côté ne fait jamais quitter l'application.
  const deposerRef = useRef<(f: FileList) => void>(() => undefined);
  useEffect(() => {
    let profondeur = 0;
    const desFichiers = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const entrer = (e: DragEvent) => {
      if (!desFichiers(e)) return;
      e.preventDefault();
      profondeur++;
      setSurvol(true);
    };
    const dessus = (e: DragEvent) => {
      if (!desFichiers(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const sortir = (e: DragEvent) => {
      if (!desFichiers(e)) return;
      profondeur = Math.max(0, profondeur - 1);
      if (profondeur === 0) setSurvol(false);
    };
    const lacher = (e: DragEvent) => {
      if (!desFichiers(e)) return;
      e.preventDefault();
      profondeur = 0;
      setSurvol(false);
      if (e.dataTransfer?.files.length) deposerRef.current(e.dataTransfer.files);
    };
    window.addEventListener("dragenter", entrer);
    window.addEventListener("dragover", dessus);
    window.addEventListener("dragleave", sortir);
    window.addEventListener("drop", lacher);
    return () => {
      window.removeEventListener("dragenter", entrer);
      window.removeEventListener("dragover", dessus);
      window.removeEventListener("dragleave", sortir);
      window.removeEventListener("drop", lacher);
    };
  }, []);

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
    setLocaux(lignes);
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
      const aLire: (FichierPrepare & { cle: string })[] = [];
      for (const p of prets) {
        const e = etat.get(p.md5);
        if (e === "en_lecture") {
          maj(p.cle, { etat: "refuse", raison: "Ce fichier se lit déjà." });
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
        aLire.forEach((p) => maj(p.cle, null));
        return;
      }
      if (r.plafond) setErreur(r.plafond);
      setSuivi((avant) => ({ ...avant, ...Object.fromEntries(r.taches.map((t) => [t.id, t])) }));
      // Le dépôt d'avant, s'il est fini, laisse la place ; sinon celui-ci s'y ajoute.
      const encore = taches.some(enVol);
      ecrireLot([...(encore ? ids : []), ...r.taches.map((t) => t.id)]);
      aLire.forEach((p) => maj(p.cle, null));
    } finally {
      setOccupe(false);
      if (entree.current) entree.current.value = "";
    }
  }
  useEffect(() => {
    deposerRef.current = (f) => void deposer(f);
  });

  const finies = taches.filter((t) => !enVol(t)).length;
  const preparees = locaux.filter((l) => l.etat !== "refuse").length;
  const enCours = finies < taches.length || preparees > 0 || inconnues;
  const montrer = taches.length > 0 || locaux.length > 0;
  const fermer = () => {
    ecrireLot([]);
    setLocaux([]);
    setSuivi({});
    setErreur(null);
  };

  return (
    <>
      {survol && (
        <div aria-hidden className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-fond/80 p-6">
          <p className="flex items-center gap-3 rounded-tuile bg-carte px-6 py-5 text-titre-carte font-bold text-encre shadow-carte">
            <Upload aria-hidden className="size-7" />
            Lâchez pour déposer
          </p>
        </div>
      )}
      <Carte className={cn("px-[18px] py-3.5", survol && "bg-action-douce")}>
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
        <Bouton icone={FileUp} taille="compacte" large enCours={occupe} onClick={() => entree.current?.click()}>
          Déposer des factures
        </Bouton>
        <p className="mt-2 text-center text-second text-encre-2">
          PDF ou photos, plusieurs à la fois. <span className="hidden lg:inline">Ou lâchez-les sur la page.</span>
        </p>
        {erreur && (
          <p role="alert" className="mt-2.5 text-center text-second font-semibold text-erreur">
            {erreur}
          </p>
        )}
      </Carte>

      {montrer && (
        <Carte titre={enCours ? "Factures en lecture" : "Lecture finie"} compteur={enCours ? `${finies} sur ${taches.length + preparees}` : taches.length}>
          {enCours && <p className="px-[18px] pb-1 text-courant text-encre-2">Vous pouvez quitter cette page : la lecture continue.</p>}
          {locaux.map((l) => (
            <LigneLocale key={l.cle} l={l} />
          ))}
          {taches.map((t) => (
            <LigneTache key={t.id} t={t} />
          ))}
          {!enCours && (
            <div className="border-t border-filet px-[18px] py-3">
              <Bouton taille="compacte" variante="secondaire" onClick={fermer}>
                OK
              </Bouton>
            </div>
          )}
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

/** Le verdict d'une lecture finie, en mots ; un appui mène au document quand il y en a un. */
function verdict(t: TacheLue): { mot: string; ton: "action" | "presse" | "neutre"; href?: string; detail?: string } {
  const e = etatDeLaLecture(t);
  if (e === "file") return { mot: "En file", ton: "neutre" };
  if (e === "lit") return { mot: "Se lit…", ton: "neutre" };
  if (e !== "lue" || !t.resultat) return { mot: "Pas lue", ton: "presse", href: "/prix-achat/factures", detail: t.error ?? undefined };
  const r = t.resultat;
  switch (r.issue) {
    case "lue":
      return { mot: "Lue", ton: "action", href: adresseDuDocument(r.documentId), detail: `${fournisseurCourt(r.fournisseur)}, ${r.type}${r.numero ? ` ${r.numero}` : ""}` };
    case "deja":
      return {
        mot: "Déjà connue",
        ton: "neutre",
        href: r.documentId ? adresseDuDocument(r.documentId) : undefined,
        detail: r.fournisseur ? `${fournisseurCourt(r.fournisseur)}, ${r.type ?? "facture"}${r.numero ? ` ${r.numero}` : ""} : rien n'est fait.` : "Rien n'est fait.",
      };
    case "pas_facture":
      return { mot: "Pas une facture", ton: "neutre", detail: "Rien n'est entré." };
    case "illisible":
      return { mot: "Illisible", ton: "neutre", detail: "Reprenez la photo à plat, à la lumière, ou déposez le PDF." };
    default:
      return { mot: "À regarder", ton: "presse", href: adresseDuDocument(r.documentId), detail: `${fournisseurCourt(r.fournisseur)}, ${r.type}${r.numero ? ` ${r.numero}` : ""}` };
  }
}

/** Une lecture : en file, se lit, puis son verdict final. */
function LigneTache({ t }: { t: TacheLue }) {
  const e = etatDeLaLecture(t);
  const v = verdict(t);
  const Icone = e === "lit" ? LoaderCircle : e === "file" ? CircleDashed : v.ton === "action" ? Check : v.ton === "presse" ? FileX2 : Check;
  return (
    <Ligne
      href={v.href}
      pastille={<Icone className={cn(e === "lit" && "animate-spin motion-reduce:animate-none")} />}
      tonPastille={v.ton === "action" ? "document" : v.ton === "presse" ? "presse" : "neutre"}
      titre={t.nom}
      titreSurDeuxLignes
      sousTitreEntier
      sousTitre={v.detail}
      etat={<Pastille ton={v.ton}>{v.mot}</Pastille>}
    />
  );
}
