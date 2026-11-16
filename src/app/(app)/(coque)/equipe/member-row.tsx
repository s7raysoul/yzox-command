"use client";

import { Pencil, ShieldCheck, User, UserMinus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Bouton } from "@/kit/bouton";
import { Champ } from "@/kit/champ";
import { Ligne } from "@/kit/ligne";
import { useMessage } from "@/kit/message";
import { Option, Panneau } from "@/kit/panneau";
import { Pastille } from "@/kit/pastille";
import { NAME_MAX, ROLES, type Role } from "@/team/rules";
import { Avis } from "@/app/(app)/_outils/avis";
import { initiales } from "@/app/(app)/_outils/textes";
import { confirmationRole } from "./changement-role";
import { removeMember, renameMember, updateMemberRole, type TeamState } from "./actions";

export type MemberView = {
  id: string;
  name: string;
  email: string | null;
  role: Role;
  /** État du compte en mots (connexion, invitation) ; null quand la pastille « Invitation envoyée » suffit. */
  status: string | null;
  /** Invitation envoyée, pas encore acceptée. */
  pending: boolean;
};

type Ecran = "choix" | "nom" | "role" | "retirer";

/**
 * Une personne de l'équipe (lot 7b) : une ligne (initiales, nom, e-mail, rôle ou invitation en attente). Elle s'ouvre sur un
 * panneau quand on peut y faire quelque chose : changer le nom (soi-même ou un administrateur), le rôle et retirer la personne
 * (administrateurs, jamais soi-même). Mêmes actions qu'avant ; le serveur vérifie les droits à chaque fois.
 */
export function MemberRow({ member, isSelf, canManage }: { member: MemberView; isSelf: boolean; canManage: boolean }) {
  const [ouvert, setOuvert] = useState(false);
  const [ecran, setEcran] = useState<Ecran>("choix");
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, startTransition] = useTransition();
  const router = useRouter();
  const montrer = useMessage();
  const peutRenommer = canManage || isSelf;
  const peutOuvrir = peutRenommer;
  const autreRole: Role = member.role === "admin" ? "membre" : "admin";
  const confirmation = confirmationRole({ nom: member.name, vers: autreRole, soiMeme: isSelf });

  function ouvrir() {
    setEcran("choix");
    setErreur(null);
    setOuvert(true);
  }

  function lancer(action: () => Promise<TeamState>) {
    setErreur(null);
    startTransition(async () => {
      const rendu: TeamState = await action().catch(() => ({ error: "Pas de réponse du serveur. Réessayez." }));
      if (rendu?.error) return setErreur(rendu.error);
      setOuvert(false);
      if (rendu?.message) montrer(rendu.message);
      router.refresh();
    });
  }

  // Le rôle se lit sous l'e-mail, en mots : à droite, une pastille prenait la place de l'e-mail au téléphone. La pastille reste
  // pour l'invitation en attente, qui demande un geste.
  const etat = member.pending ? <Pastille ton="presse">Invitation envoyée</Pastille> : undefined;

  return (
    <>
      <Ligne
        pastille={initiales(member.name)}
        titre={isSelf ? `${member.name} (vous)` : member.name}
        sousTitre={member.email ?? member.status ?? undefined}
        detail={
          member.role === "admin" ? (
            <span className="inline-flex items-center gap-1 text-action-texte">
              <ShieldCheck aria-hidden className="size-4 shrink-0 stroke-2" />
              {ROLES.admin}
            </span>
          ) : (
            <span className="font-medium text-encre-2">{ROLES.membre}</span>
          )
        }
        onClick={peutOuvrir ? ouvrir : undefined}
        etat={etat}
        fleche={peutOuvrir}
      />
      {peutOuvrir && (
        <Panneau
          ouvert={ouvert}
          onFermer={() => setOuvert(false)}
          verrouille={enCours}
          titre={member.name}
          intro={[member.email, member.status].filter(Boolean).join(". ") || undefined}
        >
          {ecran === "choix" && (
            <div className="flex flex-col gap-1">
              {peutRenommer && <Option icone={Pencil} titre="Changer le nom" detail="Le nom affiché dans l'application" onClick={() => setEcran("nom")} />}
              {canManage && (
                <Option
                  icone={autreRole === "admin" ? ShieldCheck : User}
                  titre={autreRole === "admin" ? "Faire administrateur" : "Repasser en membre"}
                  detail={autreRole === "admin" ? "Gère l'équipe et les réglages" : "Garde tout le travail de tous les jours"}
                  disabled={enCours}
                  onClick={() => setEcran("role")}
                />
              )}
              {canManage && !isSelf && <Option icone={UserMinus} titre="Retirer de l'équipe" detail="La personne ne pourra plus se connecter" onClick={() => setEcran("retirer")} />}
            </div>
          )}
          {ecran === "nom" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const nom = String(new FormData(e.currentTarget).get("full_name") ?? "");
                lancer(() => renameMember(member.id, nom));
              }}
              className="space-y-4"
            >
              <Champ label="Nom affiché" name="full_name" defaultValue={member.name} required maxLength={NAME_MAX} autoComplete="off" data-autofocus />
              <Bouton type="submit" large enCours={enCours}>
                {enCours ? "Enregistrement…" : "Enregistrer le nom"}
              </Bouton>
            </form>
          )}
          {ecran === "role" && (
            // Un changement de rôle se confirme toujours ; pour soi-même, la phrase dit qu'on perd ses droits tout de suite.
            <div className="space-y-4">
              <p className="text-courant font-bold">{confirmation.titre}</p>
              <Avis ton={isSelf ? "attention" : "neutre"}>{confirmation.phrase}</Avis>
              <Bouton variante={isSelf ? "encre" : "principal"} large icone={autreRole === "admin" ? ShieldCheck : User} enCours={enCours} onClick={() => lancer(() => updateMemberRole(member.id, autreRole))}>
                {confirmation.bouton}
              </Bouton>
              <Bouton variante="secondaire" large disabled={enCours} onClick={() => setEcran("choix")}>
                Garder le rôle actuel
              </Bouton>
            </div>
          )}
          {ecran === "retirer" && (
            <div className="space-y-4">
              <Avis ton="attention">Son compte est supprimé : la personne ne peut plus se connecter. Ses notes et ses lettres restent.</Avis>
              <Bouton variante="encre" large icone={UserMinus} enCours={enCours} onClick={() => lancer(() => removeMember(member.id))}>
                {`Retirer ${member.name}`}
              </Bouton>
              <Bouton variante="secondaire" large disabled={enCours} onClick={() => setEcran("choix")}>
                Garder dans l&apos;équipe
              </Bouton>
            </div>
          )}
          {erreur && !enCours && (
            <Avis ton="erreur" className="mt-3">
              {erreur}
            </Avis>
          )}
        </Panneau>
      )}
    </>
  );
}
