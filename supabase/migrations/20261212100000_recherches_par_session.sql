-- Les recherches de coordonnées faites depuis la session de travail (20261212100000). Décision du patron (4.12.2026) : les
-- recherches en masse ne passent plus par la clé payante ; elles sont faites depuis la session de travail (son abonnement),
-- qui rend pour chaque fiche le même rapport que l'IA payante. L'application applique à ces rapports exactement les mêmes
-- vérifications (src/architects/coordonnees.ts), écrit ce qui passe et laisse la même trace au registre, à coût 0.
--
-- 1. architectes_recherches.declenchee_par accepte « session ». Une ligne « session » ne coûte RIEN, jamais : un contrôle de
--    la table (architectes_recherches_session_gratuite) exige cout_usd = 0, cout_reserve_usd = 0 (ou vide), et aucun jeton
--    d'entrée ni de sortie. recherches_web reste libre (ce que la session dit avoir fait : une trace, pas un coût).
-- 2. public.coordonnees_reserver_session(p_fiche, p_demande) : une fonction SŒUR de coordonnees_reserver, à coût 0, qui ne
--    regarde PAS le plafond (ni « plafond à zéro » ni « plafond atteint ») mais garde tous les autres refus : réservé au
--    serveur, fiche « ne plus contacter », recherche déjà en cours pour la fiche (même verrou, mêmes réservations périmées
--    soldées d'office avant de juger, même définition de « en cours »). Elle n'a NI coût NI modèle NI déclencheur en
--    paramètre : elle ne peut inscrire qu'une ligne « session » à 0 $.
--    Pourquoi une sœur plutôt qu'élargir coordonnees_reserver : coordonnees_reserver ne change pas d'un caractère. Elle
--    refuse toujours « session » (déclencheurs permis : matin, bouton, essai) et un coût de 0 ; une réservation payante ne
--    peut donc jamais se faire passer pour « session » : elle passe par le plafond, ou elle ne part pas. Et une ligne
--    « session » ne peut jamais porter de coût ni de jetons (contrôle du point 1) : un appel payant qui aurait réservé par
--    la sœur ne pourrait pas être soldé, ni rien enregistrer d'autre que 0 $.
-- 3. coordonnees_solder (même signature) : pour une ligne « session », un coût autre que 0 ou des jetons sont refusés (22023,
--    message clair, avant le contrôle de la table). Rien ne change pour une ligne payante.
-- 4. coordonnees_budget() : « recherches », « en_cours », « en_cours_usd », « en_cours_depuis » ne comptent plus que les
--    recherches PAYANTES (l'écran des Réglages en tire le coût moyen constaté : des lignes à 0 $ le fausseraient) ; une
--    nouvelle clé « recherches_session » donne le nombre de recherches depuis la session ce mois. Le dépensé ne change pas
--    (une ligne « session » vaut 0 $).
--
-- Compatible avec le code déjà en ligne : il ne lit ni n'écrit « session », n'appelle pas la nouvelle fonction ; ses appels
-- de coordonnees_reserver et coordonnees_solder (lignes payantes) se comportent comme avant ; coordonnees_budget rend les
-- mêmes clés (une de plus), et tant qu'aucune ligne « session » n'existe, les mêmes nombres. Aucune donnée écrite. Aucune
-- fonction de note touchée : pas de recalcul. Essais : supabase/tests/recherches_par_session.sql.
-- Défaire : docs/defaire/20261212100000_recherches_par_session.sql.

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- =====================================================================================================================
-- 1. Le registre.

alter table public.architectes_recherches
  drop constraint architectes_recherches_declenchee,
  add constraint architectes_recherches_declenchee check (declenchee_par in ('matin', 'bouton', 'essai', 'session')),
  add constraint architectes_recherches_session_gratuite check (
    declenchee_par <> 'session'
    or (cout_usd = 0 and coalesce(cout_reserve_usd, 0) = 0 and jetons_entree = 0 and jetons_sortie = 0));

comment on column public.architectes_recherches.declenchee_par is
  'Qui a lancé la recherche : « matin » (tâche du matin), « bouton » (bouton d''une fiche), « essai » (essai payant), « session » (rapport rendu par la session de travail, vérifié par l''application, sans coût : 20261212100000).';

-- =====================================================================================================================
-- 2. La réservation « session ».

create function public.coordonnees_reserver_session(
  p_fiche uuid,
  p_demande text[] default array['email', 'telephone']
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
-- Réserve une recherche « session » (rapport rendu par la session de travail) : coût 0, hors plafond. Rend { accorde, raison,
-- message, recherche_id } ; raison (refus) : « ne_plus_contacter », « deja_en_cours ». Les paramètres faux sont refusés par
-- une erreur 22023. Voir l'en-tête de 20261212100000.
declare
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
  if p_demande is null or cardinality(p_demande) not between 1 and 3 or not (p_demande <@ array['email', 'telephone', 'site']) then
    raise exception 'La demande est une liste parmi email, telephone, site.' using errcode = '22023';
  end if;
  select a.* into v_fiche from public.architects a where a.id = p_fiche;
  if v_fiche.id is null then
    raise exception 'Fiche introuvable.' using errcode = 'P0002';
  end if;

  -- Le même verrou que coordonnees_reserver : une réservation à la fois, tous processus confondus (la recherche payante d'une
  -- fiche et sa recherche « session » ne peuvent pas se croiser).
  perform 1 from public.app_settings s where s.id for update;
  perform public.coordonnees_solder_perimees();

  v_refus := case
    when v_fiche.ne_plus_contacter then 'ne_plus_contacter'
    when exists (select 1 from public.architectes_recherches r where r.architect_id = p_fiche and public.recherche_en_cours(r.etat, r.cherche_le)) then 'deja_en_cours'
  end;
  if v_refus is not null then
    return jsonb_build_object('accorde', false, 'raison', v_refus,
      'message', case v_refus
        when 'ne_plus_contacter' then 'Cette fiche est marquée « ne plus contacter » : ses coordonnées ne sont pas cherchées.'
        else 'Une recherche est déjà en cours pour cette fiche.' end,
      'recherche_id', null);
  end if;

  insert into public.architectes_recherches (architect_id, declenchee_par, demande, etat, resultat, cout_usd, cout_reserve_usd, modele)
  values (p_fiche, 'session', p_demande, 'en_cours', null, 0, 0, 'session de travail')
  returning id into v_id;

  return jsonb_build_object('accorde', true, 'raison', null, 'message', 'Recherche réservée (session de travail, sans coût).', 'recherche_id', v_id);
end;
$$;

comment on function public.coordonnees_reserver_session(uuid, text[]) is
  'Réserve une recherche de coordonnées « session » (rapport de la session de travail) : coût 0, hors plafond ; refuse une fiche « ne plus contacter » et une recherche déjà en cours. Clé de service (20261212100000).';

revoke all on function public.coordonnees_reserver_session(uuid, text[]) from public, anon, authenticated, service_role;
grant execute on function public.coordonnees_reserver_session(uuid, text[]) to service_role;

-- =====================================================================================================================
-- 3. Le solde : une ligne « session » ne coûte rien.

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

-- =====================================================================================================================
-- 4. Le plafond du mois : les recherches payantes à part.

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

notify pgrst, 'reload schema';
