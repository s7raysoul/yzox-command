"use client";

import { Bell, BellOff, Check, Send, Share } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { NOM_APPLICATION } from "@/brand/nom";
import { Bouton } from "@/kit/bouton";
import { ecrireMemoireAccueil, useAlertesAppareil } from "@/app/(app)/_alertes/appareil";
import { blocAccueil, estForme, memoireApres, placeDuBloc, type BlocAccueil, type Forme, type MemoireAccueil } from "@/app/(app)/_alertes/etat";

// Aujourd'hui, téléphone : un accès direct aux alertes de cet appareil, tant qu'elles n'y sont pas actives (demande du patron,
// 3.12.2026 : au téléphone, les Réglages sont au fond de « Chercher »). Une carte sobre sous la phrase du matin. L'état se lit
// dans le navigateur, aucune lecture de la base. Sur ordinateur, rien : « Réglages » est dans le menu de gauche.

/** Rond d'icône et texte, la forme commune des cartes. */
function Corps({ icone: Icone, titre, children }: { icone: typeof Bell; titre: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-action-douce text-action-texte">
        <Icone className="size-5 stroke-2" />
      </span>
      <div className="min-w-0 pt-0.5">
        <h2 className="text-courant font-bold text-encre">{titre}</h2>
        <div className="mt-0.5 text-second text-encre-2">{children}</div>
      </div>
    </div>
  );
}

const LIEN_DISCRET =
  "-mx-1 inline-flex min-h-11 items-center rounded-tuile px-2 text-second font-semibold text-encre-2 hover:text-encre hover:underline disabled:cursor-not-allowed disabled:opacity-45 disabled:no-underline";

const LIEN_FORT = "-mx-1 inline-flex min-h-11 items-center rounded-tuile px-1 text-courant font-bold text-action-texte underline-offset-2 hover:underline";

type Gestes = {
  iPhone: string;
  pending: "on" | "off" | "test" | null;
  activer: () => void;
  pasIci: () => void;
  /** Copie invisible qui garde la place avant la lecture de l'état : rien ne s'y atteint au clavier. */
  copie: boolean;
};

function PasIci({ g }: { g: Gestes }) {
  return (
    <button type="button" onClick={g.pasIci} disabled={g.pending !== null} tabIndex={g.copie ? -1 : undefined} className={LIEN_DISCRET}>
      Pas sur cet appareil
    </button>
  );
}

/** Le contenu d'une forme de la carte (le même pour la copie qui garde la place, d'où la même hauteur). */
function ContenuForme({ forme, g }: { forme: Forme; g: Gestes }) {
  if (forme === "activer") {
    return (
      <>
        <Corps icone={Bell} titre="Recevoir les alertes">
          Chaque matin, les nouveaux avis&nbsp;; dans la journée, un mot quand un client ouvre son devis ou y répond.
        </Corps>
        {/* Au téléphone, « Pas sur cet appareil » passe sous le bouton, avec un écart : un appui par erreur se défait par
            « Annuler » sur la ligne qui le remplace. */}
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 pl-[52px]">
          <Bouton taille="compacte" icone={Bell} enCours={g.pending === "on"} onClick={g.activer} tabIndex={g.copie ? -1 : undefined}>
            {g.pending === "on" ? "Activation…" : "Activer les alertes"}
          </Bouton>
          <PasIci g={g} />
        </div>
      </>
    );
  }
  if (forme === "installer") {
    return (
      <>
        <Corps icone={Bell} titre={`Recevoir les alertes sur cet ${g.iPhone}`}>
          Sur {g.iPhone}, les alertes n&apos;arrivent que dans {NOM_APPLICATION} ouvert depuis son icône. S&apos;il est déjà sur votre
          écran d&apos;accueil, ouvrez-le depuis son icône. Sinon&nbsp;:
        </Corps>
        <ol className="mt-2 list-decimal space-y-1 pl-[52px] text-second text-encre marker:font-bold marker:text-encre-2 [&>li]:ml-4 [&>li]:pl-1">
          <li>
            Touchez le bouton Partager{" "}
            <span className="whitespace-nowrap">
              (<Share aria-hidden className="inline size-4 stroke-2 align-[-2px] text-action-texte" />
              <span className="sr-only">un carré avec une flèche</span>),
            </span>{" "}
            en bas ou en haut de l&apos;écran, ou dans le menu «&nbsp;···&nbsp;».
          </li>
          <li>Choisissez «&nbsp;Sur l&apos;écran d&apos;accueil&nbsp;», puis «&nbsp;Ajouter&nbsp;».</li>
          <li>Ouvrez {NOM_APPLICATION} depuis sa nouvelle icône, et connectez-vous si on vous le demande.</li>
        </ol>
        <div className="mt-1 pl-[52px]">
          <PasIci g={g} />
        </div>
      </>
    );
  }
  return (
    <>
      <Corps icone={BellOff} titre="Les alertes sont bloquées ici">
        {forme === "bloquees-ios"
          ? `Pour les recevoir, ouvrez les Réglages de l'${g.iPhone}, puis Notifications, puis ${NOM_APPLICATION}, et autorisez les notifications.`
          : `Pour les recevoir : dans les réglages du navigateur ou du téléphone, autorisez les notifications pour ${NOM_APPLICATION}, puis rechargez la page.`}
      </Corps>
      <div className="mt-1 pl-[52px]">
        <PasIci g={g} />
      </div>
    </>
  );
}

/**
 * memoire : ce que cet appareil a retenu (cookie lu au rendu). Seule celle du premier rendu compte pour la visite : l'accueil se
 * relit seul (router.refresh) et renverrait sinon la mémoire d'après un geste (placeDuBloc).
 */
export function AlertesAccueil({ publicKey, memoire }: { publicKey: string; memoire: MemoireAccueil | null }) {
  const [memoireRendu] = useState(memoire);
  const { status, appareil, pending, feedback, activer, tester } = useAlertesAppareil({ publicKey });
  const [range, setRange] = useState(false);
  const [teste, setTeste] = useState(false);
  const bloc = blocAccueil({ statut: status, iOS: appareil.iOS, installee: appareil.installee, range: false });
  // L'état à la première lecture décide de la place sur cette visite ; ensuite, la carte suit les gestes.
  const [premier, setPremier] = useState<BlocAccueil | null>(null);
  if (premier === null && bloc !== "attente") setPremier(bloc);
  const carte = useRef<HTMLElement>(null);
  const annuler = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const apres = memoireApres(premier, memoireRendu);
    if (apres !== undefined) ecrireMemoireAccueil(apres);
  }, [premier, memoireRendu]);

  useEffect(() => {
    if (range) annuler.current?.focus();
  }, [range]);

  function pasIci() {
    if (pending !== null) return;
    ecrireMemoireAccueil("range");
    setRange(true);
  }

  function revenir() {
    ecrireMemoireAccueil(estForme(bloc) ? bloc : bloc === "actives" ? "actives" : null);
    setRange(false);
    requestAnimationFrame(() => carte.current?.focus());
  }

  async function essayer() {
    setTeste(true);
    await tester();
  }

  const place = placeDuBloc(premier, memoireRendu);
  const g: Gestes = { iPhone: appareil.iPad ? "iPad" : "iPhone", pending, activer, pasIci, copie: bloc === "attente" };
  const annonce = feedback?.error ?? feedback?.message ?? (range ? "C'est noté : la carte des alertes est rangée." : "");

  let contenu: React.ReactNode = null;
  if (range) {
    contenu = null;
  } else if (bloc === "attente" && place) {
    contenu = <ContenuForme forme={place} g={g} />;
  } else if (estForme(bloc)) {
    contenu = <ContenuForme forme={bloc} g={g} />;
  } else if (bloc === "actives") {
    // Activées d'ici, sur cette visite : une confirmation brève et l'essai ; à la visite suivante, la carte n'est plus là.
    contenu = (
      <>
        <Corps icone={Check} titre="Alertes activées sur cet appareil">
          Elles arriveront chaque matin et quand un client répond.
        </Corps>
        <div className="mt-3 pl-[52px]">
          <Bouton variante="secondaire" taille="compacte" icone={Send} enCours={pending === "test"} onClick={essayer}>
            {pending === "test" ? "Envoi…" : "Envoyer une alerte de test"}
          </Bouton>
        </div>
      </>
    );
  }

  return (
    // « contents » : la carte est un élément de la colonne de l'accueil, l'annonce (hors du flux) n'y ajoute aucun écart.
    <div className="contents">
      {range && (
        <div className="flex gap-3 px-1 lg:hidden">
          <BellOff aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
          <div className="min-w-0">
            <p className="text-courant text-encre-2">C&apos;est noté. Pour les activer plus tard&nbsp;: Chercher, puis Réglages.</p>
            <div className="flex flex-wrap gap-x-4">
              <button ref={annuler} type="button" onClick={revenir} className={LIEN_FORT}>
                Annuler
              </button>
              <Link href="/parametres#collecte-du-matin" className={LIEN_FORT}>
                Ouvrir les Réglages
              </Link>
            </div>
          </div>
        </div>
      )}
      {place && contenu !== null && (
        <section
          ref={carte}
          tabIndex={-1}
          aria-label={bloc === "attente" ? undefined : "Alertes de cet appareil"}
          aria-hidden={bloc === "attente" || undefined}
          className={`rounded-carte bg-carte px-4 py-3.5 shadow-carte outline-none lg:hidden ${bloc === "attente" ? "invisible" : ""}`}
        >
          {contenu}
          {feedback?.error && <p className="mt-2 pl-[52px] text-second font-semibold text-erreur">{feedback.error}</p>}
          {feedback?.message && teste && <p className="mt-2 pl-[52px] text-second font-semibold text-action-texte">{feedback.message}</p>}
        </section>
      )}
      <p role="status" className="sr-only">
        {annonce}
      </p>
    </div>
  );
}
