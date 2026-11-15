-- Une décision par entreprise (v4.0, lot 11, étape 1 : la base). Le patron a tranché : avec une entreprise choisie,
-- « Garder » vaut pour elle seule, le chantier reste à trier pour les autres. Les décisions du Tri passent d'une ligne par
-- chantier (project_triage) à une ligne par chantier et par entreprise (project_company_triage).
--
--   - project_company_triage : la décision d'une entreprise sur un chantier (garder, écarter avec son motif, plus tard),
--     son auteur, sa date, le geste qui l'a écrite (commun aux lignes écrites d'un seul geste), son origine et de quoi
--     l'annuler. Une ligne sans entreprise (company_id nul) est une décision pour tout le chantier : celles de l'ancien Tri
--     et de la reprise, qui valent pour chaque entreprise sans ligne à elle, comme aujourd'hui (voir plus bas) ;
--   - reprise des décisions existantes et déclencheur sur project_triage : toute écriture de l'ancien chemin (code v3.5 en
--     ligne, code actuel de refonte-v4 : Tri, fiche du projet, visas, annulations) y est recopiée, effacements compris ;
--   - tri_par_entreprise : la file du Tri, une ligne par chantier et par entreprise encore à trier pour elle, avec son
--     groupe (mêmes règles que triage_candidates et triage_classee, qui restent telles quelles pour l'ancien Tri) ;
--   - chantiers_rail, chantiers_page (et chantiers_chiffres, qui la lit) lisent la nouvelle table : avec une entreprise
--     choisie, l'étape de cette entreprise ; avec toutes, l'étape la plus avancée, comme aujourd'hui, et en plus
--     encore_a_trier / encore_a_trier_pour (chantier plus loin pour une entreprise, encore Nouveau pour une autre) et la
--     liste et le nombre « encore_a_trier » ; chaque entreprise concernée d'une ligne porte sa décision et son geste ;
--   - les fonctions d'écriture de l'étape 2 : tri_decider (une ou plusieurs entreprises d'un geste, ou changer une seule
--     entreprise), tri_annuler_geste (un geste entier, visa compris), tri_mettre_de_cote (groupe du Tri, pour les
--     entreprises choisies ou toutes). Elles tiennent à jour, dans project_triage, un résumé que l'ancien chemin lit encore
--     (tri_resumer).
--
-- Pourquoi une ligne « pour tout le chantier » plutôt qu'une ligne par entreprise pour la reprise : aujourd'hui, un chantier
-- écarté ou reporté l'est pour les entreprises pertinentes du moment (lues à chaque affichage), et pour personne en
-- particulier s'il n'en a aucune (vu seulement avec toutes) ; un chantier gardé pour A seule n'est plus à trier pour B
-- (B n'est pas retenue). Recopiée en lignes d'entreprise figées, une décision de l'ancien chemin changerait l'écran dès
-- qu'une fiche ou une analyse change, ou montrerait un chantier écarté à des entreprises qu'il n'a jamais concernées. La
-- ligne pour tout le chantier garde exactement le sens d'aujourd'hui ; les lignes d'entreprise la remplacent, entreprise
-- par entreprise, dès qu'une décision est prise pour une entreprise. Gardé : la ligne pour tout le chantier porte elle-même
-- les entreprises cochées (cochees, telles que l'ancien chemin les a écrites) ; les autres ne sont pas retenues, même si
-- une ligne d'entreprise change ou disparaît (entreprise supprimée) ; chaque entreprise cochée qui existe a, en plus, sa
-- ligne « garder ».
--
-- Compatibilité : sans aucun changement de code, l'écran donne les mêmes listes et les mêmes nombres qu'avant, pour chaque
-- entreprise et pour toutes (les colonnes et les clés nouvelles sont en fin de résultat ; listes ne reçoit aucun code
-- nouveau). project_triage, ses droits, triage_candidates, triage_classee, decide_liasse, day_counts, day_gestures,
-- triage_missed et project_overview ne changent pas : ils lisent l'ancien chemin, que le déclencheur et le résumé gardent
-- d'accord avec la nouvelle table. undo_liasse change pour un seul cas : un visa écrit par tri_mettre_de_cote s'annule par
-- tri_annuler_geste (sinon l'effacement des résumés effacerait les décisions par entreprise de ces chantiers).
--
-- Verrous, toujours dans cet ordre, pour qu'aucune écriture n'en attende une autre en sens inverse (interblocage) :
--   1. la ligne du chantier dans project_triage, si elle existe (l'ancien chemin la verrouille en la modifiant ; les
--      fonctions tri_* la verrouillent en premier, chantiers rangés par identifiant) ;
--   2. le verrou du chantier (pg_advisory_xact_lock sur « tri:<chantier> ») : pris par le déclencheur BEFORE de
--      project_triage (ancien chemin) et par les fonctions tri_*, avant toute ligne de project_company_triage ;
--   3. les lignes de project_company_triage du chantier ;
--   4. l'écriture du résumé dans project_triage (ligne déjà verrouillée en 1, ou nouvelle).
-- Un geste sur plusieurs chantiers (visa) les prend dans l'ordre de leurs identifiants ; decide_liasse et undo_liasse, de
-- l'ancien chemin, les prennent dans l'ordre de leur lecture : deux visas simultanés sur les mêmes chantiers peuvent encore
-- s'attendre (rare, l'un des deux est alors refusé et se refait).
--
-- Droits : tri_decider, tri_mettre_de_cote et tri_annuler_geste sont appelables par l'équipe connectée seulement (contrôle
-- d'appartenance en tête, security definer : elles écrivent pour l'équipe, project_triage compris ; la clé de service,
-- sans utilisateur, n'y a pas droit) ; tri_recopier, tri_resumer et tri_verrouiller ne le sont par personne (appelées
-- seulement de l'intérieur). project_company_triage se lit par l'équipe et ne s'écrit que par ce chemin : un membre ne peut
-- ni effacer ni réécrire à la main les lignes d'un chantier.
--
-- Garde-fou : l'ancien chemin ne peut plus effacer la ligne de project_triage d'un chantier qui a des décisions prises
-- entreprise par entreprise (déclencheur project_triage_verrou) ; elles s'annulent par tri_annuler_geste. Tant qu'aucun
-- écran n'appelle les fonctions tri_*, il n'y a pas de telles décisions : rien ne change pour les écrans actuels.
-- L'ancien chemin peut encore les remplacer en écrivant une décision pour tout le chantier (c'est son sens).
--
-- Limites connues du résumé que lit l'ancien chemin (à reprendre quand ses lecteurs passeront sur la nouvelle table) :
--   - tri_resumer réécrit decided_by et decided_at à chaque changement, annulation comprise : les « décisions du jour »
--     (day_counts, day_gestures) et « Déjà trié par… » (concurrentNotice) comptent alors celui qui a annulé ;
--   - l'annulation enregistrée de l'ancien chemin (undo) d'une ligne réécrite est perdue (undo nul : elle s'annule par
--     tri_annuler_geste) ;
--   - si A écarte et que B n'a rien décidé, il n'y a pas de résumé : l'ancien chemin ne voit pas la décision de A.
--
-- Le type de retour de chantiers_rail change (deux colonnes en fin) : elle est supprimée et recréée dans la même
-- transaction. Fichier non rejouable : une correction passe par le script qui défait la migration.
--
-- Défaire la v4.0, dans cet ordre, chaque script dans SQL Editor de Supabase (fichier entier, une seule exécution) :
--   1. docs/defaire/20261115180000_note_par_entreprise.sql ;
--   2. docs/defaire/20261115170000_collecte_du_matin.sql ;
--   3. docs/defaire/20261115160000_nom_court_fs_chauffage.sql ;
--   4. docs/defaire/20261115150000_une_decision_par_entreprise.sql (ce lot) ;
--   5. docs/defaire/20261115140000_nom_court_fs_carrelage.sql ;
--   6. docs/defaire/20261115120000_pertinence_code_exact.sql ;
--   7. docs/defaire/20261115110000_lignes_du_rail.sql ;
--   8. docs/defaire/20261115100000_rail_des_chantiers.sql.

-- ---------------------------------------------------------------------------------------------------------------------
-- La table

create table public.project_company_triage (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  -- Nul : décision pour tout le chantier (ancien Tri, reprise), qui vaut pour chaque entreprise sans ligne à elle.
  company_id uuid references public.companies (id) on delete cascade,
  decision text not null check (decision in ('garder', 'ecarter', 'plus_tard')),
  -- Ligne pour tout le chantier « garder » : les entreprises cochées par l'ancien chemin (project_triage.company_ids, même
  -- une entreprise supprimée depuis). Non vide : les autres entreprises ne sont pas retenues. Vide : toutes les
  -- pertinentes sont gardées (comme l'ancien rail pour un « garder » sans entreprise cochée).
  cochees uuid[] not null default '{}'::uuid[],
  reason text check (reason in ('trop_petit', 'trop_loin', 'pas_notre_metier', 'deja_attribue', 'carnet_plein', 'delai_trop_court', 'autre')),
  note text check (char_length(note) <= 500),
  snooze_until date,
  snooze_until_permit boolean not null default false,
  -- Visa d'un groupe du Tri mis de côté en bloc, et sa règle.
  liasse uuid references public.triage_visas (id) deferrable initially deferred,
  liasse_regle text check (liasse_regle in ('autre_metier', 'sans_contact')),
  -- Le geste qui a écrit la ligne (commun aux lignes écrites d'un seul geste ; le visa pour un groupe) et son nombre de lignes.
  geste uuid not null,
  geste_n integer not null default 1 check (geste_n > 0),
  -- reprise : décision reprise par cette migration ; ancien_tri : recopiée d'une écriture de project_triage ; entreprise :
  -- écrite par tri_decider ou tri_mettre_de_cote. Sans valeur par défaut : chaque écriture la dit.
  origine text not null check (origine in ('reprise', 'ancien_tri', 'entreprise')),
  -- La ligne d'avant de la même entreprise (nulle s'il n'y en avait pas), remise par tri_annuler_geste.
  avant jsonb,
  -- Brouillons de l'entreprise mis de côté (« ignore ») par la décision, avec leur statut d'avant : [{id, status}].
  brouillons jsonb not null default '[]'::jsonb check (jsonb_typeof(brouillons) = 'array'),
  decided_by uuid default auth.uid() references auth.users (id) on delete set null,
  decided_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (project_id, company_id),
  check (decision <> 'ecarter' or reason is not null),
  check (decision <> 'plus_tard' or snooze_until is not null or snooze_until_permit),
  constraint project_company_triage_liasse_complete check ((liasse is null) = (liasse_regle is null)),
  -- Une ligne pour tout le chantier vient toujours de l'ancien chemin ; seule une ligne « garder » pour tout le chantier a
  -- des entreprises cochées.
  check (company_id is not null or origine <> 'entreprise'),
  check (cardinality(cochees) = 0 or (company_id is null and decision = 'garder'))
);

comment on table public.project_company_triage is
  'Décisions du Tri, une par chantier et par entreprise (company_id nul : pour tout le chantier, ancien Tri et reprise).';

create index project_company_triage_geste_idx on public.project_company_triage (geste);
create index project_company_triage_company_idx on public.project_company_triage (company_id) where company_id is not null;
create index project_company_triage_liasse_idx on public.project_company_triage (liasse) where liasse is not null;
create index project_company_triage_decided_at_idx on public.project_company_triage (decided_at);

create trigger project_company_triage_updated_at
before update on public.project_company_triage
for each row execute function public.set_updated_at();

-- Règles d'accès : l'équipe lit ; personne n'écrit directement (ni auteur, ni origine, ni entreprises cochées, ni visa au
-- choix, ni résumé oublié), pas plus que la clé de service. Seuls écrivent le déclencheur de project_triage et les fonctions
-- tri_* (security definer, avec les droits de leur propriétaire), et les suppressions en cascade d'un chantier ou d'une
-- entreprise (faites par PostgreSQL avec les droits du propriétaire de la table). Les visiteurs n'ont rien.
alter table public.project_company_triage enable row level security;

create policy "Équipe : lecture des décisions par entreprise" on public.project_company_triage
  for select to authenticated using ((select public.is_team_member()));

revoke all on public.project_company_triage from anon;
revoke insert, update, delete, truncate, references, trigger on public.project_company_triage from authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- L'ancien chemin recopié

-- Une décision de project_triage (une ligne par chantier) recopiée : elle remplace toutes les lignes du chantier (l'ancien
-- chemin décide pour tout le chantier), par une ligne pour tout le chantier (gardé : avec ses entreprises cochées) et,
-- gardé, une ligne par entreprise cochée qui existe encore. Un seul geste : le visa s'il y en a un. Appelée seulement par
-- le déclencheur et la reprise (aucun droit d'exécution).
create function public.tri_recopier(r public.project_triage, p_origine text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_geste uuid := coalesce(r.liasse, gen_random_uuid());
  v_cochees uuid[];
begin
  delete from public.project_company_triage l where l.project_id = r.project_id;

  select coalesce(array_agg(distinct x.id), '{}'::uuid[]) into v_cochees
  from unnest(case when r.decision = 'garder' then r.company_ids else '{}'::uuid[] end) as x(id)
  where exists (select 1 from public.companies c where c.id = x.id);

  insert into public.project_company_triage (
    project_id, company_id, decision, cochees, reason, note, snooze_until, snooze_until_permit, liasse, liasse_regle,
    geste, geste_n, origine, decided_by, decided_at
  )
  select r.project_id, x.company_id, r.decision,
    case when x.company_id is null and r.decision = 'garder' then
      (select coalesce(array_agg(distinct c.id order by c.id), '{}'::uuid[]) from unnest(r.company_ids) as c(id) where c.id is not null)
    else '{}'::uuid[] end,
    r.reason, r.note, r.snooze_until, r.snooze_until_permit, r.liasse,
    r.liasse_regle, v_geste, 1 + cardinality(v_cochees), p_origine, r.decided_by, r.decided_at
  from (select null::uuid as company_id union all select unnest(v_cochees)) x;
end;
$$;

-- Déclencheur de project_triage : insertion ou modification d'une décision, recopiée ; effacement (annulation), toutes
-- les lignes du chantier retirées. Une modification de la seule annulation enregistrée (undo, updated_at), ou de l'auteur
-- vidé par la suppression de son compte, ne change rien.
-- Le résumé écrit par tri_resumer (réglage local erigo.tri_resume) n'est pas recopié. security definer : il appelle
-- tri_recopier, que personne d'autre ne peut appeler ; l'écriture sur project_triage a déjà passé ses règles d'accès.
create function public.project_triage_recopie()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('erigo.tri_resume', true), '') = 'on' then
    return null;
  end if;
  if tg_op = 'DELETE' then
    delete from public.project_company_triage l where l.project_id = old.project_id;
    return null;
  end if;
  -- Rien d'autre que l'annulation enregistrée (undo) ou la date de modification, ou seulement l'auteur vidé (compte supprimé,
  -- clé étrangère « on delete set null ») : pas une décision, rien n'est recopié.
  if tg_op = 'UPDATE'
    and (new.project_id, new.decision, new.company_ids, new.reason, new.note, new.snooze_until, new.snooze_until_permit,
         new.decided_at, new.liasse, new.liasse_regle)
      is not distinct from
        (old.project_id, old.decision, old.company_ids, old.reason, old.note, old.snooze_until, old.snooze_until_permit,
         old.decided_at, old.liasse, old.liasse_regle)
    and (new.decided_by is not distinct from old.decided_by or new.decided_by is null) then
    return null;
  end if;
  if tg_op = 'UPDATE' and new.project_id is distinct from old.project_id then
    delete from public.project_company_triage l where l.project_id = old.project_id;
  end if;
  perform public.tri_recopier(new, 'ancien_tri');
  return null;
end;
$$;

create trigger project_triage_recopie
after insert or update or delete on public.project_triage
for each row execute function public.project_triage_recopie();

-- Verrou du chantier pris par l'ancien chemin avant toute ligne de project_company_triage (ordre des verrous : en tête).
-- Insertion : la ligne existante du chantier d'abord (un upsert de l'ancien chemin lance ce déclencheur avant de trouver le
-- conflit), puis le verrou du chantier. Modification, effacement : PostgreSQL a déjà verrouillé la ligne.
-- Garde-fou : un effacement par l'ancien chemin (annulation depuis la fiche, message commun mis de côté, visa de l'ancien
-- Tri) est refusé s'il effacerait des décisions prises entreprise par entreprise (origine « entreprise ») : elles
-- s'annulent par tri_annuler_geste. Le résumé (tri_resumer) et la suppression du chantier lui-même passent.
create function public.project_triage_verrou()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform 1 from public.project_triage t where t.project_id = new.project_id for update;
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    perform pg_advisory_xact_lock(hashtextextended('tri:' || old.project_id::text, 0));
  end if;
  if tg_op = 'DELETE'
    and coalesce(current_setting('erigo.tri_resume', true), '') <> 'on'
    and exists (select 1 from public.project_company_triage l where l.project_id = old.project_id and l.origine = 'entreprise')
    and exists (select 1 from public.projects p where p.id = old.project_id) then
    raise exception 'Ce chantier a des décisions prises pour une seule entreprise : annulez-les d''abord.'
      using errcode = '55000';
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    perform pg_advisory_xact_lock(hashtextextended('tri:' || new.project_id::text, 0));
    return new;
  end if;
  return old;
end;
$$;

create trigger project_triage_verrou
before insert or update or delete on public.project_triage
for each row execute function public.project_triage_verrou();

-- Reprise des décisions existantes, telles quelles.
select public.tri_recopier(t, 'reprise') from public.project_triage t;
-- La reprise ne vaut que si chaque décision a sa ligne pour tout le chantier.
do $$
begin
  if (select count(*) from public.project_triage)
     <> (select count(*) from public.project_company_triage where company_id is null) then
    raise exception 'reprise incomplète';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- La file du Tri, entreprise par entreprise

-- Une ligne par chantier et par entreprise pertinente (score 2 ou plus) encore à trier pour elle : sans décision qui vaille
-- pour elle (la sienne, sinon celle de tout le chantier), ou reportée et revenue. Mêmes règles, colonne pour colonne, que
-- triage_candidates et triage_classee, avec la décision de l'entreprise à la place de celle du chantier. Le groupe du Tri
-- (liasse_regle) se juge sur toutes les entreprises pertinentes du chantier (company_ids), comme aujourd'hui.
create view public.tri_par_entreprise with (security_invoker = true) as
with best as (
  select m.project_id, max(m.score) as best_score, array_agg(m.company_id order by m.score desc) as company_ids,
    count(*) as companies_count
  from public.project_matches m
  where m.score >= 2
  group by m.project_id
), zurich as (
  select (now() at time zone 'Europe/Zurich')::date as today
)
select
  p.id as project_id,
  x.company_id,
  p.kind,
  p.source,
  p.canton,
  p.commune,
  p.published_on,
  p.created_at,
  p.inquiry_end,
  p.offer_deadline,
  w.window_end,
  b.best_score,
  b.company_ids,
  b.companies_count,
  p.architect,
  p.lots_cfc,
  t.decision,
  t.snooze_until,
  t.snooze_until_permit,
  t.geste,
  d.due_today,
  case
    when not coalesce(d.due_today, false) or t.decision is not null then null
    when exists (select 1 from public.offer_drafts od where od.project_id = p.id and od.status in ('brouillon', 'pret')) then null
    when p.kind = 'appel_offres' and cardinality(p.lots_cfc) > 0
      and not exists (select 1 from unnest(p.lots_cfc) as l(code) where left(l.code, 1) <> '2')
      and not exists (
        select 1
        from unnest(p.lots_cfc) as lot(code)
        cross join unnest(b.company_ids) as cid(id)
        join public.companies co on co.id = cid.id
        cross join lateral unnest(co.cfc_codes) as metier(code)
        cross join lateral (select replace(lot.code, '.', '') as l, regexp_replace(metier.code, '\D', '', 'g') as m) as dd
        where length(dd.m) >= 2 and (dd.l like dd.m || '%' or dd.m like dd.l || '%')
      ) then 'autre_metier'
    when p.architect ~* '(clima|chauffage|sanitaire|charpente|couverture|ferblant|[eé]nergie|groupe e( |$)|sun energy|construction bois|installat)' then 'installateur'
    when p.kind = 'enquete' and not (
      ar.email is not null
      or ar.phone is not null
      or coalesce(coalesce(nullif(btrim(p.architect_contact), ''), ar.address) ~ '[1-9][0-9]{3}', false)
      or coalesce(coalesce(p.applicant, p.owner) ~ '[1-9][0-9]{3}' and p.source in ('fr_fo', 'ne_sitn'), false)
      or nullif(btrim(p.architect), '') is not null
    ) then 'sans_contact'
  end as liasse_regle
from best b
join public.projects p on p.id = b.project_id
cross join zurich z
cross join lateral unnest(b.company_ids) as x(company_id)
cross join lateral (
  select case when p.kind = 'appel_offres' then (p.offer_deadline at time zone 'Europe/Zurich')::date else p.inquiry_end end as window_end
) w
left join public.architects ar on ar.id = p.architect_id
left join lateral (
  select l.decision, l.snooze_until, l.snooze_until_permit, l.liasse_regle, l.geste
  from public.project_company_triage l
  where l.project_id = p.id and (l.company_id = x.company_id or l.company_id is null)
  order by l.company_id nulls last
  limit 1
) t on true
cross join lateral (
  select coalesce(t.snooze_until_permit and p.decision in ('Accordé', 'Permis délivré', 'Réalisé'), false) as permit_due
) s
cross join lateral (
  select coalesce(w.window_end <= z.today + 7 or p.created_at >= now() - interval '48 hours' or t.decision = 'plus_tard', false) as due_today
) d
where (t.decision is null or (t.decision = 'plus_tard' and (t.snooze_until <= z.today or s.permit_due)))
  and not exists (select 1 from public.project_contacts c where c.project_id = p.id and c.status <> 'ignore')
  and not exists (select 1 from public.offer_drafts od where od.project_id = p.id and od.status = 'envoye')
  and (
    (p.kind = 'appel_offres' and p.offer_deadline > now())
    or (p.kind = 'enquete' and p.inquiry_end >= z.today)
    or (p.kind = 'enquete' and p.inquiry_end is null and p.published_on >= z.today - 45)
    or s.permit_due
    or (t.decision = 'plus_tard' and t.liasse_regle = 'sans_contact' and t.snooze_until <= z.today)
  );

comment on view public.tri_par_entreprise is
  'File du Tri, une ligne par chantier et par entreprise encore à trier pour elle, avec son groupe (liasse_regle).';

-- ---------------------------------------------------------------------------------------------------------------------
-- Le rail lit la nouvelle table

drop function public.chantiers_rail(uuid[]);

create function public.chantiers_rail(p_companies uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(cle text, project_id uuid, quote_id uuid, etape text, hors_rail text, rang integer, sous_etat text, blocage text, company_ids uuid[], sorte text, canton text, commune text, titre text, architecte text, client text, echeance_type text, echeance_on date, echeance_at timestamp with time zone, inquiry_end date, offer_deadline timestamp with time zone, questions_on date, relance_on date, sent_via text, entre_le timestamp with time zone, trous integer, prix_manquants integer, liasse_regle text, tri text, a_rendre boolean, a_relire boolean, questions_a_envoyer boolean, en_attente_infos boolean, devis_a_envoyer boolean, devis_a_completer boolean, relance_a_faire boolean, listes text[], offre_gardee boolean, delai_offre_jour date, delai_offre_heure text, prochain_delai text, taille text, devis_numero text, devis_statut text, devis_ht numeric, devis_ttc numeric, devis_prix_manquants integer, lettre_id uuid, lettre_sorte text, manque_destinataire boolean, manque_fiche integer, manque_texte integer, message_client boolean, messages_clients integer, message_client_depuis timestamp with time zone, message_client_devis uuid, encore_a_trier boolean, encore_a_trier_pour uuid[])
language plpgsql
stable
set search_path = ''
as $function$
#variable_conflict use_column
declare
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_delai integer := public.rail_jours_delai_passe();
begin
  return query
  with
  actives as materialized (
    select c.id from public.companies c where c.is_active
  ),
  -- Décisions du Tri (une ligne par chantier et par entreprise, ou pour tout le chantier), lues une fois.
  lignes as materialized (
    select l.project_id, l.company_id, l.decision, l.cochees, l.liasse, l.decided_at from public.project_company_triage l
  ),
  -- File du Tri avec ses groupes, lue une fois : une ligne par chantier et par entreprise encore à trier pour elle.
  file as materialized (
    select c.project_id, c.company_id, c.due_today, c.company_ids, c.liasse_regle, c.decision, c.snooze_until, c.created_at, c.lots_cfc,
      coalesce(c.due_today and c.liasse_regle in ('autre_metier', 'sans_contact'), false) as en_bloc,
      -- Appel d'offres du jour, non décidé pour l'entreprise, sans brouillon commencé, dont tous les lots officiels sont du bâtiment (groupe 2) :
      -- ses lots se vérifient entreprise par entreprise (mêmes conditions que la liasse « autre métier » de triage_classee).
      coalesce(c.due_today, false) and c.decision is null and c.kind = 'appel_offres' and cardinality(c.lots_cfc) > 0
        and not exists (select 1 from unnest(c.lots_cfc) as l(code) where left(l.code, 1) <> '2')
        and not exists (select 1 from public.offer_drafts od where od.project_id = c.project_id and od.status in ('brouillon', 'pret'))
        as lots_a_verifier
    from public.tri_par_entreprise c
  ),
  -- Délai fermé ces 7 derniers jours : un appel d'offres dès son heure limite passée (ce matin compris), une enquête le
  -- lendemain de sa fin suivie (rail_fin_suivie).
  fermes as materialized (
    select p.id, x.fin
    from public.projects p
    cross join lateral (select public.rail_fin_suivie(p.kind, p.offer_deadline, p.inquiry_end, p.published_on, p.created_at) as fin) x
    where x.fin >= v_jour - 7
      and case when p.kind = 'appel_offres' then p.offer_deadline <= now() else x.fin < v_jour end
  ),
  -- Entreprises pertinentes (score 2 ou plus) des seuls chantiers qui en ont besoin : décisions pour tout le chantier et
  -- fermés récents. project_id = any descend jusqu'aux clés primaires : la vue n'est pas calculée en entier.
  pertinentes as materialized (
    select m.project_id, array_agg(m.company_id order by m.score desc, m.company_id) as ids
    from public.project_matches m
    where m.score >= 2
      and m.project_id = any (array(select l.project_id from lignes l where l.company_id is null union select f.id from fermes f))
    group by m.project_id
  ),
  -- Décisions hors de la file, entreprise par entreprise : la ligne de l'entreprise, sinon la décision pour tout le
  -- chantier (ancien Tri et reprise), qui vaut pour chaque entreprise pertinente sans ligne à elle. Gardé pour tout le
  -- chantier avec des entreprises cochées (cochees, portées par la ligne elle-même) : les cochées ont leur ligne, les autres
  -- ne sont pas retenues (aucune paire), même quand une ligne d'entreprise change ou disparaît. Décision pour tout le chantier
  -- sans aucune entreprise pertinente ni ligne d'entreprise : une paire sans entreprise, vue seulement avec toutes.
  decisions as materialized (
    select l.project_id, l.company_id, l.decision, l.liasse, l.decided_at
    from lignes l
    where l.company_id is not null
      and not exists (select 1 from file f where f.project_id = l.project_id and f.company_id = l.company_id)
    union all
    select l.project_id, x.cid, l.decision, l.liasse, l.decided_at
    from lignes l
    left join pertinentes pe on pe.project_id = l.project_id
    cross join lateral unnest(
      case
        when pe.ids is not null then pe.ids
        when not exists (select 1 from lignes o where o.project_id = l.project_id and o.company_id is not null) then array[null::uuid]
        else '{}'::uuid[]
      end
    ) as x(cid)
    where l.company_id is null
      and not (l.decision = 'garder' and cardinality(l.cochees) > 0)
      and (x.cid is null or (
        not exists (select 1 from lignes o where o.project_id = l.project_id and o.company_id = x.cid)
        and not exists (select 1 from file f where f.project_id = l.project_id and f.company_id = x.cid)))
  ),
  a_valider as materialized (
    select f.draft_id, f.quote_id from public.follow_ups f where f.status = 'a_valider'
  ),
  readiness as materialized (
    select * from public.draft_readiness(v_jour)
  ),
  -- Tours de questions des appels d'offres suivis : simap (raw.detail.dates.qnas[].date) et fiche du dossier lu par l'IA
  -- (key_dates dont le libellé parle de questions). prochain : le premier à partir d'aujourd'hui ; passees : des dates sont
  -- connues et toutes sont passées.
  questions as materialized (
    select p.id as project_id,
      min(x.jour) filter (where x.jour >= v_jour) as prochain,
      count(x.jour) > 0 and count(x.jour) filter (where x.jour >= v_jour) = 0 as passees
    from public.projects p
    cross join lateral (
      select public.jour_ou_nul(e.value ->> 'date') as jour
      from jsonb_array_elements(case when jsonb_typeof(p.raw -> 'detail' -> 'dates' -> 'qnas') = 'array'
        then p.raw -> 'detail' -> 'dates' -> 'qnas' else '[]'::jsonb end) e
      union all
      select public.jour_ou_nul(k.value ->> 'date')
      from public.tender_dossiers td
      cross join lateral jsonb_array_elements(case when jsonb_typeof(td.extraction -> 'key_dates') = 'array'
        then td.extraction -> 'key_dates' else '[]'::jsonb end) k
      where td.project_id = p.id and td.status = 'done' and k.value ->> 'label' ~* 'question'
    ) x
    where p.kind = 'appel_offres'
      and p.id in (select f.project_id from file f union select r.project_id from readiness r union select d.project_id from decisions d)
    group by p.id
  ),
  -- Toutes les paires (chantier, entreprise). rang : 1 à 5 sur le rail, 0 hors du rail. hors_ordre : priorité d'un état
  -- hors du rail (le plus petit l'emporte). poids : à rang égal sur le rail, la ligne qui décrit le mieux le chantier.
  paires as (
    -- File du Tri : Nouveau (du jour, à décider un par un), groupe du Tri à mettre de côté en bloc (en_bloc : exactement ce
    -- que decide_liasse peut viser), lot d'une autre entreprise, ou délai encore loin. Un appel d'offres dont aucun lot
    -- officiel ne correspond aux métiers de l'entreprise, mais qui est du métier d'une autre entreprise (sinon tout le
    -- chantier serait dans le groupe du Tri), est pour elle « hors_metier » : rien à décider pour elle, il ne se met pas de
    -- côté en bloc (ce serait l'écarter pour l'autre entreprise) ; « à rendre » ne lui montre que des offres de son métier.
    select
      f.project_id, null::uuid as quote_id, x.cid as company_id,
      case when f.due_today and not f.en_bloc and not b.hors_metier then 1 else 0 end as rang,
      case when not coalesce(f.due_today, false) then 'reserve' when f.en_bloc then 'en_bloc' when b.hors_metier then 'hors_metier' end as hors,
      case when f.en_bloc then 5 when b.hors_metier then 6 else 8 end as hors_ordre, 1 as poids,
      case when f.en_bloc then f.liasse_regle when b.hors_metier then 'hors_metier' when f.decision = 'plus_tard' then 'revenu' else 'propose' end as sous_etat,
      null::text as blocage,
      case when f.decision = 'plus_tard' and f.snooze_until is not null
        then greatest(f.created_at, f.snooze_until::timestamp at time zone 'Europe/Zurich') else f.created_at end as entre_le,
      null::date as relance_on, null::text as sent_via, 0 as trous, 0 as prix_manquants,
      false as relire, false as questions, false as attente, false as a_envoyer, false as a_completer, false as relance,
      -- Lettre ou offre ouvrable (brouillon ou message commun pas parti) et ce qui lui manque.
      null::uuid as objet_id, null::text as objet_sorte, false as m_dest, 0 as m_fiche
    from file f
    cross join lateral (select f.company_id) as x(cid)
    cross join lateral (
      select not f.en_bloc and f.lots_a_verifier and not m.du_metier as hors_metier
      from (
        select exists (
          select 1
          from public.companies co
          cross join unnest(f.lots_cfc) as lot(code)
          cross join unnest(co.cfc_codes) as metier(code)
          cross join lateral (select replace(lot.code, '.', '') as l, regexp_replace(metier.code, '\D', '', 'g') as m) as d
          where co.id = x.cid and length(d.m) >= 2 and (d.l like d.m || '%' or d.m like d.l || '%')
        ) as du_metier
      ) m
    ) b

    union all
    -- Décisions du Tri hors de la file, une paire par entreprise (decisions) : gardé, écarté, reporté, mis de côté.
    select
      d.project_id, null, x.cid,
      case when d.decision = 'garder' then 2 else 0 end,
      case
        when d.decision = 'garder' then null
        when d.liasse is not null then 'mis_de_cote'
        when d.decision = 'ecarter' then 'ecarte'
        else 'plus_tard'
      end,
      case when d.liasse is not null then 2 when d.decision = 'ecarter' then 3 else 4 end,
      1,
      case when d.decision = 'garder' then 'a_preparer' else d.decision end,
      case when d.decision = 'garder' then 'lettre_a_preparer' end,
      d.decided_at,
      null, null, 0, 0, false, false, false, false, false, false, null, null, false, 0
    from decisions d
    cross join lateral (select d.company_id) as x(cid)

    union all
    -- Brouillons ouverts, hors message commun (le message commun décrit alors le chantier).
    select
      r.project_id, null, r.company_id, 2, null, 0, 2,
      case when r.letter_ready then 'pret' when r.questions_ready and not coalesce(q.passees, false) then 'questions_pretes' else 'a_completer' end,
      case
        when r.window_closed_on is not null then 'delai_passe'
        when r.kind = 'prise_de_contact' and r.missing_recipient then 'sans_destinataire'
        when r.holes > 0 then 'infos_manquantes'
        when r.fiche_manques > 0 then 'fiche_incomplete'
        when not r.letter_ready then 'texte_vide'
      end,
      od.created_at,
      null, null, r.holes, 0,
      r.letter_ready,
      r.kind = 'offre' and r.questions_ready and not coalesce(q.passees, false),
      not r.letter_ready and r.window_closed_on is null,
      false, false, false,
      r.draft_id, r.kind, r.kind = 'prise_de_contact' and r.missing_recipient, r.fiche_manques
    from readiness r
    join public.offer_drafts od on od.id = r.draft_id
    left join questions q on q.project_id = r.project_id
    where not r.common_message

    union all
    -- Messages communs : pas encore partis (Gardé), partis (Contacté, seulement pour une entreprise qui n'a aucune ligne
    -- d'envoi sur ce chantier, rattachée au message ou envoyée seule avant lui, que l'envoi du message n'écrase pas : sinon
    -- c'est cette ligne et son suivi qui disent l'étape, perdu compris), écartés.
    select
      pc.project_id, null, x.cid,
      case when pc.status = 'envoye' then 3 when pc.status = 'ignore' then 0 else 2 end,
      case when pc.status = 'ignore' then 'ecarte' end,
      9, 2,
      case pc.status
        when 'preparation' then 'en_redaction'
        when 'pret' then 'pret'
        when 'a_imprimer' then 'a_poster'
        when 'erreur' then 'erreur'
        when 'envoye' then 'parti'
        else 'ecarte'
      end,
      case
        when pc.status = 'preparation' then 'en_redaction'
        when pc.status = 'erreur' then 'erreur_redaction'
        when pc.status in ('pret', 'a_imprimer') and not m.joignable then 'sans_destinataire'
        when pc.status in ('pret', 'a_imprimer') and m.trous > 0 then 'infos_manquantes'
      end,
      case when pc.status = 'envoye' then coalesce(pc.sent_at, pc.updated_at) else pc.created_at end,
      null, case when pc.status = 'envoye' then pc.sent_via end,
      case when pc.status in ('pret', 'a_imprimer') then m.trous else 0 end, 0,
      pc.status in ('pret', 'a_imprimer') and m.joignable and m.trous = 0,
      false,
      pc.status in ('pret', 'a_imprimer') and not (m.joignable and m.trous = 0),
      false, false, false,
      case when pc.status in ('preparation', 'pret', 'a_imprimer', 'erreur') then pc.id end,
      case when pc.status in ('preparation', 'pret', 'a_imprimer', 'erreur') then 'message_commun' end,
      pc.status in ('pret', 'a_imprimer') and not m.joignable, 0
    from public.project_contacts pc
    cross join lateral unnest(pc.company_ids) as x(cid)
    cross join lateral (
      select
        -- Destinataire joignable par le canal choisi (sans canal : contact à trouver) ; adresse postale avec un NPA.
        coalesce(case pc.channel
          when 'email' then nullif(btrim(pc.recipient_email), '') is not null
          when 'courrier' then nullif(btrim(pc.recipient_name), '') is not null and pc.recipient_address ~ '[1-9][0-9]{3}'
          when 'telephone' then nullif(btrim(pc.recipient_phone), '') is not null
        end, false) as joignable,
        -- Trous des textes que le canal envoie (sentTexts de src/contacts/content.ts), comme day_counts.
        (select coalesce(sum(regexp_count(t.texte, '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?', 1, 'i')), 0)::int
         from (
           select pc.content ->> 'cover_letter' as texte where pc.channel = 'courrier'
           union all select pc.content ->> 'call_script' where pc.channel = 'telephone'
           union all select pc.content ->> 'email_subject' where pc.channel is distinct from 'courrier' and pc.channel is distinct from 'telephone'
           union all select pc.content ->> 'email_body' where pc.channel is distinct from 'courrier' and pc.channel is distinct from 'telephone'
         ) t
         where t.texte is not null) as trous
    ) m
    where not (pc.status = 'envoye'
      and exists (select 1 from public.offer_drafts od
                  where od.project_id = pc.project_id and od.company_id = x.cid and od.status = 'envoye'))

    union all
    -- Envois (brouillon seul ou ligne d'un message commun) : le suivi dit l'étape. La relance d'un message commun est sur
    -- sa ligne signataire ; elle vaut pour toutes ses entreprises.
    select
      d.project_id, null, d.company_id,
      case d.outcome when 'gagne' then 5 when 'devis' then 4 when 'perdu' then 0 else 3 end,
      case when d.outcome = 'perdu' then 'perdu' end,
      1, 3,
      case d.outcome
        when 'reponse' then 'reponse'
        when 'visite' then 'visite'
        when 'devis' then 'devis_note'
        when 'gagne' then 'gagne'
        when 'perdu' then 'perdu'
        else 'en_attente'
      end,
      case
        when d.outcome in ('gagne', 'perdu') then null
        when s.relance then 'relance_due'
        when s.relance_on is null then 'relance_a_dater'
      end,
      case
        when d.outcome = 'gagne' then coalesce(d.outcome_updated_at, d.sent_at)
        when d.outcome = 'devis' then coalesce(d.quoted_at, d.outcome_updated_at, d.sent_at)
        when d.outcome = 'perdu' then coalesce(d.outcome_updated_at, d.sent_at)
        else coalesce(d.sent_at, d.updated_at)
      end,
      s.relance_on, coalesce(pc.sent_via, d.sent_via), 0, 0,
      false, false, false, false, false, s.relance, null, null, false, 0
    from public.offer_drafts d
    left join public.project_contacts pc on pc.id = d.contact_id
    left join lateral (
      select l.id, l.next_action_on
      from public.offer_drafts l
      where d.group_member and l.contact_id = d.contact_id and not l.group_member and l.status = 'envoye'
      limit 1
    ) lead on true
    cross join lateral (
      select
        case when d.outcome is null or d.outcome not in ('gagne', 'perdu') then coalesce(d.next_action_on, lead.next_action_on) end as relance_on
    ) r0
    cross join lateral (
      select
        r0.relance_on,
        (d.outcome is null or d.outcome not in ('gagne', 'perdu'))
          and (r0.relance_on <= v_jour
            or exists (select 1 from a_valider v where v.draft_id = d.id or v.draft_id = lead.id)) as relance
    ) s
    where d.status = 'envoye'

    union all
    -- Brouillons écartés : hors du rail, seulement s'il n'y a rien d'autre.
    select d.project_id, null, d.company_id, 0, 'ecarte', 10, 0, 'ecarte', null, d.updated_at, null, null, 0, 0,
      false, false, false, false, false, false, null, null, false, 0
    from public.offer_drafts d
    where d.status = 'ignore'

    union all
    -- Devis sur plans : signé, perdu, ou Devis (lecture, à compléter, prêt, envoyé, lu).
    select
      q.project_id, q.id, q.company_id,
      case when g.signe then 5 when q.outcome = 'perdu' then 0 else 4 end,
      case when not g.signe and q.outcome = 'perdu' then 'perdu' end,
      1, 4,
      case
        when g.signe then 'signe'
        when q.outcome = 'perdu' then 'perdu'
        when q.status = 'processing' then 'lecture'
        when q.status = 'error' then 'erreur_lecture'
        when q.sent_at is null then case when g.prix_manquants > 0 then 'a_completer' else 'pret' end
        when q.first_viewed_at is not null then 'lu'
        else 'envoye'
      end,
      case
        when g.signe or q.outcome = 'perdu' then null
        when q.status = 'processing' then 'lecture_en_cours'
        when q.status = 'error' then 'erreur_lecture'
        when q.sent_at is null and g.prix_manquants > 0 then 'prix_manquant'
        when q.sent_at is null then 'devis_non_envoye'
        when g.relance then 'relance_due'
        when q.next_action_on is null then 'relance_a_dater'
      end,
      case
        when g.signe then coalesce(q.accepted_at, q.outcome_updated_at, q.sent_at, q.created_at)
        when q.outcome = 'perdu' then coalesce(q.outcome_updated_at, q.created_at)
        else q.created_at
      end,
      case when not g.signe and q.outcome is distinct from 'perdu' and q.sent_at is not null then q.next_action_on end,
      q.sent_channel,
      0,
      case when g.signe or q.outcome = 'perdu' then 0 else g.prix_manquants end,
      false, false, false,
      g.ouvert_non_envoye and g.prix_manquants = 0,
      g.ouvert_non_envoye and g.prix_manquants > 0,
      g.relance, null, null, false, 0
    from public.quotes q
    cross join lateral (
      select
        coalesce(q.outcome = 'gagne', false)
          or (q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version) as signe,
        -- Prix manquants : postes du devis de base sans prix (les options sont toujours chiffrées), comme quoteTotals.
        (select count(*)::int
         from jsonb_array_elements(case when jsonb_typeof(q.positions) = 'array' then q.positions else '[]'::jsonb end) e
         where coalesce(e.value ->> 'option', 'false') <> 'true'
           and jsonb_typeof(e.value -> 'unit_price') is distinct from 'number') as prix_manquants
    ) g0
    cross join lateral (
      select
        g0.signe,
        g0.prix_manquants,
        q.status = 'done' and q.sent_at is null and not g0.signe and q.outcome is distinct from 'perdu' as ouvert_non_envoye,
        not g0.signe and q.sent_at is not null and q.outcome is distinct from 'perdu'
          and (q.next_action_on <= v_jour or exists (select 1 from a_valider v where v.quote_id = q.id)) as relance
    ) g

    union all
    -- Fermés sans décision pour l'entreprise (rien d'autre ne les décrit : sans décision, message ni envoi).
    select f.id, null, x.cid, 0, 'clos', 7, 0, 'clos', null,
      case when p.kind = 'appel_offres' then p.offer_deadline else f.fin::timestamp at time zone 'Europe/Zurich' end,
      null, null, 0, 0, false, false, false, false, false, false, null, null, false, 0
    from fermes f
    join public.projects p on p.id = f.id
    join pertinentes pe on pe.project_id = f.id
    cross join lateral unnest(pe.ids) as x(cid)
    where not exists (select 1 from lignes l where l.project_id = f.id and (l.company_id = x.cid or l.company_id is null))
      and not exists (select 1 from public.project_contacts pc where pc.project_id = f.id and pc.status <> 'ignore')
      and not exists (select 1 from public.offer_drafts d where d.project_id = f.id and d.status = 'envoye')
  ),
  -- Clé du chantier (le projet, sinon le devis ou son groupe), choix d'entreprises, et entreprises inactives : rien à faire
  -- pour elles (leurs paires Gardé sont ignorées, leurs drapeaux et blocages éteints).
  cles as (
    select
      case when pa.project_id is not null then 'p:' || pa.project_id
        else 'q:' || coalesce((select q.group_id from public.quotes q where q.id = pa.quote_id), pa.quote_id) end as cle,
      pa.*,
      pa.company_id is null or exists (select 1 from actives a where a.id = pa.company_id) as actif
    from paires pa
    -- Une paire sans entreprise (décision d'un chantier qui n'est plus pertinent) n'est vue qu'avec toutes les entreprises.
    where p_companies is null or pa.company_id = any (p_companies)
  ),
  utiles as (
    select c.* from cles c where c.actif or c.rang not in (1, 2)
  ),
  -- Ordre du rail : l'étape la plus avancée ; hors du rail, l'état le plus fort ; puis la ligne qui décrit le mieux.
  classees as (
    select
      c.*,
      max(c.rang) over w as rang_max,
      -- Étape de chaque entreprise sur ce chantier (la plus avancée de ses paires).
      max(c.rang) over (partition by c.cle, c.company_id) as rang_ent,
      min(case when c.rang = 0 then c.hors_ordre end) over w as hors_min,
      row_number() over o as n,
      first_value(c.company_id) over o as rep
    from utiles c
    window
      w as (partition by c.cle),
      o as (partition by c.cle
            order by c.rang desc, c.actif desc, case when c.rang = 0 then c.hors_ordre end, c.poids desc, c.hors_ordre,
              c.relire desc, c.entre_le, c.company_id)
  ),
  marquees as (
    select
      c.*,
      (c.rang_max > 0 and c.rang = c.rang_max) or (c.rang_max = 0 and c.hors_ordre = c.hors_min) as gagnante,
      ((c.rang_max > 0 and c.rang = c.rang_max) or (c.rang_max = 0 and c.hors_ordre = c.hors_min))
        and c.company_id is not distinct from c.rep as du_rep
    from classees c
  ),
  chantiers as (
    select
      c.cle,
      (array_agg(c.project_id) filter (where c.project_id is not null))[1] as project_id,
      coalesce(
        (array_agg(c.quote_id order by c.n) filter (where c.quote_id is not null and c.du_rep))[1],
        (array_agg(c.quote_id order by c.entre_le desc) filter (where c.quote_id is not null))[1]
      ) as quote_id,
      max(c.rang_max) as rang,
      (array_agg(c.hors) filter (where c.n = 1))[1] as hors,
      (array_agg(c.sous_etat) filter (where c.n = 1))[1] as sous_etat,
      (array_agg(c.blocage order by c.n) filter (where c.du_rep and c.actif and c.blocage is not null))[1] as blocage,
      coalesce(array_agg(distinct c.company_id) filter (where c.company_id is not null and c.gagnante), '{}'::uuid[]) as company_ids,
      min(c.entre_le) filter (where c.gagnante) as entre_le,
      min(c.relance_on) filter (where c.du_rep) as relance_on,
      (array_agg(c.sent_via order by c.n) filter (where c.du_rep and c.sent_via is not null))[1] as sent_via,
      coalesce(sum(c.trous) filter (where c.du_rep), 0)::int as trous,
      coalesce(sum(c.prix_manquants) filter (where c.du_rep), 0)::int as prix_manquants,
      coalesce(bool_or(c.relire and c.actif), false) as a_relire,
      coalesce(bool_or(c.questions and c.actif), false) as questions_a_envoyer,
      coalesce(bool_or(c.attente and c.actif), false) as en_attente_infos,
      coalesce(bool_or(c.a_envoyer and c.actif), false) as devis_a_envoyer,
      coalesce(bool_or(c.a_completer and c.actif), false) as devis_a_completer,
      coalesce(bool_or(c.relance and c.actif), false) as relance_a_faire,
      -- Une lettre ou une offre ouverte (brouillon ou message commun pas parti) d'une entreprise active choisie.
      coalesce(bool_or(c.rang = 2 and c.poids = 2 and c.actif), false) as lettre_ouverte,
      -- La lettre ou l'offre à ouvrir : celle de l'entreprise qui décrit la ligne, à son étape (même règle que le blocage) ;
      -- ce qui lui manque vient de la même lettre.
      (array_agg(c.objet_id order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as lettre_id,
      (array_agg(c.objet_sorte order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as lettre_sorte,
      (array_agg(c.m_dest order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as m_dest,
      (array_agg(c.m_fiche order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as m_fiche,
      (array_agg(c.trous order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as m_texte,
      -- Entreprises actives choisies pour qui le chantier est encore Nouveau alors qu'il est plus loin pour une autre.
      coalesce(array_agg(distinct c.company_id) filter (where c.company_id is not null and c.actif and c.rang_ent = 1 and c.rang_max > 1),
        '{}'::uuid[]) as encore
    from marquees c
    group by c.cle
  ),
  -- Groupe du Tri de chaque chantier de la file, quel que soit le choix d'entreprises (comme avant : la ligne d'une
  -- entreprise hors de la file, un brouillon écarté par exemple, garde le groupe du chantier).
  groupes as (
    select fi.project_id, max(fi.liasse_regle) as liasse_regle
    from file fi
    group by fi.project_id
  ),
  details as (
    select
      ch.*,
      p.kind as p_kind, p.canton as p_canton, p.commune as p_commune, p.inquiry_end as p_inquiry_end,
      p.offer_deadline as p_offer_deadline,
      coalesce(p.title, a.summary, p.description, p.nature, q.title) as p_titre,
      coalesce(ar.name, nullif(btrim(p.architect), '')) as p_architecte,
      q.client_name as q_client, q.accept_until as q_accept_until, q.works_start_on as q_works_start_on,
      a.size as p_taille,
      q.number as q_numero,
      -- Devis : statut (mêmes mots que le sous-état d'une ligne Devis), montants enregistrés, prix manquants.
      case
        when q.id is null then null
        when qd.signe then 'signe'
        when q.outcome = 'perdu' then 'perdu'
        when q.status = 'processing' then 'lecture'
        when q.status = 'error' then 'erreur_lecture'
        when q.sent_at is null then case when qd.prix_manquants > 0 then 'a_completer' else 'pret' end
        when q.first_viewed_at is not null then 'lu'
        else 'envoye'
      end as q_statut,
      coalesce(case when qd.signe_en_ligne then q.accepted_net end, q.outcome_amount, q.total) as q_ht,
      case when qd.signe_en_ligne then q.accepted_gross end as q_ttc,
      qd.prix_manquants as q_prix_manquants,
      mc.nb as mc_nb, mc.depuis as mc_depuis, mc.devis as mc_devis,
      f.liasse_regle as f_liasse_regle,
      qu.prochain as p_questions_on,
      case when p.kind = 'appel_offres' then public.jour_limite(p.offer_deadline) else p.inquiry_end end as fenetre,
      -- Fin suivie (fermeture et « délai passé ») : rail_fin_suivie, jamais affichée comme une fin d'enquête.
      fs.fin as fin_suivie,
      -- Délai fermé : heure limite d'offre passée, fin suivie d'enquête avant aujourd'hui.
      coalesce(case
        when p.kind = 'appel_offres' then p.offer_deadline <= now()
        when p.kind = 'enquete' then fs.fin < v_jour
      end, false) as ferme
    from chantiers ch
    left join public.projects p on p.id = ch.project_id
    left join public.project_analyses a on a.project_id = p.id
    left join public.architects ar on ar.id = p.architect_id
    left join public.quotes q on q.id = ch.quote_id
    left join lateral (
      select
        coalesce(q.outcome = 'gagne', false) or (q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version) as signe,
        q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version as signe_en_ligne,
        (select count(*)::int
         from jsonb_array_elements(case when jsonb_typeof(q.positions) = 'array' then q.positions else '[]'::jsonb end) e
         where coalesce(e.value ->> 'option', 'false') <> 'true'
           and jsonb_typeof(e.value -> 'unit_price') is distinct from 'number') as prix_manquants
      where q.id is not null
    ) qd on true
    left join groupes f on f.project_id = ch.project_id
    left join questions qu on qu.project_id = ch.project_id
    -- Messages de clients sans réponse (handled_at nul) sur les devis lus du chantier, entreprises actives choisies.
    left join lateral (
      select count(*)::int as nb, min(qm.created_at) as depuis, (array_agg(q2.id order by qm.created_at, q2.id))[1] as devis
      from public.quotes q2
      join public.quote_messages qm on qm.quote_id = q2.id and qm.handled_at is null
      where q2.status = 'done'
        and (p_companies is null or q2.company_id = any (p_companies))
        and exists (select 1 from actives a where a.id = q2.company_id)
        and case when ch.project_id is not null then q2.project_id = ch.project_id
          else coalesce(q2.group_id, q2.id) = substring(ch.cle from 3)::uuid end
    ) mc on true
    left join lateral (select public.rail_fin_suivie(p.kind, p.offer_deadline, p.inquiry_end, p.published_on, p.created_at) as fin) fs on true
  ),
  -- Gardé dont le délai est passé depuis plus de rail_jours_delai_passe() jours : hors du rail (« délai passé »), plus rien
  -- à y faire. Sauf une enquête sans vraie fin (fin seulement calculée, toutes les enquêtes genevoises) qui a une lettre ou
  -- un message ouvert : draft_readiness et l'envoi d'un message commun la laissent partir, elle reste Gardé (comme dans
  -- « À valider »).
  finales as (
    select
      d.*,
      d.rang = 2 and d.ferme and v_jour - d.fin_suivie > v_delai and (d.fenetre is not null or not d.lettre_ouverte) as expire
    from details d
  ),
  sorties as (
    select
      f.cle, f.project_id, f.quote_id,
      case when f.expire then 0 else f.rang end as r_rang,
      case when f.expire then 'delai_passe' when f.rang = 0 then f.hors end as r_hors,
      f.sous_etat,
      case
        when f.expire then null
        -- Gardé sans lettre, délai fermé : délai passé. Un brouillon dont le délai est fermé le dit déjà (draft_readiness
        -- le refuse) ; un message commun, que l'application laisse partir après le délai, garde le sien.
        when f.rang = 2 and f.ferme and not f.a_relire and (f.blocage is null or f.blocage = 'lettre_a_preparer') then 'delai_passe'
        else f.blocage
      end as r_blocage,
      f.company_ids, coalesce(f.p_kind, 'devis_plans') as r_sorte, f.p_canton, f.p_commune, f.p_titre, f.p_architecte, f.q_client,
      f.p_inquiry_end, f.p_offer_deadline, f.p_questions_on, f.relance_on, f.sent_via, f.entre_le, f.trous, f.prix_manquants,
      f.f_liasse_regle,
      f.fenetre, f.q_accept_until, f.q_works_start_on,
      case when f.rang = 1 and not f.expire then
        case
          when f.p_kind = 'appel_offres' and f.p_offer_deadline > now() and f.fenetre between v_jour and v_jour + 2 then 'offre_urgente'
          else 'un_par_un'
        end
      end as r_tri,
      not f.expire and f.rang in (1, 2) and f.p_kind = 'appel_offres' and f.p_offer_deadline > now() and f.fenetre <= v_jour + 2 as r_rendre,
      f.a_relire and not f.expire as r_relire,
      f.questions_a_envoyer and not f.expire as r_questions,
      f.en_attente_infos and not f.expire as r_attente,
      f.devis_a_envoyer as r_envoyer,
      f.devis_a_completer as r_completer,
      f.relance_a_faire as r_relance,
      f.p_taille, f.q_numero, f.q_statut, f.q_ht, f.q_ttc, f.q_prix_manquants,
      f.lettre_id, f.lettre_sorte, f.m_dest, f.m_fiche, f.m_texte, f.mc_nb, f.mc_depuis, f.mc_devis,
      case when f.rang > 1 and not f.expire then f.encore else '{}'::uuid[] end as r_encore
    from finales f
  )
  select
    s.cle,
    s.project_id,
    s.quote_id,
    case s.r_rang when 1 then 'nouveau' when 2 then 'garde' when 3 then 'contacte' when 4 then 'devis' when 5 then 'signe' end,
    s.r_hors,
    s.r_rang,
    s.sous_etat,
    s.r_blocage,
    s.company_ids,
    s.r_sorte,
    s.p_canton,
    s.p_commune,
    s.p_titre,
    s.p_architecte,
    s.q_client,
    e.typ,
    e.jour,
    e.instant,
    s.p_inquiry_end,
    s.p_offer_deadline,
    s.p_questions_on,
    s.relance_on,
    s.sent_via,
    s.entre_le,
    s.trous,
    s.prix_manquants,
    s.f_liasse_regle,
    s.r_tri,
    s.r_rendre,
    s.r_relire,
    s.r_questions,
    s.r_attente,
    s.r_envoyer,
    s.r_completer,
    s.r_relance,
    array_remove(array[
      case when s.r_rendre then 'offres_a_rendre' end,
      case when s.r_tri = 'offre_urgente' then 'offres_a_decider' end,
      case when s.r_tri = 'un_par_un' then 'a_trier' end,
      case when s.r_relire then 'a_relire' end,
      case when s.r_questions then 'questions_a_envoyer' end,
      case when s.r_attente then 'en_attente_infos' end,
      case when s.r_envoyer then 'devis_a_envoyer' end,
      case when s.r_completer then 'devis_a_completer' end,
      case when s.r_relance then 'relances' end,
      case when s.r_rendre and s.r_rang = 2 then 'offres_gardees_a_rendre' end,
      case when coalesce(s.mc_nb, 0) > 0 then 'messages_clients' end,
      case s.r_rang when 1 then 'nouveau' when 2 then 'garde' when 3 then 'contacte' when 4 then 'devis' when 5 then 'signe' end,
      s.r_hors
    ], null),
    -- Offre à rendre déjà gardée (le travail est lancé) ; à rendre et Nouveau : pas encore décidée (offres_a_decider).
    s.r_rendre and s.r_rang = 2,
    -- Appel d'offres : jour et heure (Zurich) du délai d'offre, et la prochaine des deux échéances (questions, puis offre).
    case when s.r_sorte = 'appel_offres' then s.fenetre end,
    case when s.r_sorte = 'appel_offres' then
      case when (s.p_offer_deadline at time zone 'Europe/Zurich')::time = time '00:00' then '24:00'
        else to_char(s.p_offer_deadline at time zone 'Europe/Zurich', 'HH24:MI') end
    end,
    case when s.r_sorte = 'appel_offres' and s.r_rang in (1, 2) then
      case
        when s.p_questions_on is not null and (s.fenetre is null or s.p_questions_on <= s.fenetre) then 'questions'
        when s.p_offer_deadline > now() then 'offre'
      end
    end,
    s.p_taille,
    s.q_numero,
    s.q_statut,
    s.q_ht,
    s.q_ttc,
    s.q_prix_manquants,
    s.lettre_id,
    s.lettre_sorte,
    coalesce(s.m_dest, false),
    coalesce(s.m_fiche, 0),
    coalesce(s.m_texte, 0),
    coalesce(s.mc_nb, 0) > 0,
    coalesce(s.mc_nb, 0),
    s.mc_depuis,
    s.mc_devis,
    -- Encore à trier pour une autre entreprise choisie (jamais avec une seule entreprise choisie) : hors de listes, que
    -- l'écran actuel ne connaît pas ; chantiers_page en fait la liste et le nombre « encore_a_trier ».
    cardinality(s.r_encore) > 0,
    s.r_encore
  from sorties s
  -- Prochaine échéance selon l'étape : délai de questions puis d'offre, ou fin d'enquête, avant l'envoi (et hors du rail) ;
  -- relance, puis fin de validité du devis, après ; début des travaux une fois signé.
  left join lateral (
    select x.typ, x.jour, x.instant from (
      select 'questions'::text as typ, s.p_questions_on as jour, null::timestamptz as instant, 1 as o
        where s.r_rang in (1, 2) and s.p_questions_on is not null and (s.fenetre is null or s.p_questions_on <= s.fenetre)
      union all select 'offre', s.fenetre, s.p_offer_deadline, 2 where s.r_rang in (0, 1, 2) and s.r_sorte = 'appel_offres' and s.fenetre is not null
      union all select 'fin_enquete', s.fenetre, null, 2 where s.r_rang in (0, 1, 2) and s.r_sorte = 'enquete' and s.fenetre is not null
      union all select 'relance', s.relance_on, null, 3 where s.r_rang in (3, 4) and s.relance_on is not null
      union all select 'validite', s.q_accept_until, null, 4 where s.r_rang = 4 and s.q_accept_until >= v_jour
      union all select 'fin_enquete', s.fenetre, null, 5 where s.r_rang = 3 and s.r_sorte = 'enquete' and s.fenetre >= v_jour
      union all select 'debut_travaux', s.q_works_start_on, null, 6 where s.r_rang = 5 and s.q_works_start_on is not null
    ) x
    order by x.o
    limit 1
  ) e on true;
end;
$function$;

-- chantiers_page : même signature ; « encore_a_trier » (liste et nombre), décision et geste de chaque entreprise concernée,
-- décisions « garder » lues dans la nouvelle table.
create or replace function public.chantiers_page(p_companies uuid[] DEFAULT NULL::uuid[], p_liste text DEFAULT NULL::text, p_limite integer DEFAULT 300, p_apres integer DEFAULT 0)
 RETURNS jsonb
language plpgsql
stable
set search_path = ''
as $function$
declare
  v_cles constant text[] := array[
    'offres_a_rendre', 'offres_a_decider', 'a_trier', 'a_relire', 'questions_a_envoyer', 'en_attente_infos',
    'devis_a_envoyer', 'devis_a_completer', 'relances', 'offres_gardees_a_rendre', 'messages_clients',
    'nouveau', 'garde', 'contacte', 'devis', 'signe',
    'perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve',
    -- Plus loin pour une entreprise, encore à trier pour une autre (colonne encore_a_trier, hors de listes).
    'encore_a_trier'];
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_resultat jsonb;
begin
  if p_liste is not null and not (p_liste = any (v_cles)) then
    raise exception 'chantiers_page : liste inconnue « % »', p_liste using errcode = '22023';
  end if;
  if p_limite is null or p_limite not between 0 and 500 then
    raise exception 'chantiers_page : de 0 à 500 lignes par page' using errcode = '22023';
  end if;
  if p_apres is null or p_apres < 0 then
    raise exception 'chantiers_page : position de départ négative' using errcode = '22023';
  end if;

  with
  r as materialized (
    select * from public.chantiers_rail(p_companies)
  ),
  comptes as (
    select k, (select count(*) from r where case when k = 'encore_a_trier' then r.encore_a_trier else k = any (r.listes) end) as n
    from unnest(v_cles) k
  ),
  liste as (
    select r.* from r
    where case
      when p_liste is null then r.etape is not null
      when p_liste = 'encore_a_trier' then r.encore_a_trier
      else p_liste = any (r.listes)
    end
  ),
  -- Pertinence la plus haute (toutes entreprises actives) des chantiers d'un groupe, pour l'ordre des groupes seulement :
  -- project_matches n'est lue que pour les chantiers de la liste « à mettre de côté » ou « lot d'une autre entreprise ».
  pertinence as materialized (
    select m.project_id, max(m.score)::int as score
    from public.project_matches m
    where p_liste in ('en_bloc', 'hors_metier')
      and m.project_id = any (array(select l.project_id from liste l where l.project_id is not null))
    group by m.project_id
  ),
  -- Ordre : les échéances les plus proches d'abord ; dans un groupe à mettre de côté (et les lots d'une autre entreprise),
  -- les plus pertinents, puis les plus gros (taille donnée par l'analyse, puis nombre de logements cité), en tête.
  choix as (
    select l.*, row_number() over (
      order by
        case when p_liste in ('en_bloc', 'hors_metier') then pe.score end desc nulls last,
        case when p_liste in ('en_bloc', 'hors_metier') then case l.taille when 'grand' then 3 when 'moyen' then 2 when 'petit' then 1 end end desc nulls last,
        case when p_liste in ('en_bloc', 'hors_metier') then public.logements_du_texte(an.summary) end desc nulls last,
        l.echeance_on asc nulls last, l.echeance_at asc nulls last, l.entre_le desc nulls last, l.cle) as ord
    from liste l
    left join pertinence pe on pe.project_id = l.project_id
    left join public.project_analyses an on p_liste in ('en_bloc', 'hors_metier') and an.project_id = l.project_id
  ),
  page as (
    select c.* from choix c where c.ord > p_apres and c.ord <= p_apres + p_limite
  ),
  -- Toutes les entreprises que le chantier concerne, quel que soit le choix d'entreprises (une décision vaut pour tout le
  -- chantier) : celles que l'analyse juge pertinentes (score 1 à 3, entreprises actives), plus celles qui y ont un brouillon,
  -- un message commun, un devis ou une décision « garder » à elle. cochee : celles que le Tri coche par défaut (actives, score 2 ou
  -- plus). Lues pour les seules lignes de la page.
  concernees as (
    select pg.cle, e.company_id, max(e.score)::int as score, bool_or(e.objet) as objet
    from page pg
    cross join lateral (
      select m.company_id, m.score, false as objet from public.project_matches m where m.project_id = pg.project_id
      union all
      select d.company_id, null, true from public.offer_drafts d where d.project_id = pg.project_id and d.status <> 'ignore'
      union all
      select x.cid, null, true from public.project_contacts pc cross join unnest(pc.company_ids) as x(cid)
      where pc.project_id = pg.project_id and pc.status <> 'ignore'
      union all
      select t.company_id, null, true from public.project_company_triage t
      where t.project_id = pg.project_id and t.company_id is not null and t.decision = 'garder'
      union all
      select q.company_id, null, true from public.quotes q
      where q.project_id = pg.project_id
         or (pg.project_id is null and (q.id = pg.quote_id
           or q.group_id = (select q2.group_id from public.quotes q2 where q2.id = pg.quote_id)))
    ) e
    group by pg.cle, e.company_id
  ),
  -- Pourquoi une entreprise n'est pas cochée (nul : cochée) : inactive ; deja_envoye (elle a déjà un envoi sur ce chantier,
  -- comme le Tri, qui ne coche jamais une entreprise qui a envoyé) ; hors_metier (appel d'offres dont les lots officiels,
  -- tous du bâtiment, ne correspondent à aucun de ses métiers : même test que triage_classee et que l'état « lot d'une autre
  -- entreprise ») ; peu_pertinente (score sous 2, ou aucun). decision : la décision du Tri qui vaut pour elle (la sienne,
  -- sinon celle de tout le chantier si elle est pertinente ; non_retenue : chantier gardé par l'ancien chemin pour d'autres
  -- entreprises cochées),
  -- geste : de quoi l'annuler.
  raisons as (
    select c.cle, c.company_id, c.score, c.objet, co.name, co.is_active,
      -- Même règle que le rail et le résumé : la décision pour tout le chantier ne vaut que pour les entreprises pertinentes
      -- (score 2 ou plus) sans ligne à elles.
      case
        when dz.company_id is not null then dz.decision
        when coalesce(c.score, 0) < 2 then null
        when dz.decision = 'garder' and cardinality(dz.cochees) > 0 then 'non_retenue'
        else dz.decision
      end as decision,
      case when dz.company_id is not null or coalesce(c.score, 0) >= 2 then dz.geste end as geste,
      case
        when not co.is_active then 'inactive'
        when exists (select 1 from public.offer_drafts d where d.project_id = pg.project_id and d.company_id = c.company_id and d.status = 'envoye')
          then 'deja_envoye'
        when pr.kind = 'appel_offres' and cardinality(pr.lots_cfc) > 0
          and not exists (select 1 from unnest(pr.lots_cfc) as l(code) where left(l.code, 1) <> '2')
          and not exists (
            select 1
            from unnest(pr.lots_cfc) as lot(code)
            cross join unnest(co.cfc_codes) as metier(code)
            cross join lateral (select replace(lot.code, '.', '') as l, regexp_replace(metier.code, '\D', '', 'g') as m) as d
            where length(d.m) >= 2 and (d.l like d.m || '%' or d.m like d.l || '%')
          ) then 'hors_metier'
        when coalesce(c.score, 0) < 2 then 'peu_pertinente'
      end as non_cochee
    from concernees c
    join public.companies co on co.id = c.company_id
    join page pg on pg.cle = c.cle
    left join public.projects pr on pr.id = pg.project_id
    left join lateral (
      select l.company_id, l.decision, l.cochees, l.geste from public.project_company_triage l
      where l.project_id = pg.project_id and (l.company_id = c.company_id or l.company_id is null)
      order by l.company_id nulls last
      limit 1
    ) dz on true
  ),
  entreprises as (
    select r.cle,
      jsonb_agg(jsonb_build_object(
        'id', r.company_id,
        'score', r.score,
        'pertinence', case r.score when 3 then 'tres_pertinent' when 2 then 'pertinent' when 1 then 'possible' end,
        'active', r.is_active,
        'cochee', r.non_cochee is null,
        'non_cochee', r.non_cochee,
        'objet', r.objet,
        'decision', r.decision,
        'geste', r.geste
      ) order by r.score desc nulls last, r.name, r.company_id) as liste,
      max(r.score) as pertinence_max
    from raisons r
    group by r.cle
  )
  select jsonb_build_object(
    'chiffres', (
      select jsonb_object_agg(c.k, c.n) from comptes c
      where c.k not in ('nouveau', 'garde', 'contacte', 'devis', 'signe', 'perdu', 'delai_passe', 'mis_de_cote', 'ecarte',
        'plus_tard', 'hors_metier', 'clos', 'reserve')
    ) || jsonb_build_object(
      'etapes', (select jsonb_object_agg(c.k, c.n) from comptes c where c.k in ('nouveau', 'garde', 'contacte', 'devis', 'signe')),
      'hors_rail', (select jsonb_object_agg(c.k, c.n) from comptes c
        where c.k in ('perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve')),
      'groupes', (select count(distinct r.liasse_regle) from r where r.hors_rail = 'en_bloc'),
      'groupes_detail', coalesce((
        select jsonb_agg(jsonb_build_object('groupe', g.liasse_regle, 'n', g.n, 'prochaine_echeance', g.prochaine) order by g.liasse_regle)
        from (
          select r.liasse_regle, count(*) as n, min(r.echeance_on) filter (where r.echeance_on >= v_jour) as prochaine
          from r where r.hors_rail = 'en_bloc' group by r.liasse_regle
        ) g
      ), '[]'::jsonb),
      'questions_prochain_delai', (select min(r.questions_on) from r where r.questions_a_envoyer),
      'messages_clients_depuis', (select min(r.message_client_depuis) from r where r.message_client)
    ),
    'jour', v_jour,
    'liste', p_liste,
    'total', (select count(*) from liste),
    'apres', p_apres,
    'suite', (select count(*) from liste) > p_apres + p_limite,
    'lignes', coalesce((
      select jsonb_agg(to_jsonb(pg) - 'ord' || jsonb_build_object(
        'titre_court', public.titre_court(an.summary, pg.commune),
        'lots', case when pg.sorte = 'appel_offres' then public.lots_en_clair(pr.raw) end,
        'logements', public.logements_du_texte(an.summary),
        'entreprises_chantier', coalesce(en.liste, '[]'::jsonb),
        'pertinence_max', en.pertinence_max) order by pg.ord)
      from page pg
      left join entreprises en on en.cle = pg.cle
      left join public.projects pr on pr.id = pg.project_id
      left join public.project_analyses an on an.project_id = pg.project_id
    ), '[]'::jsonb)
  ) into v_resultat;

  return v_resultat;
end;
$function$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Le résumé pour l'ancien chemin

-- Réécrit la ligne de project_triage du chantier d'après ce qui vaut pour chaque entreprise concernée (pertinentes, avec
-- une ligne à elles, cochées par l'ancien chemin) : sa ligne, sinon la ligne pour tout le chantier (« non retenue » si
-- celle-ci garde d'autres entreprises cochées), sinon rien. Pour ce qui lit encore l'ancien chemin (ancien Tri, fiche du
-- projet, agenda, plan du jour, brouillons automatiques…), sans être recopié par le déclencheur.
--   - une entreprise au moins garde le chantier : « garder », pour ces entreprises ;
--   - sinon une entreprise n'a encore rien décidé : pas de ligne (le chantier est encore à trier pour elle) ;
--   - sinon « plus tard » si l'une a reporté (au plus tôt de ses dates, au permis si l'une l'attend), « écarter » si l'une
--     a écarté (motif et précision de la plus récente) ; pour ces entreprises, avec le visa s'il est le même pour toutes ;
--   - sinon (seulement des entreprises non retenues, ou aucune entreprise concernée) : la ligne pour tout le chantier telle
--     qu'elle est, et rien sans elle.
-- Ce qui est écrit est comparé en entier à la ligne en place : rien n'est réécrit si rien ne change. La décision résumée
-- n'a pas d'annulation enregistrée (undo nul) : elle s'annule par tri_annuler_geste. Aucun droit d'exécution : appelée
-- par les fonctions tri_*, qui tiennent déjà les verrous du chantier.
create function public.tri_resumer(p_project_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_row public.project_triage;
  v_ch public.project_company_triage;
  v_decision text;
  v_ids uuid[] := '{}'::uuid[];
  v_reason text;
  v_note text;
  v_snooze date;
  v_permit boolean := false;
  v_liasse uuid;
  v_regle text;
begin
  select * into v_row from public.project_triage t where t.project_id = p_project_id;
  select * into v_ch from public.project_company_triage l where l.project_id = p_project_id and l.company_id is null;

  with concernees as (
    select m.company_id from public.project_matches m where m.project_id = p_project_id and m.score >= 2
    union
    select l.company_id from public.project_company_triage l where l.project_id = p_project_id and l.company_id is not null
    union
    select x.id from unnest(coalesce(v_ch.cochees, '{}'::uuid[])) as x(id) where exists (select 1 from public.companies co where co.id = x.id)
  ),
  -- Ce qui vaut pour chaque entreprise concernée (nul : rien de décidé pour elle).
  effet as (
    select c.company_id,
      case
        when o.id is not null then o.decision
        when v_ch.id is null then null
        when v_ch.decision = 'garder' and cardinality(v_ch.cochees) > 0 and not (c.company_id = any (v_ch.cochees)) then 'non_retenue'
        else v_ch.decision
      end as decision,
      case when o.id is not null then o.reason else v_ch.reason end as reason,
      case when o.id is not null then o.note else v_ch.note end as note,
      case when o.id is not null then o.snooze_until else v_ch.snooze_until end as snooze_until,
      case when o.id is not null then o.snooze_until_permit else coalesce(v_ch.snooze_until_permit, false) end as snooze_until_permit,
      case when o.id is not null then o.liasse else v_ch.liasse end as liasse,
      case when o.id is not null then o.liasse_regle else v_ch.liasse_regle end as liasse_regle,
      case when o.id is not null then o.decided_at else v_ch.decided_at end as decided_at
    from concernees c
    left join public.project_company_triage o on o.project_id = p_project_id and o.company_id = c.company_id
  ),
  sorte as (
    select case
      when not exists (select 1 from effet) then 'chantier'
      when bool_or(e.decision = 'garder') then 'garder'
      when bool_or(e.decision is null) then 'aucune'
      when bool_or(e.decision = 'plus_tard') then 'plus_tard'
      when bool_or(e.decision = 'ecarter') then 'ecarter'
      else 'chantier'
    end as k
    from effet e
  ),
  -- Les entreprises de la décision résumée (garder : celles qui gardent ; plus tard ou écarter : celles qui ont reporté ou
  -- écarté) et ce qu'elles portent.
  retenues as (
    select e.* from effet e, sorte d
    where (d.k = 'garder' and e.decision = 'garder') or (d.k in ('plus_tard', 'ecarter') and e.decision in ('plus_tard', 'ecarter'))
  )
  select d.k,
    (select array_agg(r.company_id order by r.company_id) from retenues r),
    (select min(r.snooze_until) from retenues r where r.decision = 'plus_tard'),
    coalesce((select bool_or(r.snooze_until_permit) from retenues r where r.decision = 'plus_tard'), false),
    (select r.reason from retenues r where r.decision = 'ecarter' order by r.decided_at desc, r.company_id limit 1),
    (select r.note from retenues r where r.decision = 'ecarter' order by r.decided_at desc, r.company_id limit 1),
    (select min(r.liasse::text)::uuid from retenues r where r.decision = d.k
       having count(distinct r.liasse) = 1 and count(*) filter (where r.liasse is null) = 0),
    (select min(r.liasse_regle) from retenues r where r.decision = d.k
       having count(distinct r.liasse) = 1 and count(*) filter (where r.liasse is null) = 0)
  into v_decision, v_ids, v_snooze, v_permit, v_reason, v_note, v_liasse, v_regle
  from sorte d;

  if v_decision = 'aucune' or (v_decision = 'chantier' and v_ch.id is null) then
    v_decision := null;
  elsif v_decision = 'chantier' then
    v_decision := v_ch.decision;
    v_ids := v_ch.cochees;
    v_reason := v_ch.reason;
    v_note := v_ch.note;
    v_snooze := v_ch.snooze_until;
    v_permit := v_ch.snooze_until_permit;
    v_liasse := v_ch.liasse;
    v_regle := v_ch.liasse_regle;
    -- Rien n'a changé pour personne : les entreprises de la ligne de l'ancien chemin restent telles qu'il les a écrites.
    if v_row.project_id is not null and v_row.decision = v_decision then
      v_ids := v_row.company_ids;
    end if;
  elsif v_decision = 'garder' then
    v_reason := null;
    v_note := null;
    v_snooze := null;
    v_permit := false;
    v_liasse := null;
    v_regle := null;
  elsif v_decision = 'plus_tard' then
    v_reason := null;
    v_note := null;
  end if;

  perform set_config('erigo.tri_resume', 'on', true);
  if v_decision is null then
    delete from public.project_triage t where t.project_id = p_project_id;
  elsif v_row.project_id is null
    or (v_row.decision, v_row.reason, v_row.note, v_row.snooze_until, v_row.snooze_until_permit, v_row.liasse, v_row.liasse_regle)
      is distinct from (v_decision, v_reason, v_note, v_snooze, v_permit, v_liasse, v_regle)
    or not (v_row.company_ids @> coalesce(v_ids, '{}') and coalesce(v_ids, '{}') @> v_row.company_ids) then
    insert into public.project_triage as t (
      project_id, decision, company_ids, reason, note, snooze_until, snooze_until_permit, decided_by, decided_at, undo,
      liasse, liasse_regle
    )
    values (p_project_id, v_decision, coalesce(v_ids, '{}'), v_reason, v_note, v_snooze, v_permit, (select auth.uid()), now(),
      null, v_liasse, v_regle)
    on conflict (project_id) do update set
      decision = excluded.decision, company_ids = excluded.company_ids, reason = excluded.reason, note = excluded.note,
      snooze_until = excluded.snooze_until, snooze_until_permit = excluded.snooze_until_permit,
      decided_by = excluded.decided_by, decided_at = excluded.decided_at, undo = excluded.undo,
      liasse = excluded.liasse, liasse_regle = excluded.liasse_regle;
  end if;
  perform set_config('erigo.tri_resume', 'off', true);
end;
$$;

-- Verrous d'un ou plusieurs chantiers, dans l'ordre de l'en-tête : leurs lignes de project_triage (rangées par
-- identifiant), puis leurs verrous de chantier (même ordre). Aucun droit d'exécution.
create function public.tri_verrouiller(p_project_ids uuid[])
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_p uuid;
begin
  perform 1 from public.project_triage t where t.project_id = any (p_project_ids) order by t.project_id for update;
  for v_p in select distinct x from unnest(p_project_ids) as x where x is not null order by 1 loop
    perform pg_advisory_xact_lock(hashtextextended('tri:' || v_p::text, 0));
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Les écritures de l'étape 2

-- Décide d'un geste pour une ou plusieurs entreprises d'un chantier (garder ; écarter avec son motif et une précision
-- facultative ; plus tard, à une date de demain à 180 jours ou, pour Vaud, au permis délivré). Avec une seule entreprise,
-- c'est aussi « changer la décision de cette entreprise » : les autres ne bougent pas. Chaque entreprise reçoit sa ligne
-- (la précédente est gardée dans avant, pour l'annulation) ; écarter met de côté (« ignore ») ses brouillons non envoyés
-- de ce chantier. Les messages communs ne sont pas touchés (étape suivante). Deux personnes qui décident pour deux
-- entreprises du même chantier écrivent deux lignes distinctes ; leurs gestes passent l'un après l'autre (verrous de
-- l'en-tête). Une entreprise non pertinente peut être gardée (le patron garde pour qui il veut) ; un chantier fermé aussi
-- (il est alors « Gardé, délai passé », puis hors du rail comme tout Gardé fermé). Refusé pour une entreprise désactivée.
-- Le même geste redemandé à la suite (mêmes entreprises, même décision, rien d'autre écrit entre-temps) ne réécrit rien et
-- rend le même geste (inchange vrai) : une seule annulation.
-- Rend {geste, decided_at, inchange, lignes: [{company_id, decision, avant: {pour (entreprise ou chantier), decision,
-- decided_by, decided_at} ou nul, brouillons_ecartes}]}.
create function public.tri_decider(
  p_project_id uuid,
  p_company_ids uuid[],
  p_decision text,
  p_reason text default null,
  p_note text default null,
  p_snooze_until date default null,
  p_snooze_permit boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Europe/Zurich')::date;
  v_geste uuid := gen_random_uuid();
  v_at timestamptz := now();
  v_ids uuid[];
  v_source text;
  v_note text := nullif(btrim(p_note), '');
  v_cid uuid;
  v_prev public.project_company_triage;
  v_ch public.project_company_triage;
  v_brouillons jsonb;
  v_lignes jsonb := '[]'::jsonb;
  v_meme uuid;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('garder', 'ecarter', 'plus_tard') then
    raise exception 'décision inconnue : %', coalesce(p_decision, 'nulle') using errcode = '22023';
  end if;
  select array_agg(distinct x order by x) into v_ids from unnest(p_company_ids) as x where x is not null;
  if coalesce(cardinality(v_ids), 0) = 0 or cardinality(v_ids) > 20 then
    raise exception 'de 1 à 20 entreprises par geste' using errcode = '22023';
  end if;
  if (select count(*) from public.companies c where c.id = any (v_ids)) <> cardinality(v_ids) then
    raise exception 'entreprise introuvable' using errcode = 'P0002';
  end if;
  -- Rien à décider pour une entreprise désactivée (le rail ne lui montre rien à faire) ; ses lignes d'avant restent.
  if exists (select 1 from public.companies c where c.id = any (v_ids) and not c.is_active) then
    raise exception 'entreprise désactivée : rien à décider pour elle' using errcode = '22023';
  end if;
  select p.source into v_source from public.projects p where p.id = p_project_id;
  if not found then
    raise exception 'chantier introuvable' using errcode = 'P0002';
  end if;
  if p_decision = 'ecarter' then
    if p_reason is null or p_reason not in ('trop_petit', 'trop_loin', 'pas_notre_metier', 'deja_attribue', 'carnet_plein', 'delai_trop_court', 'autre') then
      raise exception 'écarter demande un motif' using errcode = '22023';
    end if;
    if char_length(v_note) > 500 then
      raise exception 'précision trop longue (500 caractères au plus)' using errcode = '22023';
    end if;
  elsif p_reason is not null or v_note is not null then
    raise exception 'motif et précision ne vont qu''avec écarter' using errcode = '22023';
  end if;
  if p_decision = 'plus_tard' then
    if coalesce(p_snooze_permit, false) then
      if p_snooze_until is not null then
        raise exception 'plus tard : une date ou le permis, pas les deux' using errcode = '22023';
      end if;
      if v_source is distinct from 'vd_camac' then
        raise exception 'le report au permis délivré n''existe que pour Vaud' using errcode = '22023';
      end if;
    elsif p_snooze_until is null or p_snooze_until not between v_today + 1 and v_today + 180 then
      raise exception 'plus tard : une date de demain à 180 jours' using errcode = '22023';
    end if;
  elsif p_snooze_until is not null or coalesce(p_snooze_permit, false) then
    raise exception 'une date de report ne va qu''avec plus tard' using errcode = '22023';
  end if;

  perform public.tri_verrouiller(array[p_project_id]);

  -- Le même geste redemandé à la suite : rendu tel quel, sans rien réécrire.
  select min(l.geste::text)::uuid into v_meme
  from public.project_company_triage l
  where l.project_id = p_project_id and l.company_id = any (v_ids)
  having count(*) = cardinality(v_ids) and count(distinct l.geste) = 1
    and bool_and(l.origine = 'entreprise' and l.liasse is null and l.geste_n = cardinality(v_ids)
      and l.decision = p_decision and l.reason is not distinct from p_reason
      and l.note is not distinct from case when p_decision = 'ecarter' then v_note end
      and l.snooze_until is not distinct from p_snooze_until and l.snooze_until_permit = coalesce(p_snooze_permit, false));
  if v_meme is not null and (select count(*) from public.project_company_triage l where l.geste = v_meme) = cardinality(v_ids) then
    return jsonb_build_object(
      'geste', v_meme,
      'decided_at', (select max(l.decided_at) from public.project_company_triage l where l.geste = v_meme),
      'inchange', true,
      'lignes', (
        select jsonb_agg(jsonb_build_object(
          'company_id', l.company_id, 'decision', l.decision,
          'avant', case when l.avant is not null then jsonb_build_object('pour', 'entreprise', 'decision', l.avant ->> 'decision',
            'decided_by', l.avant -> 'decided_by', 'decided_at', l.avant -> 'decided_at') end,
          'brouillons_ecartes', jsonb_array_length(l.brouillons)) order by l.company_id)
        from public.project_company_triage l where l.geste = v_meme));
  end if;

  select * into v_ch from public.project_company_triage l where l.project_id = p_project_id and l.company_id is null;

  foreach v_cid in array v_ids loop
    v_prev := null;
    select * into v_prev from public.project_company_triage l
    where l.project_id = p_project_id and l.company_id = v_cid
    for update;

    v_brouillons := '[]'::jsonb;
    if p_decision = 'ecarter' then
      with avant as (
        select od.id, od.status from public.offer_drafts od
        where od.project_id = p_project_id and od.company_id = v_cid and od.status in ('brouillon', 'pret')
        for update
      ),
      mis as (
        update public.offer_drafts od set status = 'ignore' from avant a where od.id = a.id
        returning a.id, a.status
      )
      select coalesce(jsonb_agg(jsonb_build_object('id', mis.id, 'status', mis.status) order by mis.id), '[]'::jsonb)
      into v_brouillons from mis;
    end if;

    insert into public.project_company_triage as l (
      project_id, company_id, decision, reason, note, snooze_until, snooze_until_permit, liasse, liasse_regle,
      geste, geste_n, origine, avant, brouillons, decided_by, decided_at
    )
    values (
      p_project_id, v_cid, p_decision, p_reason, case when p_decision = 'ecarter' then v_note end, p_snooze_until,
      coalesce(p_snooze_permit, false), null, null, v_geste, cardinality(v_ids), 'entreprise',
      -- La ligne d'avant de l'entreprise, avec sa propre annulation sur un seul niveau (comme previousUndo de l'ancien
      -- Tri). Sans ligne à elle, rien : l'annulation la rend à la ligne pour tout le chantier.
      case when v_prev.id is not null then to_jsonb(v_prev) || jsonb_build_object('avant', v_prev.avant - 'avant') end,
      v_brouillons, (select auth.uid()), v_at
    )
    on conflict (project_id, company_id) do update set
      decision = excluded.decision, reason = excluded.reason, note = excluded.note, snooze_until = excluded.snooze_until,
      snooze_until_permit = excluded.snooze_until_permit, liasse = null, liasse_regle = null, geste = excluded.geste,
      geste_n = excluded.geste_n, origine = excluded.origine, avant = excluded.avant, brouillons = excluded.brouillons,
      decided_by = excluded.decided_by, decided_at = excluded.decided_at;

    v_lignes := v_lignes || jsonb_build_array(jsonb_build_object(
      'company_id', v_cid,
      'decision', p_decision,
      'avant', case
        when v_prev.id is not null then jsonb_build_object(
          'pour', 'entreprise', 'decision', v_prev.decision, 'decided_by', v_prev.decided_by, 'decided_at', v_prev.decided_at)
        when v_ch.id is not null then jsonb_build_object(
          'pour', 'chantier',
          'decision', case when v_ch.decision = 'garder' and cardinality(v_ch.cochees) > 0 and not (v_cid = any (v_ch.cochees))
            then 'non_retenue' else v_ch.decision end,
          'decided_by', v_ch.decided_by, 'decided_at', v_ch.decided_at)
      end,
      'brouillons_ecartes', jsonb_array_length(v_brouillons)
    ));
  end loop;

  perform public.tri_resumer(p_project_id);

  return jsonb_build_object('geste', v_geste, 'decided_at', v_at, 'inchange', false, 'lignes', v_lignes);
end;
$$;

-- Met de côté en bloc un groupe du Tri (autre_metier : écarter, pas notre métier ; sans_contact : plus tard, au permis
-- délivré pour Vaud et au plus tard 60 jours après la fin d'enquête, ou après aujourd'hui sans fin connue, comme
-- decide_liasse ; le jour est celui de la base), pour les entreprises choisies (p_company_ids, toutes connues) ou, sans
-- choix, pour toutes celles du chantier encore dans ce groupe. Ne vise que les paires (chantier, entreprise) encore dans ce
-- groupe : exactement les lignes « en_bloc » du rail. Un seul geste, qui est le visa (triage_visas, n : nombre de
-- chantiers).
-- Rend {liasse, geste, n (chantiers), lignes, ignores (chantiers demandés laissés), decided_at}.
create function public.tri_mettre_de_cote(
  p_regle text,
  p_project_ids uuid[],
  p_company_ids uuid[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Europe/Zurich')::date;
  v_liasse uuid := gen_random_uuid();
  v_at timestamptz := now();
  v_projets uuid[];
  v_entreprises uuid[];
  v_p uuid;
  v_lignes integer;
  v_chantiers integer;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if p_regle is null or p_regle not in ('autre_metier', 'sans_contact') then
    raise exception 'groupe sans réponse proposée : %', coalesce(p_regle, 'nul') using errcode = '22023';
  end if;
  select array_agg(distinct x order by x) into v_projets from unnest(p_project_ids) as x where x is not null;
  if coalesce(cardinality(v_projets), 0) = 0 or cardinality(v_projets) > 300 then
    raise exception 'de 1 à 300 chantiers par visa' using errcode = '22023';
  end if;
  if p_company_ids is not null then
    select array_agg(distinct x order by x) into v_entreprises from unnest(p_company_ids) as x where x is not null;
    if coalesce(cardinality(v_entreprises), 0) = 0 or cardinality(v_entreprises) > 20 then
      raise exception 'de 1 à 20 entreprises, ou aucun choix pour toutes' using errcode = '22023';
    end if;
    if (select count(*) from public.companies c where c.id = any (v_entreprises)) <> cardinality(v_entreprises) then
      raise exception 'entreprise introuvable' using errcode = 'P0002';
    end if;
  end if;

  perform public.tri_verrouiller(v_projets);

  insert into public.project_company_triage (
    project_id, company_id, decision, reason, note, snooze_until, snooze_until_permit, liasse, liasse_regle,
    geste, geste_n, origine, avant, brouillons, decided_by, decided_at
  )
  select
    f.project_id, f.company_id,
    case p_regle when 'autre_metier' then 'ecarter' else 'plus_tard' end,
    case p_regle when 'autre_metier' then 'pas_notre_metier' end,
    null,
    case p_regle when 'sans_contact' then coalesce(f.inquiry_end, v_today) + 60 end,
    p_regle = 'sans_contact' and f.source = 'vd_camac',
    v_liasse, p_regle, v_liasse, 1, 'entreprise', null, '[]'::jsonb, (select auth.uid()), v_at
  from public.tri_par_entreprise f
  where f.liasse_regle = p_regle
    and f.project_id = any (v_projets)
    and (v_entreprises is null or f.company_id = any (v_entreprises))
  on conflict (project_id, company_id) do nothing;
  get diagnostics v_lignes = row_count;

  select count(distinct l.project_id) into v_chantiers from public.project_company_triage l where l.geste = v_liasse;
  if v_lignes > 0 then
    update public.project_company_triage l set geste_n = v_lignes where l.geste = v_liasse;
    insert into public.triage_visas (id, regle, n, decided_at, decided_by)
    values (v_liasse, p_regle, v_chantiers, v_at, (select auth.uid()));
    for v_p in select distinct l.project_id from public.project_company_triage l where l.geste = v_liasse order by 1 loop
      perform public.tri_resumer(v_p);
    end loop;
  end if;

  return jsonb_build_object(
    'liasse', case when v_lignes > 0 then v_liasse end,
    'geste', case when v_lignes > 0 then v_liasse end,
    'n', v_chantiers,
    'lignes', v_lignes,
    'ignores', cardinality(v_projets) - v_chantiers,
    'decided_at', v_at
  );
end;
$$;

-- Annule un geste entier (tri_decider ou tri_mettre_de_cote) : chaque ligne encore écrite par ce geste reprend la ligne
-- d'avant de son entreprise (ou disparaît s'il n'y en avait pas), ses brouillons mis de côté reprennent leur statut
-- d'avant (s'ils sont encore « ignore »), le visa est marqué annulé. Les lignes changées depuis par un autre geste restent
-- (comptées dans deja). Un geste de l'ancien chemin (ancien Tri, reprise) s'annule par l'ancien chemin (fiche du projet,
-- undo de project_triage), que le déclencheur recopie : refusé ici. Un visa du nouveau chemin dont une partie est revenue
-- par l'ancien chemin (son résumé remis par une annulation de l'ancien Tri, recopié pour tout le chantier) : seules ses
-- lignes d'entreprise sont annulées ici, les autres comptent dans deja (undo_liasse efface ce qui reste à l'ancienne). Un
-- visa (de l'un ou l'autre chemin) dont la ligne « pour tout le chantier » reste sur un chantier où des entreprises ont
-- décidé seules depuis : cette ligne est retirée ici (les entreprises sans ligne à elles redeviennent à trier).
-- Rend {n (lignes annulées), deja, brouillons_rendus, chantiers}.
create function public.tri_annuler_geste(p_geste uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_projets uuid[];
  v_visas uuid[];
  v_total integer;
  v_p uuid;
  v_l public.project_company_triage;
  v_avant public.project_company_triage;
  v_n integer := 0;
  v_c integer := 0;
  v_rendus integer := 0;
  v_k integer;
  v_est_visa boolean;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  v_est_visa := exists (select 1 from public.triage_visas v where v.id = p_geste);
  -- Les chantiers du geste : ses lignes d'entreprise ; pour un visa, aussi ses lignes « pour tout le chantier » restées sur un
  -- chantier où des entreprises ont décidé seules depuis (l'ancien chemin ne peut plus les effacer).
  select array_agg(distinct x.id order by x.id) into v_projets
  from (
    select l.project_id as id from public.project_company_triage l where l.geste = p_geste and l.origine = 'entreprise'
    union
    select l.project_id from public.project_company_triage l
    where v_est_visa and l.company_id is null and l.liasse = p_geste
      and exists (select 1 from public.project_company_triage o where o.project_id = l.project_id and o.origine = 'entreprise')
  ) x;
  if v_projets is null then
    if exists (select 1 from public.project_company_triage l where l.geste = p_geste) then
      raise exception 'décision de l''ancien Tri : elle s''annule depuis la fiche du chantier' using errcode = '22023';
    end if;
    raise exception 'rien à annuler : ce geste est déjà défait ou remplacé' using errcode = 'P0002';
  end if;
  -- Des lignes de l'ancien chemin à ce geste : seulement pour un visa (voir plus haut), jamais pour un geste de tri_decider.
  if exists (select 1 from public.project_company_triage l where l.geste = p_geste and l.origine <> 'entreprise')
    and not v_est_visa then
    raise exception 'décision de l''ancien Tri : elle s''annule depuis la fiche du chantier' using errcode = '22023';
  end if;

  perform public.tri_verrouiller(v_projets);

  -- Relu sous les verrous : les lignes d'entreprise encore à ce geste.
  select max(l.geste_n), array_agg(distinct l.liasse) filter (where l.liasse is not null)
  into v_total, v_visas
  from public.project_company_triage l where l.geste = p_geste and l.origine = 'entreprise';

  -- Lignes « pour tout le chantier » du visa sur un chantier décidé aussi entreprise par entreprise : retirées (les
  -- entreprises sans ligne à elles redeviennent à trier ; les décisions des autres restent).
  delete from public.project_company_triage l
  where v_est_visa and l.company_id is null and l.liasse = p_geste and l.project_id = any (v_projets)
    and exists (select 1 from public.project_company_triage o where o.project_id = l.project_id and o.origine = 'entreprise');
  get diagnostics v_c = row_count;
  if v_c = 0 and v_total is null then
    raise exception 'rien à annuler : ce geste est déjà défait ou remplacé' using errcode = 'P0002';
  end if;

  for v_l in
    select * from public.project_company_triage l
    where l.geste = p_geste and l.origine = 'entreprise'
    order by l.project_id, l.company_id
    for update
  loop
    update public.offer_drafts od set status = b.status
    from (select (e ->> 'id')::uuid as id, e ->> 'status' as status from jsonb_array_elements(v_l.brouillons) e) b
    where od.id = b.id and od.status = 'ignore' and b.status in ('brouillon', 'pret');
    get diagnostics v_k = row_count;
    v_rendus := v_rendus + v_k;

    if v_l.avant is null then
      delete from public.project_company_triage l where l.id = v_l.id;
    else
      v_avant := jsonb_populate_record(null::public.project_company_triage, v_l.avant);
      update public.project_company_triage l set
        decision = v_avant.decision, reason = v_avant.reason, note = v_avant.note, snooze_until = v_avant.snooze_until,
        snooze_until_permit = v_avant.snooze_until_permit, liasse = v_avant.liasse, liasse_regle = v_avant.liasse_regle,
        geste = v_avant.geste, geste_n = v_avant.geste_n, origine = v_avant.origine, avant = v_avant.avant,
        brouillons = v_avant.brouillons,
        -- L'auteur d'avant, seulement si son compte existe encore (sinon vide, comme la clé étrangère le ferait).
        decided_by = case when exists (select 1 from auth.users u where u.id = v_avant.decided_by) then v_avant.decided_by end,
        decided_at = v_avant.decided_at
      where l.id = v_l.id;
    end if;
    v_n := v_n + 1;
  end loop;

  if v_visas is not null or (v_est_visa and v_c > 0) then
    update public.triage_visas v set annule_at = coalesce(v.annule_at, now())
    where v.id = any (coalesce(v_visas, '{}'::uuid[]) || case when v_est_visa and v_c > 0 then array[p_geste] else '{}'::uuid[] end);
  end if;
  foreach v_p in array v_projets loop
    perform public.tri_resumer(v_p);
  end loop;

  return jsonb_build_object('n', v_n + v_c, 'deja', greatest(coalesce(v_total, 0) - v_n, 0), 'brouillons_rendus', v_rendus,
    'chantiers', to_jsonb(v_projets));
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- L'ancien chemin ne détruit plus les décisions par entreprise d'un visa du nouveau chemin

-- undo_liasse (« Annuler » d'un visa dans l'ancien Tri et le registre de Projets), même signature, même réponse {n, deja}
-- (n : chantiers rendus) : les lignes d'entreprise d'un visa écrit par tri_mettre_de_cote, et les lignes « pour tout le
-- chantier » d'un visa restées sur un chantier décidé depuis entreprise par entreprise, s'annulent par tri_annuler_geste
-- (sans effacer project_triage, que le garde-fou protège) ; puis, comme avant, les décisions de l'ancien chemin encore intactes à ce visa (visa de l'ancien Tri,
-- ou partie d'un visa du nouveau chemin revenue par une annulation de l'ancien Tri) sont retirées de project_triage (et
-- recopiées par le déclencheur). Lancé avec la clé de service sur un visa du nouveau chemin, il est refusé (tri_annuler_geste
-- est réservée à l'équipe connectée), sans rien changer.
create or replace function public.undo_liasse(p_liasse uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_visa public.triage_visas;
  v_n integer;
  v_k integer;
  v_r jsonb;
begin
  select * into v_visa from public.triage_visas v where v.id = p_liasse for update;
  if not found then
    raise exception 'visa introuvable' using errcode = 'P0002';
  end if;

  v_n := 0;
  if exists (select 1 from public.project_company_triage l where l.geste = p_liasse and l.origine = 'entreprise')
    or exists (
      select 1 from public.project_company_triage l
      where l.company_id is null and l.liasse = p_liasse
        and exists (select 1 from public.project_company_triage o where o.project_id = l.project_id and o.origine = 'entreprise')
    ) then
    -- Comme tri_annuler_geste : un membre connecté seulement (contrôle explicite, la clé de service n'a pas d'utilisateur).
    if not coalesce((select public.is_team_member()), false) then
      raise exception 'visa du nouveau chemin : réservé à un membre de l''équipe connecté' using errcode = '42501';
    end if;
    v_r := public.tri_annuler_geste(p_liasse);
    v_n := jsonb_array_length(v_r -> 'chantiers');
  end if;

  delete from public.project_triage t
  where t.liasse = p_liasse
    and t.decided_at = v_visa.decided_at;
  get diagnostics v_k = row_count;
  v_n := v_n + v_k;

  update public.triage_visas set annule_at = coalesce(annule_at, now()) where id = p_liasse;

  return jsonb_build_object('n', v_n, 'deja', greatest(v_visa.n - v_n, 0));
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Droits : l'équipe connectée pour les trois écritures (elles exigent un membre connecté : la clé de service, sans
-- utilisateur, n'en a pas le droit), l'équipe et le serveur pour le rail ; personne pour les fonctions internes (le
-- déclencheur et les fonctions security definer les appellent avec les droits de leur propriétaire). La vue de la file :
-- l'équipe et le serveur la lisent, pas les visiteurs.

revoke execute on function public.tri_recopier(public.project_triage, text) from public, anon, authenticated, service_role;
revoke execute on function public.tri_resumer(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.tri_verrouiller(uuid[]) from public, anon, authenticated, service_role;
revoke execute on function public.project_triage_recopie() from public, anon, authenticated, service_role;
revoke execute on function public.project_triage_verrou() from public, anon, authenticated, service_role;
revoke execute on function public.tri_decider(uuid, uuid[], text, text, text, date, boolean) from public, anon, service_role;
revoke execute on function public.tri_mettre_de_cote(text, uuid[], uuid[]) from public, anon, service_role;
revoke execute on function public.tri_annuler_geste(uuid) from public, anon, service_role;
revoke execute on function public.chantiers_rail(uuid[]) from public, anon;
grant execute on function public.tri_decider(uuid, uuid[], text, text, text, date, boolean) to authenticated;
grant execute on function public.tri_mettre_de_cote(text, uuid[], uuid[]) to authenticated;
grant execute on function public.tri_annuler_geste(uuid) to authenticated;
revoke all on public.tri_par_entreprise from anon, authenticated, service_role;
grant select on public.tri_par_entreprise to authenticated, service_role;
grant execute on function public.chantiers_rail(uuid[]) to authenticated, service_role;
