import { MessageSquareText, PenLine, Phone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Panel } from "@/components/ui/panel";
import { formatAmount } from "@/estimates/numbers";
import { longDateTime, relativeDateTime, todayZurich } from "@/lib/format";
import type { ChosenOption } from "@/quotes/accept";

/** Signaux et messages du client sur le devis envoyé (écrits par le serveur depuis l'espace client du lien). */
export type ClientActivityData = {
  /** Canal du dernier envoi : « lien » (lien de signature partagé par le patron) ou « email ». */
  channel: string | null;
  sentAt: string | null;
  sentTo: string | null;
  viewCount: number;
  firstViewedAt: string | null;
  lastViewedAt: string | null;
  pdfDownloadCount: number;
  pdfDownloadedAt: string | null;
  /** Envoyé (e-mail ou lien) depuis la mise en service du suivi : sinon, zéro consultation ne veut pas dire « jamais ouvert ». */
  viewsTracked: boolean;
  messages: { id: string; kind: string; body: string | null; phone: string | null; created_at: string; quote_version: number }[];
  acceptance: {
    accepted_at: string;
    accepted_name: string;
    consent_text: string;
    quote_version: number;
    signature_png: string;
    pdf_sha256: string | null;
    ip_hash: string | null;
    user_agent_hash: string | null;
    confirmation_sent_at: string | null;
    /** Options cochées par le client en signant. */
    chosen_options: ChosenOption[];
  } | null;
};

/** bytea lu par l'API (« \x89504e… ») en image affichable. */
function pngDataUrl(hex: string) {
  return `data:image/png;base64,${Buffer.from(hex.replace(/^\\x/, ""), "hex").toString("base64")}`;
}

function Fact({ label, children, hint }: { label: string; children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-small text-muted">{label}</dt>
      <dd className="mt-0.5 font-medium break-words text-fg tabular-nums">{children}</dd>
      {hint && <dd className="text-small text-muted">{hint}</dd>}
    </div>
  );
}

function times(n: number) {
  return n > 1 ? `${n} fois` : "1 fois";
}

export function ClientActivity({ data }: { data: ClientActivityData }) {
  const today = todayZurich();
  const { acceptance, messages } = data;
  return (
    <Panel title="Activité du client" description="Consultations du lien envoyé ou partagé, questions et acceptation, comptées depuis le premier envoi.">
      <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Lien partagé par le patron : l'adresse du client sert aux relances, le devis n'y est pas parti. */}
        <Fact label={data.channel === "lien" ? "Lien partagé" : "Envoyé"} hint={data.channel !== "lien" && data.sentTo && <span className="break-all">à {data.sentTo}</span>}>
          {data.sentAt ? relativeDateTime(data.sentAt, today) : "Pas encore envoyé"}
        </Fact>
        <Fact label="Consultations" hint={data.firstViewedAt && `Première ${relativeDateTime(data.firstViewedAt, today)}`}>
          {data.viewCount > 0 ? `Consulté ${times(data.viewCount)}` : data.viewsTracked ? "Jamais ouvert" : "Consultations non suivies pour cet envoi"}
        </Fact>
        <Fact label="Dernière consultation">{data.lastViewedAt ? relativeDateTime(data.lastViewedAt, today) : data.viewsTracked ? "Aucune" : "Non suivie"}</Fact>
        <Fact label="PDF" hint={data.pdfDownloadedAt && `Dernier ${relativeDateTime(data.pdfDownloadedAt, today)}`}>
          {data.pdfDownloadCount > 0 ? `Téléchargé ${times(data.pdfDownloadCount)}` : data.viewsTracked ? "Pas téléchargé" : "Non suivi"}
        </Fact>
      </dl>

      {acceptance && (
        <section aria-labelledby="preuve-acceptation" className="mt-6 border-t border-line pt-5">
          <h3 id="preuve-acceptation" className="flex items-center gap-2 font-display text-[15px] text-fg">
            <PenLine className="text-success" aria-hidden />
            Acceptation signée
          </h3>
          <div className="mt-3 grid gap-5 md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
            {/* Fond blanc dans les deux modes : l'encre de la signature est sombre sur fond transparent. */}
            <div className="rounded-row border border-line bg-white p-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- image en data URL, sans optimisation possible */}
              <img src={pngDataUrl(acceptance.signature_png)} alt={`Signature de ${acceptance.accepted_name}`} className="mx-auto max-h-40 w-full object-contain" />
            </div>
            <dl className="min-w-0 space-y-2.5 text-small">
              <div>
                <dt className="text-muted">Signé par</dt>
                <dd className="font-medium break-words text-fg">
                  {acceptance.accepted_name}, le {longDateTime(acceptance.accepted_at)}
                </dd>
              </div>
              {acceptance.chosen_options.length > 0 && (
                <div>
                  <dt className="text-muted">Options choisies par le client</dt>
                  <dd>
                    <ul className="mt-0.5 space-y-0.5">
                      {acceptance.chosen_options.map((o) => (
                        <li key={o.index} className="flex justify-between gap-4 text-fg">
                          <span className="min-w-0 break-words">{o.designation}</span>
                          {o.total !== null && <span className="whitespace-nowrap tabular-nums">CHF {formatAmount(o.total)} HT</span>}
                        </li>
                      ))}
                    </ul>
                  </dd>
                </div>
              )}
              <div>
                <dt className="text-muted">Case cochée</dt>
                <dd className="break-words text-fg">« {acceptance.consent_text} »</dd>
              </div>
              <div>
                <dt className="text-muted">Version acceptée</dt>
                <dd className="text-fg tabular-nums">Celle envoyée au client (révision {acceptance.quote_version + 1})</dd>
              </div>
              <div>
                <dt className="text-muted">Empreinte SHA-256 du PDF envoyé</dt>
                <dd className="font-mono text-[12px] break-all text-fg-2">{acceptance.pdf_sha256 ?? "PDF non conservé à l'envoi"}</dd>
              </div>
              <div>
                <dt className="text-muted">Adresse IP et navigateur</dt>
                <dd className="text-fg-2">
                  {acceptance.ip_hash || acceptance.user_agent_hash ? "Enregistrés sous forme d'empreintes, jamais en clair" : "Non transmis par le navigateur"}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Confirmation au client</dt>
                <dd className="text-fg-2">
                  {acceptance.confirmation_sent_at
                    ? // Le PDF n'est joint que s'il avait été gardé à l'envoi, comme son empreinte dans la preuve.
                      `Envoyée le ${longDateTime(acceptance.confirmation_sent_at)}${acceptance.pdf_sha256 ? ", avec le PDF accepté" : ""}`
                    : "Pas envoyée (adresse ou réglages d'envoi manquants)"}
                </dd>
              </div>
            </dl>
          </div>
        </section>
      )}

      <section aria-labelledby="questions-client" className="mt-6 border-t border-line pt-5">
        <h3 id="questions-client" className="flex items-center gap-2 font-display text-[15px] text-fg">
          <MessageSquareText className="text-muted" aria-hidden />
          Questions reçues
          {messages.length > 0 && <span className="text-muted tabular-nums">({messages.length})</span>}
        </h3>
        {messages.length === 0 ? (
          <p className="mt-1.5 text-small text-muted">Aucune question pour l&apos;instant : le client peut en poser une depuis la page du lien.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {messages.map((m) => (
              <li key={m.id} className="rounded-row border border-line bg-surface-2 px-4 py-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <Badge tone={m.kind === "question" ? "accent" : "warning"}>{m.kind === "question" ? "Question" : "Nouvelle version demandée"}</Badge>
                  <span className="text-small text-muted tabular-nums">{relativeDateTime(m.created_at, today)}</span>
                </div>
                {m.body && <p className="mt-2 break-words whitespace-pre-line text-fg">{m.body}</p>}
                {m.phone && (
                  <p className="mt-2 flex items-center gap-1.5 text-small">
                    <Phone className="size-4 text-muted" aria-hidden />
                    <span className="text-muted">À rappeler au</span>
                    <a href={`tel:${m.phone.replace(/[^\d+]/g, "")}`} className="font-medium text-accent hover:underline tabular-nums">
                      {m.phone}
                    </a>
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </Panel>
  );
}
