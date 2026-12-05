"use client";

import { Building2, Check, CircleAlert, Contact, Plus, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { Material } from "@/brand/material";
import { chercherDesClients, creerUnClient, creerUnDevisSurPlans, creerUnDevisVide, lireLeDevisDuDossier, reprendreUnArchitecte, retirerLesPlansRates } from "@/app/(app)/_devis/actions";
import { auReseau } from "@/lib/au-reseau";
import { createClient } from "@/lib/supabase/client";
import { MAX_PLAN_BYTES, MAX_PLANS } from "@/quotes/limits";
import { BOUTON_BLOQUE, CREATION_INCERTAINE, messageApresCreation, DEVIS_TROUVES, estDepotDejaServi, phraseDeReverification, issueDeLaCreation, RIEN_N_A_ETE_CREE, VERIFICATION_EN_COURS, VERIFICATION_IMPOSSIBLE, verifierLaCreation, ajouterDesPlans, cheminDuPlan, dossierDuDepot, refusDuDepot, typeDuPlan, UnSeulDepart, estRefusDesTravaux } from "./plans";
import { AnnonceDuDepot, DepotDesPlans, DevisDuDepotListe, SansPrix, type PlanDuDossier } from "./plans-vue";
import type { DevisDuDepot } from "@/quotes/depot-plans";
import { oublierLesPlans, plansRepris } from "@/quotes/plans-en-attente";
import type { ArchitecteConnu, FicheDuCarnet } from "@/quotes/carnet";
import { Bouton } from "@/kit/bouton";
import { Champ } from "@/kit/champ";
import { cn } from "@/kit/cn";
import { iconeDuMetier } from "@/kit/icone-entreprise";
import { useMessage } from "@/kit/message";
import { lienDuDevis } from "@/quotes/lien-du-devis";

// La feuille courte du nouveau devis (lot 5) : pour quelle entreprise (plusieurs : un devis chacune), pour quel client, le
// chantier si on veut. « Créer le devis » ouvre le devis vide, curseur dans le premier poste. « Partir des plans » ouvre, sur
// place, le dépôt des plans et les travaux à chiffrer : un seul geste du patron crée le devis et lance la lecture par l'IA.

type Entreprise = { id: string; nom: string; court: string; material: Material };

/** Un refus qui porte sur les travaux à chiffrer (dit sous leur champ), pas sur les plans. */

export type FicheChoisie = { id: string; nom: string; email: string; adresse: string };

export function FormulaireNouveauDevis({
  entreprises,
  cochee,
  projet,
  client,
  architecte,
  fiche,
  plans,
  membre = null,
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
  /** « Partir des plans » : ouvert d'office (?plans=1), le plan publié du chantier, les plans de son dossier, les travaux. */
  plans?: { ouvert: boolean; publie: boolean; dossier: PlanDuDossier[]; description: string; sansPrix?: string[] };
  /** Le membre connecté : les plans lâchés sur la page du chantier ne sont repris que par lui (plans-en-attente). */
  membre?: string | null;
}) {
  const router = useRouter();
  const montrer = useMessage();
  const [choisies, setChoisies] = useState<string[]>(cochee && !(plans?.ouvert && plans.sansPrix?.includes(cochee)) ? [cochee] : []);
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
  // « Partir des plans », sur place : les plans, les travaux à chiffrer, et un seul départ (UnSeulDepart).
  const [avecPlans, setAvecPlans] = useState(Boolean(plans?.ouvert));
  // Les plans lâchés sur la page du chantier (ordinateur, plans-en-attente) : ajoutés par le même chemin qu'un choix de fichiers.
  const [lachesSurLeChantier] = useState(() =>
    plansRepris(Boolean(plans?.ouvert), projet?.id, membre, MAX_PLANS - (plans?.publie ? 1 : 0) - (plans?.dossier ?? []).filter((p) => p.coche).length),
  );
  const [fichiers, setFichiers] = useState<File[]>(lachesSurLeChantier.fichiers);
  const [description, setDescription] = useState(plans?.description ?? "");
  const [publie, setPublie] = useState(Boolean(plans?.publie));
  const [dossier, setDossier] = useState<PlanDuDossier[]>(plans?.dossier ?? []);
  const [refusPlans, setRefusPlans] = useState<string | null>(lachesSurLeChantier.refus);
  const [etape, setEtape] = useState<string | null>(null);
  const [depart] = useState(() => new UnSeulDepart());
  // Une création dont la réponse s'est perdue : on ne sait pas si le devis existe ; rien ne repart avant de le savoir.
  const [incertain, setIncertain] = useState<{ premiere: string; dossier: string } | null>(null);
  // La vérification qui suit (lireLeDevisDuDossier, revérifiée avant de dire « rien ») et les devis trouvés pour ce dépôt.
  const [verif, setVerif] = useState<"en_cours" | "on_ne_sait_pas" | null>(null);
  // Combien de revérifications ont commencé (0 : la première lecture), pour dire où l'on en est.
  const [reverif, setReverif] = useState(0);
  const [nesDuDepot, setNesDuDepot] = useState<DevisDuDepot[]>([]);
  const fournis = {
    nombre: (plans?.publie && publie ? 1 : 0) + dossier.filter((p) => p.coche).length,
    octets: (plans?.publie && publie ? MAX_PLAN_BYTES : 0) + dossier.filter((p) => p.coche).reduce((s, p) => s + p.octets, 0),
  };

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

  // Une entreprise sans prix ne peut pas partir des plans (la lecture a besoin de sa bibliothèque) : grisée, avec sa raison.
  const sansPrix = new Set(plans?.sansPrix ?? []);
  const griseePourLesPlans = (id: string) => avecPlans && sansPrix.has(id);
  const ouvrirLesPlans = () => {
    setAvecPlans(true);
    setChoisies((c) => c.filter((id) => !sansPrix.has(id)));
    montrerSurPlace("depot-des-plans", "start");
  };

  /** Amène à l'écran ce qui vient de s'ouvrir ou d'être refusé (le dépôt, un refus) : au téléphone, il est souvent sous le pli. */
  function montrerSurPlace(id: string, bloc: ScrollLogicalPosition = "center") {
    requestAnimationFrame(() => {
      const reduit = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      document.getElementById(id)?.scrollIntoView({ behavior: reduit ? "auto" : "smooth", block: bloc });
    });
  }

  // Ouverte d'office sur les plans (?plans=1, « Déposez ici les plans téléchargés » de la page du chantier) : le dépôt vient à
  // l'écran tout de suite ; au téléphone, il est sous le client, l'adresse et l'e-mail (vu au navigateur, 390 px).
  const ouvertDOffice = Boolean(plans?.ouvert);
  useEffect(() => {
    if (!ouvertDOffice) return;
    oublierLesPlans();
    requestAnimationFrame(() => {
      const reduit = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      document.getElementById("depot-des-plans")?.scrollIntoView({ behavior: reduit ? "auto" : "smooth", block: "start" });
    });
  }, [ouvertDOffice]);

  function basculer(id: string) {
    if (griseePourLesPlans(id)) return;
    setErreurs((e) => ({ ...e, pour: undefined }));
    setChoisies((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  }

  /**
   * « Créer le devis et lancer la lecture » : tout est vérifié, les plans déposés un à un dans le dossier de la première
   * entreprise, puis le serveur crée le devis (un par entreprise) et lance la lecture (creerUnDevisSurPlans). Un seul départ :
   * le bouton se verrouille aussitôt ; un dépôt raté ou un refus avant toute création rend la main (les plans déposés sont
   * retirés), un devis créé ouvre sa page.
   */
  function lancerLaLecture() {
    const e: typeof erreurs = {};
    if (choisies.length === 0) e.pour = "Choisissez l'entreprise qui fait le devis.";
    if (!projet && !nom.trim() && !chantier.trim()) e.client = "Pour qui est ce devis ? Tapez le nom du client, ou le chantier plus bas.";
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) e.email = "Cet e-mail n'est pas valable : vérifiez-le, ou laissez le champ vide.";
    setErreurs(e);
    if (e.email) setCoordonnees(true);
    const refus = refusDuDepot({ fichiers, fournis, description });
    setRefusPlans(refus);
    if (refus && Object.keys(e).length === 0) montrerSurPlace(estRefusDesTravaux(refus) ? "depot-des-plans" : "refus-plans");
    if (Object.keys(e).length > 0 || refus) return;
    const ordre = entreprises.map((x) => x.id).filter((id) => choisies.includes(id));
    setNesDuDepot([]);
    void depart.lancer(async () => {
      const dossierDepot = dossierDuDepot(ordre[0], crypto.randomUUID());
      const stockage = createClient().storage.from("dossiers");
      for (const [i, f] of fichiers.entries()) {
        setEtape(`Envoi du plan ${i + 1} sur ${fichiers.length}…`);
        const r = await stockage.upload(cheminDuPlan(dossierDepot, i, f.name), f, { contentType: typeDuPlan(f) }).catch(() => ({ error: { message: "pas de réseau" } }));
        if (r.error) {
          await auReseau(() => retirerLesPlansRates(ordre[0], dossierDepot));
          setEtape(null);
          setRefusPlans(`Envoi de « ${f.name} » impossible : ${r.error.message}. Rien n'est créé : réessayez.`);
          return "rien_cree";
        }
      }
      setEtape("Création du devis et lancement de la lecture…");
      // Sans auReseau : une coupure doit se distinguer d'un refus du serveur (issueDeLaCreation).
      let r: Awaited<ReturnType<typeof creerUnDevisSurPlans>>;
      try {
        r = await creerUnDevisSurPlans({
          companyId: ordre[0],
          companyIds: ordre,
          folder: dossierDepot,
          description: description.trim(),
          title: chantier.trim() || undefined,
          clientName: nom.trim() || undefined,
          clientAddress: adresse.trim() || undefined,
          clientEmail: email.trim() || undefined,
          projectId: projet?.id,
          clientId: ficheChoisie?.id,
          auCarnet: !ficheChoisie && auCarnet,
          publishedPlan: Boolean(plans?.publie && publie),
          dossierPlans: dossier.filter((p) => p.coche).map((p) => p.id),
        });
      } catch {
        // La réponse s'est perdue : le devis est peut-être créé et sa lecture lancée. Le bouton reste verrouillé (« cree » pour
        // UnSeulDepart), les plans restent, et l'écran vérifie avant de rendre la main.
        setEtape(null);
        setIncertain({ premiere: ordre[0], dossier: dossierDepot });
        void verifier(ordre[0], dossierDepot);
        return "cree";
      }
      if (issueDeLaCreation(r) === "refuse" && estDepotDejaServi(r.error)) {
        // Ces plans ont déjà servi : un devis en est né. La phrase du serveur dit où il est ; on y ajoute le lien. Les plans
        // appartiennent à ce devis : rien n'est retiré.
        setEtape(null);
        setErreurs({ general: r.error });
        const v = await lireLeDevisDuDossier(ordre[0], dossierDepot).catch(() => null);
        if (v && "quoteId" in v) setNesDuDepot(v.devis);
        return "rien_cree";
      }
      if (issueDeLaCreation(r) === "refuse") {
        // Rien de créé : les plans déposés ne seront jamais lus, ils sont retirés ; le refus est dit, la main est rendue.
        await auReseau(() => retirerLesPlansRates(ordre[0], dossierDepot));
        setEtape(null);
        setErreurs({ general: `${(r.error ?? "Création du devis impossible.").replace(/\s*$/, "")} Rien n'est créé, les plans déposés sont retirés.` });
        return "rien_cree";
      }
      // Créé (même si une entreprise a été refusée, ou si la préparation des plans a échoué : le message le dit, la page du
      // devis en échec propose ses deux issues) : la page du devis suit la lecture.
      montrer(messageApresCreation(r), { suivre: true });
      router.replace(r.lien ?? lienDuDevis(r.quoteIds?.[0] ?? ""));
      return "cree";
    }).catch(() => {
      setEtape(null);
      setErreurs({ general: "Création du devis impossible : vérifiez votre connexion, puis réessayez." });
    });
  }

  /**
   * Après une coupure pendant la création : relire s'il existe un devis pour ce dépôt (lireLeDevisDuDossier). Un devis trouvé
   * s'ouvre (plusieurs : leur liste) ; « aucun » est revérifié avant de rendre la main, car la création peut encore être en
   * route sur le serveur ; sans réponse, on ne sait pas : rien n'est rendu, « Réessayer la vérification ».
   */
  async function verifier(premiere: string, dossierDepot: string) {
    setVerif("en_cours");
    setReverif(0);
    setNesDuDepot([]);
    // Chaque revérification est comptée à l'écran (vu au navigateur : une même phrase pendant une trentaine de secondes
    // faisait croire l'écran figé).
    const attendre = (ms: number) => {
      setReverif((n) => n + 1);
      return new Promise<void>((fin) => setTimeout(fin, ms));
    };
    const issue = await verifierLaCreation(() => lireLeDevisDuDossier(premiere, dossierDepot), attendre);
    if (issue.sorte === "ouvrir") return router.replace(issue.lien);
    if (issue.sorte === "plusieurs") {
      setVerif(null);
      setNesDuDepot(issue.devis);
      return;
    }
    if (issue.sorte === "on_ne_sait_pas") return setVerif("on_ne_sait_pas");
    // Sûr que rien n'est créé : les plans déposés ne serviront pas, la main est rendue.
    await auReseau(() => retirerLesPlansRates(premiere, dossierDepot));
    setVerif(null);
    setIncertain(null);
    depart.rendre();
    setErreurs({ general: RIEN_N_A_ETE_CREE });
  }

  function creer() {
    if (incertain) return;
    if (avecPlans) return lancerLaLecture();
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
                  aria-disabled={griseePourLesPlans(e.id) || undefined}
                  aria-describedby={griseePourLesPlans(e.id) ? "sans-prix" : undefined}
                  title={e.nom}
                  onClick={() => basculer(e.id)}
                  className={cn(
                    "inline-flex min-h-12 items-center gap-2 rounded-full px-4 text-courant font-semibold transition-colors",
                    griseePourLesPlans(e.id)
                      ? "cursor-not-allowed text-encre-3 shadow-[inset_0_0_0_1.5px_var(--filet)]"
                      : prise
                        ? "bg-encre text-fond"
                        : "text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte-2",
                  )}
                >
                  {prise ? <Check aria-hidden className="size-[18px] stroke-[2.6]" /> : <Icone aria-hidden className="size-[18px] stroke-2" />}
                  {e.court}
                </button>
              );
            })}
          </div>
          <p className="mx-1 mt-1.5 text-second text-encre-2">Plusieurs cochées : un devis par entreprise, chacun avec ses prix.</p>
          {avecPlans && <SansPrix id="sans-prix" className="mt-1.5" entreprises={entreprises.filter((e) => sansPrix.has(e.id))} />}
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
            Relié au chantier <b className="text-encre">{projet.titre.replace(/[.\s]+$/, "")}</b>
            {projet.commune ? `, ${projet.commune}` : ""}.
          </p>
        ) : (
          <Champ label="Chantier (facultatif)" value={chantier} onChange={(e) => setChantier(e.target.value)} placeholder="Lieu ou adresse des travaux" autoComplete="off" maxLength={200} />
        )}
      </div>

      {avecPlans && (
        <DepotDesPlans
          fichiers={fichiers}
          onAjouter={(liste) => {
            const r = ajouterDesPlans(fichiers, liste, MAX_PLANS - fournis.nombre);
            setFichiers(r.fichiers);
            setRefusPlans(r.refus);
          }}
          onRetirer={(rang) => {
            setFichiers((l) => l.filter((_, j) => j !== rang));
            setRefusPlans(null);
          }}
          description={description}
          onDescription={(t) => {
            setDescription(t);
            setRefusPlans(null);
          }}
          publie={plans?.publie ? publie : null}
          onPublie={setPublie}
          dossier={dossier}
          onDossier={(id, oui) => setDossier((l) => l.map((p) => (p.id === id ? { ...p, coche: oui } : p)))}
          refus={refusPlans && !estRefusDesTravaux(refusPlans) ? refusPlans : null}
          refusTravaux={refusPlans && estRefusDesTravaux(refusPlans) ? refusPlans : null}
          desactive={etape !== null || depart.enRoute}
        />
      )}

      <div className="flex flex-col gap-2">
        {erreurs.general && (
          <p role="alert" className="flex items-start gap-1.5 text-second font-semibold text-erreur">
            <CircleAlert aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
            {erreurs.general}
          </p>
        )}
        {/* Le bouton dit ce qu'il fait ; avec des plans, il se verrouille au premier appui (un seul départ de la lecture). */}
        {/* Une création dont la réponse s'est perdue : on le dit, le bouton reste verrouillé, on vérifie avant de rendre la main. */}
        {incertain && (
          <div
            role="status"
            className={cn("flex flex-col gap-2 rounded-tuile px-4 py-3 text-courant", nesDuDepot.length > 0 ? "bg-carte-2 text-encre" : "bg-presse-fond text-presse")}
          >
            {nesDuDepot.length > 0 ? (
              // Trouvés : plus rien d'inquiétant, chaque devis dit son état (vu au navigateur : « l'IA lit les plans » était dit
              // aussi pour un devis prêt ou en échec).
              <p className="font-semibold">{DEVIS_TROUVES}</p>
            ) : (
              <>
                <p className="font-semibold">{CREATION_INCERTAINE}</p>
                <p className="text-second">
                  {verif === "en_cours" ? (reverif > 0 ? phraseDeReverification(reverif) : VERIFICATION_EN_COURS) : verif === "on_ne_sait_pas" ? `${VERIFICATION_IMPOSSIBLE} ` : ""}
                  {verif !== "en_cours" && BOUTON_BLOQUE}
                </p>
              </>
            )}
            {nesDuDepot.length > 0 ? (
              <DevisDuDepotListe devis={nesDuDepot} />
            ) : (
              <div className="flex flex-wrap gap-2">
                <Link href="/chantiers?etape=devis" className="inline-flex min-h-11 items-center font-bold text-action-texte underline">
                  Voir dans Chantiers › Devis
                </Link>
                {verif === "on_ne_sait_pas" && (
                  <Bouton taille="compacte" variante="secondaire" onClick={() => void verifier(incertain.premiere, incertain.dossier)}>
                    Réessayer la vérification
                  </Bouton>
                )}
              </div>
            )}
          </div>
        )}
        {/* Un dépôt qui a déjà servi : la phrase du serveur (plus haut), puis le lien vers le devis qui en est né. */}
        {!incertain && nesDuDepot.length > 0 && <DevisDuDepotListe devis={nesDuDepot} />}
        <Bouton large enCours={enCours || etape !== null} disabled={depart.enRoute || etape !== null || incertain !== null} onClick={creer}>
          {etape ??
            (avecPlans
              ? choisies.length > 1
                ? `Créer les ${choisies.length} devis et lancer la lecture`
                : "Créer le devis et lancer la lecture"
              : choisies.length > 1
                ? `Créer les ${choisies.length} devis`
                : "Créer le devis")}
        </Bouton>
        <AnnonceDuDepot etape={etape} />
        {avecPlans && <p className="text-center text-second text-encre-2">L&apos;IA lit les plans : comptez quelques minutes. Vous pourrez arrêter la lecture.</p>}
        {avecPlans && etape === null && !depart.enRoute && (
          <p className="text-center text-second text-encre-2">
            Pas de plans, finalement ?{" "}
            <button
              type="button"
              onClick={() => {
                setAvecPlans(false);
                setRefusPlans(null);
              }}
              className="inline py-3 font-bold text-action-texte underline-offset-2 hover:underline"
            >
              Créer le devis sans plans
            </button>
          </p>
        )}
      </div>

      {/* Les plans restent une aide : une ligne discrète, jamais un passage obligé ; ils s'ouvrent ici même. */}
      {!avecPlans && (
        <p className="text-center text-second text-encre-2">
          Des plans ? L&apos;IA peut les lire et proposer les postes.{" "}
          <button type="button" onClick={ouvrirLesPlans} className="inline py-3 font-bold text-action-texte underline-offset-2 hover:underline">
            Partir des plans
          </button>
        </p>
      )}
    </div>
  );
}
