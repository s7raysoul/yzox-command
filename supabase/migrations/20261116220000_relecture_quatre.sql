-- Lot 4 « la lettre et l'offre » : les corrections de la quatrième relecture (16.11.2026, 20261116200000 et 210000).
--
--   1. Un chiffrage bloqué ne se réserve qu'une fois : estimates_updated_at ne garde l'ancienne date que si la confirmation
--      est la seule chose qui change ; chiffrage_reserver pose sa propre marque datée (reserve_le, reserve_empreinte) et
--      juge sur elle, avec un seul délai, celui de la base (chiffrage_delai(), 15 minutes).
--   2. content_holes : « Entreprise / Société / PME de <métier> basée à » seulement en début de phrase, le métier en un seul
--      mot du nom de l'entreprise, collé à « basée », sans autre nom propre dans la phrase ; une phrase ne commence
--      qu'après « . ! ? », un blanc et une majuscule ; guillemets ‘ ’, „ “ et ‹ › reconnus ; « concurrente » et « partenaire »
--      ferment la tournure « nous sommes une … basée à ».
--   3. dossier_series.choisie_le : une série lisible arrivée après le choix de la série chiffrée repasse l'offre en « à
--      choisir ».
--   4. lettres_et_offres : un chiffrage en cours depuis plus que le délai : à relancer (« Le chiffrage s'est arrêté en route :
--      relancez-le. »).
--   5. Réserver ne touche plus source_empreinte ; la confirmation ne s'efface que quand la lecture, la série ou l'empreinte
--      du fichier chiffré changent pour de bon (plus au passage par « en cours »).
--   6. draft_readiness.carte_manques : ce qui manque à la carte de l'entreprise pour une lettre par ce canal ; une lettre ne
--      part pas tant qu'il manque quelque chose ; lettres_et_offres le dit (manque « carte », carte_manques) ; le rail dit
--      « fiche incomplète ».
--   7. Les passages des messages communs plafonnés à 200 par texte (rail, day_counts), comme les lettres.
--
-- Aucune donnée n'est écrite. Défaire : docs/defaire/20261116220000_relecture_quatre.sql.

-- Le délai d'une réservation de chiffrage : un seul, celui de la base (chiffrage_reserver, lettres_et_offres).
create function public.chiffrage_delai()
returns interval
language sql
immutable
parallel safe
set search_path = ''
as $$ select interval '15 minutes' $$;
revoke execute on function public.chiffrage_delai() from public, anon;
grant execute on function public.chiffrage_delai() to authenticated, service_role;

alter table public.estimates
  add column reserve_le timestamptz,
  add column reserve_empreinte text check (reserve_empreinte ~ '^[0-9a-f]{64}$');

-- La date du chiffrage ne reste la même que si la confirmation est la seule chose qui change ; toute autre écriture (même
-- sans changement) pose maintenant.
create or replace function public.estimates_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.confirmation is distinct from old.confirmation
    and (to_jsonb(new) - 'confirmation' - 'updated_at') = (to_jsonb(old) - 'confirmation' - 'updated_at') then
    new.updated_at := old.updated_at;
  else
    new.updated_at := now();
  end if;
  return new;
end;
$$;

-- La confirmation ne s'efface que quand la lecture, la série ou l'empreinte du fichier chiffré changent pour de bon (plus au
-- passage par « en cours » : un chiffrage qui échoue au départ laisse l'ancien, et sa confirmation, valables).
create or replace function public.estimates_confirmation_garde()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') and new.confirmation is not null
    and (tg_op = 'INSERT' or new.confirmation is distinct from old.confirmation) then
    raise exception 'La confirmation du bordereau ne s''écrit que par « Confirmer la colonne ».' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (new.lecture, new.serie_id, new.source_empreinte) is distinct from (old.lecture, old.serie_id, old.source_empreinte) then
    new.confirmation := null;
  end if;
  return new;
end;
$$;

-- Réserver un chiffrage : sa propre marque datée (reserve_le) et la série visée (reserve_empreinte) ; source_empreinte, la
-- lecture et la confirmation de l'ancien chiffrage ne changent pas (le nouveau chiffrage les remplace en finissant).
create or replace function public.chiffrage_reserver(p_project uuid, p_company uuid, p_serie_empreinte text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_e public.estimates;
begin
  if not (coalesce((select public.is_team_member()), false) or (select auth.role()) = 'service_role') then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if p_serie_empreinte is not null and p_serie_empreinte !~ '^[0-9a-f]{64}$' then
    raise exception 'empreinte de la série : sha256 en hexadécimal' using errcode = '22023';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project) or not exists (select 1 from public.companies c where c.id = p_company) then
    raise exception 'chantier ou entreprise introuvable' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(7314, hashtext(p_project::text || '/' || p_company::text));
  if exists (select 1 from public.offer_drafts d where d.project_id = p_project and d.company_id = p_company
             and d.kind = 'offre' and d.depose_le is not null) then
    return false;
  end if;
  if exists (select 1 from public.projects p where p.id = p_project and p.offer_deadline is not null and p.offer_deadline <= now()) then
    return false;
  end if;
  select * into v_e from public.estimates e where e.project_id = p_project and e.company_id = p_company for update;
  if found and v_e.status = 'processing' and coalesce(v_e.reserve_le, v_e.updated_at) > now() - public.chiffrage_delai() then
    return false;
  end if;
  insert into public.estimates as e (project_id, company_id, status, error, reserve_le, reserve_empreinte, created_by)
  values (p_project, p_company, 'processing', null, now(), p_serie_empreinte, (select auth.uid()))
  on conflict (project_id, company_id) do update
    set status = 'processing', error = null, reserve_le = now(), reserve_empreinte = excluded.reserve_empreinte;
  return true;
end;
$$;

-- La date du choix d'une série : posée chaque fois que le serveur écrit choisie = vrai (même si elle l'était déjà : le
-- patron confirme son choix), effacée quand elle ne l'est plus.
alter table public.dossier_series add column choisie_le timestamptz;
create function public.dossier_series_choisie_le()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.choisie_le := case when new.choisie then now() end;
  return new;
end;
$$;
revoke execute on function public.dossier_series_choisie_le() from public, anon, authenticated, service_role;
create trigger dossier_series_choisie_le
  before insert or update of choisie on public.dossier_series
  for each row execute function public.dossier_series_choisie_le();

CREATE OR REPLACE FUNCTION public.content_holes(p_content jsonb, p_kind text, p_canal text DEFAULT NULL::text, p_noms text[] DEFAULT NULL::text[], p_metier text DEFAULT NULL::text)
 RETURNS TABLE(champ text, indice integer, rang integer, ordre integer, jeton text, libelle text, contexte text, champ_fiche text, zone text, bloque text)
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$
  with t as materialized (
    select c.ord_champ, c.champ, c.indice, c.texte,
      -- La position juste après la dernière formule de politesse (0 : aucune).
      case when c.champ in ('email_body', 'cover_letter') then coalesce((
        select (max(x.fin) + 1)::integer from (
          select sum(length(r.m[1]) + length(r.m[2])) over (order by r.o) as fin
          from regexp_matches(c.texte, '(.*?)(cordialement|salutations|veuillez agr[ée]er|bien à vous|nos respectueuses|recevez[^.]{0,40}\mnos\M)', 'gi') with ordinality as r(m, o)
        ) x), 0) else 0 end as fin_politesse,
      case when c.champ = 'cover_letter' and c.texte ~* '^\s*objet\s*:' then least(
          coalesce(nullif(strpos(c.texte, E'\n'), 0), length(c.texte) + 1),
          coalesce(nullif(regexp_instr(c.texte, '\m(madame|monsieur|mesdames|messieurs|bonjour|bonsoir|ch[èe]re?s?)\M[^,\n.]{0,60},', 1, 1, 0, 'i'), 0), length(c.texte) + 1))
        else 0 end as fin_objet
    from public.content_texts(p_content, p_kind, p_canal) c
    where strpos(c.texte, '[') > 0
  ),
  m as (
    select t.*, x.o, x.m[2] as jeton, x.m[3] as suite,
      (sum(length(x.m[1]) + length(x.m[2]) + length(x.m[3])) over (partition by t.ord_champ, t.indice order by x.o) - length(x.m[3]) - length(x.m[2]) + 1)::integer as pos
    from t
    cross join lateral regexp_matches(t.texte, '([^\[]*)(\[[^\[\]\n]{0,200}\]?)(\(?)', 'g') with ordinality as x(m, o)
  ),
  q as (
    select m.*, right(m.jeton, 1) = ']' as ferme,
      case when right(m.jeton, 1) = ']' then substr(m.jeton, 2, length(m.jeton) - 2) else substr(m.jeton, 2) end as dedans
    from m
  ),
  trous as (
    select q.*, (row_number() over (partition by q.ord_champ, q.indice order by q.o))::integer as rang
    from q
    where not (q.dedans ~ '^\s*$'
      or (q.ferme and (q.dedans ~ '^\s*(…|\.\.\.)\s*$' or q.dedans ~* '^\s*sic\s*!?\s*$' or q.dedans ~ '^\s*[0-9]+(\s*[,;–-]\s*[0-9]+)*\s*$'
        or q.dedans ~* '^\s*essai\s*$'
        -- 20261116200000 : un lien, jamais un crochet qui commence par « à compléter ».
        or (q.suite = '(' and q.dedans !~* '^\s*[àaÀA]\s+compl[éeÉE]ter'))))
  ),
  lus as materialized (
    select tr.ord_champ, tr.champ, tr.indice, tr.rang, tr.jeton, tr.pos,
      regexp_replace(substr(tr.texte, greatest(1, tr.pos - 60), tr.pos - greatest(1, tr.pos - 60)), '^.*[\n\[\]]', '') as contexte,
      substr(tr.texte, greatest(1, tr.pos - 80), tr.pos - greatest(1, tr.pos - 80)) as avant,
      -- Les mots collés juste avant le crochet (sur la même ligne, depuis le crochet d'avant).
      translate(regexp_replace(substr(tr.texte, greatest(1, tr.pos - 120), tr.pos - greatest(1, tr.pos - 120)), '^.*[\n\[\]]', ''),
        chr(160) || chr(8239), '  ') as colle,
      -- 20261116220000 : la suite de la phrase après le crochet (jusqu'à la fin de phrase ou de ligne).
      regexp_replace(substr(tr.texte, tr.pos + length(tr.jeton), 160), '([.!?]\s|\n).*$', '') as apres,
      nullif(btrim(regexp_replace(regexp_replace(tr.dedans,
        '^\s*[àaÀA]\s+compl[éeÉE]ter\s*:?', '', 'i'), '\s*[-–—:,(]?\s*[àaÀA]\s+compl[éeÉE]ter\s*\)?\s*$', '', 'i')), '') as libelle,
      case
        when tr.champ = 'email_subject' then 'objet'
        when tr.champ = 'cover_letter' and tr.fin_objet > 0 and tr.pos < tr.fin_objet then 'objet'
        when tr.champ in ('email_body', 'cover_letter') and tr.fin_politesse > 0 and tr.pos > tr.fin_politesse
          and not exists (select 1 where regexp_instr(tr.texte, '(^|\n)\s*p\.?\s*-?\s*s\.?\s*[:.\-–]', tr.fin_politesse, 1, 0, 'i') between 1 and tr.pos)
          then 'signature'
        else 'corps'
      end as zone
    from trous tr
    -- 20261116200000 : 200 passages par texte au plus.
    where tr.rang <= 200
  ),
  jugés as materialized (
    select l.*,
      -- Le libellé et les mots collés au crochet sans accents ni majuscules (mêmes longueurs que l'original).
      lower(translate(btrim(l.libelle), 'ÉÈÊËÀÂÄÎÏÔÖÛÜÇéèêëàâäîïôöûüç’', 'eeeeaaaiioouuceeeeaaaiioouuc''')) as lab,
      lower(translate(l.colle, 'ÉÈÊËÀÂÄÎÏÔÖÛÜÇéèêëàâäîïôöûüç’', 'eeeeaaaiioouuceeeeaaaiioouuc''')) as colle_n
    from lus l
  ),
  liés as materialized (
    select j.*,
      case
        when j.zone <> 'corps' then null
        -- Rien entre guillemets ouverts, ni après un deux-points qui rapporte une parole (« Le client nous a écrit : … »),
        -- dans la phrase du crochet. 20261116220000 : la phrase commence après « . », « ! » ou « ? » suivis d'un blanc et d'une
        -- majuscule (« art. 5, » ne la coupe pas) ; guillemets « », “ ”, „ “, ‘ ’, ‹ ›, " ".
        when regexp_replace(j.colle, '^.*[.!?]\s+(?=[A-ZÀ-ÝÉ])', '') ~ '[«“„‘‹"][^»”’›"]*$'
          or lower(translate(regexp_replace(j.colle, '^.*[.!?]\s+(?=[A-ZÀ-ÝÉ])', ''), 'ÉÈÊËÀÂÄÎÏÔÖÛÜÇéèêëàâäîïôöûüç’', 'eeeeaaaiioouuceeeeaaaiioouuc''')) ~ ':[^:]*\m(nous|notre)\M' then null
        when t1.ok then 'localite'
        when j.colle_n ~ '\mnotre\s+(entreprise|societe)(\s*,|\s+est)\s+(basee|etablie|installee)\s+a\s*$' then 'localite'
        when j.colle_n ~ '\mnous\s+(joindre|contacter|appeler)\s+au\s*$' or j.colle_n ~ '\mnotre\s+(numero\s+de\s+)?telephone\s*:\s*$' then 'telephone'
        when j.colle_n ~ '\mnous\s+ecrire\s+a\s*$' or j.colle_n ~ '\mnotre\s+(adresse\s+)?(e-?mail|courriel)\s*:\s*$' then 'email'
        when j.colle_n ~ '\mnotre\s+adresse\s*:\s*$' then 'adresse'
        when t3.ok or t4.ok then 'localite'
      end as annonce
    from jugés j
    -- « nous sommes [une/un <nom> <complément de métier court>] basé(e)s à » : sans « qui », « que », « dont », « par »,
    -- « avec », « des », « de l' », « d'un », « n'est »… et sans autre nom propre que « PME ».
    left join lateral (
      select m.grp is not null and (btrim(m.grp) = ''
        or (btrim(m.grp) ~ '^une?\s+[a-z-]+(\s+[a-z-]+){0,3}$'
          and regexp_replace(btrim(m.grp), '^une?\s+', '') !~ '\m(qui|que|dont|par|avec|des|du|un|une|pas|ne|n|est|sont|chez|pour|selon|comme|clients?|voisins?|concurrente?s?|partenaires?)\M'
          and regexp_replace(substr(j.colle, m.debut, length(m.grp)), '\mPME\M', 'pme') !~ '\s[A-ZÀ-Ý]')) as ok
      from (select (regexp_match(j.colle_n, '\mnous\s+sommes\s+(.{0,60})(basee?s?|etablie?s?|installee?s?)\s+a\s*$'))[1] as grp,
                   regexp_instr(j.colle_n, '\mnous\s+sommes\s+(.{0,60})(basee?s?|etablie?s?|installee?s?)\s+a\s*$', 1, 1, 0, '', 1) as debut) m
      where j.zone = 'corps'
    ) t1 on true
    -- Ce qui précède « [,] basée à » sur la ligne (pre : tel quel, pre_n : sans accents ni majuscules).
    left join lateral (
      select left(j.colle, length(j.colle) - length(x.m[1])) as pre, left(j.colle_n, length(j.colle_n) - length(x.m[1])) as pre_n
      from (select regexp_match(j.colle_n, '(\s*,?\s*(basee?s?|etablie?s?|installee?s?)\s+a\s*)$') as m) x
      where j.zone = 'corps' and x.m is not null
    ) sx on true
    -- En début de phrase (« . ! ? » suivis d'un blanc et d'une majuscule), « Entreprise / Société / PME basée à », ou
    -- « Entreprise / Société / PME de <métier> basée à » (20261116220000 : le métier est un seul mot, aucun mot entre lui et
    -- « basée », et c'est un mot du nom de l'entreprise de la lettre, p_metier) ; et aucun autre nom propre dans la suite
    -- de la phrase que ceux de l'entreprise (p_noms).
    left join lateral (
      select m3 is not null
        and lower(translate(m3[2], 'ÉÈÊËÀÂÄÎÏÔÖÛÜÇéèêëàâäîïôöûüç’', 'eeeeaaaiioouuceeeeaaaiioouuc''')) in ('entreprise', 'societe', 'pme')
        and (m3[4] is null or (char_length(m3[4]) >= 4
          and (' ' || regexp_replace(lower(translate(coalesce(p_metier, ''), 'ÉÈÊËÀÂÄÎÏÔÖÛÜÇéèêëàâäîïôöûüç’', 'eeeeaaaiioouuceeeeaaaiioouuc''')), '[^a-z0-9-]+', ' ', 'g') || ' ') like '% ' || lower(translate(m3[4], 'ÉÈÊËÀÂÄÎÏÔÖÛÜÇéèêëàâäîïôöûüç’', 'eeeeaaaiioouuceeeeaaaiioouuc''')) || ' %'))
        and not exists (
          select 1 from regexp_split_to_table(coalesce(j.apres, ''), '\s+') as w(mot)
          where regexp_replace(w.mot, '[^[:alnum:]À-ÿ-]', '', 'g') ~ '^[A-ZÀ-Ý]'
            and not exists (select 1 from unnest(coalesce(p_noms, '{}'::text[])) as n(nom)
                            where strpos(lower(translate(n.nom, 'ÉÈÊËÀÂÄÎÏÔÖÛÜÇéèêëàâäîïôöûüç’', 'eeeeaaaiioouuceeeeaaaiioouuc''')), lower(translate(regexp_replace(w.mot, '[^[:alnum:]À-ÿ-]', '', 'g'), 'ÉÈÊËÀÂÄÎÏÔÖÛÜÇéèêëàâäîïôöûüç’', 'eeeeaaaiioouuceeeeaaaiioouuc'''))) > 0)) as ok
      from (select regexp_match(sx.pre, '(^\s*|[.!?]\s+)([A-ZÀ-ÝÉ][^\s,]*)(\s+(?:de|d[''’])\s*([^\s,]+))?$') as m3) y
      where sx.pre is not null
    ) t3 on true
    -- En début de phrase, « <nom de l'entreprise de la lettre>[,] basée à » (p_noms).
    left join lateral (
      select exists (select 1 from unnest(coalesce(p_noms, '{}'::text[])) as n(nom)
        where char_length(btrim(n.nom)) >= 3
          and right(sx.pre_n, char_length(btrim(n.nom))) = lower(translate(btrim(n.nom), 'ÉÈÊËÀÂÄÎÏÔÖÛÜÇéèêëàâäîïôöûüç’', 'eeeeaaaiioouuceeeeaaaiioouuc'''))
          and left(sx.pre, length(sx.pre) - char_length(btrim(n.nom))) ~ '(^\s*|[.!?]\s+)$') as ok
      where sx.pre is not null
    ) t4 on true
  )
  select l.champ, l.indice, l.rang,
    (row_number() over (order by l.ord_champ, l.indice nulls first, l.rang))::integer,
    l.jeton, l.libelle, l.contexte,
    case
      when l.zone = 'objet' then null
      -- Les libellés qui nomment l'entreprise : partout hors de l'objet.
      when l.lab in ('raison sociale', 'raison sociale de l''entreprise', 'nom de l''entreprise') then 'raison_sociale'
      when l.lab in ('nom du signataire', 'signataire') then 'signataire'
      when l.lab in ('fonction du signataire', 'titre du signataire') then 'fonction'
      when l.lab = 'telephone de l''entreprise' then 'telephone'
      when l.lab in ('e-mail de l''entreprise', 'email de l''entreprise') then 'email'
      when l.lab = 'localite de l''entreprise' then 'localite'
      when l.lab in ('adresse de l''entreprise', 'adresse postale de l''entreprise', 'localite et adresse de l''entreprise') then 'adresse'
      when l.lab in ('npa de l''entreprise', 'code postal de l''entreprise', 'numero postal de l''entreprise', 'npa et localite de l''entreprise',
                     'code postal et localite de l''entreprise', 'numero postal et localite de l''entreprise') then 'npa_localite'
      -- La signature : les libellés nus.
      when l.zone = 'signature' then case
        when l.lab in ('telephone', 'tel', 'tel.', 'numero de telephone')
          or (l.lab is null and l.contexte ~* '(t[ée]l[ée]phone|t[ée]l\.?)\s*:?\s*$') then 'telephone'
        when l.lab in ('e-mail', 'email', 'adresse e-mail', 'adresse email', 'courriel')
          or (l.lab is null and l.contexte ~* '(e-?mail|courriel)\s*:?\s*$') then 'email'
        when l.lab in ('localite', 'localite de base', 'ville') then 'localite'
        when l.lab in ('adresse', 'adresse postale', 'localite et adresse') then 'adresse'
        when l.lab in ('npa', 'code postal', 'numero postal', 'npa et localite', 'code postal et localite', 'numero postal et localite') then 'npa_localite'
        when l.lab = 'fonction' then 'fonction'
        when l.lab in ('nom de la societe', 'denomination') then 'raison_sociale'
        -- Un crochet sans libellé sous la formule de politesse : la signature entière.
        when l.lab is null and l.avant ~* '(salutations|cordialement)[^\n]{0,40}\n\s*$' then 'signature'
      end
      -- Le corps : la tournure collée au crochet, et un libellé nu de la même famille (ou aucun).
      when l.annonce = 'localite' and (l.lab is null or l.lab in ('localite', 'localite de base', 'ville')) then 'localite'
      when l.annonce = 'telephone' and (l.lab is null or l.lab in ('telephone', 'tel', 'tel.', 'numero de telephone')) then 'telephone'
      when l.annonce = 'email' and (l.lab is null or l.lab in ('e-mail', 'email', 'adresse e-mail', 'adresse email', 'courriel')) then 'email'
      when l.annonce = 'adresse' and (l.lab is null or l.lab in ('adresse', 'adresse postale')) then 'adresse'
    end,
    l.zone,
    case
      when p_kind = 'offre' then case when l.champ = 'questions' then 'questions' else 'dossier' end
      when p_canal = 'telephone' then 'appel'
      when p_canal = 'courrier' or l.champ in ('email_subject', 'email_body') then 'depart'
      else 'impression'
    end
  from liés l
  order by 4;
$function$;

CREATE OR REPLACE FUNCTION public.draft_holes(p_draft uuid DEFAULT NULL::uuid)
 RETURNS TABLE(draft_id uuid, company_id uuid, project_id uuid, champ text, indice integer, rang integer, ordre integer, jeton text, libelle text, contexte text, champ_fiche text, zone text, bloque text)
 LANGUAGE sql
 STABLE
AS $function$
  select d.id, d.company_id, d.project_id, h.champ, h.indice, h.rang, h.ordre, h.jeton, h.libelle, h.contexte, h.champ_fiche, h.zone, h.bloque
  from public.offer_drafts d
  join public.companies co on co.id = d.company_id
  -- 20261116190000 : les noms de l'entreprise ; 20261116220000 : son métier, un mot de son nom (nom, raison sociale, nom court).
  cross join lateral public.content_holes(d.content, d.kind, d.channel, array[co.name, co.short_name, co.legal_name], concat_ws(' ', co.name, co.legal_name, co.short_name)) h
  where d.status in ('brouillon', 'pret')
    -- 20261116100000 : une offre déposée n'a plus de trous à remplir.
    and d.depose_le is null
    and (p_draft is null or d.id = p_draft)
  order by d.id, h.ordre;
$function$;

drop function public.lettres_et_offres(uuid[]);
drop function public.draft_readiness(date, uuid);
CREATE FUNCTION public.draft_readiness(p_today date, p_draft uuid DEFAULT NULL::uuid)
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
$function$;
revoke execute on function public.draft_readiness(date, uuid) from public, anon;
grant execute on function public.draft_readiness(date, uuid) to authenticated, service_role;

CREATE FUNCTION public.lettres_et_offres(p_companies uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(famille text, famille_ordre integer, rang integer, draft_id uuid, project_id uuid, company_id uuid, nom_court text, commune text, titre_court text, kind text, canal text, urgence timestamp with time zone, prete boolean, trous integer, sans_destinataire boolean, fiche_manques integer, texte_vide boolean, manque text[], ouverte_le timestamp with time zone, envoi_non_confirme boolean, remise timestamp with time zone, dossier text, bordereau text, prix_postes integer, prix_sans_valeur integer, pieces_manquantes integer, pieces text[], questions_parties boolean, relance_le date, relance_proposee boolean, envoye_le timestamp with time zone, envoye_par text, depose_le timestamp with time zone, resultat text, relance_sorte text, passages_lettre integer, bordereau_raison text, relire_sorte text, partie_sorte text, quote_id uuid, carte_manques text[], devis_numero text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with jour as (select (now() at time zone 'Europe/Zurich')::date as j),
  entreprises as (
    select c.id, coalesce(c.short_name, c.name) as nom_court from public.companies c
    where c.is_active and (p_companies is null or c.id = any (p_companies)) and (select public.is_team_member())
  ),
  d as materialized (
    select o.*, e.nom_court, p.commune, p.kind as p_kind, p.inquiry_end, p.offer_deadline,
      public.titre_court(an.summary, p.commune) as titre_court,
      exists (select 1 from public.tri_decision_de(o.project_id, o.company_id) t where t.decision = 'garder') as garde,
      -- La fin du délai : la remise de l'offre, ou la fin du jour de fin d'enquête (minuit à Zurich, le lendemain).
      case when p.kind = 'appel_offres' then p.offer_deadline
        else (p.inquiry_end + 1)::timestamp at time zone 'Europe/Zurich' end as fin
    from public.offer_drafts o
    join entreprises e on e.id = o.company_id
    join public.projects p on p.id = o.project_id
    left join public.project_analyses an on an.project_id = o.project_id
  ),
  rd as materialized (
    select r.* from public.draft_readiness((select j from jour)) r where r.company_id in (select id from entreprises)
  ),
  lignes as (
    -- Est-elle partie ?
    select 'est_elle_partie'::text as famille, 2 as famille_ordre, d.id as draft_id,
      coalesce(case when coalesce(d.channel, 'email') = 'email' then d.ouverte_messagerie_le end, d.sent_at) as urgence,
      case when coalesce(d.channel, 'email') = 'email' then d.ouverte_messagerie_le end as ouverte_le,
      d.status = 'envoye' as envoi_non_confirme
    from d
    where d.kind = 'prise_de_contact' and d.outcome is distinct from 'pas_joint'
      and ((d.status in ('brouillon', 'pret') and d.ouverte_messagerie_le is not null and coalesce(d.channel, 'email') = 'email')
        or (d.status = 'envoye' and d.send_error is not distinct from 'Envoi en cours'))
    union all
    -- 20261116190000 : une relance réservée pour l'envoi (« Envoi en cours ») n'est pas partie : « Relance : est-elle partie ? ».
    select 'est_elle_partie', 2, d.id,
      (select min(f.sent_at) from public.follow_ups f where f.draft_id = d.id and f.status = 'envoye' and f.send_error = 'Envoi en cours'),
      null, true
    from d
    where exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'envoye' and f.send_error = 'Envoi en cours')
    union all
    -- Lettres à imprimer.
    select 'lettres_a_imprimer', 4, d.id, d.fin, null, false
    from d join rd on rd.draft_id = d.id
    where d.kind = 'prise_de_contact' and d.channel = 'courrier' and d.status = 'pret'
      and d.outcome is distinct from 'pas_joint'
      and rd.window_closed_on is null and not rd.common_message and d.garde
    union all
    -- Lettres à relire.
    select 'lettres_a_relire', 1, d.id, d.fin, null, false
    from d join rd on rd.draft_id = d.id
    where d.kind = 'prise_de_contact' and d.outcome is distinct from 'pas_joint'
      and (d.ouverte_messagerie_le is null or coalesce(d.channel, 'email') <> 'email')
      and not (d.channel = 'courrier' and d.status = 'pret')
      and rd.window_closed_on is null and not rd.common_message and d.garde
    union all
    -- Offres à préparer.
    select 'offres_a_preparer', 3, d.id, d.offer_deadline, null, false
    from d
    where d.kind = 'offre' and d.status <> 'ignore' and d.depose_le is null and d.offer_deadline > now() and d.garde
    union all
    -- À relancer aujourd'hui.
    select 'a_relancer', 5, d.id, coalesce(d.next_action_on::timestamp at time zone 'Europe/Zurich', d.sent_at, d.depose_le), null, false
    from d
    where ((d.status = 'envoye' and d.send_error is distinct from 'Envoi en cours') or d.depose_le is not null)
      and not d.group_member
      and (d.outcome is null or d.outcome not in ('gagne', 'perdu'))
      and (d.next_action_on <= (select j from jour)
        or exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'a_valider'))
      and not (d.kind = 'offre' and d.depose_le is null and d.offer_deadline > now() and d.garde)
      and not exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'envoye' and f.send_error = 'Envoi en cours')
    union all
    -- 20261116140000 : à rappeler (« Personne n'a répondu », outcome pas_joint) : la lettre n'est pas partie, le chantier
    -- reste gardé ; la date de rappel (next_action_on) est aujourd'hui ou passée, ou pas encore choisie.
    select 'a_relancer', 5, d.id, coalesce(d.next_action_on::timestamp at time zone 'Europe/Zurich', d.outcome_updated_at, d.updated_at), null, false
    from d
    where d.kind = 'prise_de_contact' and d.status in ('brouillon', 'pret') and d.outcome = 'pas_joint' and d.garde
      and (d.next_action_on is null or d.next_action_on <= (select j from jour))
  ),
  sortie as (
  select l.famille, l.famille_ordre,
    (row_number() over (partition by l.famille order by l.urgence nulls last, d.created_at, d.id))::integer,
    d.id, d.project_id, d.company_id, d.nom_court, d.commune, d.titre_court, d.kind, d.channel,
    l.urgence,
    rd.letter_ready, coalesce(rd.holes_depart, 0), coalesce(rd.missing_recipient, false), coalesce(rd.fiche_manques, 0),
    coalesce(rd.empty_text, false),
    case when rd.draft_id is not null then array_remove(array[
      case when rd.missing_recipient then 'destinataire' end,
      case when rd.empty_text and d.channel is distinct from 'telephone' then 'texte' end,
      case when rd.holes_depart > 0 then 'trous' end,
      case when rd.fiche_manques > 0 then 'fiche' end,
      -- 20261116220000 : « carte de l'entreprise à compléter ».
      case when cardinality(rd.carte_manques) > 0 then 'carte' end], null) end,
    l.ouverte_le, l.envoi_non_confirme,
    case when d.kind = 'offre' then d.offer_deadline end,
    case when d.kind = 'offre' then case td.status when 'done' then 'lu' when 'processing' then 'en_lecture' when 'error' then 'erreur'
      else 'a_deposer' end end,
    bo.etat,
    case when es.status = 'done' then jsonb_array_length(es.positions) end,
    case when es.status = 'done' then (select count(*)::integer from jsonb_array_elements(es.positions) x
                                       where coalesce(x ->> 'unit_price', '') = '') end,
    pc.n, pc.sortes,
    case when d.kind = 'offre' then d.status = 'envoye' end,
    case when l.famille = 'a_relancer' then d.next_action_on end,
    case when l.famille = 'a_relancer' then exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'a_valider') end,
    case when d.status = 'envoye' then d.sent_at end,
    case when d.status = 'envoye' then d.sent_via end,
    d.depose_le, d.outcome,
    case when l.famille = 'a_relancer' then case when d.outcome = 'pas_joint' and d.status in ('brouillon', 'pret') then 'rappel' else 'relance' end end,
    rd.holes_lettre,
    bo.raison,
    -- 20261116180000 : « Appel à préparer » (une lettre par téléphone) ou une lettre à relire.
    case when l.famille = 'lettres_a_relire' then case when d.channel = 'telephone' then 'appel' else 'lettre' end end,
    -- 20261116190000 : « Est-elle partie ? » d'une lettre ou d'une relance.
    case when l.famille = 'est_elle_partie' then
      case when d.kind = 'offre' or (d.status = 'envoye' and d.send_error is distinct from 'Envoi en cours') then 'relance' else 'lettre' end end,
    null::uuid,
    rd.carte_manques,
    null::text
  from lignes l
  join d on d.id = l.draft_id
  left join rd on rd.draft_id = d.id
  left join public.tender_dossiers td on td.project_id = d.project_id and d.kind = 'offre'
  left join public.estimates es on es.project_id = d.project_id and es.company_id = d.company_id and d.kind = 'offre'
  -- 20261116170000 : les séries de prix gardées du projet ; la retenue (la choisie, ou la seule) ; celle du chiffrage.
  -- 20261116210000 : n compte les séries lisibles seulement (t : toutes) ; la retenue : la choisie, sinon la seule lisible,
  -- sinon (aucune lisible) la plus récente, qui dit pourquoi elle ne se remplit pas.
  left join lateral (
    select (count(*) filter (where s.lisible))::integer as n, count(*)::integer as t
    from public.dossier_series s where s.project_id = d.project_id and d.kind = 'offre'
  ) sn on true
  left join lateral (
    select s.* from public.dossier_series s
    where s.project_id = d.project_id and d.kind = 'offre' and (s.choisie or (sn.n = 1 and s.lisible) or (sn.n = 0 and sn.t >= 1))
    order by s.choisie desc, s.lisible desc, s.deposee_le desc, s.id limit 1
  ) sc on true
  left join public.dossier_series se on se.id = es.serie_id
  -- 20261116210000 : une série lisible arrivée après celle du chiffrage (le patron n'a pas choisi celle-ci).
  left join lateral (
    select exists (select 1 from public.dossier_series s2
                   where s2.project_id = d.project_id and s2.lisible and s2.id <> se.id
                     -- 20261116220000 : après le choix de la série chiffrée (choisie_le), sinon après son dépôt.
                     and s2.deposee_le > case when se.choisie then coalesce(se.choisie_le, se.deposee_le) else se.deposee_le end) as plus_recente
  ) nv on se.id is not null
  -- L'état du bordereau, et pourquoi en clair.
  left join lateral (
    select x.etat, x.raison from (
      select case
        when d.kind <> 'offre' then null
        -- 20261116220000 : un chiffrage en cours depuis plus que le délai de la réservation s'est arrêté en route.
        when es.status = 'processing' and coalesce(es.reserve_le, es.updated_at) <= now() - public.chiffrage_delai() then 'a_relancer'
        when es.status = 'processing' then 'en_lecture'
        when es.status = 'error' then 'erreur'
        when es.status = 'done' and (es.lecture is null or es.source_empreinte is null) then 'a_relancer'
        when es.status = 'done' and se.id is null then 'a_relancer'
        when es.status = 'done' and se.empreinte <> es.source_empreinte then 'a_relancer'
        when es.status = 'done' and sc.id is not null and sc.id <> se.id then 'a_relancer'
        when es.status = 'done' and nv.plus_recente then 'a_choisir'
        when es.status = 'done' and not se.remplissable then 'non_remplissable'
        when es.status = 'done' then 'chiffre'
        when sn.n >= 2 and sc.id is null then 'a_choisir'
        when sc.id is not null and not sc.remplissable then 'non_remplissable'
        when sn.t = 0 and td.status = 'done' then 'aucun_fichier'
        else 'aucun'
      end as etat,
      case
        when d.kind <> 'offre' then null
        when es.status = 'processing' and coalesce(es.reserve_le, es.updated_at) <= now() - public.chiffrage_delai()
          then 'Le chiffrage s''est arrêté en route : relancez-le.'
        when es.status = 'processing' then 'Le chiffrage est en cours.'
        when es.status = 'error' then coalesce(nullif(btrim(es.error), ''), 'Le chiffrage a échoué : relancez-le.')
        when es.status = 'done' and (es.lecture is null or es.source_empreinte is null)
          then 'Chiffrage d''avant la lecture fidèle : relancez-le pour pouvoir remplir le bordereau.'
        when es.status = 'done' and se.id is null
          then case when es.source is null then 'Relancez le chiffrage de ce bordereau.'
            else 'La série de prix chiffrée n''est plus gardée : déposez-la de nouveau et relancez le chiffrage.' end
        when es.status = 'done' and se.empreinte <> es.source_empreinte
          then 'Le fichier gardé n''est pas celui qui a été chiffré : relancez le chiffrage.'
        when es.status = 'done' and sc.id is not null and sc.id <> se.id
          then 'Une autre série de prix a été choisie : relancez le chiffrage sur celle-ci.'
        when es.status = 'done' and nv.plus_recente
          then 'Une série de prix plus récente est arrivée : choisissez laquelle chiffrer.'
        when es.status = 'done' and not se.remplissable then se.raison
        when es.status = 'done' then null
        when sn.n >= 2 and sc.id is null then format('%s séries de prix dans le dossier : choisissez celle à chiffrer.', sn.n)
        when sc.id is not null and not sc.remplissable then sc.raison
        when sn.t = 0 and td.status = 'done' then 'Le dossier ne contient pas de série de prix : déposez-la à part.'
      end as raison
    ) x
  ) bo on true
  left join lateral (
    select count(*)::integer as n, array_agg(a.sorte order by a.ordre) as sortes
    from public.attestations_de(d.company_id, (d.offer_deadline at time zone 'Europe/Zurich')::date) a
    where l.famille = 'offres_a_preparer' and a.etat in ('manque', 'a_renouveler') and a.sorte in (select s.sorte from public.attestations_demandees() s)
  ) pc on l.famille = 'offres_a_preparer'
  )
  select * from sortie
  union all
  -- 20261116200000 : une relance de devis réservée (« Envoi en cours ») n'est pas partie : « Relance du devis : est-elle
  -- partie ? », dans la même famille, après les lettres (partie_sorte = 'relance_devis', quote_id rempli, draft_id vide).
  select 'est_elle_partie', 2,
    ((select count(*) from sortie s where s.famille = 'est_elle_partie') + row_number() over (order by f.sent_at, q.id))::integer,
    null, q.project_id, q.company_id, e.nom_court, p.commune, coalesce(nullif(btrim(q.title), ''), q.number), 'devis', 'email',
    f.sent_at, null, null, null, null, null, null, null, true,
    null, null, null, null, null, null, null, null, null, null, q.sent_at, 'email', null, q.outcome, null, null, null, null,
    -- 20261116220000 : le numéro du devis (« Relance du devis n° 2026-001 : est-elle partie ? »).
    'relance_devis', q.id, null::text[], nullif(btrim(q.number), '')
  from public.follow_ups f
  join public.quotes q on q.id = f.quote_id
  join entreprises e on e.id = q.company_id
  left join public.projects p on p.id = q.project_id
  where f.status = 'envoye' and f.send_error = 'Envoi en cours'
  order by 2, 3;
$function$;
revoke execute on function public.lettres_et_offres(uuid[]) from public, anon;
grant execute on function public.lettres_et_offres(uuid[]) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.chantiers_rail_partiel(p_companies uuid[], p_projets uuid[], p_groupe uuid, p_avances boolean, p_depuis timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(cle text, project_id uuid, quote_id uuid, etape text, hors_rail text, rang integer, sous_etat text, blocage text, company_ids uuid[], sorte text, canton text, commune text, titre text, architecte text, client text, echeance_type text, echeance_on date, echeance_at timestamp with time zone, inquiry_end date, offer_deadline timestamp with time zone, questions_on date, relance_on date, sent_via text, entre_le timestamp with time zone, trous integer, prix_manquants integer, liasse_regle text, tri text, a_rendre boolean, a_relire boolean, questions_a_envoyer boolean, en_attente_infos boolean, devis_a_envoyer boolean, devis_a_completer boolean, relance_a_faire boolean, listes text[], offre_gardee boolean, delai_offre_jour date, delai_offre_heure text, prochain_delai text, taille text, devis_numero text, devis_statut text, devis_ht numeric, devis_ttc numeric, devis_prix_manquants integer, lettre_id uuid, lettre_sorte text, manque_destinataire boolean, manque_fiche integer, manque_texte integer, message_client boolean, messages_clients integer, message_client_depuis timestamp with time zone, message_client_devis uuid, encore_a_trier boolean, encore_a_trier_pour uuid[], note_tri integer, fin_proche boolean, nouveau_du_matin boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
#variable_conflict use_column
declare
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_delai integer := public.rail_jours_delai_passe();
  -- 20261115240000 : « du matin » ne vaut que pour la collecte complète de ce matin, faite ; p_depuis le remplace (avis
  -- entrés depuis cet instant, quel que soit l'état de la collecte). Nul : aucun avis n'est « du matin ».
  v_collecte timestamptz := coalesce(p_depuis, (select c.debut from public.collecte_du_matin() c where c.etat = 'faite'));
  -- Chantiers lus (nul : tous) ; chantiers dont la file est lue (nul : tous).
  v_projets uuid[];
  v_file uuid[];
begin
  if p_groupe is not null then
    v_projets := '{}';
    v_file := '{}';
  elsif p_projets is not null then
    v_projets := p_projets;
    v_file := p_projets;
  elsif coalesce(p_avances, false) then
    v_file := array(
      select l.project_id from public.project_company_triage l
      union select d.project_id from public.offer_drafts d
      union select pc.project_id from public.project_contacts pc
      union select q.project_id from public.quotes q where q.project_id is not null
      union select p.id from public.projects p
        where public.rail_fin_suivie(p.kind, p.offer_deadline, p.inquiry_end, p.published_on, p.created_at) >= v_jour - 7
          and case when p.kind = 'appel_offres' then p.offer_deadline <= now()
            else public.rail_fin_suivie(p.kind, p.offer_deadline, p.inquiry_end, p.published_on, p.created_at) < v_jour end);
  end if;

  return query
  with
  actives as materialized (
    select c.id from public.companies c where c.is_active
  ),
  -- Décisions du Tri (une ligne par chantier et par entreprise, ou pour tout le chantier), lues une fois.
  lignes as materialized (
    select l.project_id, l.company_id, l.decision, l.cochees, l.liasse, l.decided_at from public.project_company_triage l
    where v_projets is null or l.project_id = any (v_projets)
  ),
  -- Nouveau, sans seuil : chaque avis ouvert et chaque entreprise active qui n'en a encore rien décidé (nouveaux_par_entreprise),
  -- lu une fois.
  file as materialized (
    select n.project_id, n.company_id, n.revenu, n.entre_le from public.nouveaux_par_entreprise n
    where v_file is null or n.project_id = any (v_file)
  ),
  -- Note sur 5 de chaque paire de la file (notes_par_entreprise, sans les raisons) : project_id = any descend dans la vue
  -- jusqu'aux seuls avis de la file.
  notes as materialized (
    select n.project_id, n.company_id, n.note
    from public.notes_par_entreprise n
    where n.project_id = any (array(select distinct f.project_id from file f))
  ),
  -- Délai fermé ces 7 derniers jours : un appel d'offres dès son heure limite passée (ce matin compris), une enquête le
  -- lendemain de sa fin suivie (rail_fin_suivie).
  fermes as materialized (
    select p.id, x.fin
    from public.projects p
    cross join lateral (select public.rail_fin_suivie(p.kind, p.offer_deadline, p.inquiry_end, p.published_on, p.created_at) as fin) x
    where x.fin >= v_jour - 7
      and case when p.kind = 'appel_offres' then p.offer_deadline <= now() else x.fin < v_jour end
      and (v_projets is null or p.id = any (v_projets))
  ),
  -- Décisions hors de la file, entreprise par entreprise : la ligne de l'entreprise ; sinon la ligne pour tout le chantier
  -- (ancien Tri, reprise), qui vaut pour chaque entreprise active sans ligne à elle (écarter, plus tard ; un « garder »
  -- seulement pour celles qu'il retenait : tri_decision_de). Une entreprise de la file (Nouveau : rien de décidé pour elle,
  -- ou « plus tard » revenu) n'a pas de paire de décision.
  decisions as materialized (
    select l.project_id, l.company_id, l.decision, l.liasse, l.decided_at
    from lignes l
    where l.company_id is not null
      and not exists (select 1 from file f where f.project_id = l.project_id and f.company_id = l.company_id)
    union all
    select l.project_id, a.id, l.decision, l.liasse, l.decided_at
    from lignes l
    cross join actives a
    where l.company_id is null
      and not exists (select 1 from lignes o where o.project_id = l.project_id and o.company_id = a.id)
      and not exists (select 1 from file f where f.project_id = l.project_id and f.company_id = a.id)
      and case
        when l.decision <> 'garder' then true
        when cardinality(l.cochees) > 0 then a.id = any (l.cochees)
        else public.tri_ancien_garde_pour(l.project_id, a.id)
      end
  ),
  a_valider as materialized (
    select f.draft_id, f.quote_id from public.follow_ups f where f.status = 'a_valider'
  ),
  -- 20261116200000 : les relances réservées (« Envoi en cours ») : pas parties, jamais « à relancer » tant que la marque
  -- est là (lettres_et_offres les met dans « Est-elle partie ? »).
  reservees as materialized (
    select f.draft_id, f.quote_id from public.follow_ups f where f.status = 'envoye' and f.send_error = 'Envoi en cours'
  ),
  readiness as materialized (
    select * from public.draft_readiness(v_jour) r where v_projets is null or r.project_id = any (v_projets)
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
    -- Nouveau : chaque paire de la file, quelle que soit sa note (0 compris) et quel que soit son délai. Plus de réserve, de
    -- groupe à mettre de côté en bloc ni de lot d'une autre entreprise : la note le dit, le patron décide.
    select
      f.project_id, null::uuid as quote_id, f.company_id,
      1 as rang, null::text as hors, 8 as hors_ordre, 1 as poids,
      case when f.revenu then 'revenu' else 'propose' end as sous_etat,
      null::text as blocage,
      f.entre_le,
      null::date as relance_on, null::text as sent_via, 0 as trous, 0 as prix_manquants,
      false as relire, false as questions, false as attente, false as a_envoyer, false as a_completer, false as relance,
      -- Lettre ou offre ouvrable (brouillon ou message commun pas parti) et ce qui lui manque.
      null::uuid as objet_id, null::text as objet_sorte, false as m_dest, 0 as m_fiche
    from file f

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
      -- « Lettre à préparer » seulement sans lettre de l'entreprise (brouillon ou message commun pas parti, ou envoi pas
      -- encore confirmé) : sinon c'est la lettre qui dit ce qui manque (une lettre prête n'a pas de blocage, celui-ci ne doit
      -- pas la recouvrir).
      case when d.decision = 'garder'
        and not exists (select 1 from readiness rd where rd.project_id = d.project_id and rd.company_id = d.company_id)
        and not exists (select 1 from public.offer_drafts od where od.project_id = d.project_id and od.company_id = d.company_id
                          and (od.status = 'envoye' or od.depose_le is not null))
        and not exists (select 1 from public.project_contacts pc where pc.project_id = d.project_id
                          and pc.status in ('preparation', 'pret', 'a_imprimer', 'erreur') and d.company_id = any (pc.company_ids))
        then 'lettre_a_preparer' end,
      d.decided_at,
      null, null, 0, 0, false, false, false, false, false, false, null, null, false, 0
    from decisions d
    cross join lateral (select d.company_id) as x(cid)
    -- 20261116140000 : la décision « garder » ne compte plus dès que l'entreprise a un envoi confirmé ou une offre déposée
    -- sur ce chantier : c'est son suivi qui dit l'étape (perdu : hors du rail pour elle seule, liste « perdu »).
    where not (d.decision = 'garder' and exists (
      select 1 from public.offer_drafts od
      where od.project_id = d.project_id and od.company_id = d.company_id
        and ((od.status = 'envoye' and od.send_error is distinct from 'Envoi en cours') or od.depose_le is not null)))

    union all
    -- Brouillons ouverts, hors message commun (le message commun décrit alors le chantier), seulement pour une entreprise
    -- qui a gardé le chantier (decisions : sa ligne, ou la ligne pour tout le chantier qui vaut pour elle). Un brouillon
    -- préparé d'office sans décision ne change plus l'étape : il reste (chantiers_page le montre dans brouillons).
    select
      r.project_id, null, r.company_id, 2, null, 0, 2,
      -- 20261116190000 : « Personne n'a répondu » (pas_joint) : un rappel à faire, à sa date (liste relances), pas à relire.
      case when od.kind = 'prise_de_contact' and od.outcome = 'pas_joint' then 'a_rappeler'
        when r.letter_ready then 'pret' when r.questions_ready and not coalesce(q.passees, false) then 'questions_pretes' else 'a_completer' end,
      case
        when r.window_closed_on is not null then 'delai_passe'
        when od.kind = 'prise_de_contact' and od.outcome = 'pas_joint' then null
        when r.kind = 'prise_de_contact' and r.missing_recipient then 'sans_destinataire'
        when r.holes_depart > 0 then 'infos_manquantes'
        -- 20261116220000 : la carte de l'entreprise (offre : sa fiche ; lettre : l'en-tête et la signature).
        when r.fiche_manques > 0 or cardinality(r.carte_manques) > 0 then 'fiche_incomplete'
        when not r.letter_ready then 'texte_vide'
      end,
      od.created_at,
      case when od.kind = 'prise_de_contact' and od.outcome = 'pas_joint' then od.next_action_on end, null, r.holes_depart, 0,
      r.letter_ready and od.outcome is distinct from 'pas_joint',
      r.kind = 'offre' and r.questions_ready and not coalesce(q.passees, false),
      not r.letter_ready and r.window_closed_on is null and od.outcome is distinct from 'pas_joint',
      false, false,
      od.kind = 'prise_de_contact' and od.outcome = 'pas_joint' and (od.next_action_on is null or od.next_action_on <= v_jour),
      r.draft_id, r.kind, r.kind = 'prise_de_contact' and r.missing_recipient, r.fiche_manques
    from readiness r
    join public.offer_drafts od on od.id = r.draft_id
    left join questions q on q.project_id = r.project_id
    where not r.common_message
      and exists (select 1 from decisions dg where dg.project_id = r.project_id and dg.company_id = r.company_id and dg.decision = 'garder')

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
        (select coalesce(sum((select least(count(*), 200) from regexp_matches(t.texte, '(\[[^\[\]\n]{0,200}\]?)(\(?)', 'g') as x(m) where not ((case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~ '^\s*$' or (right(x.m[1], 1) = ']' and ((case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~ '^\s*(…|\.\.\.)\s*$' or (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~* '^\s*sic\s*!?\s*$' or (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~ '^\s*[0-9]+(\s*[,;–-]\s*[0-9]+)*\s*$' or (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~* '^\s*essai\s*$' or (x.m[2] = '(' and (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) !~* '^\s*[àaÀA]\s+compl[éeÉE]ter')))))), 0)::int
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
                  where od.project_id = pc.project_id and od.company_id = x.cid and od.status = 'envoye'
                    and od.send_error is distinct from 'Envoi en cours'))
      and (v_projets is null or pc.project_id = any (v_projets))

    union all
    -- Envois (brouillon seul ou ligne d'un message commun) : le suivi dit l'étape. La relance d'un message commun est sur
    -- sa ligne signataire ; elle vaut pour toutes ses entreprises. Un envoi pas encore confirmé (status « envoye » marqué
    -- « Envoi en cours » par src/offers/send.ts) ne compte pas : l'entreprise reste à l'étape d'avant.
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
            or exists (select 1 from a_valider v where v.draft_id = d.id or v.draft_id = lead.id))
          and not exists (select 1 from reservees rv where rv.draft_id = d.id or rv.draft_id = lead.id) as relance
    ) s
    where d.status = 'envoye' and d.send_error is distinct from 'Envoi en cours'
      and (v_projets is null or d.project_id = any (v_projets))

    union all
    -- 20261116100000 : offre déposée (offer_drafts.depose_le, offre_deposer) : Devis pour l'entreprise qui l'a déposée, en
    -- attendant la réponse, que son e-mail (les questions à l'adjudicateur) soit parti ou non ; gagnée : Signé ; perdue :
    -- hors du rail. Le suivi (next_action_on) dit la relance. Retirer le dépôt (offre_retirer_depot) la remet où elle
    -- était : cette ligne disparaît, les autres n'ont pas changé.
    select
      d.project_id, null, d.company_id,
      case d.outcome when 'gagne' then 5 when 'perdu' then 0 else 4 end,
      case when d.outcome = 'perdu' then 'perdu' end,
      1, 3,
      case d.outcome when 'gagne' then 'gagne' when 'perdu' then 'perdu' else 'offre_deposee' end,
      case when (d.outcome is null or d.outcome not in ('gagne', 'perdu')) and d.next_action_on <= v_jour then 'relance_due' end,
      case when d.outcome in ('gagne', 'perdu') then coalesce(d.outcome_updated_at, d.depose_le) else d.depose_le end,
      case when d.outcome is null or d.outcome not in ('gagne', 'perdu') then d.next_action_on end,
      d.depose_par, 0, 0,
      false, false, false, false, false,
      (d.outcome is null or d.outcome not in ('gagne', 'perdu')) and d.next_action_on <= v_jour,
      null, null, false, 0
    from public.offer_drafts d
    where d.depose_le is not null
      and (v_projets is null or d.project_id = any (v_projets))

    union all
    -- Envoi pas encore confirmé (« Envoi en cours ») : pas Contacté ; l'envoi est un geste validé par une personne, le
    -- chantier reste donc Gardé (sous-état envoi_en_cours, la lettre à ouvrir), même sans décision du Tri. Il n'est plus
    -- dans la file : ni Nouveau, ni visé par le geste en bloc.
    select d.project_id, null, d.company_id, 2, null, 0, 2, 'envoi_en_cours', null, d.updated_at, null, null, 0, 0,
      false, false, false, false, false, false, d.id, d.kind, false, 0
    from public.offer_drafts d
    where d.status = 'envoye' and d.send_error is not distinct from 'Envoi en cours'
      and (v_projets is null or d.project_id = any (v_projets))

    union all
    -- Brouillons écartés : hors du rail, seulement s'il n'y a rien d'autre.
    select d.project_id, null, d.company_id, 0, 'ecarte', 10, 0, 'ecarte', null, d.updated_at, null, null, 0, 0,
      false, false, false, false, false, false, null, null, false, 0
    from public.offer_drafts d
    where d.status = 'ignore'
      and (v_projets is null or d.project_id = any (v_projets))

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
          and (q.next_action_on <= v_jour or exists (select 1 from a_valider v where v.quote_id = q.id))
          and not exists (select 1 from reservees rv where rv.quote_id = q.id) as relance
    ) g
    where (p_groupe is null and (v_projets is null or q.project_id = any (v_projets)))
      or (p_groupe is not null and q.project_id is null and coalesce(q.group_id, q.id) = p_groupe)

    union all
    -- Fermés ces 7 derniers jours sans décision pour l'entreprise, pour chaque entreprise active (tout avis était Nouveau
    -- pour toutes, quelle que soit sa note) dont rien d'autre ne décrit le chantier : ni décision (la sienne ou l'ancienne
    -- pour tout le chantier qui vaut pour elle : decisions), ni message commun, ni envoi, ni devis à elle. Une lettre
    -- préparée d'office sans décision ne l'empêche pas : le chantier est clos pour elle, la lettre est sur la page du
    -- chantier.
    select f.id, null, x.cid, 0, 'clos', 7, 0, 'clos', null,
      case when p.kind = 'appel_offres' then p.offer_deadline else f.fin::timestamp at time zone 'Europe/Zurich' end,
      null, null, 0, 0, false, false, false, false, false, false, null, null, false, 0
    from fermes f
    join public.projects p on p.id = f.id
    cross join actives x(cid)
    where not exists (select 1 from decisions d where d.project_id = f.id and d.company_id = x.cid)
      and not exists (select 1 from file fi where fi.project_id = f.id and fi.company_id = x.cid)
      and not exists (select 1 from public.project_contacts pc where pc.project_id = f.id and pc.status <> 'ignore'
                        and x.cid = any (pc.company_ids))
      and not exists (select 1 from public.offer_drafts d where d.project_id = f.id and d.company_id = x.cid and d.status = 'envoye')
      and not exists (select 1 from public.quotes q where q.project_id = f.id and q.company_id = x.cid)
  ),
  -- Clé du chantier (le projet, sinon le devis ou son groupe), choix d'entreprises, et entreprises inactives : rien à faire
  -- pour elles (leurs paires Gardé sont ignorées, leurs drapeaux et blocages éteints).
  cles as (
    select
      case when pa.project_id is not null then 'p:' || pa.project_id
        else 'q:' || coalesce((select q.group_id from public.quotes q where q.id = pa.quote_id), pa.quote_id) end as cle,
      pa.*,
      pa.company_id is null or exists (select 1 from actives a where a.id = pa.company_id) as actif,
      nt.note
    from paires pa
    left join notes nt on pa.rang = 1 and nt.project_id = pa.project_id and nt.company_id = pa.company_id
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
      -- Un envoi pas encore confirmé d'une entreprise active choisie : la ligne ne passe jamais en « Délai passé ».
      coalesce(bool_or(c.sous_etat = 'envoi_en_cours' and c.actif), false) as envoi_en_cours,
      -- La lettre ou l'offre à ouvrir : celle de l'entreprise qui décrit la ligne, à son étape (même règle que le blocage) ;
      -- ce qui lui manque vient de la même lettre.
      (array_agg(c.objet_id order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as lettre_id,
      (array_agg(c.objet_sorte order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as lettre_sorte,
      (array_agg(c.m_dest order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as m_dest,
      (array_agg(c.m_fiche order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as m_fiche,
      (array_agg(c.trous order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as m_texte,
      -- Entreprises actives choisies pour qui le chantier est encore Nouveau alors qu'il est plus loin pour une autre.
      coalesce(array_agg(distinct c.company_id) filter (where c.company_id is not null and c.actif and c.rang_ent = 1 and c.rang_max > 1),
        '{}'::uuid[]) as encore,
      -- Note du tri : la meilleure note parmi les entreprises actives choisies qui n'ont encore rien décidé (Nouveau pour
      -- elles) ; nulle quand toutes ont décidé.
      max(c.note) filter (where c.company_id is not null and c.actif and c.rang = 1 and c.rang_ent = 1) as note_tri
    from marquees c
    group by c.cle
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
      null::text as f_liasse_regle,
      p.created_at as p_created_at,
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
      d.rang = 2 and d.ferme and v_jour - d.fin_suivie > v_delai and (d.fenetre is not null or not d.lettre_ouverte)
        and not d.envoi_en_cours as expire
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
        when f.rang = 2 and f.ferme and not f.a_relire and not f.envoi_en_cours
          and (f.blocage is null or f.blocage = 'lettre_a_preparer') then 'delai_passe'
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
      case when f.rang > 1 and not f.expire then f.encore else '{}'::uuid[] end as r_encore,
      -- Note du tri : pour une ligne Nouveau, ou plus loin avec des entreprises encore à trier ; nulle sinon.
      case when not f.expire and (f.rang = 1 or (f.rang > 1 and cardinality(f.encore) > 0)) then f.note_tri end as r_note,
      -- Appel d'offres Nouveau ou Gardé dont le délai d'offre tombe d'ici 7 jours (offre pas partie, délai pas passé).
      not f.expire and f.rang in (1, 2) and f.p_kind = 'appel_offres' and f.p_offer_deadline > now()
        and f.fenetre <= v_jour + 7 as r_fin_proche,
      -- Nouveau arrivé depuis la collecte de ce matin, faite (collecte_du_matin), ou depuis p_depuis : avis créé par elle
      -- ou après.
      not f.expire and f.rang = 1 and v_collecte is not null and f.p_created_at >= v_collecte as r_du_matin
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
    s.r_encore,
    -- Lot 13 : note du tri (0 à 5), appel d'offres qui se termine d'ici 7 jours, arrivé depuis la dernière collecte.
    s.r_note,
    coalesce(s.r_fin_proche, false),
    coalesce(s.r_du_matin, false)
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

CREATE OR REPLACE FUNCTION public.day_counts(p_today date, p_company uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with midnight as (
    select p_today::timestamp at time zone 'Europe/Zurich' as at
  ),
  -- Portées : toutes les entreprises (x nul), puis l'entreprise choisie s'il y en a une.
  portees as (
    select null::uuid as x
    union all
    select p_company where p_company is not null
  ),
  -- Décisions du jour, lues une fois pour les deux portées.
  decidees as materialized (
    select t.project_id, t.liasse
    from public.project_triage t, midnight mi
    where t.decided_at >= mi.at
  ),
  -- Celles dont le chantier concerne l'entreprise (score de 2 ou plus) : la correspondance n'est calculée que pour ces
  -- chantiers (project_id = any descend dans project_matches jusqu'aux clés primaires). Vide sans entreprise.
  siens as materialized (
    select distinct m.project_id
    from public.project_matches m
    where p_company is not null and m.company_id = p_company and m.score >= 2
      and m.project_id = any (array(select d.project_id from decidees d))
  ),
  -- La liasse de chaque chantier est classée une fois, et non dans chacun des décomptes qui la lisent.
  file as materialized (
    select c.due_today, c.window_end, c.has_email, c.has_phone, c.has_architect_address, c.has_applicant_address,
      c.liasse_regle, c.company_ids
    from public.triage_classee c
  ),
  triage as (
    select
      po.x,
      count(c.due_today) filter (where c.due_today) as due,
      count(c.due_today) filter (where not c.due_today) as reserve,
      count(c.due_today) filter (where c.due_today and c.window_end between p_today and p_today + 2) as closing_2d,
      count(c.due_today) filter (where c.due_today and c.window_end = p_today) as closing_today,
      count(c.due_today) filter (
        where c.due_today and (c.has_email or c.has_phone or c.has_architect_address or c.has_applicant_address)
      ) as reachable,
      -- Liasses à viser (une réponse proposée) ; les installateurs restent dans la pile, signalés sur leur carte.
      count(c.due_today) filter (where c.liasse_regle in ('autre_metier', 'sans_contact')) as en_liasse,
      count(c.due_today) filter (where c.liasse_regle = 'autre_metier') as autre_metier,
      count(c.due_today) filter (where c.liasse_regle = 'installateur') as installateur,
      count(c.due_today) filter (where c.liasse_regle = 'sans_contact') as sans_contact
    from portees po
    left join file c on po.x is null or po.x = any (c.company_ids)
    group by po.x
  ),
  gestes as materialized (
    select g.kind, g.company_ids from public.day_gestures(p_today) g
  ),
  gestures as (
    select
      po.x,
      count(*) filter (where g.kind = 'client') as client,
      count(*) filter (where g.kind = 'signe') as signe,
      count(*) filter (where g.kind = 'relu') as relu,
      count(*) filter (where g.kind = 'suivi') as suivi,
      count(*) filter (where g.kind = 'sans_suite') as sans_suite,
      count(*) filter (where g.kind = 'part_non_envoyee') as part_non_envoyee,
      count(*) filter (where g.kind = 'devis_pret') as devis_pret,
      count(*) filter (where g.kind = 'offre_gardee') as offre_gardee
    from portees po
    left join gestes g on po.x is null or po.x = any (g.company_ids)
    group by po.x
  ),
  readiness as materialized (
    select * from public.draft_readiness(p_today)
  ),
  drafts as (
    select
      po.x,
      count(r.draft_id) filter (where r.sendable) as sendable,
      count(r.draft_id) filter (where not r.sendable) as blocked,
      count(r.draft_id) filter (where r.letter_ready) as letters_ready,
      count(r.draft_id) filter (where r.questions_ready and not r.letter_ready) as questions_ready,
      -- Trous des lettres qui peuvent encore partir : une fenêtre fermée ou un message commun ne se débloquent pas en
      -- remplissant des trous.
      -- 20261116190000 : les passages qui empêchent le départ (holes_depart), comme « prêtes » : une lettre n'est jamais
      -- comptée à la fois prête et avec trous.
      coalesce(sum(r.holes_depart) filter (where r.window_closed_on is null and not r.common_message), 0) as holes,
      count(r.draft_id) filter (where r.holes_depart > 0 and r.window_closed_on is null and not r.common_message) as with_holes
    from portees po
    left join readiness r on po.x is null or r.company_id = po.x
    group by po.x
  ),
  -- Trous de fiche que la feuille des entreprises remplira (même définition que v3.4), un par trou, avec l'entreprise de sa
  -- lettre : lettres qui peuvent encore partir, champ encore vide sur la fiche, seulement pour une entreprise à qui il
  -- manque l'un des quatre champs (une feuille remplie ne coûte plus rien).
  trous_fiche as materialized (
    select r.draft_id, r.company_id
    from readiness r
    join public.offer_drafts d on d.id = r.draft_id
    join public.companies co on co.id = r.company_id
    cross join lateral public.content_holes(d.content, d.kind, d.channel, array[co.name, co.short_name, co.legal_name], concat_ws(' ', co.name, co.legal_name, co.short_name)) h
    where r.window_closed_on is null
      and not r.common_message
      and (nullif(btrim(coalesce(co.phone, '')), '') is null or nullif(btrim(coalesce(co.email, '')), '') is null
        or nullif(btrim(coalesce(co.base_locality, '')), '') is null or nullif(btrim(coalesce(co.signatory_name, '')), '') is null)
      and case h.champ_fiche
        when 'telephone' then nullif(btrim(coalesce(co.phone, '')), '') is null
        when 'email' then nullif(btrim(coalesce(co.email, '')), '') is null
        when 'localite' then nullif(btrim(coalesce(co.base_locality, '')), '') is null
        when 'signataire' then nullif(btrim(coalesce(co.signatory_name, '')), '') is null
        when 'signature' then nullif(btrim(coalesce(co.signatory_name, '')), '') is null
          and nullif(btrim(coalesce(co.signature, '')), '') is null
        else false
      end
  ),
  fiche as (
    select po.x, count(t.draft_id) as holes, count(distinct t.draft_id) as drafts
    from portees po
    left join trous_fiche t on po.x is null or t.company_id = po.x
    group by po.x
  ),
  -- Messages communs et trous des textes que leur canal envoie (sentTexts de src/contacts/content.ts) : la lettre pour le
  -- courrier, le script pour le téléphone, sinon l'objet et l'e-mail.
  messages as materialized (
    select c.status, c.sent_at, c.company_ids, ch.trous
    from public.project_contacts c
    cross join lateral (
      select coalesce(sum((select least(count(*), 200) from regexp_matches(x.texte, '(\[[^\[\]\n]{0,200}\]?)(\(?)', 'g') as y(m) where not ((case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) ~ '^\s*$' or (right(y.m[1], 1) = ']' and ((case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) ~ '^\s*(…|\.\.\.)\s*$' or (case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) ~* '^\s*sic\s*!?\s*$' or (case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) ~ '^\s*[0-9]+(\s*[,;–-]\s*[0-9]+)*\s*$' or (case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) ~* '^\s*essai\s*$' or (y.m[2] = '(' and (case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) !~* '^\s*[àaÀA]\s+compl[éeÉE]ter')))))), 0)::int as trous
      from (
        select c.content ->> 'cover_letter' as texte where c.channel = 'courrier'
        union all select c.content ->> 'call_script' where c.channel = 'telephone'
        union all select c.content ->> 'email_subject' where c.channel is distinct from 'courrier' and c.channel is distinct from 'telephone'
        union all select c.content ->> 'email_body' where c.channel is distinct from 'courrier' and c.channel is distinct from 'telephone'
      ) x
      where x.texte is not null
    ) ch
  ),
  contacts as (
    select
      po.x,
      count(c.status) filter (where c.status in ('pret', 'a_imprimer')) as ready,
      count(c.status) filter (where c.status = 'a_imprimer') as letters,
      count(c.status) filter (where c.status = 'envoye' and c.sent_at >= m.at) as sent_today,
      count(c.status) filter (where c.status in ('pret', 'a_imprimer') and c.trous = 0) as ready_clean,
      coalesce(sum(c.trous) filter (where c.status in ('pret', 'a_imprimer')), 0) as holes,
      count(c.status) filter (where c.status in ('pret', 'a_imprimer') and c.trous > 0) as with_holes
    from portees po
    cross join midnight m
    left join messages c on po.x is null or po.x = any (c.company_ids)
    group by po.x
  ),
  companies as (
    select
      po.x,
      count(c.id) as active,
      -- Sens de v3.3 : 3 champs.
      count(c.id) filter (
        where coalesce(trim(c.signatory_name), '') = '' or coalesce(trim(c.phone), '') = '' or coalesce(trim(c.email), '') = ''
      ) as incomplete,
      -- Feuille des entreprises : 4 champs.
      count(c.id) filter (
        where coalesce(trim(c.signatory_name), '') = '' or coalesce(trim(c.phone), '') = '' or coalesce(trim(c.email), '') = ''
          or coalesce(trim(c.base_locality), '') = ''
      ) as sheet_incomplete
    from portees po
    left join public.companies c on c.is_active and (po.x is null or c.id = po.x)
    group by po.x
  ),
  -- Même règle que src/documents/expiring.ts : un document remplacé par un plus récent du même type n'est plus signalé.
  documents as (
    select po.x, count(d.id) as expiring
    from portees po
    left join public.company_documents d
      on (po.x is null or d.company_id = po.x)
      and d.expires_on <= p_today + 30
      and (
        d.doc_type = 'autre'
        or not exists (
          select 1
          from public.company_documents n
          where n.company_id = d.company_id and n.doc_type = d.doc_type and n.expires_on > d.expires_on
        )
      )
    group by po.x
  ),
  -- Relances à valider ou parties aujourd'hui, avec les entreprises de leur envoi (message commun compris) ou de leur devis.
  relances as materialized (
    select f.status, f.sent_at,
      case when f.quote_id is not null then array[q.company_id] else coalesce(pc.company_ids, array[d.company_id]) end as company_ids
    from public.follow_ups f
    cross join midnight m
    left join public.quotes q on q.id = f.quote_id
    left join public.offer_drafts d on d.id = f.draft_id
    left join public.project_contacts pc on pc.id = d.contact_id
    -- 20261116190000 : une relance réservée (« Envoi en cours ») n'est pas partie.
    where f.status = 'a_valider' or (f.sent_at >= m.at and f.send_error is distinct from 'Envoi en cours')
  ),
  suivis as (
    select
      po.x,
      count(f.status) filter (where f.status = 'a_valider') as to_validate,
      count(f.status) filter (where f.sent_at >= m.at) as sent_today
    from portees po
    cross join midnight m
    left join relances f on po.x is null or po.x = any (f.company_ids)
    group by po.x
  ),
  decisions as (
    select
      po.x,
      count(d.project_id) as decided_today,
      -- Décisions prises carte par carte (sans visa) : le Mètre et le lot de 20.
      count(d.project_id) filter (where d.liasse is null) as decided_cards_today
    from portees po
    left join decidees d on po.x is null or d.project_id in (select s.project_id from siens s)
    group by po.x
  ),
  envoyes as (
    select po.x, count(q.id) as quotes_sent
    from portees po
    cross join midnight m
    left join public.quotes q on q.sent_at >= m.at and (po.x is null or q.company_id = po.x)
    group by po.x
  ),
  objets as (
    select po.x, jsonb_build_object(
      'triage_due', t.due,
      'triage_reserve', t.reserve,
      'triage_closing_2d', t.closing_2d,
      'triage_reachable', t.reachable,
      'triage_decided_today', de.decided_today,
      'triage_missed_yesterday', public.triage_missed(p_today - 1, p_today - 1, po.x),
      'ready_contacts', c.ready,
      'letters_to_post', c.letters,
      'drafts_sendable', dr.sendable,
      'drafts_blocked', dr.blocked,
      'followups_to_validate', su.to_validate,
      'companies_active', co.active,
      'companies_incomplete', co.incomplete,
      'documents_expiring', doc.expiring,
      'g_client', g.client,
      'g_signe', g.signe,
      'g_relu', g.relu,
      'g_suivi', g.suivi,
      'g_sans_suite', g.sans_suite,
      'g_part_non_envoyee', g.part_non_envoyee,
      'g_devis_pret', g.devis_pret,
      'g_offre_gardee', g.offre_gardee,
      'done_contacts_sent', c.sent_today,
      'done_quotes_sent', en.quotes_sent,
      'done_followups_sent', su.sent_today,
      'triage_en_liasse', t.en_liasse,
      'triage_liasses', (t.autre_metier > 0)::int + (t.sans_contact > 0)::int,
      'triage_liasse_autre_metier', t.autre_metier,
      'triage_liasse_installateur', t.installateur,
      'triage_liasse_sans_contact', t.sans_contact,
      'triage_decided_cards_today', de.decided_cards_today,
      'triage_closing_today', t.closing_today,
      'drafts_letters_ready', dr.letters_ready,
      'drafts_questions_ready', dr.questions_ready,
      'drafts_holes', dr.holes,
      'drafts_with_holes', dr.with_holes,
      'profile_holes', fi.holes,
      'profile_holes_drafts', fi.drafts,
      'companies_sheet_incomplete', co.sheet_incomplete,
      'contacts_ready_clean', c.ready_clean,
      'contacts_holes', c.holes,
      'contacts_with_holes', c.with_holes
    ) as o
    from portees po
    join triage t on t.x is not distinct from po.x
    join gestures g on g.x is not distinct from po.x
    join drafts dr on dr.x is not distinct from po.x
    join fiche fi on fi.x is not distinct from po.x
    join contacts c on c.x is not distinct from po.x
    join companies co on co.x is not distinct from po.x
    join documents doc on doc.x is not distinct from po.x
    join suivis su on su.x is not distinct from po.x
    join decisions de on de.x is not distinct from po.x
    join envoyes en on en.x is not distinct from po.x
  )
  select case
    when p_company is null then (select o.o from objets o where o.x is null)
    else (select o.o from objets o where o.x = p_company) || jsonb_build_object('toutes', (select o.o from objets o where o.x is null))
  end;
$function$;
