"use client";

import { Copy, HandHelping, Link2, Mail, Send, Share2, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition, type TransitionStartFunction } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { cn } from "@/components/ui/cn";
import { Field, FormMessage, checkClass, inputClass, labelClass, textareaClass } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { isEmail } from "@/lib/validation";
import { ACCEPT_LINK_MARKER } from "@/quotes/email";
import { markQuoteSentAction, quoteShareLink, sendQuoteAction, shareQuoteAction } from "@/app/(app)/_devis/devis-actions";

/** E-mail proposé à l'ouverture de la fenêtre : destinataire, objet et message, tous modifiables. */
export type QuoteEmailDraft = { to: string; subject: string; body: string };

/** Manières d'envoyer : e-mail depuis l'application, lien de signature partagé par le patron, devis remis en main propre. */
type Way = "email" | "lien" | "main_propre";

/** Texte du partage (WhatsApp, SMS) : n° du devis et entreprise telle qu'au PDF ; `sent` : la page dit le devis envoyé (le lien est relu quand il change). */
type ShareSetup = { number: string; companyName: string; sent: boolean };

// Carte radio de 48 px : le vrai bouton radio est masqué, l'anneau de focus et la sélection passent sur la carte.
const wayClass = cn(
  "flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-control border border-line-strong bg-surface px-3 py-2 text-center text-[15px] font-medium text-fg transition-colors",
  "hover:border-faint hover:bg-surface-2 [&_.lucide]:size-4 [&_.lucide]:shrink-0 [&_.lucide]:text-muted",
  "peer-checked:border-accent peer-checked:bg-accent-soft peer-checked:[&_.lucide]:text-accent",
  "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent peer-disabled:cursor-not-allowed",
);

// Champ du lien : lecture seule, sélectionné au focus pour une copie à la main.
const linkFieldClass = cn(inputClass, "bg-surface-2 font-mono text-fg-2 lg:text-small");

/** Copie dans le presse-papiers ; false si le navigateur le refuse (permission, page non sécurisée). */
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Copie d'un texte qui arrive du serveur : Safari n'autorise l'écriture que pendant le geste, et la perd après l'attente
 * réseau. L'écriture commence donc au toucher avec une promesse (ClipboardItem) ; sinon, ou si elle échoue, copie après la
 * lecture (Chrome l'accepte). À appeler directement dans le gestionnaire du clic, avant tout `await`.
 */
async function copyWhenRead(read: Promise<string | null>) {
  try {
    if (typeof ClipboardItem !== "undefined" && typeof navigator.clipboard?.write === "function") {
      const blob = read.then((text) => {
        if (!text) throw new Error("Rien à copier.");
        return new Blob([text], { type: "text/plain" });
      });
      try {
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
        return true;
      } catch {
        // Promesse refusée par ce navigateur : copie ordinaire ci-dessous.
      }
    }
    const text = await read;
    return text ? await copyText(text) : false;
  } catch {
    return false;
  }
}

/**
 * Envoi du devis au client, de l'une des trois manières (cartes radio en tête) : par e-mail (seulement si l'envoi est réglé),
 * par un lien de signature que le patron partage lui-même, ou remis en main propre (seulement sans envoi réglé). Le geste qui
 * fait partir le devis vaut confirmation. Rendue hors du formulaire de l'éditeur (pas de formulaire imbriqué). L'action en
 * cours (`pending`) est suivie par l'éditeur : la fenêtre ne peut pas être fermée et son bouton d'envoi reste désactivé.
 * `presignName` : signataire dont la signature peut partir d'avance sur ce devis (case cochée), sinon null.
 * `hand` : raison qui empêche de noter le devis remis en main propre, null s'il peut l'être.
 * `lock` : raison qui empêche un envoi avec un nouveau lien, par e-mail ou par un lien (version acceptée, devis perdu).
 */
export function SendQuoteDialog({
  open,
  onClose,
  ...props
}: {
  open: boolean;
  onClose: () => void;
  onSent: (message: string) => void;
  onShared: () => void;
  pending: boolean;
  startTransition: TransitionStartFunction;
  quoteId: string;
  version: number;
  companyId: string;
  from: string | null;
  draft: QuoteEmailDraft;
  missingWarning: string | null;
  presignName: string | null;
  share: ShareSetup;
  hand: string | null;
  lock: string | null;
}) {
  return (
    <Dialog open={open} onClose={onClose} locked={props.pending} title="Envoyer le devis">
      {/* Contenu remonté à chaque ouverture : l'e-mail repart de la proposition, sans l'erreur précédente. */}
      {open && <SendForm onClose={onClose} {...props} />}
    </Dialog>
  );
}

type FormProps = Omit<Parameters<typeof SendQuoteDialog>[0], "open">;

function SendForm(props: FormProps) {
  const { from, pending, companyId } = props;
  const [way, setWay] = useState<Way>(from ? "email" : "lien");
  const [presign, setPresign] = useState(true);
  const [email, setEmail] = useState(props.draft);
  const [error, setError] = useState<string | null>(null);
  const ways: { value: Way; label: string; icon: React.ReactNode }[] = [
    ...(from ? [{ value: "email" as const, label: "Par e-mail", icon: <Mail aria-hidden /> }] : []),
    { value: "lien", label: "Par un lien", icon: <Link2 aria-hidden /> },
    ...(!from ? [{ value: "main_propre" as const, label: "Remis en main propre", icon: <HandHelping aria-hidden /> }] : []),
  ];

  const head = (
    <>
      <fieldset disabled={pending} className="min-w-0">
        <legend className={cn(labelClass, "mb-1.5")}>Manière d&apos;envoyer</legend>
        <div className="grid grid-cols-2 gap-2">
          {ways.map((w) => (
            <label key={w.value} className="relative flex">
              <input
                type="radio"
                name="maniere"
                value={w.value}
                checked={way === w.value}
                onChange={() => {
                  setWay(w.value);
                  setError(null);
                }}
                className="peer sr-only"
              />
              <span className={cn(wayClass, "flex-1")}>
                {w.icon}
                {w.label}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {!from && (
        <p className="text-small text-muted">
          Pour l&apos;envoyer par e-mail depuis l&apos;application,{" "}
          <Link href={`/entreprises/${companyId}#envoi`} className="font-medium text-accent hover:underline">
            configurez l&apos;envoi des e-mails
          </Link>
          .
        </p>
      )}
    </>
  );
  const presignBox = props.presignName && (
    <label className="flex min-h-10 cursor-pointer items-start gap-3">
      <input type="checkbox" checked={presign} onChange={(e) => setPresign(e.target.checked)} className={cn(checkClass, "mt-1")} />
      <span>
        <span className="block font-medium text-fg">Signer d&apos;avance ce devis (signature de {props.presignName})</span>
        <span className="block text-small text-muted">Le client verra votre signature à côté du cadre où il signe.</span>
      </span>
    </label>
  );
  const common = { ...props, head, presignBox, presign: props.presignName !== null && presign, error, setError };
  if (way === "main_propre") return <HandWay {...common} />;
  if (props.lock) return <LockedWay {...common} />;
  if (way === "email" && from) return <EmailWay {...common} from={from} email={email} setEmail={setEmail} />;
  return <LinkWay {...common} />;
}

type WayProps = FormProps & {
  head: React.ReactNode;
  presignBox: React.ReactNode;
  presign: boolean;
  error: string | null;
  setError: (error: string | null) => void;
};

/** Mise en page commune : cartes et contenu dans la zone qui défile, gestes en bas, toujours visibles. */
function Layout({ head, error, pending, missingWarning, footer, children }: WayProps & { footer: React.ReactNode; children: React.ReactNode }) {
  return (
    <>
      {/* Le défilement est sur une div : un fieldset ne défile pas dans Chromium, le contenu passerait sous les boutons. */}
      <div className="min-h-0 overflow-y-auto px-5 pt-4 pb-1">
        <div className="space-y-5">
          {head}
          {children}
          {missingWarning && <Notice tone="warning">{missingWarning}</Notice>}
        </div>
      </div>
      <div className="space-y-3 p-5">
        {error && !pending && <FormMessage>{error}</FormMessage>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{footer}</div>
      </div>
    </>
  );
}

/**
 * Version acceptée ou devis perdu : ni e-mail ni lien, la raison seulement. Un nouveau jeton couperait le lien où le client
 * retrouve son acceptation et remplacerait le PDF qu'il a signé (linkSendLock, même refus côté serveur).
 */
function LockedWay(props: WayProps) {
  return (
    <Layout {...props} footer={<Button onClick={props.onClose}>Fermer</Button>}>
      <p className="text-fg-2">{props.lock}</p>
    </Layout>
  );
}

/** Par e-mail : l'utilisateur relit l'e-mail, et le clic sur « Envoyer le devis » vaut confirmation. */
function EmailWay(
  props: WayProps & { from: string; email: QuoteEmailDraft; setEmail: (email: QuoteEmailDraft) => void },
) {
  const { onClose, onSent, pending, startTransition, quoteId, version, from, email, setEmail, presign, setError } = props;
  const formId = useId();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(null);
    if (!isEmail(email.to.trim())) return setError("Indiquez une adresse de destinataire valide.");
    if (!email.subject.trim()) return setError("Indiquez l'objet de l'e-mail.");
    if (!email.body.trim()) return setError("Écrivez le message.");
    startTransition(async () => {
      const result = await sendQuoteAction(quoteId, { ...email, version, presign });
      if (result.error) setError(result.error);
      else onSent(result.message ?? "Devis envoyé.");
    });
  }

  return (
    <Layout
      {...props}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            Annuler
          </Button>
          <Button type="submit" form={formId} variant="primary" icon={<Send aria-hidden />} loading={pending}>
            {pending ? "Envoi…" : "Envoyer le devis"}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate>
        <fieldset disabled={pending} className="min-w-0 space-y-5">
          <Field label="Destinataire">
            <input
              type="email"
              required
              maxLength={320}
              autoComplete="off"
              data-autofocus={props.draft.to ? undefined : true}
              value={email.to}
              onChange={(e) => setEmail({ ...email, to: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Objet">
            <input required maxLength={200} value={email.subject} onChange={(e) => setEmail({ ...email, subject: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Message">
            <textarea
              required
              rows={10}
              maxLength={10_000}
              value={email.body}
              onChange={(e) => setEmail({ ...email, body: e.target.value })}
              className={textareaClass}
            />
          </Field>
          {props.presignBox}
          <p className="text-small text-muted">
            Le devis PDF est joint. Une copie part dans votre boîte <span className="break-all">{from}</span>.
            {email.body.includes(ACCEPT_LINK_MARKER) && (
              <>
                {" "}
                « {ACCEPT_LINK_MARKER} » est remplacé par le lien personnel qui permet au client de consulter et d&apos;accepter le devis en ligne : un
                bouton avec le montant et la validité dans l&apos;e-mail mis en forme.
              </>
            )}
          </p>
        </fieldset>
      </form>
    </Layout>
  );
}

/**
 * Par un lien : un lien encore valable pour la version actuelle (celui de l'e-mail ou du partage précédent) est montré tel
 * quel, sans rien écrire ; sinon « Créer le lien de signature ». « Créer un nouveau lien » demande d'abord confirmation :
 * le nouveau jeton remplace l'ancien, et le lien déjà donné au client ne permettrait plus de signer. Le lien est relu à chaque
 * ouverture, même si la page dit le devis jamais envoyé : il a pu être partagé depuis un autre appareil ou par un autre membre.
 * Le serveur refuse aussi de remplacer sans confirmation un lien valable que la fenêtre n'a pas vu (linkExists).
 */
function LinkWay(props: WayProps) {
  const { onClose, onShared, pending, startTransition, quoteId, version, presign, share, setError } = props;
  // undefined : lecture du lien en cours, ou impossible (`unread`) ; null : aucun lien valable.
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  const [unread, setUnread] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [created, setCreated] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const confirmBox = useRef<HTMLDivElement>(null);
  const [canShare] = useState(() => typeof navigator !== "undefined" && typeof navigator.share === "function");

  useEffect(() => {
    let live = true;
    // Relue aussi après le premier partage (la page rafraîchie dit « envoyé ») : le lien qui vient d'être créé reste affiché.
    quoteShareLink(quoteId).then(
      (result) => live && setUrl((current) => current || result.url),
      // Lecture impossible : pas de bouton de création, un lien déjà donné au client serait remplacé sans le dire.
      () => {
        if (!live) return;
        setUnread(true);
        setError("Lien de signature illisible : réessayez.");
      },
    );
    return () => {
      live = false;
    };
  }, [quoteId, share.sent, attempt, setError]);

  // Au téléphone, la confirmation naît sous le bord de la zone qui défile : elle est amenée en vue.
  useEffect(() => {
    if (confirming) confirmBox.current?.scrollIntoView({ block: "nearest" });
  }, [confirming]);

  function retry() {
    setError(null);
    setUnread(false);
    setAttempt((n) => n + 1);
  }

  /** `replace` : remplacement confirmé d'un lien encore valable. */
  function create(replace: boolean) {
    if (pending) return;
    setError(null);
    setNote(null);
    startTransition(async () => {
      const result = await shareQuoteAction(quoteId, { version, presign, replace });
      if (result.linkExists) {
        // Lien donné entre-temps (autre appareil, autre membre) : il est montré s'il se relit, sinon son remplacement est
        // demandé, sans quoi un devis dont le lien ne se relit plus ne pourrait plus jamais en recevoir un.
        const existing = await quoteShareLink(quoteId).catch(() => null);
        if (existing?.url) {
          setUrl(existing.url);
          setNote("Un lien a déjà été partagé : le voici.");
        } else setConfirming(true);
        return;
      }
      if (result.error || !result.url) return setError(result.error ?? "Lien impossible à créer. Réessayez.");
      setUrl(result.url);
      setConfirming(false);
      setCreated(result.message ?? null);
      onShared();
    });
  }

  async function copy() {
    if (!url) return;
    // Note vidée d'abord : une seconde copie est annoncée elle aussi.
    setNote(null);
    if (await copyText(url)) setNote("Lien copié.");
    else {
      // Presse-papiers refusé : le lien est sélectionné pour une copie à la main.
      field.current?.select();
      setNote("Copiez le lien ci-dessus.");
    }
  }

  async function shareLink() {
    if (!url) return;
    setNote(null);
    try {
      await navigator.share({ title: `Devis n° ${share.number}`, text: `Devis n° ${share.number} de ${share.companyName}, à consulter et signer en ligne.`, url });
    } catch (e) {
      // Partage fermé par l'utilisateur : rien à dire ; sinon, la copie reste possible.
      if ((e as Error).name !== "AbortError") setNote("Partage impossible : copiez le lien.");
    }
  }

  // Remplacement d'un lien : celui affiché, ou celui que le serveur a trouvé sans que la fenêtre puisse le relire.
  const confirmation = (
    <div ref={confirmBox} className="a-verifier space-y-2 rounded-control px-3 py-2.5">
      <p className="flex items-start gap-2.5 text-small text-fg-2">
        <TriangleAlert className="mt-px size-4 text-accent" aria-hidden />
        <span className="min-w-0">
          {url ? "L'ancien lien ne permettra plus de signer." : "Un lien a déjà été partagé : l'ancien lien ne permettra plus de signer."}
        </span>
      </p>
      {/* Le nouveau PDF figé part signé d'avance seulement si la case, visible ici aussi, reste cochée. */}
      {props.presignBox}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" loading={pending} onClick={() => create(true)}>
          Confirmer
        </Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => setConfirming(false)}>
          Annuler
        </Button>
      </div>
    </div>
  );

  const close = (
    <Button onClick={onClose} disabled={pending}>
      {url || confirming ? "Fermer" : "Annuler"}
    </Button>
  );
  let footer: React.ReactNode = close;
  if (url === null && !confirming) {
    footer = (
      <>
        {close}
        <Button variant="primary" icon={<Link2 aria-hidden />} loading={pending} onClick={() => create(false)}>
          {pending ? "Création…" : "Créer le lien de signature"}
        </Button>
      </>
    );
  } else if (url === undefined && unread) {
    footer = (
      <>
        {close}
        <Button onClick={retry}>Réessayer</Button>
      </>
    );
  }
  return (
    <Layout {...props} footer={footer}>
      <p className="text-fg-2">
        Le client ouvre le devis, le télécharge et le signe en ligne. Envoyez-lui le lien par WhatsApp, SMS ou e-mail depuis votre téléphone.
      </p>
      {url === undefined && !unread && <p className="text-small text-muted">Recherche du lien déjà partagé…</p>}
      {url === null && (confirming ? confirmation : props.presignBox)}
      {url && (
        <div className="space-y-3">
          <label className="block">
            <span className={labelClass}>Lien de signature</span>
            <input
              ref={field}
              readOnly
              value={url}
              onFocus={(e) => e.currentTarget.select()}
              className={cn(linkFieldClass, "mt-1.5")}
            />
          </label>
          <div>
            {/* Un seul principal dans la fenêtre : pendant la confirmation d'un nouveau lien, c'est « Confirmer ». */}
            <div className="flex flex-col gap-2 sm:flex-row">
              {canShare && (
                <Button variant={confirming ? "secondary" : "primary"} icon={<Share2 aria-hidden />} onClick={shareLink}>
                  Partager
                </Button>
              )}
              <Button variant={canShare || confirming ? "secondary" : "primary"} icon={<Copy aria-hidden />} onClick={copy}>
                Copier le lien
              </Button>
            </div>
            {/* Zone toujours dans l'arbre (jamais masquée, vide au repos) : le texte qui y entre est annoncé. */}
            <p aria-live="polite" className="mt-2 text-small text-muted empty:mt-0">
              {note}
            </p>
          </div>
          {created && <FormMessage tone="success">{created}</FormMessage>}
          {!created &&
            (confirming ? (
              confirmation
            ) : (
              <Button size="sm" variant="ghost" icon={<Link2 aria-hidden />} onClick={() => setConfirming(true)} className="-ml-3">
                Créer un nouveau lien
              </Button>
            ))}
        </div>
      )}
    </Layout>
  );
}

/** Remis en main propre : le devis donné sur papier ou en PDF passe dans le suivi, sans lien pour le signer en ligne. */
function HandWay(props: WayProps) {
  const { onClose, onSent, pending, startTransition, quoteId, version, hand, setError } = props;

  function mark() {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      const result = await markQuoteSentAction(quoteId, version);
      if (result.error) setError(result.error);
      else onSent(result.message ?? "Devis noté comme remis en main propre.");
    });
  }

  return (
    <Layout
      {...props}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            Annuler
          </Button>
          {!hand && (
            <Button variant="primary" icon={<HandHelping aria-hidden />} loading={pending} onClick={mark}>
              Noter comme remis en main propre
            </Button>
          )}
        </>
      }
    >
      <p className="text-fg-2">Vous avez donné le devis au client sur papier ou en PDF. Il passe dans le suivi, sans lien pour le signer en ligne.</p>
      {hand && <p className="text-small text-muted">{hand}</p>}
    </Layout>
  );
}

/**
 * « Copier le lien » de l'avis d'envoi d'un devis partagé par lien : le lien encore valable est relu côté serveur au moment du
 * geste (jamais écrit dans la page), et la copie commence pendant le geste (copyWhenRead). Sans presse-papiers, il s'affiche
 * pour une copie à la main.
 */
export function CopyShareLink({ quoteId }: { quoteId: string }) {
  const [state, setState] = useState<{ note: string; url?: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function copy() {
    setState(null);
    const read = quoteShareLink(quoteId);
    const copied = copyWhenRead(read.then((result) => result.url, () => null));
    startTransition(async () => {
      const { url, accepted } = await read;
      if (accepted) return setState({ note: "Devis accepté : le client garde son lien." });
      if (!url) return setState({ note: "Ce lien n'est plus valable : partagez-en un nouveau." });
      setState((await copied) ? { note: "Lien copié." } : { note: "Copiez le lien ci-dessous.", url });
    });
  }

  return (
    <>
      <Button variant="ghost" size="sm" icon={<Copy aria-hidden />} loading={pending} onClick={copy} className="-my-1 align-middle">
        Copier le lien
      </Button>
      {/* Zone toujours dans l'arbre (vide au repos, sans place) : le texte qui y entre est annoncé. */}
      <span aria-live="polite">
        {state && (
          <>
            {" "}
            {state.note}
            {state.url && <span className="mt-1 block font-mono break-all select-all text-fg">{state.url}</span>}
          </>
        )}
      </span>
    </>
  );
}
