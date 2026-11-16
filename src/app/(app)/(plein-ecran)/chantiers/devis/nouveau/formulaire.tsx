"use client";

import { Check, CircleAlert, FileUp } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Material } from "@/brand/material";
import { creerUnDevisVide } from "@/app/(app)/_devis/actions";
import { Bouton, BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { Champ } from "@/kit/champ";
import { cn } from "@/kit/cn";
import { iconeDuMetier } from "@/kit/icone-entreprise";
import { useMessage } from "@/kit/message";
import { adresseDuDevis } from "@/quotes/etat-devis";

// La feuille courte du nouveau devis (lot 5) : pour quelle entreprise (plusieurs : un devis chacune), pour quel client, le
// chantier si on veut. « Créer le devis » ouvre le devis vide, curseur dans le premier poste. Aucune IA, aucun plan.

type Entreprise = { id: string; nom: string; court: string; material: Material };

export function FormulaireNouveauDevis({
  entreprises,
  cochee,
  projet,
  client,
  architecte,
}: {
  entreprises: Entreprise[];
  cochee: string | null;
  /** Le chantier d'où l'on vient : le devis lui est relié, son titre est le chantier. */
  projet: { id: string; titre: string; commune: string | null } | null;
  /** Le client publié dans l'avis (requérant, propriétaire ou adjudicateur), s'il est connu. */
  client: { nom: string; adresse: string } | null;
  /** L'architecte de l'avis : proposé d'un appui comme client. */
  architecte: string | null;
}) {
  const router = useRouter();
  const montrer = useMessage();
  const [choisies, setChoisies] = useState<string[]>(cochee ? [cochee] : []);
  const [nom, setNom] = useState(client?.nom ?? "");
  const [adresse, setAdresse] = useState(client?.adresse ?? "");
  const [email, setEmail] = useState("");
  const [chantier, setChantier] = useState("");
  const [erreurs, setErreurs] = useState<{ pour?: string; client?: string; email?: string; general?: string }>({});
  const [enCours, demarrer] = useTransition();

  function basculer(id: string) {
    setErreurs((e) => ({ ...e, pour: undefined }));
    setChoisies((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  }

  function creer() {
    const e: typeof erreurs = {};
    if (choisies.length === 0) e.pour = "Choisissez l'entreprise qui fait le devis.";
    if (!projet && !nom.trim() && !chantier.trim()) e.client = "Pour qui est ce devis ? Tapez le nom du client, ou le chantier plus bas.";
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) e.email = "Cet e-mail n'est pas valable : vérifiez-le, ou laissez le champ vide.";
    setErreurs(e);
    if (Object.keys(e).length > 0) return;
    demarrer(async () => {
      const crees: string[] = [];
      // Un devis par entreprise cochée, dans l'ordre de la liste ; le premier s'ouvre.
      for (const companyId of entreprises.map((x) => x.id).filter((id) => choisies.includes(id))) {
        const r = await creerUnDevisVide({
          companyId,
          title: chantier.trim() || undefined,
          clientName: nom.trim() || undefined,
          clientAddress: adresse.trim() || undefined,
          clientEmail: email.trim() || undefined,
          projectId: projet?.id,
        });
        if (r.error || !r.quoteId) {
          const nomEntreprise = entreprises.find((x) => x.id === companyId)?.court ?? "cette entreprise";
          setErreurs({ general: `${crees.length > 0 ? `${crees.length} devis créé${crees.length > 1 ? "s" : ""}, mais pas celui de ${nomEntreprise} : ` : ""}${r.error ?? "Création impossible. Réessayez."}` });
          if (crees.length > 0) router.push(adresseDuDevis(crees[0]));
          return;
        }
        crees.push(r.quoteId);
      }
      montrer(crees.length > 1 ? `${crees.length} devis créés, un par entreprise.` : "Devis créé : ajoutez ses postes.", { suivre: true });
      router.push(`${adresseDuDevis(crees[0])}?nouveau=1`);
    });
  }

  return (
    <div className="flex flex-col gap-3.5 px-3">
      <Carte className="px-4 pt-3 pb-4">
        <fieldset aria-describedby={erreurs.pour ? "pour-erreur" : undefined}>
          <legend className="mx-1 mb-1.5 text-second font-semibold text-encre-2">Pour</legend>
          <div className="flex flex-wrap gap-2">
            {entreprises.map((e) => {
              const Icone = iconeDuMetier(e.material);
              const prise = choisies.includes(e.id);
              return (
                <button
                  key={e.id}
                  type="button"
                  role="checkbox"
                  aria-checked={prise}
                  title={e.nom}
                  onClick={() => basculer(e.id)}
                  className={cn(
                    "inline-flex min-h-12 items-center gap-2 rounded-full px-4 text-courant font-semibold transition-colors",
                    prise ? "bg-encre text-fond" : "text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte-2",
                  )}
                >
                  {prise ? <Check aria-hidden className="size-[18px] stroke-[2.6]" /> : <Icone aria-hidden className="size-[18px] stroke-2" />}
                  {e.court}
                </button>
              );
            })}
          </div>
          <p className="mx-1 mt-1.5 text-second text-encre-2">Plusieurs cochées : un devis par entreprise, chacun avec ses prix.</p>
          {erreurs.pour && (
            <p id="pour-erreur" className="mx-1 mt-1.5 flex items-start gap-1.5 text-second font-semibold text-erreur">
              <CircleAlert aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
              {erreurs.pour}
            </p>
          )}
        </fieldset>
      </Carte>

      <Carte className="flex flex-col gap-3.5 px-4 pt-3 pb-4">
        <Champ
          label="Client"
          value={nom}
          onChange={(e) => {
            setNom(e.target.value);
            setErreurs((x) => ({ ...x, client: undefined }));
          }}
          placeholder="Nom, régie, architecte…"
          autoComplete="off"
          maxLength={200}
          erreur={erreurs.client}
          aide={client?.nom && nom === client.nom ? "Repris de l'avis : vérifiez que c'est bien lui qui paie les travaux." : undefined}
        />
        {architecte && nom !== architecte && (
          <Bouton variante="secondaire" taille="compacte" className="self-start" onClick={() => setNom(architecte)}>
            C&apos;est l&apos;architecte : {architecte}
          </Bouton>
        )}
        <Champ label="Adresse du client (facultatif)" value={adresse} onChange={(e) => setAdresse(e.target.value)} placeholder="Rue, NPA et localité" autoComplete="off" maxLength={500} />
        <Champ
          label="E-mail du client (facultatif)"
          type="email"
          inputMode="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setErreurs((x) => ({ ...x, email: undefined }));
          }}
          placeholder="Pour lui envoyer le devis par e-mail"
          autoComplete="off"
          maxLength={320}
          erreur={erreurs.email}
        />
        {projet ? (
          <p className="mx-1 text-courant text-encre-2">
            Relié au chantier <b className="text-encre">{projet.titre}</b>
            {projet.commune ? `, ${projet.commune}` : ""}.
          </p>
        ) : (
          <Champ label="Chantier (facultatif)" value={chantier} onChange={(e) => setChantier(e.target.value)} placeholder="Lieu ou adresse des travaux" autoComplete="off" maxLength={200} />
        )}
      </Carte>

      <div className="flex flex-col gap-2 px-1">
        {erreurs.general && (
          <p role="alert" className="flex items-start gap-1.5 text-second font-semibold text-erreur">
            <CircleAlert aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
            {erreurs.general}
          </p>
        )}
        <Bouton large enCours={enCours} onClick={creer}>
          {choisies.length > 1 ? `Créer les ${choisies.length} devis` : "Créer le devis"}
        </Bouton>
      </div>

      <Carte className="px-4 py-3">
        <p className="text-courant font-semibold">Des plans ?</p>
        <p className="mt-0.5 text-second text-encre-2">L&apos;IA peut les lire et proposer les postes, avec vos prix. Vous relisez tout avant d&apos;envoyer.</p>
        <BoutonLien variante="secondaire" taille="compacte" icone={FileUp} href={projet ? `/devis/nouveau?projet=${projet.id}` : "/devis/nouveau"} className="mt-2.5">
          Partir des plans
        </BoutonLien>
      </Carte>
    </div>
  );
}
