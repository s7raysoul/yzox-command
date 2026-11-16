-- Défaire la migration 20261116130000_carte_dans_la_lettre (lot 4), en une seule transaction : content_holes et
-- draft_holes reprennent leur définition d'avant (sans la zone ; seuls le téléphone, l'e-mail, la localité, le signataire
-- et la signature sont reliés à la fiche) ; les colonnes recipient_civilite et repris_de_la_carte d'offer_drafts sont
-- retirées (civilités saisies et traces des reports perdues : les relever avant si besoin) ; puis la migration quitte
-- supabase_migrations.schema_migrations.
--
-- Ordre : après 20261116140000 (défaite d'abord), puis 20261116120000, 20261116110000, 20261116100000.
-- Quand : après avoir remis le code qui n'écrit plus recipient_civilite ni repris_de_la_carte et ne lit plus la zone.
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261116130000_carte_dans_la_lettre.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261116130000_carte_dans_la_lettre.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il s'arrête sans rien changer.

begin;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261116130000') then
    raise exception 'une migration plus récente que 20261116130000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261116130000') then
    raise exception 'la migration 20261116130000 n''est pas en place : rien à défaire';
  end if;
  -- Ce qui sera perdu : affiché avant.
  raise notice 'lettres avec une civilité notée (perdue) : %', (select count(*) from public.offer_drafts where recipient_civilite is not null);
  raise notice 'lettres avec des reports depuis la carte notés (trace perdue, le texte reste) : %',
    (select count(*) from public.offer_drafts where repris_de_la_carte <> '[]'::jsonb);
end;
$$;

drop function public.draft_holes(uuid);
drop function public.content_holes(jsonb, text, text);

CREATE FUNCTION public.content_holes(p_content jsonb, p_kind text, p_canal text DEFAULT NULL::text)
 RETURNS TABLE(champ text, indice integer, rang integer, ordre integer, jeton text, libelle text, contexte text, champ_fiche text)
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO ''
AS $function$
  with trous as materialized (
    select t.ord_champ, t.champ, t.indice, t.texte, g.n::integer as rang,
      regexp_instr(t.texte, '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?', 1, g.n, 0, 'i') as pos,
      regexp_substr(t.texte, '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?', 1, g.n, 'i') as jeton
    from public.content_texts(p_content, p_kind, p_canal) t
    cross join lateral generate_series(1, regexp_count(t.texte, '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?', 1, 'i')) as g(n)
  ),
  lus as materialized (
    select tr.ord_champ, tr.champ, tr.indice, tr.rang, tr.jeton,
      regexp_replace(substr(tr.texte, greatest(1, tr.pos - 60), tr.pos - greatest(1, tr.pos - 60)), '^.*[\n\[\]]', '') as contexte,
      substr(tr.texte, greatest(1, tr.pos - 80), tr.pos - greatest(1, tr.pos - 80)) as avant,
      -- regexp_match avec 'i' (substring … from est sensible à la casse : « [À COMPLÉTER : téléphone] » perdrait son libellé)
      nullif(btrim((regexp_match(tr.jeton, '^\[\s*[àaÀA]\s+compl[éeÉE]ter\s*:?\s*([^\]\n]*)', 'i'))[1]), '') as libelle
    from trous tr
  )
  select l.champ, l.indice, l.rang,
    (row_number() over (order by l.ord_champ, l.indice nulls first, l.rang))::integer,
    l.jeton, l.libelle, l.contexte,
    case
      when l.champ in ('email_body', 'cover_letter') and (
          l.libelle ~* '^signature$'
          or l.libelle ~* '(signataire|interlocuteur).*(coordonn|t[ée]l[ée]phone|e-?mail|fonction)'
          or (l.libelle is null and l.avant ~* '(salutations|cordialement)[^\n]{0,40}\n\s*$'))
        then 'signature'
      when l.libelle ~* '^(t[ée]l[ée]phone|t[ée]l\.?|num[ée]ro de t[ée]l[ée]phone)$'
        or (l.libelle is null and l.contexte ~* '((joindre|atteindre|appeler)\s+au|t[ée]l[ée]phone\s*:?|t[ée]l\.\s*:?)\s*$')
        then 'telephone'
      when l.libelle ~* '^(e-?mail|adresse e-?mail|courriel)$'
        or (l.libelle is null and l.contexte ~* '((e-?mail|courriel)\s*(à|:)?|l[''’]adresse)\s*$')
        then 'email'
      when l.libelle ~* '^(localit[ée]|localit[ée] de base)$'
        or (l.libelle is null and l.contexte ~* 'bas[ée]e?s?\s+à\s*$')
        then 'localite'
      when l.libelle ~* '^(nom du signataire|signataire)$'
        or (l.libelle is null and l.contexte ~* 'signataire\s*:?\s*$')
        then 'signataire'
    end
  from lus l
  order by 4;
$function$;

CREATE FUNCTION public.draft_holes(p_draft uuid DEFAULT NULL::uuid)
 RETURNS TABLE(draft_id uuid, company_id uuid, project_id uuid, champ text, indice integer, rang integer, ordre integer, jeton text, libelle text, contexte text, champ_fiche text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select d.id, d.company_id, d.project_id, h.champ, h.indice, h.rang, h.ordre, h.jeton, h.libelle, h.contexte, h.champ_fiche
  from public.offer_drafts d
  cross join lateral public.content_holes(d.content, d.kind, d.channel) h
  where d.status in ('brouillon', 'pret')
    -- 20261116100000 : une offre déposée n'a plus de trous à remplir.
    and d.depose_le is null
    and (p_draft is null or d.id = p_draft)
  order by d.id, h.ordre;
$function$;

revoke execute on function public.content_holes(jsonb, text, text) from public, anon;
grant execute on function public.content_holes(jsonb, text, text) to authenticated, service_role;
revoke execute on function public.draft_holes(uuid) from public, anon;
grant execute on function public.draft_holes(uuid) to authenticated, service_role;

alter table public.offer_drafts
  drop constraint offer_drafts_recipient_civilite_check,
  drop constraint offer_drafts_repris_de_la_carte_check,
  drop column recipient_civilite,
  drop column repris_de_la_carte;

delete from supabase_migrations.schema_migrations where version = '20261116130000';

commit;
