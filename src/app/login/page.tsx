import type { Metadata } from "next";
import { AuthCard } from "../auth-card";
import { POLICE_CONNEXION } from "../police-connexion";
import { MessageConnexion } from "../message-connexion";
import { LoginForm } from "./login-form";
import { SERVEUR_MUET, SESSION_EXPIREE } from "./mots";
import { NOM_APPLICATION } from "@/brand/marque";
import { METADONNEES_OUTIL } from "@/brand/metadonnees";
import { sessionRefusee, versSur } from "@/lib/apres-connexion";
import { BoutonLien } from "@/kit/bouton";

export const metadata: Metadata = { ...METADONNEES_OUTIL, title: { absolute: `Connexion — ${NOM_APPLICATION}` } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ erreur?: string; vers?: string | string[]; session?: string | string[] }> }) {
  const { erreur, vers: versBrut, session: sessionBrute } = await searchParams;
  const vers = versSur(versBrut);
  const session = sessionRefusee(sessionBrute);

  return (
    <AuthCard
      police={POLICE_CONNEXION}
      title="Connexion"
      description="Les chantiers à décrocher, chaque matin : mises à l'enquête et appels d'offres en Suisse romande."
      footer={
        <div className="space-y-1.5 text-second text-encre-2">
          <p>Mot de passe oublié ? Adressez-vous à un administrateur de l&apos;équipe.</p>
          <p>Pas encore de compte ? Demandez une invitation.</p>
        </div>
      }
    >
      {erreur === "lien" && (
        <MessageConnexion ton="attention" className="mb-5">
          Ce lien n&apos;est plus valable (déjà utilisé ou expiré). Connectez-vous, ou demandez une nouvelle invitation à un administrateur.
        </MessageConnexion>
      )}
      {session === "refusee" && (
        <MessageConnexion ton="attention" className="mb-5">
          {SESSION_EXPIREE}
        </MessageConnexion>
      )}
      {session === "indisponible" && (
        <div className="mb-5 space-y-3">
          <MessageConnexion ton="attention">{SERVEUR_MUET}</MessageConnexion>
          {/* Gris des cartes : un seul bouton vert plein sur la page, « Se connecter » juste dessous. */}
          <BoutonLien href={vers} large variante="secondaire">
            Réessayer
          </BoutonLien>
        </div>
      )}
      {/* L'adresse demandée avant la connexion (proxy : « /login?vers=… »), triée ici et de nouveau à la connexion. */}
      <LoginForm vers={vers} />
    </AuthCard>
  );
}
