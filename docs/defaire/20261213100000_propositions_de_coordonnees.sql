-- Défaire la migration 20261213100000_propositions_de_coordonnees, en une seule transaction. À passer EN PREMIER (avant celui
-- de 20261212100000).
--   0. Remettre d'abord le code qui ne connaît ni « sans_ia » ni les propositions.
--   1. Les gestes « Garder » et « Écarter », le déclencheur des fiches et la table des propositions sont retirés (PERDU : les
--      propositions « à vérifier », gardées et écartées ; les coordonnées déjà GARDÉES restent sur les fiches, leur
--      confiance « gardee » devient « manuel » : saisie par un membre). Le nombre effacé est dit.
--   2. coordonnees_reserver_sans_ia est retirée ; la recherche complète aussi : le dossier des bureaux est effacé (PERDU), les
--      lignes « complete » du registre redeviennent « bouton » (leur coût reste compté), coordonnees_reserver reprend son
--      corps de 20261210100000 (même signature).
--   3. coordonnees_solder et coordonnees_budget reprennent leur corps d'avant (20261212100000, recopié tel quel ; mêmes
--      signatures).
--   4. Les lignes « sans_ia » du registre sont EFFACÉES (PERDU : leur trace, qui valait 0 $ ; les coordonnées écrites sur les
--      fiches restent, avec leur page source). Le nombre effacé est dit.
--   5. Les contrôles de declenchee_par et de phone_confidence reprennent leur forme d'avant.
--   6. La migration quitte supabase_migrations.schema_migrations.
--
--   en ligne : SQL Editor de Supabase, le fichier entier, tel quel, en une seule exécution ; ou
--              psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261213100000_propositions_de_coordonnees.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261213100000_propositions_de_coordonnees.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il ne change rien.

begin;

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- 0 bis. La recherche complète : le dossier des bureaux (PERDU) et la réservation d'avant (20261210100000, même signature).
drop table if exists public.architectes_dossiers;
-- Les recherches complètes gardent leur coût (vrai, dans le dépensé du mois) : elles redeviennent « bouton ».
update public.architectes_recherches r set declenchee_par = 'bouton' where r.declenchee_par = 'complete';
create or replace function public.coordonnees_reserver(p_fiche uuid, p_cout_au_pire numeric, p_declenchee_par text, p_modele text, p_demande text[] DEFAULT ARRAY['email'::text, 'telephone'::text])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- Avant de juger : les réservations périmées (plus de 20 minutes sans solde), de toutes les fiches, sont soldées d'office
  -- en échec, à leur coût réservé (20261210100000).
  perform public.coordonnees_solder_perimees();
  v_budget := coalesce(v_budget, 0);
  select coalesce(sum(r.cout_usd), 0), coalesce(sum(r.cout_usd) filter (where public.recherche_en_cours(r.etat, r.cherche_le)), 0)
  into v_depense, v_en_cours
  from public.architectes_recherches r where r.cherche_le >= v_debut;
  v_reste := greatest(v_budget - v_depense, 0);

  v_refus := case
    when v_fiche.ne_plus_contacter then 'ne_plus_contacter'
    when exists (select 1 from public.architectes_recherches r where r.architect_id = p_fiche and public.recherche_en_cours(r.etat, r.cherche_le)) then 'deja_en_cours'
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
$function$;

-- 1.
do $$
declare
  v_n integer := 0;
begin
  if to_regclass('public.architectes_propositions') is not null then
    execute 'select count(*) from public.architectes_propositions' into v_n;
  end if;
  raise notice 'Propositions effacées : %', v_n;
end $$;
drop trigger if exists architects_propositions_apres on public.architects;
drop function if exists public.architects_propositions_apres();
drop function if exists public.architectes_proposition_garder(uuid);
drop function if exists public.architectes_proposition_ecarter(uuid);
drop table if exists public.architectes_propositions;
drop function if exists public.architectes_propositions_avant();
update public.architects set email_confidence = 'manuel' where email_confidence = 'gardee';
update public.architects set phone_confidence = 'manuel' where phone_confidence = 'gardee';

-- 2.
drop function if exists public.coordonnees_reserver_sans_ia(uuid, text[]);

-- 3.
create or replace function public.coordonnees_solder(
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
  p_site_trouve boolean default false,
  p_motifs text[] default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
-- Solde une réservation : une seule fois, sur cette ligne seulement. Le coût réel remplace le coût au pire (il peut le
-- dépasser : c'est la vérité, le plafond le comptera). p_modele : le modèle réellement servi (null : celui de la
-- réservation). Une erreur est obligatoire pour « echec » et refusée sinon. p_motifs (20261211100000) : les codes courts qui
-- disent pourquoi rien n'a été retenu (« modele_rien_rendu », « page_illisible »…), écrits par le code ; 20 au plus, 60
-- caractères chacun, jamais une coordonnée (ni « @ », ni sept chiffres de suite) ; vides et doublons retirés.
-- Une ligne « session » (20261212100000) : coût 0 et aucun jeton, sinon refus (22023).
-- Rend { solde, recherche } (la ligne, to_jsonb).
declare
  v_ligne public.architectes_recherches;
  v_motifs text[];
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
  -- Les motifs : sans espaces autour, sans vides ni doublons (dans l'ordre donné), puis contrôlés.
  select array_agg(m order by o) into v_motifs
  from (select btrim(x) as m, min(o) as o from unnest(p_motifs) with ordinality u(x, o)
        where nullif(btrim(x), '') is not null group by btrim(x)) d;
  if not public.motifs_valides(v_motifs) then
    raise exception 'Motifs refusés : 20 codes au plus, de 60 caractères au plus, sans coordonnée (ni « @ », ni sept chiffres de suite).'
      using errcode = '22023';
  end if;
  select r.* into v_ligne from public.architectes_recherches r where r.id = p_recherche for update;
  if v_ligne.id is null then
    raise exception 'Recherche introuvable.' using errcode = 'P0002';
  end if;
  if v_ligne.etat <> 'en_cours' then
    raise exception 'Cette recherche est déjà soldée.' using errcode = '55000';
  end if;
  if v_ligne.declenchee_par = 'session' and (p_cout_usd <> 0 or coalesce(p_jetons_entree, 0) <> 0 or coalesce(p_jetons_sortie, 0) <> 0) then
    raise exception 'Une recherche depuis la session de travail ne coûte rien : coût 0, aucun jeton.' using errcode = '22023';
  end if;
  update public.architectes_recherches r
  set etat = 'solde', solde_le = now(), resultat = p_resultat, cout_usd = round(p_cout_usd, 6),
      jetons_entree = coalesce(p_jetons_entree, 0), jetons_sortie = coalesce(p_jetons_sortie, 0),
      recherches_web = coalesce(p_recherches_web, 0), modele = coalesce(nullif(btrim(p_modele), ''), r.modele),
      erreur = left(nullif(btrim(p_erreur), ''), 1000),
      email_trouve = coalesce(p_email_trouve, false), telephone_trouve = coalesce(p_telephone_trouve, false),
      site_trouve = coalesce(p_site_trouve, false),
      motifs = v_motifs
  where r.id = p_recherche
  returning r.* into v_ligne;
  return jsonb_build_object('solde', true, 'recherche', to_jsonb(v_ligne));
end;
$$;

-- create or replace garde les droits et le commentaire ; ils sont redits pour être sûrs.
comment on function public.coordonnees_solder(uuid, text, numeric, integer, integer, integer, text, text, boolean, boolean, boolean, text[]) is
  'Solde une réservation de coordonnees_reserver (ou coordonnees_reserver_session : coût 0), une seule fois : coût réel, résultat, jetons, recherches web, modèle servi, erreur, motifs. Clé de service (20261209100000, 20261211100000, 20261212100000).';
revoke all on function public.coordonnees_solder(uuid, text, numeric, integer, integer, integer, text, text, boolean, boolean, boolean, text[]) from public, anon, authenticated, service_role;
grant execute on function public.coordonnees_solder(uuid, text, numeric, integer, integer, integer, text, text, boolean, boolean, boolean, text[]) to service_role;


create or replace function public.coordonnees_budget()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
-- Le plafond du mois en cours (mois civil, heure de Zurich) : { budget_usd, periode_debut, periode_fin, depense_usd,
-- reste_usd, recherches, recherches_session, en_cours, en_cours_usd, en_cours_depuis, change_le, change_par }. Dépensé : la
-- somme des coûts du registre depuis le début du mois, réservations en cours comprises à leur coût au pire (montrées à
-- part : en_cours, en_cours_usd, en_cours_depuis = la plus ancienne). Une réservation périmée (plus de 20 minutes sans solde)
-- n'est plus « en cours » : elle compte à son coût réservé, comme une ligne soldée d'office (20261210100000).
-- 20261212100000 : recherches et en_cours* ne comptent que les recherches payantes ; recherches_session : celles de la
-- session de travail (0 $). Security definer : app_settings est fermée à l'équipe.
declare
  v_debut timestamptz := date_trunc('month', now() at time zone 'Europe/Zurich') at time zone 'Europe/Zurich';
  v_fin timestamptz := (date_trunc('month', now() at time zone 'Europe/Zurich') + interval '1 month') at time zone 'Europe/Zurich';
  v_budget numeric;
  v_le timestamptz;
  v_par uuid;
  v_depense numeric;
  v_n integer;
  v_n_session integer;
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
  select coalesce(sum(r.cout_usd), 0),
         count(*) filter (where r.declenchee_par <> 'session')::integer,
         count(*) filter (where r.declenchee_par = 'session')::integer,
         count(*) filter (where r.declenchee_par <> 'session' and public.recherche_en_cours(r.etat, r.cherche_le))::integer,
         coalesce(sum(r.cout_usd) filter (where r.declenchee_par <> 'session' and public.recherche_en_cours(r.etat, r.cherche_le)), 0),
         min(r.cherche_le) filter (where r.declenchee_par <> 'session' and public.recherche_en_cours(r.etat, r.cherche_le))
  into v_depense, v_n, v_n_session, v_en_cours, v_en_cours_usd, v_depuis
  from public.architectes_recherches r where r.cherche_le >= v_debut and r.cherche_le < v_fin;
  v_budget := coalesce(v_budget, 0);
  return jsonb_build_object(
    'budget_usd', v_budget, 'periode_debut', v_debut, 'periode_fin', v_fin,
    'depense_usd', round(v_depense, 4), 'reste_usd', round(greatest(v_budget - v_depense, 0), 4), 'recherches', v_n,
    'recherches_session', v_n_session,
    'en_cours', v_en_cours, 'en_cours_usd', round(v_en_cours_usd, 4), 'en_cours_depuis', v_depuis,
    'change_le', v_le, 'change_par', v_par);
end;
$$;


-- 4.
do $$
declare
  v_n integer;
begin
  delete from public.architectes_recherches r where r.declenchee_par = 'sans_ia';
  get diagnostics v_n = row_count;
  raise notice 'Lignes « sans_ia » effacées du registre : %', v_n;
end $$;

-- 5.
alter table public.architectes_recherches
  drop constraint if exists architectes_recherches_declenchee,
  add constraint architectes_recherches_declenchee check (declenchee_par in ('matin', 'bouton', 'essai', 'session')),
  drop constraint if exists architectes_recherches_session_gratuite,
  add constraint architectes_recherches_session_gratuite check (
    declenchee_par <> 'session'
    or (cout_usd = 0 and coalesce(cout_reserve_usd, 0) = 0 and jetons_entree = 0 and jetons_sortie = 0));
comment on column public.architectes_recherches.declenchee_par is
  'Qui a lancé la recherche : « matin » (tâche du matin), « bouton » (bouton d''une fiche), « essai » (essai payant), « session » (rapport rendu par la session de travail, vérifié par l''application, sans coût : 20261212100000).';
alter table public.architects
  drop constraint if exists architects_phone_confidence,
  add constraint architects_phone_confidence check (phone_confidence in ('haute', 'moyenne', 'faible', 'manuel'));

-- 6.
delete from supabase_migrations.schema_migrations where version = '20261213100000';

notify pgrst, 'reload schema';

commit;
