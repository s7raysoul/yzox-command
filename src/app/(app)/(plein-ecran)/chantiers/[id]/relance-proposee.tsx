"use client";

import { Check, Copy, Mail, PenLine, Send, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Bouton, boutonClass } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { Champ, lignesPourLire, ZoneTexte } from "@/kit/champ";
import { cn } from "@/kit/cn";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { ignoreFollowUp, markFollowUpSent, saveFollowUp } from "@/app/(app)/_lettres/relance-actions";
import { PAS_DE_RELANCE } from "@/followups/pas-de-relance";
import { relancerLettre } from "@/app/(app)/_lettres/actions";
import { suiteDuRefus } from "@/followups/apres-coup";
import { adresseAReprendre, champsDeLaRelance, gesteDeLaRelance, messageApres, SAISIE_GARDEE, saisieACopier, suivreLaRelance, type ChampsRelance } from "./relance-gestes";

// La relance proposée d'une lettre ou d'une offre partie par e-mail (lot 8, point 2), partagée par les deux écrans : elle se lit,
// se corrige, part d'ici sur un geste confirmé (relancerLettre, réservée avant l'e-mail : jamais deux fois) ou par la
// messagerie (puis « Oui, elle est partie »), ou s'écarte (« Ne pas relancer », ignoreFollowUp). Une relance dont l'envoi
// n'est pas confirmé : « est-elle partie ? » et « Renvoyer ». Jamais d'envoi sans validation.

export type RelanceVue = {
  id: string;
  objet: string;
  texte: string;
  destinataire: string | null;
  le: string | null;
  parEmail: boolean;
  raison: string | null;
  direct: { de: string | null } | null;
  lienMessagerie: { href: string; copyText: string | null } | null;
  /** L'adresse e-mail de la lettre (« À qui ») : « Reprendre l'adresse de la lettre » la met dans le champ Destinataire. */
  adresseDeLaLettre?: string | null;
};
export type SuspensVu = { id: string; etat: "en_cours" | "non_confirme" };

/**
 * Une relance réservée dont l'envoi n'est pas confirmé (relancerLettre) : dans les cinq premières minutes, « Envoi en cours… »
 * sans geste ; ensuite, « La relance : est-elle partie ? » avec « Oui, elle est partie » ({ confirmer } : rien ne part) et
 * « Renvoyer » ({ renvoyer } : elle repart, sur ce geste confirmé seulement).
 */
export function RelanceEnSuspens({ draftId, suspens: s, className = "mx-3 mt-3 lg:mx-0" }: { draftId: string; suspens: SuspensVu; className?: string }) {
  const router = useRouter();
  const montrer = useMessage();
  const [renvoi, setRenvoi] = useState(false);
  const [pending, startTransition] = useTransition();

  function geste(g: { confirmer: string } | { renvoyer: string }, apres: string) {
    startTransition(async () => {
      let r;
      try {
        r = await relancerLettre(draftId, g);
      } catch {
        r = { error: "La réponse n'est pas arrivée : regardez dans « Envoyés » de votre messagerie avant de renvoyer." };
      }
      setRenvoi(false);
      const m = messageApres(r as { error?: string; message?: string } | null, apres);
      montrer(m.texte, m.erreur ? { duree: 8000 } : undefined);
      router.refresh();
    });
  }

  if (s.etat === "en_cours") {
    return (
      <p role="status" className={cn("flex items-center gap-2.5 rounded-tuile bg-carte-2 px-4 py-3 text-courant font-semibold", className)}>
        <Send aria-hidden className="size-5 shrink-0" />
        La relance : envoi en cours…
      </p>
    );
  }
  return (
    <Carte titre="La relance : est-elle partie ?" className={className}>
      <p className="px-[18px] text-second text-encre-2">Son envoi n&apos;a pas été confirmé. Regardez dans « Envoyés » de votre messagerie avant de la renvoyer.</p>
      <div className="flex flex-col gap-2 px-3.5 pt-2.5 pb-3.5">
        <Bouton icone={Check} onClick={() => geste({ confirmer: s.id }, "Relance notée partie.")} enCours={pending && !renvoi}>
          Oui, elle est partie
        </Bouton>
        <Bouton variante="secondaire" icone={Send} disabled={pending} onClick={() => setRenvoi(true)}>
          Renvoyer
        </Bouton>
      </div>
      <Panneau ouvert={renvoi} onFermer={() => setRenvoi(false)} verrouille={pending} titre="Renvoyer la relance ?" intro="Elle repartira tout de suite. Si elle est déjà dans « Envoyés », elle arriverait deux fois.">
        <div className="flex flex-col gap-2">
          <Bouton large icone={Send} onClick={() => geste({ renvoyer: s.id }, "Relance renvoyée.")} enCours={pending}>
            Renvoyer
          </Bouton>
          <Bouton large variante="secondaire" disabled={pending} onClick={() => setRenvoi(false)}>
            Pas maintenant
          </Bouton>
        </div>
      </Panneau>
    </Carte>
  );
}

/**
 * La relance proposée d'une lettre partie (étape 9, N6) : elle se lit, se corrige (saveFollowUp : objet, texte, destinataire)
 * et part d'ici. Envoi réglé pour l'entreprise : « Envoyer la relance », confirmé (à qui, de quelle adresse), par
 * relancerLettre (réservée avant l'e-mail : jamais deux fois). Sinon : la messagerie, puis « Oui, elle est partie »
 * (markFollowUpSent). Une lettre partie par la poste ou par téléphone ne se relance pas par e-mail : la raison est dite.
 */
export function RelanceProposee({ draftId, relance: r, className = "mx-3 mt-3 lg:mx-0" }: { draftId: string; relance: RelanceVue; className?: string }) {
  const router = useRouter();
  const montrer = useMessage();
  const [corriger, setCorriger] = useState(false);
  const [objet, setObjet] = useState(r.objet);
  const [texte, setTexte] = useState(r.texte);
  const [destinataire, setDestinataire] = useState(r.destinataire ?? "");
  // La relance lue quand le panneau s'est ouvert (ou relue depuis, sans saisie en cours) : ce que la saisie compare.
  const [base, setBase] = useState<ChampsRelance>(() => champsDeLaRelance(r));
  const remplir = (c: ChampsRelance) => {
    setObjet(c.objet);
    setTexte(c.texte);
    setDestinataire(c.destinataire);
  };
  // À chaque ouverture, le panneau repart de la relance lue (corrigée ailleurs entre-temps : sa nouvelle version, jamais
  // l'ancienne saisie), et la page se relit.
  function ouvrir() {
    const lue = champsDeLaRelance(r);
    remplir(lue);
    setBase(lue);
    setErreur(null);
    setGardee(false);
    setCorriger(true);
    router.refresh();
  }
  // Ouvert, la relance relue : sans saisie en cours, les champs la suivent (mis à jour pendant le rendu, jamais une écriture).
  const suite = corriger ? suivreLaRelance(champsDeLaRelance(r), base, { objet, texte, destinataire }) : null;
  if (suite) {
    remplir(suite.champs);
    setBase(suite.base);
  }
  const [confirmer, setConfirmer] = useState(false);
  const [partie, setPartie] = useState(false);
  const [ecarter, setEcarter] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  // « La relance a changé entre-temps » sur « Enregistrer » : la saisie reste ouverte, un second appui la garde, on peut la copier.
  const [gardee, setGardee] = useState(false);
  const [pending, startTransition] = useTransition();
  const geste = gesteDeLaRelance(r);
  const reprendre = adresseAReprendre(r.adresseDeLaLettre, destinataire);

  function enregistrer() {
    const form = new FormData();
    form.set("subject", objet);
    form.set("body", texte);
    // L'adresse se corrige avec le texte (une relance par e-mail) ; partie par la poste, celle qui était là.
    form.set("recipient_email", r.parEmail ? destinataire : (r.destinataire ?? ""));
    setErreur(null);
    setGardee(false);
    startTransition(async () => {
      let res;
      try {
        res = await saveFollowUp(r.id, null, form);
      } catch {
        res = { error: "Pas de réseau : rien n'a été enregistré. Réessayez." };
      }
      // Selon ce que le refus dit de la relance (suiteDuRefus) : un refus ordinaire reste sous le texte ; la relance peut
      // encore être là (changée entre-temps) : la correction reste ouverte avec la saisie, la page se relit, un second
      // « Enregistrer » la garde (rien n'est écrasé sans lui) ; retirée (écartée, partie) : la correction se ferme et le dit.
      const suite = suiteDuRefus(res?.error);
      if (res?.error && suite === "dire") return setErreur(res.error);
      if (res?.error && suite === "relire") {
        setErreur(`${messageApres(res, "").texte} ${SAISIE_GARDEE}`);
        setGardee(true);
        router.refresh();
        return;
      }
      setCorriger(false);
      // Enregistrée : « Relance corrigée. » (pas le « Enregistré. » du serveur) ; retirée : la phrase du refus.
      const m = messageApres(res?.error ? res : null, "Relance corrigée.");
      montrer(m.texte, m.erreur ? { duree: 8000 } : undefined);
      router.refresh();
    });
  }

  function envoyer() {
    startTransition(async () => {
      let res;
      try {
        res = await relancerLettre(draftId, { envoyer: r.id });
      } catch {
        res = { error: "La réponse n'est pas arrivée : regardez dans « Envoyés » de votre messagerie avant de renvoyer." };
      }
      setConfirmer(false);
      const m = messageApres(res as { error?: string; message?: string } | null, "La relance est partie.");
      montrer(m.texte, m.erreur ? { duree: 8000 } : undefined);
      router.refresh();
    });
  }

  // « Ne pas relancer » : la relance proposée est écartée (ignoreFollowUp) ; rien ne part, la lettre ne change pas.
  function neRelancerPas() {
    startTransition(async () => {
      let res;
      try {
        res = await ignoreFollowUp(r.id);
      } catch {
        res = { error: "Pas de réseau : rien n'a changé. Réessayez." };
      }
      setEcarter(false);
      const m = messageApres(res, PAS_DE_RELANCE);
      montrer(m.texte, m.erreur ? { duree: 8000 } : undefined);
      router.refresh();
    });
  }

  function noterPartie() {
    startTransition(async () => {
      let res;
      try {
        res = await markFollowUpSent(r.id);
      } catch {
        res = { error: "Pas de réseau : rien n'a été noté. Réessayez." };
      }
      setPartie(false);
      const m = messageApres(res, "Relance notée partie.");
      montrer(m.texte, m.erreur ? { duree: 8000 } : undefined);
      router.refresh();
    });
  }

  return (
    <Carte titre="La relance proposée" className={className}>
      {/* La date, puis le destinataire sur sa ligne : « À » ne reste plus seul en bout de ligne, loin de l'adresse. */}
      <p className="px-[18px] text-second text-encre-2">
        {r.le && <span className="block">{`Prévue le ${r.le}`}</span>}
        {r.destinataire && <span className="block [overflow-wrap:anywhere]">{`À ${r.destinataire}`}</span>}
      </p>
      {corriger ? (
        <div className="flex flex-col gap-3 px-3.5 pt-2.5 pb-3.5">
          {/* Les champs du kit, avec les mots de la relance d'un devis (relance-vue.tsx) : Destinataire, Objet, Texte de la relance. */}
          {r.parEmail && (
            <Champ
              id="relance-destinataire"
              label="Destinataire"
              type="email"
              inputMode="email"
              autoComplete="off"
              placeholder="adresse@exemple.ch"
              value={destinataire}
              onChange={(e) => setDestinataire(e.target.value)}
            />
          )}
          {/* L'adresse de la lettre, d'un appui : elle remplit le champ, rien ne s'enregistre sans « Enregistrer la relance ». */}
          {r.parEmail && reprendre && (
            <div className="-mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5 px-1">
              <p className="min-w-0 text-second text-encre-2 [overflow-wrap:anywhere]">{`Adresse de la lettre : ${reprendre}`}</p>
              <Bouton taille="compacte" variante="secondaire" disabled={pending} onClick={() => setDestinataire(reprendre)}>
                Reprendre l&apos;adresse de la lettre
              </Bouton>
            </div>
          )}
          <Champ id="relance-objet" label="Objet" maxLength={300} value={objet} onChange={(e) => setObjet(e.target.value)} />
          <ZoneTexte id="relance-texte" label="Texte de la relance" maxLength={10_000} rows={lignesPourLire(texte)} value={texte} onChange={(e) => setTexte(e.target.value)} />
          {erreur && (
            <p role="alert" className="text-second font-semibold text-erreur">
              {erreur}
            </p>
          )}
          <div className="flex flex-col gap-2">
            <Bouton large icone={Check} onClick={enregistrer} enCours={pending}>
              Enregistrer la relance
            </Bouton>
            {gardee && (
              <Bouton
                large
                variante="secondaire"
                icone={Copy}
                disabled={pending}
                onClick={() =>
                  void (navigator.clipboard?.writeText(saisieACopier({ objet, texte, destinataire })) ?? Promise.reject(new Error("presse-papiers")))
                    .then(() => montrer("Votre saisie est copiée."))
                    .catch(() => setErreur("Copie impossible : sélectionnez le texte ci-dessus pour le copier."))
                }
              >
                Copier ma saisie
              </Bouton>
            )}
            <Bouton large variante="discret" disabled={pending} onClick={() => setCorriger(false)}>
              Annuler
            </Bouton>
          </div>
        </div>
      ) : (
        <>
          <div className="mx-3.5 mt-2 mb-1 rounded-[10px] border border-filet px-4 py-3 text-courant leading-relaxed">
            <p className="text-second text-encre-2">
              {"Objet : "}
              <b className="font-semibold text-encre">{r.objet}</b>
            </p>
            {/* Lisible sur ordinateur : pas plus de 70 signes par ligne (vu au navigateur à 1440, page de l'offre). */}
            <p className="mt-2 max-w-[70ch] whitespace-pre-line">{r.texte}</p>
            <p className="mt-2 text-second text-encre-2">La signature de l&apos;entreprise s&apos;ajoute dessous.</p>
          </div>
          <div className="px-[18px]">
            <button type="button" onClick={ouvrir} className="inline-flex min-h-12 items-center gap-2 text-courant font-bold text-action-texte hover:underline">
              <PenLine aria-hidden className="size-[18px]" />
              Corriger la relance
            </button>
          </div>
          {/* Sur ordinateur, les gestes côte à côte et à leur taille : pas un bouton étiré sur toute la page de l'offre. */}
          <div className="flex flex-col gap-1 px-3.5 pb-3.5 lg:flex-row lg:flex-wrap lg:items-center lg:gap-x-3">
            {geste === "pas_par_email" ? (
              <p className="rounded-tuile bg-carte-2 px-4 py-3 text-courant">{r.raison}</p>
            ) : geste === "sans_destinataire" ? (
              <p className="rounded-tuile bg-presse-fond px-4 py-3 text-courant font-semibold text-presse">
                Il manque l&apos;adresse du destinataire : indiquez-la avec « Corriger la relance ».
              </p>
            ) : geste === "crochets" ? (
              <p className="rounded-tuile bg-presse-fond px-4 py-3 text-courant font-semibold text-presse">
                Il reste un passage entre crochets dans la relance : corrigez son texte avant de l&apos;envoyer.
              </p>
            ) : geste === "envoyer" ? (
              <Bouton large icone={Send} onClick={() => setConfirmer(true)} className="lg:w-auto lg:min-w-72">
                Envoyer la relance
              </Bouton>
            ) : geste === "messagerie" && r.lienMessagerie ? (
              <>
                <a
                  href={r.lienMessagerie.href}
                  onClick={() => {
                    if (r.lienMessagerie?.copyText) void navigator.clipboard?.writeText(r.lienMessagerie.copyText).catch(() => undefined);
                    window.setTimeout(() => setPartie(true), 1500);
                  }}
                  className={boutonClass({ large: true, className: "lg:w-auto lg:min-w-72" })}
                >
                  <Mail aria-hidden />
                  Envoyer la relance
                </a>
                <p className="text-center text-second text-encre-2 lg:order-last lg:basis-full lg:text-left">S&apos;ouvre dans votre messagerie : vous l&apos;envoyez de là.</p>
              </>
            ) : null}
            <Bouton variante="discret" icone={X} disabled={pending} onClick={() => setEcarter(true)}>
              Ne pas relancer
            </Bouton>
          </div>
        </>
      )}
      <Panneau ouvert={ecarter} onFermer={() => setEcarter(false)} verrouille={pending} titre="Ne pas relancer ?" intro="La relance proposée est écartée : rien ne part. Vous pourrez toujours écrire vous-même.">
        <div className="flex flex-col gap-2">
          <Bouton large icone={X} onClick={neRelancerPas} enCours={pending}>
            Ne pas relancer
          </Bouton>
          <Bouton large variante="secondaire" disabled={pending} onClick={() => setEcarter(false)}>
            Garder la relance
          </Bouton>
        </div>
      </Panneau>
      <Panneau ouvert={confirmer} onFermer={() => setConfirmer(false)} verrouille={pending} titre="Envoyer la relance ?" intro={`À ${r.destinataire ?? "?"}${r.direct?.de ? `, de ${r.direct.de}` : ""}. Elle partira tout de suite.`}>
        <div className="flex flex-col gap-2">
          <Bouton large icone={Send} onClick={envoyer} enCours={pending}>
            Envoyer
          </Bouton>
          <Bouton large variante="secondaire" onClick={() => setConfirmer(false)} disabled={pending}>
            Pas maintenant
          </Bouton>
        </div>
      </Panneau>
      <Panneau ouvert={partie} onFermer={() => setPartie(false)} verrouille={pending} titre="La relance est partie ?" intro="Ouverte dans votre messagerie : dites-le une fois envoyée.">
        <div className="flex flex-col gap-2">
          <Bouton large icone={Check} onClick={noterPartie} enCours={pending}>
            Oui, elle est partie
          </Bouton>
          <Bouton large variante="secondaire" disabled={pending} onClick={() => setPartie(false)}>
            Pas encore
          </Bouton>
        </div>
      </Panneau>
    </Carte>
  );
}

