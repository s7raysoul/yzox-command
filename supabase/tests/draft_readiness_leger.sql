-- Essais de la migration 20261118200000 (« L'état des lettres plus léger ») sur la base locale, sans rien y laisser : tout
-- tourne dans une transaction annulée. On compare la fonction nouvelle à sa définition d'avant (recopiée ci-dessous dans
-- une fonction temporaire), sur les vraies lettres puis sur des lettres « [Essai] » faites pour les cas limites :
--   1. la fonction garde sa signature, ses droits et ses réglages ;
--   2. pour toutes les lettres, puis lettre par lettre, à deux dates, les lignes sont identiques, colonne par colonne ;
--   3. de même sur des lettres « [Essai] » : des passages de plus de 200 caractères (sans crochet fermant, suivis d'un
--      lien, faits de chiffres : le motif sans borne les lirait autrement, le motif d'avant sert alors), des crochets tout
--      près de 200, des liens [texte](adresse), un contenu qui n'est pas un
--      objet (tableau, texte), des questions et une liste de pièces d'offre, chaque canal.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/draft_readiness_leger.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;

-- 1. Signature, droits, réglages.
do $$
declare
  f regprocedure := to_regprocedure('public.draft_readiness(date, uuid)');
begin
  assert f is not null, 'draft_readiness existe';
  assert has_function_privilege('authenticated', f, 'execute'), 'authenticated exécute draft_readiness';
  assert has_function_privilege('service_role', f, 'execute'), 'service_role exécute draft_readiness';
  assert (select not p.prosecdef and p.provolatile = 's' and p.proconfig @> array['search_path=""']
          from pg_proc p where p.oid = f), 'draft_readiness : stable, security invoker, search_path vide';
  -- 20261119100000 : la définition est dans draft_readiness_de, que draft_readiness lit.
  assert (select prosrc like '%plus_longue%' from pg_proc where oid = to_regprocedure('public.draft_readiness_de(date, uuid[])'))
    or (select prosrc like '%plus_longue%' from pg_proc where oid = f), 'draft_readiness est la version 20261118200000 ou plus récente';
end;
$$;

-- La définition d'avant (20261117550000), telle quelle, dans une fonction temporaire.
create function pg_temp.draft_readiness_avant(p_today date, p_draft uuid DEFAULT NULL::uuid)
 RETURNS TABLE(draft_id uuid, company_id uuid, project_id uuid, kind text, missing_recipient boolean, placeholders integer, empty_text boolean, window_closed_on date, common_message boolean, holes integer, fiche_manques integer, questions_ready boolean, letter_ready boolean, sendable boolean, holes_depart integer, holes_lettre integer, carte_manques text[])
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with d as materialized (
    select
      d.id,
      d.company_id,
      d.project_id,
      d.kind,
      d.content,
      d.channel,
      -- 20261115250000 : le destinataire selon le canal de la lettre (20261115230000), comme pour un message commun
      -- (joignable, chantiers_rail) : e-mail, l'adresse e-mail ; courrier, un nom et une adresse postale avec un NPA ;
      -- téléphone, un numéro. Sans canal (lettres d'avant, offres) : l'adresse e-mail, comme avant.
      case d.channel
        when 'courrier' then nullif(btrim(coalesce(d.recipient_name, '')), '') is null
          or coalesce(d.recipient_address, '') !~ '[1-9][0-9]{3}'
        when 'telephone' then nullif(btrim(coalesce(d.recipient_phone, '')), '') is null
        else nullif(btrim(coalesce(d.recipient_email, '')), '') is null
      end as missing_recipient,
      -- Textes qui partent par e-mail (src/offers/emails.ts) : les questions d'une offre, l'objet et le texte d'une prise de contact.
      case
        when d.kind = 'offre' then coalesce(
          (select array_agg(q) from jsonb_array_elements_text(
             case when jsonb_typeof(d.content -> 'questions') = 'array' then d.content -> 'questions' else '[]'::jsonb end) q
           where btrim(q) <> ''),
          '{}'::text[])
        -- 20261115270000 : selon le canal. Courrier : la lettre seule ; téléphone : le texte de l'e-mail (ce qui se dit).
        when d.channel = 'courrier' then array_remove(array[nullif(btrim(d.content ->> 'cover_letter'), '')], null)
        when d.channel = 'telephone' then array_remove(array[nullif(btrim(d.content ->> 'email_body'), '')], null)
        else array_remove(array[nullif(btrim(d.content ->> 'email_subject'), ''), nullif(btrim(d.content ->> 'email_body'), '')], null)
      end as texts,
      -- Même fin de fenêtre que la vue triage_candidates ; un délai d'offre se juge à l'instant près.
      case
        when p.kind = 'appel_offres' and p.offer_deadline < now() then (p.offer_deadline at time zone 'Europe/Zurich')::date
        when p.kind = 'enquete' and p.inquiry_end < p_today then p.inquiry_end
      end as closed_on,
      exists (
        select 1
        from public.project_contacts pc
        where pc.project_id = d.project_id
          and pc.status in ('preparation', 'pret', 'a_imprimer', 'erreur')
          and d.company_id = any (pc.company_ids)
      ) as common_message,
      -- Renseignements du soumissionnaire que le Word d'une offre écrirait « [à compléter] » (bidderInfo, docx.ts).
      case when d.kind = 'offre' then
          (co.uid_number is null)::int + (co.address is null)::int + (co.phone is null)::int + (co.email is null)::int
        + (co.website is null)::int + (co.contact_name is null)::int
        + (co.signatory_name is null and co.signatory_role is null)::int
        + (co.employees_count is null)::int + (co.founded_year is null)::int + (co.insurance_rc is null)::int
        + (co.certifications is null)::int
      else 0 end as n_fiche,
      -- 20261116220000 : ce qui manque à la carte de l'entreprise pour une lettre (prise de contact) par ce canal, dans les mots
      -- de l'écran (manquesPourLeDepart, src/companies/carte-depart.ts) : par la poste, l'adresse (rue, numéro postal et
      -- localité), un téléphone ou un e-mail, le signataire et sa fonction ; par e-mail (ou sans canal), le signataire, sa
      -- fonction, le téléphone et l'e-mail ; par téléphone, rien.
      case
        when d.kind <> 'prise_de_contact' or d.channel = 'telephone' then '{}'::text[]
        when d.channel = 'courrier' then array_remove(array[
          case when ca.rue is null and ca.npa is null then 'l''adresse' when ca.rue is null then 'la rue de l''adresse'
               when ca.npa is null then 'le numéro postal et la localité' end,
          case when coalesce(btrim(co.phone, ' '), '') = '' and coalesce(btrim(co.email, ' '), '') = '' then 'un téléphone ou un e-mail' end,
          case when coalesce(btrim(co.signatory_name, ' '), '') = '' then 'le signataire' end,
          case when coalesce(btrim(co.signatory_role, ' '), '') = '' then 'la fonction du signataire' end], null)
        else array_remove(array[
          case when coalesce(btrim(co.signatory_name, ' '), '') = '' then 'le signataire' end,
          case when coalesce(btrim(co.signatory_role, ' '), '') = '' then 'la fonction du signataire' end,
          case when coalesce(btrim(co.phone, ' '), '') = '' then 'le téléphone' end,
          case when coalesce(btrim(co.email, ' '), '') = '' then 'l''e-mail' end], null)
      end as carte_manques
    from public.offer_drafts d
    join public.projects p on p.id = d.project_id
    join public.companies co on co.id = d.company_id
    -- L'adresse de la carte découpée comme decouperAdresse : la dernière ligne (ou partie après une virgule) « NPA localité »,
    -- le reste est la rue.
    cross join lateral (
      select case when x.l[cardinality(x.l)] ~* '^(CH-)?[1-9][0-9]{3}\s+\S' then nullif(array_to_string(x.l[1:cardinality(x.l) - 1], ', '), '')
                  else nullif(array_to_string(x.l, ', '), '') end as rue,
             case when x.l[cardinality(x.l)] ~* '^(CH-)?[1-9][0-9]{3}\s+\S' then x.l[cardinality(x.l)] end as npa
      from (select coalesce(array(select btrim(p) from regexp_split_to_table(coalesce(co.address, ''), '[\n,]') as p where btrim(p) <> ''), '{}') as l) x
    ) ca
    where d.status in ('brouillon', 'pret')
      -- 20261116100000 : une offre déposée n'a plus rien à faire pour partir.
      and d.depose_le is null
      and (p_draft is null or d.id = p_draft)
  ),
  r as materialized (
    select
      d.*,
      -- 20261116190000 : les passages comptés en une seule passe (même motif et mêmes exceptions que content_holes).
      c.n_placeholders, c.n_holes, c.n_holes_depart, c.n_holes_lettre,
      case when d.kind = 'offre' or d.channel in ('courrier', 'telephone') then cardinality(d.texts) = 0 else cardinality(d.texts) < 2 end as is_empty,
      case
        when d.kind = 'offre' or d.channel = 'courrier' then nullif(btrim(coalesce(d.content ->> 'cover_letter', '')), '') is null
        when d.channel = 'telephone' then nullif(btrim(coalesce(d.content ->> 'email_body', '')), '') is null
        else nullif(btrim(coalesce(d.content ->> 'email_subject', '')), '') is null
          or nullif(btrim(coalesce(d.content ->> 'email_body', '')), '') is null
      end as letter_empty
    from d
    cross join lateral (
      select
        -- Ceux des textes envoyés par e-mail (les questions d'une offre, la lettre par la poste, l'objet et le texte de l'e-mail).
        -- 20261116200000 : 200 passages par texte au plus (comme content_holes ; tout le texte est lu).
        (coalesce(sum(p.n) filter (where (d.kind = 'offre' and p.champ = 'questions') or (d.kind <> 'offre' and d.channel = 'courrier')
          or (d.kind <> 'offre' and d.channel is distinct from 'courrier' and d.channel is distinct from 'telephone' and p.champ in ('email_subject', 'email_body'))), 0))::int as n_placeholders,
        -- Tous : sum(holes) = count(*) de draft_holes().
        coalesce(sum(p.n), 0)::int as n_holes,
        -- Ceux qui empêchent le départ par le canal choisi (bloque depart, questions ou dossier) ; par téléphone, aucun.
        (coalesce(sum(p.n) filter (where d.kind = 'offre' or d.channel = 'courrier'
          or (d.channel is distinct from 'telephone' and p.champ in ('email_subject', 'email_body'))), 0))::int as n_holes_depart,
        (coalesce(sum(p.n) filter (where p.champ = 'cover_letter'), 0))::int as n_holes_lettre
      from (
        select t.champ, least(count(*), 200) as n from public.content_texts(d.content, d.kind, d.channel) t
        cross join lateral regexp_matches(t.texte, '(\[[^\[\]\n]{0,200}\]?)(\(?)', 'g') as x(m)
        where strpos(t.texte, '[') > 0 and not ((case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~ '^\s*$' or (right(x.m[1], 1) = ']' and ((case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~ '^\s*(…|\.\.\.)\s*$' or (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~* '^\s*sic\s*!?\s*$' or (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~ '^\s*[0-9]+(\s*[,;–-]\s*[0-9]+)*\s*$' or (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~* '^\s*essai\s*$' or (x.m[2] = '(' and (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) !~* '^\s*[àaÀA]\s+compl[éeÉE]ter'))))
        group by t.champ, t.indice
      ) p
    ) c
  ),
  e as (
    select
      r.*,
      r.kind = 'offre' and not r.missing_recipient and r.n_placeholders = 0 and not r.is_empty
        and r.closed_on is null and not r.common_message as q_ready,
      -- Le Word d'une offre n'a pas de destinataire : seule la prise de contact l'exige pour sa lettre.
      -- 20261116180000 : un appel est prêt avec le téléphone du destinataire, l'enquête ouverte et sans message commun (comme
      -- noterAppel) : son texte, vide ou à compléter, ne le retient pas.
      r.n_holes_depart = 0 and r.n_fiche = 0 and (not r.letter_empty or r.channel = 'telephone') and r.closed_on is null and not r.common_message
        and (r.kind = 'offre' or not r.missing_recipient)
        -- 20261116220000 : la carte de l'entreprise a ce qu'il faut pour l'en-tête et la signature par ce canal.
        and cardinality(r.carte_manques) = 0 as l_ready
    from r
  )
  select
    e.id, e.company_id, e.project_id, e.kind, e.missing_recipient, e.n_placeholders, e.is_empty, e.closed_on, e.common_message,
    e.n_holes, e.n_fiche, e.q_ready, e.l_ready,
    case when e.kind = 'offre' then e.q_ready else e.l_ready end,
    e.n_holes_depart, e.n_holes_lettre, e.carte_manques
  from e;
$function$
;

create temp table t_ecarts (cas text, draft_id uuid) on commit drop;

create function pg_temp.comparer(p_cas text) returns void language plpgsql as $f$
declare
  j date;
  d uuid;
begin
  foreach j in array array[(now() at time zone 'Europe/Zurich')::date, (now() at time zone 'Europe/Zurich')::date + 40] loop
    -- Toutes les lettres d'un coup, lettre par lettre (draft_readiness n'a pas d'ordre ; 20261119100000 : sa définition est
    -- dans draft_readiness_de, et le plan qui la lit peut rendre ses lignes dans un autre ordre).
    insert into t_ecarts
    select p_cas || ' toutes ' || j, coalesce(a.draft_id, b.draft_id)
    from (select r.* from public.draft_readiness(j) r) a
    full join (select r.* from pg_temp.draft_readiness_avant(j) r) b on b.draft_id = a.draft_id
    where row(a.*) is distinct from row(b.*);
    -- Lettre par lettre.
    for d in select id from public.offer_drafts order by id loop
      insert into t_ecarts
      select p_cas || ' une ' || j, d
      where exists (
        (select * from public.draft_readiness(j, d) except all select * from pg_temp.draft_readiness_avant(j, d))
        union all
        (select * from pg_temp.draft_readiness_avant(j, d) except all select * from public.draft_readiness(j, d)));
    end loop;
  end loop;
end;
$f$;

-- 2. Les vraies lettres.
select pg_temp.comparer('réelles');

-- 3. Des lettres « [Essai] » pour les cas limites, sur de vrais chantiers (un par lettre, sans lettre de cette entreprise)
-- et une vraie entreprise.
insert into public.offer_drafts (project_id, company_id, kind, status, channel, content, recipient_email)
select p.id, c.id, x.kind, 'brouillon', x.channel, x.content, null
from (select id from public.companies order by id limit 1) c
cross join lateral (
  select pr.id, row_number() over (order by pr.id) as n from public.projects pr
  where not exists (select 1 from public.offer_drafts od where od.project_id = pr.id and od.company_id = c.id)
  order by pr.id limit 8) p
join (select v.*, row_number() over () as n from (values
  ('prise_de_contact', null, jsonb_build_object('email_subject', '[Essai] objet [à compléter]',
     'email_body', '[Essai] début [' || repeat('a', 250) || ' puis [Nom](https://exemple.ch) et [à compléter] fin'
     -- Plus de 200 caractères puis un lien, ou des chiffres : le motif borné les compte, le motif sans borne les écarterait.
     || ' [' || repeat('h', 250) || '](https://exemple.ch) et [' || repeat('1', 230) || ']')),
  ('prise_de_contact', 'courrier', jsonb_build_object('cover_letter', '[Essai] [' || repeat('b', 200) || '] et ['
     || repeat('c', 199) || '] et [' || repeat('d', 201) || '] puis [x](')),
  ('prise_de_contact', 'telephone', jsonb_build_object('email_body', '[Essai] ' || repeat('[', 30) || ' [Prénom] ' || repeat(']', 5))),
  ('prise_de_contact', 'email', '["[Essai] un tableau [à compléter]"]'::jsonb),
  ('prise_de_contact', null, '"[Essai] un texte [à compléter]"'::jsonb),
  ('prise_de_contact', null, '{}'::jsonb),
  ('offre', null, jsonb_build_object('cover_letter', '[Essai] [Montant]', 'approach', '[Essai] [' || repeat('e', 300),
     'references_intro', '[Essai]', 'questions', jsonb_build_array('[Essai] [Question] ?', 3, '[' || repeat('f', 260) || ']'),
     'documents_checklist', jsonb_build_array(jsonb_build_object('item', '[Essai] [Attestation]'), jsonb_build_object('item', 7)))),
  ('offre', null, '[1, 2]'::jsonb)
) as v(kind, channel, content)) x on x.n = p.n;

select pg_temp.comparer('[Essai]');

do $$
declare
  faux text;
begin
  select string_agg(distinct cas || ' ' || draft_id, ', ') into faux from t_ecarts;
  assert faux is null, format('draft_readiness diffère de sa définition d''avant : %s', left(faux, 800));
  -- L'essai a vu des passages à compléter, dont un après plus de 200 caractères.
  assert exists (select 1 from public.draft_readiness((now() at time zone 'Europe/Zurich')::date) r
                 join public.offer_drafts d on d.id = r.draft_id where d.content::text like '%[Essai] début%' and r.placeholders > 0),
    'les passages à compléter d''une lettre « [Essai] » sont comptés';
  raise notice 'draft_readiness_leger : % lettres comparées', (select count(*) from public.offer_drafts);
end;
$$;

select 'draft_readiness_leger : tous les essais passent';
rollback;
