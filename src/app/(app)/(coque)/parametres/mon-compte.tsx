"use client";

import { KeyRound, LogOut } from "lucide-react";
import { useState } from "react";
import { signOut } from "@/app/login/actions";
import { Bouton } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { Ligne } from "@/kit/ligne";
import { Panneau } from "@/kit/panneau";

/**
 * Mon compte, en tête de Réglages : qui est connecté, le mot de passe, et la déconnexion, qui se confirme dans un panneau (un
 * seul appui ne déconnecte pas). Même place au téléphone et sur ordinateur ; /chercher y mène (#compte).
 */
export function MonCompte({ nom, email }: { nom: string; email: string }) {
  const [confirmer, setConfirmer] = useState(false);
  const [enCours, setEnCours] = useState(false);
  return (
    <Carte id="compte" titre="Mon compte" className="scroll-mt-6">
      <p className="px-[18px] pb-1 text-courant">
        <span className="font-semibold">{nom}</span>
        {email && email !== nom && <span className="block text-second text-encre-2">{email}</span>}
      </p>
      <Ligne href="/mot-de-passe" pastille={<KeyRound />} titre="Changer mon mot de passe" fleche />
      <Ligne onClick={() => setConfirmer(true)} pastille={<LogOut />} titre="Se déconnecter" sousTitre="Sur cet appareil" />
      <Panneau
        ouvert={confirmer}
        onFermer={() => setConfirmer(false)}
        verrouille={enCours}
        titre="Se déconnecter de cet appareil ?"
        intro="Pour revenir, il faudra votre e-mail et votre mot de passe. Les autres appareils restent connectés."
      >
        <form action={signOut} onSubmit={() => setEnCours(true)} className="flex flex-col gap-2.5">
          <Bouton type="submit" large enCours={enCours} icone={LogOut}>
            Se déconnecter
          </Bouton>
          <Bouton variante="secondaire" large onClick={() => setConfirmer(false)} disabled={enCours}>
            Rester connecté
          </Bouton>
        </form>
      </Panneau>
    </Carte>
  );
}
