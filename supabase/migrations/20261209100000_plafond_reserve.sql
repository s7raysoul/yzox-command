-- Le plafond réservé dans la base, le journal de « ne plus contacter », le doublon et le téléphone à l'ajout
-- (20261209100000). Suite de la relecture du 4.12.2026.
--
-- 1. Le plafond : la base est le seul juge. Jusqu'ici la réservation vivait dans la mémoire de chaque processus
--    (src/architects/plafond.ts) : le bouton d'une fiche et la tâche du matin tournent chez l'hébergeur dans des processus
--    différents, une tâche coupée ne laissait aucune ligne, deux lectures croisées pouvaient oublier un coût.
--    - public.coordonnees_reserver(p_fiche, p_cout_au_pire, p_declenchee_par, p_modele, p_demande) : dans une seule
--      transaction, verrouille la ligne des réglages (FOR UPDATE : toutes les réservations passent une par une, quel que
--      soit le processus), calcule le reste du mois (plafond − coûts du registre, réservations en cours comprises à leur
--      coût au pire), refuse si le reste ne couvre pas p_cout_au_pire, refuse une seconde réservation en cours pour la même
--      fiche (un double appui ne paie pas deux fois), refuse une fiche « ne plus contacter » ; sinon inscrit au registre
--      une ligne etat « en_cours », coût = coût au pire, et rend son identifiant.
--    - public.coordonnees_solder(p_recherche, …) : remplace, sur cette ligne seulement et une seule fois, le coût au pire
--      par le coût réel et le résultat (trouve, partiel, rien, echec ; jetons, recherches web, modèle servi, erreur).
--    - Une ligne restée « en_cours » (processus coupé) reste comptée à son coût au pire : prudent, voulu. Elle se voit au
--      registre (etat, cherche_le) et dans coordonnees_budget() (en_cours, en_cours_usd, en_cours_depuis). La solder à la
--      main : voir docs/deploiement.md (SQL Editor, coordonnees_solder avec la clé de service ou en postgres).
--    - Le registre : etat (« en_cours », « solde »), cout_reserve_usd, solde_le ; resultat vide tant que la ligne est en
--      cours ; un seul « en_cours » par fiche (index unique partiel). Plus aucune écriture directe pour personne : la clé de
--      service perd INSERT ; seules coordonnees_reserver et coordonnees_solder écrivent (security definer).
--    - coordonnees_budget() : le dépensé compte les réservations en cours, montrées à part. coordonnees_a_chercher() : une
--      fiche qui a une recherche en cours n'est pas rendue.
-- 2. Le journal de « ne plus contacter » : public.architectes_ne_plus_contacter_journal, une ligne par pose, retrait,
--    changement de raison, ou suppression d'une fiche marquée (fiche, nom, date, auteur, raison). Écrit par le déclencheur
--    architects_ne_plus_contacter_journal ; lu par l'équipe ; jamais modifié ni effacé par l'API. Sans clé étrangère vers
--    la fiche : la preuve survit à la suppression. Les marques déjà posées y entrent à la migration (« pose »).
-- 3. architecte_ajouter, doublon : le message dit ce qu'est la fiche EXISTANTE (« Un bureau porte déjà ce nom. », « Une
--    personne porte déjà ce nom. », « Une fiche porte déjà ce nom. » quand on ne sait pas) ; la réponse porte « existante »
--    { id, name, nature, canton, localite } et « conseil ». Même signature.
-- 4. architecte_ajouter : un téléphone donné pose phone_confidence « manuel » (pas de page source), comme l'e-mail.
--
-- Garde YZ020 (20261207100000) : elle compare lower(btrim(…)) des deux côtés, la forme sous laquelle l'application et
-- architecte_ajouter enregistrent les adresses (minuscules, sans espaces autour) ; rien à changer.
--
-- Compatible : le code en ligne n'utilise ni le registre ni ces fonctions. Le code de la branche qui écrit le registre en
-- direct (src/architects/coordonnees.ts, noter) doit passer à coordonnees_reserver / coordonnees_solder : l'INSERT direct
-- est refusé. Aucune fonction de note touchée. Essais : supabase/tests/plafond_reserve.sql,
-- supabase/tests/plafond_reserve_verrous.sh. Défaire : docs/defaire/20261209100000_plafond_reserve.sql (le premier).

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- =====================================================================================================================
-- 1. Le registre.

alter table public.architectes_recherches
  add column etat text not null default 'solde' constraint architectes_recherches_etat check (etat in ('en_cours', 'solde')),
  add column cout_reserve_usd numeric(10, 6) constraint architectes_recherches_reserve check (cout_reserve_usd between 0 and 100),
  add column solde_le timestamptz,
  alter column resultat drop not null,
  drop constraint architectes_recherches_echec,
  add constraint architectes_recherches_echec check (
    (etat = 'en_cours' and resultat is null and erreur is null and solde_le is null)
    or (etat = 'solde' and resultat is not null and (resultat = 'echec') = (erreur is not null)));

create unique index architectes_recherches_une_en_cours on public.architectes_recherches (architect_id) where etat = 'en_cours';

revoke insert on public.architectes_recherches from service_role;

comment on column public.architectes_recherches.etat is
  '« en_cours » : réservée par coordonnees_reserver, comptée à son coût au pire (cout_usd = cout_reserve_usd) ; « solde » : coût réel et résultat posés par coordonnees_solder (20261209100000).';
comment on column public.architectes_recherches.cout_reserve_usd is 'Le coût au pire réservé avant la recherche.';

create function public.coordonnees_reserver(
  p_fiche uuid,
  p_cout_au_pire numeric,
  p_declenchee_par text,
  p_modele text,
  p_demande text[] default array['email', 'telephone']
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
-- Rend { accorde, raison, message, recherche_id, budget_usd, depense_usd, en_cours_usd, reste_usd } ; raison (refus) :
-- « plafond_a_zero », « plafond_atteint », « deja_en_cours », « ne_plus_contacter ». reste_usd : avant la réservation
-- (refus) ou après (accord). Les paramètres faux sont refusés par une erreur 22023.
declare
  v_debut timestamptz := date_trunc('month', now() at time zone 'Europe/Zurich') at time zone 'Europe/Zurich';
  v_budget numeric;
  v_depense numeric;
  v_en_cours numeric;
  v_reste numeric;
  v_fiche public.architects;
  v_id uuid;
  v_refus text;
begin
  if (select auth.role()) in ('anon', 'authenticated') then
    raise exception 'Réservé au serveur.' using errcode = '42501';
  end if;
  if p_fiche is null then
    raise exception 'La fiche est obligatoire.' using errcode = '22023';
  end if;
  if p_cout_au_pire is null or p_cout_au_pire <= 0 or p_cout_au_pire > 100 then
    raise exception 'Le coût au pire est un montant de plus de 0 à 100 dollars.' using errcode = '22023';
  end if;
  if p_declenchee_par is null or p_declenchee_par not in ('matin', 'bouton', 'essai') then
    raise exception 'Déclencheur inconnu (matin, bouton ou essai).' using errcode = '22023';
  end if;
  if nullif(btrim(p_modele), '') is null or char_length(p_modele) > 100 then
    raise exception 'Le modèle est obligatoire (100 caractères au plus).' using errcode = '22023';
  end if;
  if p_demande is null or cardinality(p_demande) not between 1 and 3 or not (p_demande <@ array['email', 'telephone', 'site']) then
    raise exception 'La demande est une liste parmi email, telephone, site.' using errcode = '22023';
  end if;
  select a.* into v_fiche from public.architects a where a.id = p_fiche;
  if v_fiche.id is null then
    raise exception 'Fiche introuvable.' using errcode = 'P0002';
  end if;

  -- Le verrou : une réservation à la fois, tous processus confondus, jusqu'à la fin de la transaction.
  select s.coordonnees_budget_usd into v_budget from public.app_settings s where s.id for update;
  v_budget := coalesce(v_budget, 0);
  select coalesce(sum(r.cout_usd), 0), coalesce(sum(r.cout_usd) filter (where r.etat = 'en_cours'), 0)
  into v_depense, v_en_cours
  from public.architectes_recherches r where r.cherche_le >= v_debut;
  v_reste := greatest(v_budget - v_depense, 0);

  v_refus := case
    when v_fiche.ne_plus_contacter then 'ne_plus_contacter'
    when exists (select 1 from public.architectes_recherches r where r.architect_id = p_fiche and r.etat = 'en_cours') then 'deja_en_cours'
    when v_budget <= 0 then 'plafond_a_zero'
    when v_reste < p_cout_au_pire then 'plafond_atteint'
  end;
  if v_refus is not null then
    return jsonb_build_object('accorde', false, 'raison', v_refus,
      'message', case v_refus
        when 'ne_plus_contacter' then 'Cette fiche est marquée « ne plus contacter » : ses coordonnées ne sont pas cherchées.'
        when 'deja_en_cours' then 'Une recherche est déjà en cours pour cette fiche.'
        when 'plafond_a_zero' then 'Le plafond de la recherche des coordonnées est à 0 $ : rien ne part.'
        else 'Le plafond du mois ne couvre pas une recherche de plus.' end,
      'recherche_id', null, 'budget_usd', v_budget, 'depense_usd', round(v_depense, 6), 'en_cours_usd', round(v_en_cours, 6),
      'reste_usd', round(v_reste, 6));
  end if;

  insert into public.architectes_recherches (architect_id, declenchee_par, demande, etat, resultat, cout_usd, cout_reserve_usd, modele)
  values (p_fiche, p_declenchee_par, p_demande, 'en_cours', null, p_cout_au_pire, p_cout_au_pire, btrim(p_modele))
  returning id into v_id;

  return jsonb_build_object('accorde', true, 'raison', null, 'message', 'Recherche réservée.', 'recherche_id', v_id,
    'budget_usd', v_budget, 'depense_usd', round(v_depense + p_cout_au_pire, 6), 'en_cours_usd', round(v_en_cours + p_cout_au_pire, 6),
    'reste_usd', round(v_reste - p_cout_au_pire, 6));
end;
$$;

comment on function public.coordonnees_reserver(uuid, numeric, text, text, text[]) is
  'Réserve le coût au pire d''une recherche de coordonnées sur le plafond du mois, sous verrou de la ligne des réglages : accordé (ligne « en_cours » au registre, son identifiant) ou refusé (raison). Clé de service (20261209100000).';

revoke all on function public.coordonnees_reserver(uuid, numeric, text, text, text[]) from public, anon, authenticated, service_role;
grant execute on function public.coordonnees_reserver(uuid, numeric, text, text, text[]) to service_role;

create function public.coordonnees_solder(
  p_recherche uuid,
  p_resultat text,
  p_cout_usd numeric,
  p_jetons_entree integer default 0,
  p_jetons_sortie integer default 0,
  p_recherches_web integer default 0,
  p_modele text default null,
  p_erreur text default null,
  p_email_trouve boolean default false,
  p_telephone_trouve boolean default false,
  p_site_trouve boolean default false
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
-- Solde une réservation : une seule fois, sur cette ligne seulement. Le coût réel remplace le coût au pire (il peut le
-- dépasser : c'est la vérité, le plafond le comptera). p_modele : le modèle réellement servi (null : celui de la
-- réservation). Une erreur est obligatoire pour « echec » et refusée sinon. Rend { solde, recherche } (la ligne, to_jsonb).
declare
  v_ligne public.architectes_recherches;
begin
  if (select auth.role()) in ('anon', 'authenticated') then
    raise exception 'Réservé au serveur.' using errcode = '42501';
  end if;
  if p_recherche is null then
    raise exception 'La recherche est obligatoire.' using errcode = '22023';
  end if;
  if p_resultat is null or p_resultat not in ('trouve', 'partiel', 'rien', 'echec') then
    raise exception 'Résultat inconnu (trouve, partiel, rien ou echec).' using errcode = '22023';
  end if;
  if (p_resultat = 'echec') <> (nullif(btrim(p_erreur), '') is not null) then
    raise exception 'Une erreur se donne pour un échec, et seulement pour un échec.' using errcode = '22023';
  end if;
  if p_cout_usd is null or p_cout_usd < 0 or p_cout_usd > 100 then
    raise exception 'Le coût est un montant de 0 à 100 dollars.' using errcode = '22023';
  end if;
  if coalesce(p_jetons_entree, 0) < 0 or coalesce(p_jetons_sortie, 0) < 0 or coalesce(p_recherches_web, 0) not between 0 and 100 then
    raise exception 'Jetons ou recherches web hors limites.' using errcode = '22023';
  end if;
  select r.* into v_ligne from public.architectes_recherches r where r.id = p_recherche for update;
  if v_ligne.id is null then
    raise exception 'Recherche introuvable.' using errcode = 'P0002';
  end if;
  if v_ligne.etat <> 'en_cours' then
    raise exception 'Cette recherche est déjà soldée.' using errcode = '55000';
  end if;
  update public.architectes_recherches r
  set etat = 'solde', solde_le = now(), resultat = p_resultat, cout_usd = round(p_cout_usd, 6),
      jetons_entree = coalesce(p_jetons_entree, 0), jetons_sortie = coalesce(p_jetons_sortie, 0),
      recherches_web = coalesce(p_recherches_web, 0), modele = coalesce(nullif(btrim(p_modele), ''), r.modele),
      erreur = left(nullif(btrim(p_erreur), ''), 1000),
      email_trouve = coalesce(p_email_trouve, false), telephone_trouve = coalesce(p_telephone_trouve, false),
      site_trouve = coalesce(p_site_trouve, false)
  where r.id = p_recherche
  returning r.* into v_ligne;
  return jsonb_build_object('solde', true, 'recherche', to_jsonb(v_ligne));
end;
$$;

comment on function public.coordonnees_solder(uuid, text, numeric, integer, integer, integer, text, text, boolean, boolean, boolean) is
  'Solde une réservation de coordonnees_reserver, une seule fois : coût réel, résultat, jetons, recherches web, modèle servi, erreur. Clé de service (20261209100000).';

revoke all on function public.coordonnees_solder(uuid, text, numeric, integer, integer, integer, text, text, boolean, boolean, boolean) from public, anon, authenticated, service_role;
grant execute on function public.coordonnees_solder(uuid, text, numeric, integer, integer, integer, text, text, boolean, boolean, boolean) to service_role;

create or replace function public.coordonnees_budget()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
-- Le plafond du mois en cours (mois civil, heure de Zurich) : { budget_usd, periode_debut, periode_fin, depense_usd,
-- reste_usd, recherches, en_cours, en_cours_usd, en_cours_depuis, change_le, change_par }. Dépensé : la somme des coûts du
-- registre depuis le début du mois, réservations en cours comprises à leur coût au pire (montrées à part : en_cours,
-- en_cours_usd, en_cours_depuis = la plus ancienne). Security definer : app_settings est fermée à l'équipe.
declare
  v_debut timestamptz := date_trunc('month', now() at time zone 'Europe/Zurich') at time zone 'Europe/Zurich';
  v_fin timestamptz := (date_trunc('month', now() at time zone 'Europe/Zurich') + interval '1 month') at time zone 'Europe/Zurich';
  v_budget numeric;
  v_le timestamptz;
  v_par uuid;
  v_depense numeric;
  v_n integer;
  v_en_cours integer;
  v_en_cours_usd numeric;
  v_depuis timestamptz;
begin
  if not ((select public.is_team_member()) or (select auth.role()) = 'service_role') then
    raise exception 'Réservé à l''équipe.' using errcode = '42501';
  end if;
  select s.coordonnees_budget_usd, s.coordonnees_budget_change_le, s.coordonnees_budget_change_par
  into v_budget, v_le, v_par
  from public.app_settings s where s.id;
  select coalesce(sum(r.cout_usd), 0), count(*)::integer,
         count(*) filter (where r.etat = 'en_cours')::integer, coalesce(sum(r.cout_usd) filter (where r.etat = 'en_cours'), 0),
         min(r.cherche_le) filter (where r.etat = 'en_cours')
  into v_depense, v_n, v_en_cours, v_en_cours_usd, v_depuis
  from public.architectes_recherches r where r.cherche_le >= v_debut and r.cherche_le < v_fin;
  v_budget := coalesce(v_budget, 0);
  return jsonb_build_object(
    'budget_usd', v_budget, 'periode_debut', v_debut, 'periode_fin', v_fin,
    'depense_usd', round(v_depense, 4), 'reste_usd', round(greatest(v_budget - v_depense, 0), 4), 'recherches', v_n,
    'en_cours', v_en_cours, 'en_cours_usd', round(v_en_cours_usd, 4), 'en_cours_depuis', v_depuis,
    'change_le', v_le, 'change_par', v_par);
end;
$$;

-- coordonnees_a_chercher : une fiche dont une recherche est en cours n'est pas rendue (corps de 20261208100000, une
-- condition de plus).
create or replace function public.coordonnees_a_chercher(
  p_limite integer default 30,
  p_revoir_jours integer default 90,
  p_reessai_jours integer default 7
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
set plan_cache_mode = 'force_custom_plan'
as $$
declare
  v_limite integer := coalesce(p_limite, 30);
  v_revoir integer := coalesce(p_revoir_jours, 90);
  v_reessai integer := coalesce(p_reessai_jours, 7);
  v_resultat jsonb;
begin
  if v_limite < 1 or v_limite > 500 then
    raise exception 'Nombre de fiches demandé hors limites (1 à 500).' using errcode = '22023';
  end if;
  if v_revoir < 1 or v_revoir > 3650 or v_reessai < 1 or v_reessai > 3650 then
    raise exception 'Délais hors limites (1 à 3650 jours).' using errcode = '22023';
  end if;

  with lettres as (
    select p.architect_id, count(*)::integer as n
    from public.offer_drafts d
    join public.projects p on p.id = d.project_id
    where d.kind = 'prise_de_contact' and d.status in ('brouillon', 'pret') and d.recipient_email is null
      and p.architect_id is not null
    group by p.architect_id
  ),
  activite as (
    select p.architect_id, max(p.published_on) as dernier, count(*)::integer as n
    from public.projects p
    where p.architect_id is not null
    group by p.architect_id
  ),
  candidats as (
    select a.id, a.name, a.name_key, a.nature, a.bureau_id, a.address, a.canton, a.website, a.email, a.phone, a.origine, a.ajoute_le,
      coalesce(l.n, 0) as lettres, x.dernier, coalesce(x.n, 0) as chantiers,
      case when coalesce(l.n, 0) > 0 and a.email is null then 1 when a.origine = 'main' then 2 else 3 end as rang
    from public.architects a
    left join lettres l on l.architect_id = a.id
    left join activite x on x.architect_id = a.id
    where (a.email is null or a.phone is null)
      and not a.ne_plus_contacter
      and (a.email_checked_at is null or a.email_checked_at < now() - make_interval(days => v_revoir))
      and (a.email_search_failed_at is null or a.email_search_failed_at < now() - make_interval(days => v_reessai))
      and not exists (select 1 from public.architectes_recherches r where r.architect_id = a.id and r.etat = 'en_cours')
  ),
  tete as (
    select c.*, row_number() over (order by
      c.rang,
      case when c.rang = 1 then c.lettres end desc nulls last,
      case when c.rang = 2 then c.ajoute_le end desc nulls last,
      c.dernier desc nulls last, c.chantiers desc, c.name_key, c.id) as o
    from candidats c
  )
  select jsonb_build_object(
    'total', (select count(*)::integer from candidats),
    'avec_lettre', (select count(*)::integer from candidats where rang = 1),
    'revoir_jours', v_revoir, 'reessai_jours', v_reessai,
    'fiches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'name', t.name, 'nature', t.nature, 'bureau_id', t.bureau_id, 'address', t.address, 'canton', t.canton,
        'website', t.website, 'email', t.email, 'phone', t.phone, 'origine', t.origine,
        'manque', to_jsonb(array_remove(array[case when t.email is null then 'email' end, case when t.phone is null then 'telephone' end], null)),
        'rang', case t.rang when 1 then 'lettre' when 2 then 'main' else 'activite' end,
        'lettres_en_attente', t.lettres, 'dernier_chantier', t.dernier, 'chantiers', t.chantiers)
        order by t.o)
      from tete t where t.o <= v_limite), '[]'::jsonb))
  into v_resultat;
  return v_resultat;
end;
$$;

-- =====================================================================================================================
-- 2. Le journal de « ne plus contacter ».

create table public.architectes_ne_plus_contacter_journal (
  id uuid primary key default gen_random_uuid(),
  -- L'ordre des écritures (plusieurs dans une même transaction ont la même date).
  n bigint generated always as identity,
  -- Sans clé étrangère : la preuve survit à la suppression de la fiche.
  architect_id uuid not null,
  nom text not null,
  action text not null constraint architectes_npc_journal_action check (action in ('pose', 'retrait', 'raison', 'suppression')),
  le timestamptz not null default now(),
  par uuid references auth.users (id) on delete set null,
  raison text constraint architectes_npc_journal_raison check (char_length(raison) <= 300)
);

create index architectes_npc_journal_fiche_idx on public.architectes_ne_plus_contacter_journal (architect_id, n desc);
create index architectes_npc_journal_par_idx on public.architectes_ne_plus_contacter_journal (par) where par is not null;

alter table public.architectes_ne_plus_contacter_journal enable row level security;
revoke all on public.architectes_ne_plus_contacter_journal from public, anon, authenticated, service_role;
grant select on public.architectes_ne_plus_contacter_journal to authenticated, service_role;
create policy "Équipe : lecture du journal « ne plus contacter »" on public.architectes_ne_plus_contacter_journal
  for select to authenticated using ((select public.is_team_member()));

comment on table public.architectes_ne_plus_contacter_journal is
  'La preuve des demandes « ne plus contacter » : pose, retrait, changement de raison, suppression d''une fiche marquée (fiche, nom, date, auteur, raison). Écrit par déclencheur, lu par l''équipe, jamais modifié ni effacé par l''API (20261209100000).';

create function public.architects_ne_plus_contacter_journal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
-- Après création, modification de la marque ou de sa raison, ou suppression d'une fiche. Security definer : personne
-- d'autre n'écrit le journal.
begin
  if tg_op = 'INSERT' then
    if new.ne_plus_contacter then
      insert into public.architectes_ne_plus_contacter_journal (architect_id, nom, action, par, raison)
      values (new.id, new.name, 'pose', new.ne_plus_contacter_par, new.ne_plus_contacter_raison);
    end if;
  elsif tg_op = 'UPDATE' then
    if new.ne_plus_contacter and not old.ne_plus_contacter then
      insert into public.architectes_ne_plus_contacter_journal (architect_id, nom, action, par, raison)
      values (new.id, new.name, 'pose', new.ne_plus_contacter_par, new.ne_plus_contacter_raison);
    elsif old.ne_plus_contacter and not new.ne_plus_contacter then
      -- La raison levée est celle qui était posée.
      insert into public.architectes_ne_plus_contacter_journal (architect_id, nom, action, par, raison)
      values (new.id, new.name, 'retrait', (select auth.uid()), old.ne_plus_contacter_raison);
    elsif new.ne_plus_contacter and new.ne_plus_contacter_raison is distinct from old.ne_plus_contacter_raison then
      insert into public.architectes_ne_plus_contacter_journal (architect_id, nom, action, par, raison)
      values (new.id, new.name, 'raison', (select auth.uid()), new.ne_plus_contacter_raison);
    end if;
  elsif old.ne_plus_contacter then
    insert into public.architectes_ne_plus_contacter_journal (architect_id, nom, action, par, raison)
    values (old.id, old.name, 'suppression', (select auth.uid()), old.ne_plus_contacter_raison);
  end if;
  return null;
end;
$$;

revoke all on function public.architects_ne_plus_contacter_journal() from public, anon, authenticated, service_role;

create trigger architects_ne_plus_contacter_journal
  after insert or update of ne_plus_contacter, ne_plus_contacter_raison or delete on public.architects
  for each row execute function public.architects_ne_plus_contacter_journal();

-- Les marques déjà posées.
insert into public.architectes_ne_plus_contacter_journal (architect_id, nom, action, le, par, raison)
select a.id, a.name, 'pose', a.ne_plus_contacter_le, a.ne_plus_contacter_par, a.ne_plus_contacter_raison
from public.architects a where a.ne_plus_contacter;

-- =====================================================================================================================
-- 3. et 4. architecte_ajouter : le doublon dit ce qu'est la fiche existante ; le téléphone donné est « manuel ».

create or replace function public.architecte_ajouter(
  p_nom text,
  p_cle text,
  p_canton text default null,
  p_adresse text default null,
  p_email text default null,
  p_telephone text default null,
  p_site text default null,
  p_notes text default null,
  p_nature text default null,
  p_bureau_id uuid default null
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
-- Ajoute une fiche (origine « main ») : un bureau ou une personne. p_cle : architectNameKey(p_nom) de
-- src/architects/normalize.ts ; la base vérifie seulement sa forme. p_nature : « bureau », « personne », ou vide (alors
-- public.nature_de_nom(p_nom)). p_bureau_id : pour une personne, son bureau (une fiche « bureau ») ; donné sans nature, la
-- fiche est une personne. Un e-mail donné : email_confidence « manuel » ; un téléphone donné : phone_confidence « manuel »,
-- sans page source (20261209100000).
-- Rend { action, message, bureau, existante, conseil } :
--   action « cree » : bureau = la fiche créée ; existante et conseil nuls ;
--   action « existe » (même nom normalisé : rien n'est écrit) : bureau = la fiche existante (comme avant) ; message selon
--   ce qu'EST la fiche existante (« Un bureau porte déjà ce nom. », « Une personne porte déjà ce nom. », « Une fiche porte
--   déjà ce nom. ») ; existante = { id, name, nature, canton, localite } pour « Ouvrir sa fiche » ; conseil = que faire
--   s'il s'agit de quelqu'un d'autre.
declare
  v_nom text := btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g'));
  v_cle text := btrim(coalesce(p_cle, ''));
  v_canton text := nullif(upper(btrim(coalesce(p_canton, ''))), '');
  v_adresse text := nullif(btrim(regexp_replace(coalesce(p_adresse, ''), '\s+', ' ', 'g')), '');
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_tel text := nullif(btrim(regexp_replace(coalesce(p_telephone, ''), '\s+', ' ', 'g')), '');
  v_site text := nullif(btrim(coalesce(p_site, '')), '');
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_nature text := nullif(lower(btrim(coalesce(p_nature, ''))), '');
  v_ligne public.architects;
  v_action text := 'cree';
begin
  if not ((select public.is_team_member()) or (select auth.role()) = 'service_role') then
    raise exception 'Réservé à l''équipe.' using errcode = '42501';
  end if;
  if char_length(v_nom) < 2 then
    raise exception 'Le nom est obligatoire.' using errcode = '22023';
  end if;
  if char_length(v_nom) > 200 then
    raise exception 'Le nom est trop long (200 caractères au maximum).' using errcode = '22023';
  end if;
  if v_nom ~ '[[:cntrl:]]' then
    raise exception 'Le nom contient des caractères illisibles.' using errcode = '22023';
  end if;
  if v_cle !~ '^[a-z0-9]+( [a-z0-9]+)*$' or char_length(v_cle) < 3 or char_length(v_cle) > 200 then
    raise exception 'Ce nom ne désigne personne : donnez le nom complet (au moins trois lettres hors forme juridique).'
      using errcode = '22023';
  end if;
  if v_canton is not null and not (v_canton = any (public.cantons_suisses())) then
    raise exception 'Canton inconnu : choisissez un canton suisse (sigle de deux lettres, par exemple VD).' using errcode = '22023';
  end if;
  if char_length(v_adresse) > 300 or v_adresse ~ '[[:cntrl:]]' then
    raise exception 'L''adresse est trop longue (300 caractères au maximum).' using errcode = '22023';
  end if;
  if v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$') then
    raise exception 'L''adresse e-mail n''est pas valide.' using errcode = '22023';
  end if;
  if char_length(v_tel) > 40 or v_tel ~ '[[:cntrl:]]' then
    raise exception 'Le numéro de téléphone est trop long (40 caractères au maximum).' using errcode = '22023';
  end if;
  if v_site is not null then
    if v_site !~* '^https?://' then
      v_site := 'https://' || v_site;
    end if;
    if char_length(v_site) > 300 or v_site !~* '^https?://[^\s/?#@]+\.[^\s/?#@]+([/?#]\S*)?$' then
      raise exception 'Le site web doit être une adresse internet valide (https://…).' using errcode = '22023';
    end if;
  end if;
  if char_length(v_notes) > 5000 then
    raise exception 'Les notes sont trop longues (5000 caractères au maximum).' using errcode = '22023';
  end if;
  if v_nature is not null and v_nature not in ('bureau', 'personne') then
    raise exception 'Nature inconnue : « bureau » ou « personne ».' using errcode = '22023';
  end if;
  if p_bureau_id is not null then
    if v_nature = 'bureau' then
      raise exception 'Seule une personne se rattache à un bureau.' using errcode = '22023';
    end if;
    v_nature := 'personne';
    if not exists (select 1 from public.architects b where b.id = p_bureau_id and b.nature = 'bureau') then
      raise exception 'Le bureau de rattachement doit être une fiche « bureau ».' using errcode = '22023';
    end if;
  end if;

  insert into public.architects as a (name, name_key, canton, address, email, phone, website, notes, origine, ajoute_par, ajoute_le,
                                      email_confidence, phone_confidence, phone_source_url, nature, bureau_id)
  values (v_nom, v_cle, v_canton, v_adresse, v_email, v_tel, v_site, v_notes, 'main', (select auth.uid()), now(),
          case when v_email is not null then 'manuel' end, case when v_tel is not null then 'manuel' end, null, v_nature, p_bureau_id)
  on conflict (name_key) do nothing
  returning a.* into v_ligne;

  if v_ligne.id is null then
    v_action := 'existe';
    select a.* into v_ligne from public.architects a where a.name_key = v_cle;
  end if;

  return jsonb_build_object(
    'action', v_action,
    'message', case
                 when v_action = 'cree' and v_ligne.nature = 'personne' then 'Personne ajoutée.'
                 when v_action = 'cree' then 'Bureau ajouté.'
                 when v_ligne.nature = 'bureau' then 'Un bureau porte déjà ce nom.'
                 when v_ligne.nature = 'personne' then 'Une personne porte déjà ce nom.'
                 else 'Une fiche porte déjà ce nom.'
               end,
    'bureau', jsonb_build_object(
      'id', v_ligne.id, 'name', v_ligne.name, 'name_key', v_ligne.name_key, 'canton', v_ligne.canton,
      'canton_source', v_ligne.canton_source, 'origine', v_ligne.origine, 'address', v_ligne.address, 'email', v_ligne.email,
      'phone', v_ligne.phone, 'website', v_ligne.website, 'ajoute_le', v_ligne.ajoute_le, 'nature', v_ligne.nature,
      'bureau_id', v_ligne.bureau_id, 'ne_plus_contacter', v_ligne.ne_plus_contacter),
    'existante', case when v_action = 'existe' then jsonb_build_object(
      'id', v_ligne.id, 'name', v_ligne.name, 'nature', v_ligne.nature, 'canton', v_ligne.canton,
      'localite', public.canton_de_adresse_detail(v_ligne.address) ->> 'localite_lue') end,
    'conseil', case when v_action = 'existe' then
      'S''il s''agit de quelqu''un d''autre, ajoutez une précision au nom (par exemple la localité).' end);
end;
$$;

notify pgrst, 'reload schema';
