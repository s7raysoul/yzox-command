"use client";

import { MailCheck } from "lucide-react";
import { startTransition, useActionState } from "react";
import { Bouton } from "@/kit/bouton";
import { Champ } from "@/kit/champ";
import { RetourAction } from "@/app/(app)/_outils/avis";
import type { MailSettingsState } from "./mail-actions";

type Summary = { smtp_host: string; smtp_port: number; smtp_user: string; from_name: string | null; verified_at: string | null } | null;

/**
 * Boîte d'envoi des e-mails (Infomaniak) d'une entreprise : adresse, nom affiché, mot de passe, et le serveur (rarement à
 * changer). Même action qu'avant (saveMailSettings) : elle enregistre puis essaie la connexion, sans envoyer d'e-mail.
 */
export function MailSettingsForm({
  summary,
  defaultEmail,
  defaultName,
  action,
}: {
  summary: Summary;
  defaultEmail: string | null;
  defaultName: string;
  action: (state: MailSettingsState, formData: FormData) => Promise<MailSettingsState>;
}) {
  const [state, formAction, pending] = useActionState(action, null);

  return (
    <form
      action={formAction}
      // Soumission manuelle : React ne vide pas le formulaire quand l'essai de connexion échoue.
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        startTransition(() => formAction(formData));
      }}
      className="space-y-4 px-[18px] pb-2"
    >
      <Champ label="Adresse e-mail d'envoi" name="smtp_user" type="email" inputMode="email" required autoComplete="off" defaultValue={summary?.smtp_user ?? defaultEmail ?? ""} />
      <Champ label="Nom affiché" name="from_name" autoComplete="off" defaultValue={summary?.from_name ?? defaultName} aide="Le nom que voit la personne qui reçoit l'e-mail." />
      <Champ
        label="Mot de passe de la boîte"
        name="smtp_password"
        type="password"
        autoComplete="new-password"
        aide={`${summary ? "Vide : le mot de passe actuel est gardé. " : ""}Chiffré, jamais réaffiché. Avec la double authentification d'Infomaniak, prenez un mot de passe d'application.`}
      />
      <details className="group/serveur">
        <summary className="-mx-1 inline-flex min-h-12 cursor-pointer list-none items-center rounded-full px-1 text-second font-bold text-action-texte hover:underline [&::-webkit-details-marker]:hidden">
          Serveur et port
        </summary>
        <div className="mt-2 grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
          <Champ label="Serveur" name="smtp_host" autoComplete="off" defaultValue={summary?.smtp_host ?? "mail.infomaniak.com"} />
          <Champ label="Port" name="smtp_port" type="number" inputMode="numeric" defaultValue={summary?.smtp_port ?? 465} />
        </div>
      </details>
      <RetourAction etat={state} enCours={pending} />
      <Bouton type="submit" variante="secondaire" taille="compacte" icone={MailCheck} enCours={pending}>
        {pending ? "Vérification…" : "Enregistrer et vérifier la connexion"}
      </Bouton>
    </form>
  );
}
