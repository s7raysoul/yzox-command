"use client";

import { refusDesCrochets } from "@/offers/crochets";
import { CircleAlert, CircleCheck, Copy, Ellipsis, LoaderCircle, Mail, Mailbox, Phone, RefreshCw, Send, Trash2 } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { startTransition as startFormTransition, useActionState, useId, useRef, useState, useTransition } from "react";
import { Button, ButtonLink, buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Dialog } from "@/components/ui/dialog";
import { Field, checkClass, inputClass, labelClass, selectClass, textareaClass } from "@/components/ui/field";
import { Matiere, type Material } from "@/components/ui/matiere";
import { Menu, menuItemClass } from "@/components/ui/menu";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { ScoreBars } from "@/components/ui/score";
import { PLACEHOLDER_ERROR, contactMailto, placeholderCount, sentTexts, type ContactContent } from "@/contacts/content";
import { shortDate } from "@/lib/format";
import { isEmail } from "@/lib/validation";
import { ConfirmSendDialog } from "./send-controls";
import { lowerFirst } from "@/lib/libelles";
import { ReturnCheck, rememberOutbound } from "../../../tri/return-check";
import { useRefreshWhile } from "../../../tri/use-refresh-while";
import { ignoreContact, regenerateContact, saveContact, type ContactActionState } from "@/app/(app)/_lettres/lettre-commune-actions";

type Channel = "email" | "courrier" | "telephone";

export type EditorCompany = {
  id: string;
  name: string;
  shortName: string;
  material: Material;
  score: number;
  /** Envoi d'e-mails configuré : le message peut partir de l'application. */
  canSend: boolean;
  /** Bloc de signature ajouté à l'e-mail (lien « Ouvrir dans ma messagerie »). */
  signature: string;
};

export type EditorContact = {
  id: string;
  status: string;
  channel: Channel | null;
  recipientKind: string | null;
  recipientName: string;
  recipientEmail: string;
  recipientPhone: string;
  recipientAddress: string;
  recipientSource: string | null;
  leadCompanyId: string;
  companyIds: string[];
  content: ContactContent;
  error: string | null;
  sentAt: string | null;
  sentVia: string | null;
  nextActionOn: string | null;
};

const CHANNELS: { value: Channel; label: string; icon: typeof Mail }[] = [
  { value: "email", label: "E-mail", icon: Mail },
  { value: "courrier", label: "Courrier", icon: Mailbox },
  { value: "telephone", label: "Appel", icon: Phone },
];

const VIA_LABELS: Record<string, string> = { app: "par e-mail", messagerie: "par e-mail", courrier: "par courrier", telephone: "par téléphone" };
const MAX_COMPANIES = 5;
// Une adresse postale complète finit par le NPA et la localité (même règle que l'envoi).
const NPA_LINE_RE = /^(CH-)?[1-9]\d{3}\s+\S/;

/** Texte tel que le serveur l'enregistre : le formulaire envoie les retours à la ligne en « \r\n », puis les espaces autour sont retirés. */
function tidy(value: string) {
  return value.replace(/\r\n?/g, "\n").trim();
}

/** Adresse postale telle que le serveur l'enregistre : lignes sans espaces autour, lignes vides retirées. */
function addressLines(value: string) {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}

/** Phrase terminée par un point, sans en doubler un (« le 11 nov. »). */
function sentence(text: string) {
  return /[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`;
}

/**
 * Éditeur du message commun : moyen d'envoi et destinataire, entreprises et signataire, textes, puis l'action du canal
 * (envoyer, ouvrir la messagerie, ajouter au courrier, appeler). Tout envoi reste bloqué tant qu'un « [à compléter] » reste.
 */
export function ContactEditor({
  heading,
  suiviHref,
  today,
  contact,
  companies,
  architect,
}: {
  heading: string;
  suiviHref: string;
  today: string;
  contact: EditorContact;
  companies: EditorCompany[];
  architect: { id: string; name: string; ne_plus_contacter?: boolean | null } | null;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const sendRef = useRef<HTMLButtonElement>(null);
  const blockedId = useId();
  const tooLongId = useId();
  const [state, formAction, saving] = useActionState<ContactActionState, FormData>(async (prev, formData) => {
    try {
      return await saveContact(contact.id, prev, formData);
    } catch (e) {
      // Redirection (session expirée) : Next la gère lui-même.
      unstable_rethrow(e);
      return { error: "Pas de réseau : rien n'a été enregistré. Réessayez." };
    }
  }, null);
  // Bouton qui a soumis le formulaire, pour afficher la roue sur celui-là seulement.
  const [intent, setIntent] = useState<"save" | "send" | "courrier">("save");
  const [channel, setChannel] = useState<Channel | null>(contact.channel);
  const [name, setName] = useState(contact.recipientName);
  const [email, setEmail] = useState(contact.recipientEmail);
  const [phone, setPhone] = useState(contact.recipientPhone);
  const [address, setAddress] = useState(contact.recipientAddress);
  const [chosen, setChosen] = useState(contact.companyIds);
  const [lead, setLead] = useState(contact.leadCompanyId);
  const [texts, setTexts] = useState(contact.content);
  const [saveToArchitect, setSaveToArchitect] = useState(true);
  const [confirmSend, setConfirmSend] = useState(false);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [other, setOther] = useState<{ text: string; error: boolean } | null>(null);
  const [busy, startTransition] = useTransition();

  useRefreshWhile(contact.status === "preparation");

  const editable = ["pret", "a_imprimer", "erreur"].includes(contact.status);
  const leadCompany = companies.find((c) => c.id === lead) ?? null;
  // Comparé aux valeurs telles que le serveur les range (retours à la ligne, espaces, signataire en tête des entreprises) : après un
  // enregistrement qui ne remonte pas l'éditeur, comme « Ajouter au courrier », le formulaire n'est plus considéré comme modifié.
  const dirty =
    channel !== contact.channel ||
    tidy(name) !== tidy(contact.recipientName) ||
    tidy(email) !== tidy(contact.recipientEmail) ||
    tidy(phone) !== tidy(contact.recipientPhone) ||
    addressLines(address) !== addressLines(contact.recipientAddress) ||
    lead !== contact.leadCompanyId ||
    [...chosen].sort().join() !== [...contact.companyIds].sort().join() ||
    (["email_subject", "email_body", "cover_letter", "call_script"] as const).some((key) => tidy(texts[key]) !== tidy(contact.content[key]));

  // Textes qui partiraient par le moyen choisi : un « [à compléter] » y bloque l'envoi.
  const via = channel === "courrier" ? "courrier" : channel === "telephone" ? "telephone" : "messagerie";
  // Refus de dernier recours : tout crochet resté dans ce qui partirait (texte, ou signature de la fiche pour l'e-mail).
  const trous = placeholderCount(...sentTexts(via, texts));
  const crochets = refusDesCrochets(sentTexts(via, texts), channel === "email" ? (leadCompany?.signature ?? null) : null);
  const blocking = trous > 0 ? trous : crochets ? 1 : 0;
  const remaining = placeholderCount(texts.email_subject, texts.email_body, texts.cover_letter, texts.call_script);
  const emailText = leadCompany ? `${texts.email_body}\n\n${leadCompany.signature}` : "";
  const mailto = channel === "email" && leadCompany && !crochets ? contactMailto(email || null, texts.email_subject, emailText) : null;
  const addressComplete = NPA_LINE_RE.test(address.trim().split(/\r?\n/).filter(Boolean).pop() ?? "");
  const requester = contact.recipientKind === "requerant" || contact.recipientKind === "proprietaire";
  const recipientLabel = name || email || phone || "le destinataire";

  function setText(key: keyof Omit<ContactContent, "missing_info">, value: string) {
    setTexts((prev) => ({ ...prev, [key]: value }));
  }

  function toggleCompany(companyId: string) {
    const next = chosen.includes(companyId) ? chosen.filter((id) => id !== companyId) : [...chosen, companyId];
    setChosen(next);
    // L'entreprise qui signe fait toujours partie des entreprises cochées.
    if (!next.includes(lead) && next.length > 0) setLead(next[0]);
  }

  function runOther(action: () => Promise<ContactActionState>) {
    startTransition(async () => {
      try {
        const result = await action();
        if (result?.error) setOther({ text: result.error, error: true });
        else if (result?.message) setOther({ text: result.message, error: false });
      } catch {
        setOther({ text: "Pas de réseau : réessayez.", error: true });
      }
    });
  }

  /** Lien vers la messagerie ou le téléphone : les modifications partent en même temps, pour noter l'envoi tel qu'il est parti. */
  function outbound(kind: "mail" | "call") {
    rememberOutbound({ contactId: contact.id, kind, recipient: recipientLabel, project: heading });
    if (dirty) formRef.current?.requestSubmit();
  }

  let primary: React.ReactNode = null;
  if (editable && channel === "email" && leadCompany?.canSend) {
    primary = (
      <Button
        variant="primary"
        icon={<Send aria-hidden />}
        disabled={blocking > 0 || !isEmail(email) || saving}
        aria-describedby={blocking > 0 ? blockedId : undefined}
        loading={saving && intent === "send"}
        onClick={() => setConfirmSend(true)}
        className="max-sm:order-first max-sm:w-full"
      >
        Envoyer l&apos;e-mail
      </Button>
    );
  } else if (editable && channel === "email" && mailto) {
    primary =
      blocking > 0 ? (
        <Button variant="primary" icon={<Mail aria-hidden />} disabled aria-describedby={blockedId} className="max-sm:order-first max-sm:w-full">
          Ouvrir dans ma messagerie
        </Button>
      ) : (
        <>
          {/* Lien trop long pour porter le texte : il ne contient que l'objet, le texte se colle à la main. */}
          {!mailto.full && (
            <Button
              icon={<Copy aria-hidden />}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(emailText);
                  setOther({ text: "Texte copié : collez-le dans votre messagerie.", error: false });
                } catch {
                  setOther({ text: "Copie impossible : copiez le texte de l'e-mail à la main.", error: true });
                }
              }}
            >
              Copier le texte
            </Button>
          )}
          <a
            href={mailto.href}
            onClick={() => outbound("mail")}
            aria-describedby={mailto.full ? undefined : tooLongId}
            className={buttonClass({ variant: "primary", className: "max-sm:order-first max-sm:w-full" })}
          >
            <Mail aria-hidden />
            Ouvrir dans ma messagerie
          </a>
        </>
      );
  } else if (contact.status === "a_imprimer" && channel === "courrier" && !dirty) {
    primary = (
      <ButtonLink href="/lettres-a-imprimer" variant="primary" icon={<Mailbox aria-hidden />} className="max-sm:order-first max-sm:w-full">
        Voir le courrier à poster
      </ButtonLink>
    );
  } else if (editable && channel === "courrier") {
    primary = (
      <Button
        type="submit"
        name="intent"
        value="courrier"
        variant="primary"
        icon={<Mailbox aria-hidden />}
        disabled={blocking > 0 || !addressComplete || !name.trim() || saving}
        aria-describedby={blocking > 0 ? blockedId : undefined}
        loading={saving && intent === "courrier"}
        className="max-sm:order-first max-sm:w-full"
      >
        Ajouter au courrier
      </Button>
    );
  } else if (editable && channel === "telephone") {
    primary =
      blocking > 0 || !phone.trim() ? (
        <Button variant="primary" icon={<Phone aria-hidden />} disabled aria-describedby={blocking > 0 ? blockedId : undefined} className="max-sm:order-first max-sm:w-full">
          Appeler
        </Button>
      ) : (
        <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} onClick={() => outbound("call")} className={buttonClass({ variant: "primary", className: "max-sm:order-first max-sm:w-full" })}>
          <Phone aria-hidden />
          Appeler
        </a>
      );
  }

  // « Ne plus contacter » : ni messagerie, ni appel vers un architecte marqué (l'envoi est aussi refusé par le serveur).
  if (architect?.ne_plus_contacter && !requester && primary !== null && channel !== "courrier") {
    primary = (
      <Button variant="primary" icon={channel === "telephone" ? <Phone aria-hidden /> : <Mail aria-hidden />} disabled className="max-sm:order-first max-sm:w-full">
        L&apos;architecte a demandé à ne plus être contacté
      </Button>
    );
  }

  // Pendant un enregistrement, l'ancien résultat s'efface : la zone annonce le nouveau.
  const feedback = other ?? (saving ? null : state?.error ? { text: state.error, error: true } : state?.message ? { text: state.message, error: false } : null);

  return (
    <div className="space-y-6">
      {contact.status === "preparation" && (
        <Notice icon={<LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden />}>
          Rédaction du message… Environ une minute : la page se met à jour d&apos;elle-même.
        </Notice>
      )}
      {contact.status === "erreur" && (
        <Notice tone="danger" icon={<CircleAlert aria-hidden />}>
          {/* L'erreur enregistrée finit souvent par « : réessayez. », que la consigne qui suit remplace. */}
          {sentence(contact.error?.replace(/\s*:\s*réessayez\.?$/i, "") || "La rédaction a échoué")} Régénérez le message depuis le menu « … » (Plus
          d&apos;actions), ou écrivez-le vous-même.
        </Notice>
      )}
      {contact.status === "envoye" && (
        <Notice tone="success" icon={<CircleCheck aria-hidden />}>
          {sentence(`Envoyé${contact.sentAt ? ` le ${shortDate(contact.sentAt, today)}` : ""}${contact.sentVia ? ` ${VIA_LABELS[contact.sentVia] ?? ""}` : ""}`)}
          {contact.nextActionOn && ` ${sentence(`Prochaine action le ${shortDate(contact.nextActionOn, today)}`)}`}{" "}
          <Link href={suiviHref} prefetch={false} className="font-medium underline">
            Voir le suivi
          </Link>
        </Notice>
      )}
      {contact.status === "ignore" && <Notice>Message écarté : le chantier est revenu dans le tri.</Notice>}

      <form
        ref={formRef}
        action={formAction}
        // Soumission manuelle : React ne vide pas le formulaire après l'enregistrement.
        onSubmit={(e) => {
          e.preventDefault();
          const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
          const formData = new FormData(e.currentTarget, submitter);
          const next = formData.get("intent");
          setIntent(next === "send" || next === "courrier" ? next : "save");
          setOther(null);
          startFormTransition(() => formAction(formData));
        }}
        className="grid gap-6 lg:grid-cols-12 lg:gap-8"
      >
        <fieldset disabled={!editable} className="contents">
          <legend className="sr-only">Message commun</legend>
          <div className="min-w-0 space-y-6 lg:col-span-8 lg:row-start-1">
            <Panel title="Message">
              <div className="space-y-5">
                {remaining > 0 && (
                  <Notice tone="warning" icon={<CircleAlert aria-hidden />}>
                    {contact.content.missing_info.length > 0
                      ? `${contact.content.missing_info.length} information${contact.content.missing_info.length > 1 ? "s" : ""} à compléter : ${contact.content.missing_info.map(lowerFirst).join(", ").replace(/\.$/, "")}.`
                      : `${remaining} « [à compléter] » à remplacer dans le texte.`}{" "}
                    {leadCompany && (
                      <Link href={`/entreprises/${leadCompany.id}`} className="font-medium underline">
                        Compléter la fiche {/^[aeiouyàâéèêîïôû]/i.test(leadCompany.name) ? "d'" : "de "}
                        {leadCompany.name}
                      </Link>
                    )}
                  </Notice>
                )}
                <Field label="Objet">
                  <input name="email_subject" value={texts.email_subject} onChange={(e) => setText("email_subject", e.target.value)} maxLength={300} className={inputClass} />
                </Field>
                <Field label="Texte de l'e-mail" hint={leadCompany ? `La signature de ${leadCompany.shortName} est ajoutée à l'envoi.` : undefined}>
                  <textarea name="email_body" rows={10} value={texts.email_body} onChange={(e) => setText("email_body", e.target.value)} maxLength={10_000} className={textareaClass} />
                </Field>
                <Field label="Lettre" hint="Imprimée sous l'en-tête de l'entreprise qui signe, avec sa signature.">
                  <textarea name="cover_letter" rows={12} value={texts.cover_letter} onChange={(e) => setText("cover_letter", e.target.value)} maxLength={20_000} className={textareaClass} />
                </Field>
                <Field label="Script d'appel">
                  <textarea name="call_script" rows={4} value={texts.call_script} onChange={(e) => setText("call_script", e.target.value)} maxLength={3000} className={textareaClass} />
                </Field>
              </div>
            </Panel>
          </div>

          <div className="min-w-0 space-y-6 lg:col-span-4 lg:row-span-2 lg:row-start-1">
            <Panel title="Destinataire" id="destinataire">
              <div className="space-y-5">
                <fieldset className="min-w-0">
                  <legend className={labelClass}>Moyen d&apos;envoi</legend>
                  <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-control border border-line-strong p-1">
                    {CHANNELS.map(({ value, label, icon: Icon }) => (
                      <label
                        key={value}
                        className="flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-[7px] text-small font-medium text-muted transition-colors hover:text-fg has-checked:bg-accent-soft has-checked:text-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-accent has-disabled:cursor-not-allowed"
                      >
                        <input type="radio" name="channel" value={value} checked={channel === value} onChange={() => setChannel(value)} className="sr-only" />
                        <Icon className="size-4" aria-hidden />
                        {label}
                      </label>
                    ))}
                  </div>
                  {channel === null && <p className="mt-1.5 text-small text-muted">Choisissez comment joindre le destinataire.</p>}
                </fieldset>
                <Field label="Nom">
                  <input name="recipient_name" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} autoComplete="off" className={inputClass} />
                </Field>
                <Field label="E-mail" error={channel === "email" && email && !isEmail(email) ? "L'adresse e-mail n'est pas valide. Vérifiez-la." : undefined}>
                  <input
                    name="recipient_email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    maxLength={320}
                    autoComplete="off"
                    aria-invalid={channel === "email" && Boolean(email) && !isEmail(email)}
                    className={inputClass}
                  />
                </Field>
                <Field label="Téléphone">
                  <input name="recipient_phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} autoComplete="off" className={inputClass} />
                </Field>
                <Field
                  label="Adresse postale"
                  hint="Une ligne par élément, NPA et localité sur la dernière."
                  error={channel === "courrier" && address.trim() && !addressComplete ? "Adresse incomplète : complétez-la." : undefined}
                >
                  <textarea
                    name="recipient_address"
                    rows={3}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    maxLength={500}
                    aria-invalid={channel === "courrier" && Boolean(address.trim()) && !addressComplete}
                    className={cn(textareaClass, "min-h-0")}
                  />
                </Field>
                {contact.recipientSource && <p className="text-small text-muted">Source : {contact.recipientSource}</p>}
                {architect && contact.recipientKind === "architecte" && (
                  <label className="flex items-start gap-2.5 text-small text-fg-2">
                    <input
                      type="checkbox"
                      name="save_to_architect"
                      checked={saveToArchitect}
                      onChange={(e) => setSaveToArchitect(e.target.checked)}
                      className={cn(checkClass, "mt-0.5")}
                    />
                    Enregistrer cette adresse dans la fiche de {architect.name}
                  </label>
                )}
                {requester && (
                  <Notice>
                    Le {contact.recipientKind === "proprietaire" ? "propriétaire" : "requérant"} est peut-être un particulier : une seule lettre, sans
                    relance automatique.
                  </Notice>
                )}
              </div>
            </Panel>

            <Panel title="Entreprises">
              <div className="space-y-5">
                {/* min-w-0 : un fieldset prend par défaut la largeur de son contenu, ce qui empêchait les noms de se couper. */}
                <fieldset className="min-w-0">
                  <legend className={labelClass}>Entreprises concernées</legend>
                  <ul className="mt-2 space-y-1">
                    {companies.map((company) => {
                      const on = chosen.includes(company.id);
                      return (
                        <li key={company.id}>
                          <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-[15px] text-fg has-disabled:cursor-not-allowed has-disabled:opacity-60">
                            <input
                              type="checkbox"
                              name="company_ids"
                              value={company.id}
                              checked={on}
                              disabled={!on && chosen.length >= MAX_COMPANIES}
                              onChange={() => toggleCompany(company.id)}
                              className={checkClass}
                            />
                            <Matiere kind={company.material} />
                            <span className="min-w-0 flex-1 truncate" title={company.name}>
                              {company.name}
                            </span>
                            <ScoreBars score={company.score} />
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                  {chosen.length === 0 && <p className="mt-1.5 text-small text-danger">Choisissez au moins une entreprise.</p>}
                </fieldset>
                <Field label="Entreprise qui signe">
                  <select name="lead_company_id" value={lead} onChange={(e) => setLead(e.target.value)} className={selectClass}>
                    {companies
                      .filter((c) => chosen.includes(c.id))
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </Field>
              </div>
            </Panel>
          </div>

          {/* Téléphone : barre collée au-dessus des onglets ; ordinateur : sous le message. */}
          {editable && (
            <div className="sticky bottom-[calc(var(--tab-bar-height)+1px+env(safe-area-inset-bottom))] z-20 -mx-5 space-y-2 border-t border-line bg-surface px-5 py-3 lg:static lg:col-span-8 lg:row-start-2 lg:mx-0 lg:border-0 lg:bg-transparent lg:p-0">
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Menu
                  label="Plus d'actions"
                  placement="top-start"
                  trigger={<Ellipsis aria-hidden />}
                  triggerClassName="grid size-10 place-items-center rounded-control border border-line-strong bg-surface text-fg-2 hover:bg-surface-2"
                  className="mr-auto"
                >
                  <button type="button" role="menuitem" className={menuItemClass} onClick={() => setConfirmRegenerate(true)}>
                    <RefreshCw aria-hidden />
                    Régénérer le message
                  </button>
                  <button type="button" role="menuitem" className={menuItemClass} onClick={() => runOther(() => ignoreContact(contact.id))}>
                    <Trash2 aria-hidden />
                    Écarter ce message
                  </button>
                </Menu>
                <Button
                  type="submit"
                  variant={primary ? "secondary" : "primary"}
                  loading={saving && intent === "save"}
                  disabled={chosen.length === 0 || saving || busy}
                  className="max-sm:flex-1"
                >
                  {saving && intent === "save" ? "Enregistrement…" : "Enregistrer"}
                </Button>
                {primary}
                <button ref={sendRef} type="submit" name="intent" value="send" hidden tabIndex={-1} aria-hidden />
              </div>
              {blocking > 0 && (
                // « À vérifier » : cadre tireté et triangle de la Notice ; l'identifiant décrit les boutons d'envoi bloqués.
                <div id={blockedId}>
                  <Notice tone="warning">{trous > 0 ? PLACEHOLDER_ERROR : crochets}</Notice>
                </div>
              )}
              {blocking === 0 && mailto && !mailto.full && !leadCompany?.canSend && (
                <p id={tooLongId} className="text-small text-muted">
                  Le texte est trop long pour le lien : copiez-le, puis collez-le dans votre messagerie.
                </p>
              )}
              <div aria-live="polite">
                {feedback && <p className={cn("text-small", feedback.error ? "text-danger" : "text-success")}>{feedback.text}</p>}
              </div>
            </div>
          )}
        </fieldset>
      </form>

      {/* Hors du formulaire : la feuille du retour a son propre formulaire (date de visite ou de rappel). */}
      <ReturnCheck />

      <ConfirmSendDialog
        open={confirmSend}
        onClose={() => setConfirmSend(false)}
        onConfirm={() => formRef.current?.requestSubmit(sendRef.current)}
        title="Envoyer le message commun ?"
        recipient={email}
      />
      <Dialog open={confirmRegenerate} onClose={() => setConfirmRegenerate(false)} title="Régénérer le message ?" description="Le texte actuel sera remplacé.">
        <div className="flex flex-col-reverse gap-2 p-5 sm:flex-row sm:justify-end">
          <Button onClick={() => setConfirmRegenerate(false)}>Annuler</Button>
          <Button
            variant="primary"
            icon={<RefreshCw aria-hidden />}
            onClick={() => {
              setConfirmRegenerate(false);
              runOther(() => regenerateContact(contact.id));
            }}
          >
            Régénérer
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
