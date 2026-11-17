"use client";

import { Building2, Check, CircleAlert, Contact, Plus, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { Material } from "@/brand/material";
import { chercherDesClients, creerUnClient, creerUnDevisVide, reprendreUnArchitecte } from "@/app/(app)/_devis/actions";
import type { ArchitecteConnu, FicheDuCarnet } from "@/quotes/carnet";
import { Bouton } from "@/kit/bouton";
import { Champ } from "@/kit/champ";
import { cn } from "@/kit/cn";
import { iconeDuMetier } from "@/kit/icone-entreprise";
import { useMessage } from "@/kit/message";
import { lienDuDevis } from "@/quotes/lien-du-devis";

// La feuille courte du nouveau devis (lot 5) : pour quelle entreprise (plusieurs : un devis chacune), pour quel client, le
// chantier si on veut. « Créer le devis » ouvre le devis vide, curseur dans le premier poste. Aucune IA, aucun plan.

type Entreprise = { id: string; nom: string; court: string; material: Material };
export type FicheChoisie = { id: string; nom: string; email: string; adresse: string };

export function FormulaireNouveauDevis({
  entreprises,
  cochee,
  projet,
  client,
  architecte,
  fiche,
}: {
  entreprises: Entreprise[];
  cochee: string | null;
  /** Le chantier d'où l'on vient : le devis lui est relié, son titre est le chantier. */
  projet: { id: string; titre: string; commune: string | null } | null;
  /** Le client publié dans l'avis (requérant, propriétaire ou adjudicateur), s'il est connu. */
  client: { nom: string; adresse: string } | null;
  /** L'architecte de l'avis : proposé d'un appui comme client. */
  architecte: string | null;
  /** Depuis la fiche d'un client (?client=) : le client du carnet, déjà choisi. */
  fiche: FicheChoisie | null;
}) {
  const router = useRouter();
  const montrer = useMessage();
  const [choisies, setChoisies] = useState<string[]>(cochee ? [cochee] : []);
  const [nom, setNom] = useState(fiche?.nom ?? client?.nom ?? "");
  const [adresse, setAdresse] = useState(fiche?.adresse ?? client?.adresse ?? "");
  const [email, setEmail] = useState(fiche?.email ?? "");
  // Le client du carnet choisi (le devis lui est rattaché, ses coordonnées copiées) ; sinon un nom tapé, mis au carnet si coché.
  const [ficheChoisie, setFicheChoisie] = useState<FicheChoisie | null>(fiche);
  const [auCarnet, setAuCarnet] = useState(true);
  const [frappe, setFrappe] = useState(false);
  const [trouves, setTrouves] = useState<{ clients: FicheDuCarnet[]; architectes: ArchitecteConnu[] }>({ clients: [], architectes: [] });
  const [chantier, setChantier] = useState("");
  // L'adresse et l'e-mail ne sont pas demandés d'emblée (maquette écran 6) : ils s'ajoutent ici d'un appui, ou plus tard dans
  // le devis (« Ajouter son e-mail ») ; ouverts d'office s'ils sont déjà connus (fiche du carnet, avis).
  const [coordonnees, setCoordonnees] = useState(Boolean(fiche?.adresse || fiche?.email || client?.adresse));
  const [erreurs, setErreurs] = useState<{ pour?: string; client?: string; email?: string; general?: string }>({});
  const [enCours, demarrer] = useTransition();

  // Le carnet pendant la frappe du nom (au moins 2 lettres) : ses fiches, puis les architectes connus.
  useEffect(() => {
    if (!frappe || ficheChoisie || nom.trim().length < 2) return;
    let actif = true;
    const t = setTimeout(async () => {
      const r = await chercherDesClients(nom, 5).catch(() => ({ clients: [], architectes: [] }));
      if (actif) setTrouves(r);
    }, 250);
    return () => {
      actif = false;
      clearTimeout(t);
    };
  }, [nom, frappe, ficheChoisie]);

  function prendre(f: { id: string; name: string; email: string | null; address: string | null }) {
    setFicheChoisie({ id: f.id, nom: f.name, email: f.email ?? "", adresse: f.address ?? "" });
    setNom(f.name);
    setEmail(f.email ?? "");
    setAdresse(f.address ?? "");
    setTrouves({ clients: [], architectes: [] });
    setFrappe(false);
    setErreurs((x) => ({ ...x, client: undefined }));
  }

  function reprendre(a: ArchitecteConnu) {
    demarrer(async () => {
      const r = await reprendreUnArchitecte(a.id);
      if (r.error || !r.clientId) return setErreurs((x) => ({ ...x, client: r.error ?? "Reprise impossible. Réessayez." }));
      prendre({ id: r.clientId, name: a.name, email: a.email, address: a.address });
    });
  }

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
    if (e.email) setCoordonnees(true);
    if (Object.keys(e).length > 0) return;
    demarrer(async () => {
      // Un nom tapé, à mettre au carnet : une seule fiche, pour tous les devis créés ici.
      let clientId = ficheChoisie?.id;
      if (!clientId && auCarnet && nom.trim()) {
        const c = await creerUnClient({ name: nom.trim(), email: email.trim() || undefined, address: adresse.trim() || undefined });
        if (c.error || !c.clientId) return setErreurs({ client: c.error ?? "Le client n'a pas pu entrer au carnet. Décochez « Le mettre dans mon carnet » ou réessayez." });
        clientId = c.clientId;
      }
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
          clientId,
        });
        if (r.error || !r.quoteId) {
          const nomEntreprise = entreprises.find((x) => x.id === companyId)?.court ?? "cette entreprise";
          setErreurs({ general: `${crees.length > 0 ? `${crees.length} devis créé${crees.length > 1 ? "s" : ""}, mais pas celui de ${nomEntreprise} : ` : ""}${r.error ?? "Création impossible. Réessayez."}` });
          if (crees.length > 0) router.replace(lienDuDevis(crees[0]));
          return;
        }
        crees.push(r.quoteId);
      }
      montrer(crees.length > 1 ? `${crees.length} devis créés, un par entreprise.` : "Devis créé : ajoutez ses postes.", { suivre: true });
      // Remplace le formulaire dans l'historique : le retour du téléphone ramène d'où l'on vient, jamais à un formulaire vide.
      router.replace(`${lienDuDevis(crees[0])}?nouveau=1`);
    });
  }

  return (
    <div className="flex flex-col gap-4 px-5">
      <div>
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
      </div>

      <div className="flex flex-col gap-3.5">
        {ficheChoisie ? (
          <div>
            <p className="mx-1 mb-1.5 text-second font-semibold text-encre-2">Client</p>
            <div className="flex min-h-14 items-center gap-3 rounded-champ bg-action-douce px-4 py-2 text-action-texte">
              <Contact aria-hidden className="size-5 shrink-0 stroke-2" />
              <span className="min-w-0 flex-1">
                <b className="block text-encre">{ficheChoisie.nom}</b>
                <span className="text-second">Client de votre carnet : ce devis ira sur sa fiche.</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setFicheChoisie(null);
                  setNom("");
                  setEmail("");
                  setAdresse("");
                }}
                className="min-h-12 shrink-0 px-2 font-bold"
              >
                Changer
              </button>
            </div>
            {erreurs.client && <p className="mx-1 mt-1.5 text-second font-semibold text-erreur">{erreurs.client}</p>}
          </div>
        ) : (
          <div>
            <Champ
              label="Client"
              value={nom}
              onChange={(e) => {
                setNom(e.target.value);
                setFrappe(true);
                if (e.target.value.trim().length < 2) setTrouves({ clients: [], architectes: [] });
                setErreurs((x) => ({ ...x, client: undefined }));
              }}
              placeholder="Nom, régie, architecte…"
              autoComplete="off"
              maxLength={200}
              erreur={erreurs.client}
              aide={client?.nom && nom === client.nom ? "Repris de l'avis : vérifiez que c'est bien lui qui paie les travaux." : "Votre carnet de clients vous est proposé pendant la frappe."}
            />
            {(trouves.clients.length > 0 || trouves.architectes.length > 0) && nom.trim().length >= 2 && (
              <div className="mt-2 overflow-hidden rounded-tuile bg-carte shadow-[inset_0_0_0_1.5px_var(--filet)]">
                {trouves.clients.length > 0 && <p className="px-4 pt-2.5 pb-1 text-second font-bold text-encre-2">Dans votre carnet</p>}
                {trouves.clients.map((f) => (
                  <button key={f.id} type="button" onClick={() => prendre(f)} className="flex min-h-14 w-full items-start gap-3 border-t border-filet px-4 py-2.5 text-left first-of-type:border-t-0 hover:bg-carte-2">
                    <UserRound aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
                    <span className="min-w-0">
                      <b className="block">{f.name}</b>
                      <span className="text-second text-encre-2">{[f.address?.split(/\r?\n/).at(-1), f.email].filter(Boolean).join(" · ") || "Sans coordonnées"}</span>
                    </span>
                  </button>
                ))}
                {trouves.architectes.length > 0 && <p className="border-t border-filet px-4 pt-2.5 pb-1 text-second font-bold text-encre-2">Architectes connus</p>}
                {trouves.architectes.map((a) => (
                  <button key={a.id} type="button" disabled={enCours} onClick={() => reprendre(a)} className="flex min-h-14 w-full items-start gap-3 border-t border-filet px-4 py-2.5 text-left hover:bg-carte-2">
                    <Building2 aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
                    <span className="min-w-0">
                      <b className="block">{a.name}</b>
                      <span className="text-second text-encre-2">Un appui le met dans votre carnet</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
            {nom.trim() && (
              <label className="mt-1 flex min-h-12 items-center gap-3 px-1 text-courant">
                <input type="checkbox" checked={auCarnet} onChange={(e) => setAuCarnet(e.target.checked)} className="size-6 accent-(--action)" />
                Le mettre dans mon carnet de clients
              </label>
            )}
          </div>
        )}
        {architecte && nom !== architecte && !ficheChoisie && (
          <Bouton variante="secondaire" taille="compacte" className="self-start" onClick={() => setNom(architecte)}>
            C&apos;est l&apos;architecte : {architecte}
          </Bouton>
        )}
        {!coordonnees && !ficheChoisie && (
          <Bouton variante="discret" taille="compacte" icone={Plus} className="-my-1 self-start" onClick={() => setCoordonnees(true)}>
            Ajouter son adresse et son e-mail
          </Bouton>
        )}
        {coordonnees && !ficheChoisie && (
          <>
        <Champ label="Adresse du client (facultatif)" disabled={Boolean(ficheChoisie)} value={adresse} onChange={(e) => setAdresse(e.target.value)} placeholder="Rue, NPA et localité" autoComplete="off" maxLength={500} />
        <Champ
          label="E-mail du client (facultatif)"
          disabled={Boolean(ficheChoisie)}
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
          </>
        )}
        {projet ? (
          <p className="mx-1 text-courant text-encre-2">
            Relié au chantier <b className="text-encre">{projet.titre}</b>
            {projet.commune ? `, ${projet.commune}` : ""}.
          </p>
        ) : (
          <Champ label="Chantier (facultatif)" value={chantier} onChange={(e) => setChantier(e.target.value)} placeholder="Lieu ou adresse des travaux" autoComplete="off" maxLength={200} />
        )}
      </div>

      <div className="flex flex-col gap-2">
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

      {/* Les plans restent une aide (lecture par l'IA, l'écran d'aujourd'hui) : une ligne discrète, jamais un passage obligé. */}
      <p className="text-center text-second text-encre-2">
        Des plans ? L&apos;IA peut les lire et proposer les postes.{" "}
        <Link href={projet ? `/devis/nouveau?projet=${projet.id}` : "/devis/nouveau"} className="inline-flex min-h-11 items-center font-bold text-action-texte underline-offset-2 hover:underline">
          Partir des plans
        </Link>
      </p>
    </div>
  );
}
