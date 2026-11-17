"use client";

import { CalendarPlus, Check, Copy, RotateCcw, TriangleAlert } from "lucide-react";
import { useActionState, useRef, useState } from "react";
import { Bouton, BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { Panneau } from "@/kit/panneau";
import { regenerateCalendarLink } from "./actions";
import { apresLeDelai, type EtatCopie } from "./copie";

const NB = " ";

/**
 * Les délais dans le calendrier du téléphone (lot 7a, à la place de l'ancienne carte d'abonnement) : « Ouvrir dans Calendrier »
 * d'abord (un appui sur iPhone), puis copier le lien ; le lien de l'entreprise choisie en second. Mêmes gestes qu'avant :
 * copier, ouvrir, consignes par calendrier, régénérer (administrateurs). Le lien proposé d'abord est toujours celui de toutes
 * les entreprises : un abonnement pris en mode filtré ne perd pas les autres pour toujours.
 */
export function Abonnement({
  url,
  peutRegenerer,
  entreprise,
}: {
  url: string | null;
  peutRegenerer: boolean;
  entreprise: { id: string; court: string } | null;
}) {
  const [etat, envoyer, enCours] = useActionState(regenerateCalendarLink, null);
  const [copie, setCopie] = useState<EtatCopie>(null);
  const [confirmer, setConfirmer] = useState(false);
  const champ = useRef<HTMLInputElement>(null);
  const urlEntreprise = url && entreprise ? `${url}&entreprise=${encodeURIComponent(entreprise.id)}` : null;
  const [montrer, setMontrer] = useState<"toutes" | "entreprise">("toutes");
  const lienMontre = montrer === "entreprise" && urlEntreprise ? urlEntreprise : url;

  async function copier(quoi: "toutes" | "entreprise") {
    const valeur = quoi === "toutes" ? url : urlEntreprise;
    if (!valeur) return;
    setMontrer(quoi);
    try {
      await navigator.clipboard.writeText(valeur);
      setCopie(quoi);
      // « Lien copié » s'efface ; un champ de copie à la main montré entre-temps reste (apresLeDelai).
      setTimeout(() => setCopie(apresLeDelai), 2500);
    } catch {
      // Presse-papiers refusé (page non sécurisée) : le lien est montré et sélectionné, et il reste à l'écran.
      setCopie("a_la_main");
      setTimeout(() => champ.current?.select(), 0);
    }
  }

  return (
    <Carte titre="Dans votre calendrier" className="pb-4">
      <p className="px-[18px] text-courant text-encre-2">
        Ces délais apparaissent dans le calendrier de votre téléphone et se mettent à jour tout seuls (en général toutes les heures).
      </p>
      {url ? (
        <div className="mt-3.5 space-y-2.5 px-[18px]">
          <BoutonLien href={url.replace(/^https?:\/\//, "webcal://")} icone={CalendarPlus} large>
            Ouvrir dans Calendrier
          </BoutonLien>
          <Bouton variante="secondaire" icone={copie === "toutes" ? Check : Copy} large onClick={() => copier("toutes")}>
            {copie === "toutes" ? "Lien copié" : "Copier le lien"}
          </Bouton>
          {entreprise && urlEntreprise && (
            <Bouton variante="discret" taille="compacte" icone={copie === "entreprise" ? Check : Copy} large onClick={() => copier("entreprise")}>
              {copie === "entreprise" ? "Lien copié" : `Copier le lien de ${entreprise.court} seulement`}
            </Bouton>
          )}
          {copie === "a_la_main" && lienMontre && (
            <input
              ref={champ}
              readOnly
              value={lienMontre}
              aria-label="Lien d'abonnement"
              onFocus={(e) => e.currentTarget.select()}
              className="min-h-13 w-full min-w-0 rounded-champ border-2 border-filet-fort bg-carte-2 px-4 text-courant text-encre focus:border-encre focus-visible:outline-none"
            />
          )}
          <p role="status" className="text-second text-encre-2">
            {copie === "a_la_main" ? `Lien sélectionné${NB}: copiez-le avec ⌘C ou Ctrl+C.` : copie ? <span className="sr-only">Lien copié.</span> : null}
          </p>
        </div>
      ) : (
        <p className="mt-3 px-[18px] text-courant font-semibold text-erreur">Le lien n&apos;est pas disponible pour le moment. Rechargez la page.</p>
      )}

      <p className="mx-[18px] mt-1 flex items-start gap-2 rounded-tuile bg-presse-fond px-3.5 py-3 text-second font-semibold text-presse">
        <TriangleAlert aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
        Toute personne qui a ce lien voit vos délais : gardez-le dans l&apos;équipe.
      </p>

      <details className="group/consignes mx-[18px] mt-3">
        <summary className="flex min-h-12 cursor-pointer list-none items-center text-courant font-bold text-action-texte hover:underline [&::-webkit-details-marker]:hidden">
          Comment faire, calendrier par calendrier
        </summary>
        <ul className="space-y-2.5 pt-1 text-second text-encre-2">
          <li>
            <b className="font-bold text-encre">iPhone</b> : touchez «{NB}Ouvrir dans Calendrier{NB}», ou Réglages › Calendrier › Comptes › Ajouter un
            compte › Autre › Ajouter un calendrier avec abonnement, et collez le lien.
          </li>
          <li>
            <b className="font-bold text-encre">Mac</b> : Calendrier, menu Fichier › Nouvel abonnement à un calendrier…, collez le lien, puis
            «{NB}Toutes les heures{NB}».
          </li>
          <li>
            <b className="font-bold text-encre">Infomaniak</b> : «{NB}Ajouter un calendrier{NB}», puis l&apos;abonnement par une adresse (iCal), et collez le lien.
          </li>
          <li>
            <b className="font-bold text-encre">Outlook ou Google Agenda</b> : ajoutez un calendrier «{NB}À partir de l&apos;URL{NB}» et collez le lien.
            Google le met à jour moins souvent, parfois une fois par jour.
          </li>
        </ul>
      </details>

      {peutRegenerer ? (
        <div className="mx-[18px] mt-2 border-t border-filet pt-3">
          <p className="text-second text-encre-2">Si le lien a circulé hors de l&apos;équipe, remplacez-le par un nouveau.</p>
          <Bouton variante="discret" taille="compacte" icone={RotateCcw} enCours={enCours} onClick={() => setConfirmer(true)} className="-ml-[18px]">
            Remplacer le lien
          </Bouton>
          {etat?.message && !enCours && (
            <p role="status" className="mt-1 text-second font-semibold text-action-texte">
              {etat.message}
            </p>
          )}
          {etat?.error && !enCours && (
            <p role="alert" className="mt-1 text-second font-semibold text-erreur">
              {etat.error}
            </p>
          )}
          {/* Le panneau est dans le formulaire (comme l'ancienne fenêtre) : son bouton « Remplacer le lien » l'envoie. */}
          <form action={envoyer} onSubmit={() => setConfirmer(false)}>
            <Panneau
              ouvert={confirmer}
              onFermer={() => setConfirmer(false)}
              titre="Remplacer le lien ?"
              intro="L'ancien lien cessera de marcher dans tous les calendriers abonnés : il faudra vous abonner à nouveau."
            >
              <div className="flex flex-col gap-2.5">
                <Bouton type="submit" icone={RotateCcw} large>
                  Remplacer le lien
                </Bouton>
                <Bouton variante="secondaire" large onClick={() => setConfirmer(false)}>
                  Garder l&apos;ancien
                </Bouton>
              </div>
            </Panneau>
          </form>
        </div>
      ) : (
        <p className="mx-[18px] mt-2 border-t border-filet pt-3 text-second text-encre-2">Si le lien a circulé hors de l&apos;équipe, un administrateur peut le remplacer.</p>
      )}
    </Carte>
  );
}
