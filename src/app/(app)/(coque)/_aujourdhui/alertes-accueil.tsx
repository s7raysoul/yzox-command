"use client";

import { Bell, BellOff, Check, Send, Share } from "lucide-react";
import { useEffect, useState } from "react";
import { NOM_APPLICATION } from "@/brand/nom";
import { Bouton } from "@/kit/bouton";
import { ecrireMemoireAccueil, useAlertesAppareil } from "@/app/(app)/_alertes/appareil";
import { blocAccueil, memoireApres, type BlocAccueil, type MemoireAccueil } from "@/app/(app)/_alertes/etat";

// Aujourd'hui, téléphone : un accès direct aux alertes de cet appareil, tant qu'elles n'y sont pas actives (demande du patron,
// 3.12.2026 : au téléphone, les Réglages sont au fond de « Chercher »). Une carte sobre sous la phrase du matin. L'état se lit
// dans le navigateur, aucune lecture de la base. Sur ordinateur, rien : « Réglages » est dans le menu de gauche.

const MONTRES: readonly BlocAccueil[] = ["activer", "installer", "bloquees"];

/** Rond d'icône et texte, la forme commune des trois états. */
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

const PAS_ICI = "-mx-1 inline-flex min-h-11 items-center rounded-tuile px-2 text-second font-semibold text-encre-2 hover:text-encre hover:underline";

/**
 * memoire : ce que cet appareil a retenu à la visite d'avant (cookie lu au rendu ; « rangé » ne monte pas ce bloc). Sans
 * mémoire, la place du bloc « Activer » est gardée dès le rendu, pour que rien ne saute quand l'état arrive ; avec, rien
 * n'est gardé, et un état qui aurait changé ne se montre qu'à la visite suivante (la mémoire est alors effacée).
 */
export function AlertesAccueil({ publicKey, memoire }: { publicKey: string; memoire: Exclude<MemoireAccueil, "range"> | null }) {
  const { status, appareil, pending, feedback, activer, tester } = useAlertesAppareil({ publicKey });
  const [range, setRange] = useState(false);
  const [teste, setTeste] = useState(false);
  const bloc = blocAccueil({ statut: status, iOS: appareil.iOS, installee: appareil.installee, range });
  // L'état à la première lecture décide si le bloc a sa place sur cette visite ; ensuite, il suit les gestes.
  const [premier, setPremier] = useState<BlocAccueil | null>(null);
  if (premier === null && bloc !== "attente") setPremier(bloc);

  useEffect(() => {
    if (premier === null) return;
    const apres = memoireApres(premier, memoire);
    if (apres !== undefined) ecrireMemoireAccueil(apres);
  }, [premier, memoire]);

  function pasIci() {
    ecrireMemoireAccueil("range");
    setRange(true);
  }

  async function essayer() {
    setTeste(true);
    await tester();
  }

  // Place gardée sans mémoire tant que l'état n'est pas lu ; ensuite, seulement si le premier état lu se montre.
  const place = memoire === null && (premier === null || MONTRES.includes(premier));
  const iPhone = appareil.iPad ? "iPad" : "iPhone";

  let contenu: React.ReactNode = null;
  if (bloc === "attente" || bloc === "activer") {
    contenu = (
      <>
        <Corps icone={Bell} titre="Recevoir les alertes">
          Chaque matin, les nouveaux avis ; dans la journée, un mot quand un client ouvre son devis ou y répond.
        </Corps>
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 pl-[52px]">
          <Bouton taille="compacte" icone={Bell} enCours={pending === "on"} onClick={activer} tabIndex={bloc === "attente" ? -1 : undefined}>
            {pending === "on" ? "Activation…" : "Activer les alertes"}
          </Bouton>
          <button type="button" onClick={pasIci} tabIndex={bloc === "attente" ? -1 : undefined} className={PAS_ICI}>
            Pas sur cet appareil
          </button>
        </div>
      </>
    );
  } else if (bloc === "installer") {
    contenu = (
      <>
        <Corps icone={Bell} titre={`Recevoir les alertes sur cet ${iPhone}`}>
          Sur {iPhone}, les alertes arrivent une fois {NOM_APPLICATION} posé sur l&apos;écran d&apos;accueil :
        </Corps>
        <ol className="mt-2 list-decimal space-y-1 pl-[52px] text-second text-encre marker:font-bold marker:text-encre-2 [&>li]:ml-4 [&>li]:pl-1">
          <li>
            Touchez le bouton Partager de Safari{" "}
            <span className="whitespace-nowrap">
              (<Share aria-hidden className="inline size-4 stroke-2 align-[-2px] text-action-texte" />
              <span className="sr-only">un carré avec une flèche</span>),
            </span>{" "}
            en bas de l&apos;écran ou dans le menu « ··· ».
          </li>
          <li>Choisissez « Sur l&apos;écran d&apos;accueil », puis « Ajouter ».</li>
          <li>Ouvrez {NOM_APPLICATION} depuis sa nouvelle icône, connectez-vous, et activez les alertes ici.</li>
        </ol>
        <div className="mt-1 pl-[52px]">
          <button type="button" onClick={pasIci} className={PAS_ICI}>
            Pas sur cet appareil
          </button>
        </div>
      </>
    );
  } else if (bloc === "bloquees") {
    contenu = (
      <>
        <Corps icone={BellOff} titre="Les alertes sont bloquées ici">
          {appareil.iOS && appareil.installee
            ? `Pour les recevoir, ouvrez les Réglages de l'${iPhone}, puis Notifications, puis ${NOM_APPLICATION}, et autorisez les notifications.`
            : `Pour les recevoir : dans les réglages du navigateur ou du téléphone, autorisez les notifications pour ${NOM_APPLICATION}, puis rechargez la page.`}
        </Corps>
        <div className="mt-1 pl-[52px]">
          <button type="button" onClick={pasIci} className={PAS_ICI}>
            Pas sur cet appareil
          </button>
        </div>
      </>
    );
  } else if (bloc === "actives") {
    // Activées d'ici, sur cette visite : une confirmation brève et l'essai ; à la visite suivante, le bloc n'est plus là.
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

  const montre = place && contenu !== null;
  const annonce = feedback?.error ?? feedback?.message ?? (range ? "C'est noté : les alertes restent dans les Réglages." : "");

  return (
    // « contents » : le bloc est un élément de la colonne de l'accueil, l'annonce (hors du flux) n'y ajoute aucun écart.
    <div className="contents">
      {montre && (
        <section
          aria-label={bloc === "attente" ? undefined : "Alertes de cet appareil"}
          aria-hidden={bloc === "attente" || undefined}
          className={`rounded-carte bg-carte px-4 py-3.5 shadow-carte lg:hidden ${bloc === "attente" ? "invisible" : ""}`}
        >
          {contenu}
          {feedback?.error && <p className="mt-2 pl-[52px] text-second font-semibold text-erreur">{feedback.error}</p>}
          {feedback?.message && teste && (
            <p className="mt-2 pl-[52px] text-second font-semibold text-action-texte">{feedback.message}</p>
          )}
        </section>
      )}
      <p role="status" className="sr-only">
        {annonce}
      </p>
    </div>
  );
}
