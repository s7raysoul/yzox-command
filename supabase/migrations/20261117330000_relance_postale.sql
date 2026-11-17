-- Lot 4 « la lettre et l'offre » : la relance par la poste (décision du patron, 17.11.2026). Pour relancer une lettre postée
-- restée sans réponse, une deuxième lettre par la poste, écrite d'après un modèle court et fixe (le code, sans IA), relue
-- avant d'imprimer. Formes : maquettes/lot-4-lettres/formes-base.md, section 15.
--
--   - relances_postales : une table à part (pas follow_ups, que la tâche d'envoi des relances lit : une relance par la
--     poste ne part jamais seule) ; lue par l'équipe, écrite seulement par les fonctions ; le destinataire y est copié à
--     la préparation ; une seule en préparation par lettre ; une relance postée ne change plus (date de la lettre comprise).
--   - relance_postale_preparer, _modifier, _imprimee, _postee, _retirer : l'équipe ou le serveur ; « postée » est le seul
--     chemin vers « postee », un geste du patron ; les passages à compléter (relance_postale_trous, même règle que la
--     lettre) et un destinataire incomplet retiennent l'impression et « postée ».
--   - lettres_et_offres : la relance suit « à relancer » (pas prête), « à imprimer » (prête), « est-elle partie ? »
--     (imprimée) ; une colonne de plus à la fin, relance_postale_id ; relance_sorte (et partie_sorte) « relance_postale ».
--
-- Aucune donnée écrite. Peut partir avant le code : l'ancien code ne lit ni n'écrit la table et lit lettres_et_offres par
-- noms. Défaire : docs/defaire/20261117330000_relance_postale.sql.

create table public.relances_postales (
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null references public.offer_drafts (id) on delete cascade,
  rang integer not null check (rang >= 1),
  statut text not null default 'preparation' check (statut in ('preparation', 'postee')),
  objet text check (objet is null or char_length(objet) <= 300),
  texte text not null check (char_length(btrim(texte)) between 1 and 20000),
  -- Comme la lettre : « monsieur », « madame », ou rien.
  recipient_civilite text check (recipient_civilite is null or recipient_civilite in ('monsieur', 'madame')),
  recipient_name text,
  recipient_address text,
  date_lettre date,
  imprimee_le timestamptz,
  postee_le timestamptz,
  postee_par uuid references auth.users (id) on delete set null,
  prochaine_relance_le date,
  prepare_le timestamptz not null default now(),
  prepare_par uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (draft_id, rang),
  constraint relances_postales_postee_check check ((statut = 'postee') = (postee_le is not null)
    and (statut = 'preparation' or (date_lettre is not null and prochaine_relance_le is not null)))
);
create unique index relances_postales_une_en_preparation on public.relances_postales (draft_id) where statut = 'preparation';
comment on table public.relances_postales is
  'Relances par la poste d''une lettre postée (20261117330000) : écrites par les fonctions relance_postale_*, lues par l''équipe ; ne partent jamais seules.';
alter table public.relances_postales enable row level security;
create policy "Équipe : lecture des relances par la poste" on public.relances_postales
  for select to authenticated using ((select public.is_team_member()));
revoke all on public.relances_postales from anon;
revoke insert, update, delete, truncate, references, trigger on public.relances_postales from authenticated;

-- Une relance postée ne change plus : c'est ce qui est parti (son texte, son destinataire, sa date).
create function public.relances_postales_garde()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.statut = 'postee' then
    raise exception 'Cette relance est postée : elle ne change plus.' using errcode = '55000';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function public.relances_postales_garde() from public, anon, authenticated, service_role;
create trigger relances_postales_garde
  before update on public.relances_postales
  for each row execute function public.relances_postales_garde();

-- Les passages à compléter d'une relance en préparation : la même règle que la lettre (content_holes, canal courrier, avec
-- les noms et le métier de l'entreprise), sur l'objet et le texte.
create function public.relance_postale_trous(p_relance uuid default null)
returns table(relance_id uuid, draft_id uuid, company_id uuid, project_id uuid, champ text, indice integer, rang integer,
              ordre integer, jeton text, libelle text, contexte text, champ_fiche text, zone text, bloque text)
language sql
stable
set search_path = ''
as $$
  select r.id, d.id, d.company_id, d.project_id, h.champ, h.indice, h.rang, h.ordre, h.jeton, h.libelle, h.contexte,
    h.champ_fiche, h.zone, h.bloque
  from public.relances_postales r
  join public.offer_drafts d on d.id = r.draft_id
  join public.companies co on co.id = d.company_id
  cross join lateral public.content_holes(
    jsonb_build_object('cover_letter', concat_ws(E'\n', 'Objet : ' || nullif(btrim(r.objet), ''), r.texte)),
    'prise_de_contact', 'courrier', array[co.name, co.short_name, co.legal_name],
    concat_ws(' ', co.name, co.legal_name, co.short_name)) h
  where r.statut = 'preparation' and (p_relance is null or r.id = p_relance)
  order by r.id, h.ordre;
$$;
revoke execute on function public.relance_postale_trous(uuid) from public, anon;
grant execute on function public.relance_postale_trous(uuid) to authenticated, service_role;

-- Ce qui retient l'impression et « postée » : des passages, ou un destinataire incomplet (un nom et une adresse avec un NPA,
-- comme la lettre). Nul : rien. (Par son id, jamais par la ligne : une fonction qui prend la ligne serait une colonne pour l'API.)
create function public.relance_postale_manque(p_id uuid)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  p_relance public.relances_postales;
  v_n integer;
begin
  select * into p_relance from public.relances_postales r where r.id = p_id;
  v_n := (select count(*) from public.relance_postale_trous(p_id));
  if v_n > 0 then
    return format('Il reste %s passage%s à compléter : la relance ne s''imprime pas encore.', v_n, case when v_n > 1 then 's' else '' end);
  end if;
  if nullif(btrim(coalesce(p_relance.recipient_name, '')), '') is null or coalesce(p_relance.recipient_address, '') !~ '[1-9][0-9]{3}' then
    return 'Le destinataire est incomplet (un nom et une adresse avec un NPA) : la relance ne s''imprime pas encore.';
  end if;
  return null;
end;
$$;
revoke execute on function public.relance_postale_manque(uuid) from public, anon, authenticated, service_role;

create function public.relance_postale_equipe()
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not (coalesce((select public.is_team_member()), false) or (select auth.role()) = 'service_role') then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
end;
$$;
revoke execute on function public.relance_postale_equipe() from public, anon, authenticated, service_role;

-- Préparer la relance par la poste d'une lettre postée : le texte du modèle (le code), le destinataire copié de la lettre.
create function public.relance_postale_preparer(p_draft uuid, p_texte text, p_objet text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d public.offer_drafts;
  v_r public.relances_postales;
begin
  perform public.relance_postale_equipe();
  if p_texte is null or char_length(btrim(p_texte)) not between 1 and 20000
     or (p_objet is not null and char_length(p_objet) > 300) then
    raise exception 'relance_postale_preparer : un texte (1 à 20 000 caractères), un objet de 300 au plus' using errcode = '22023';
  end if;
  select * into v_d from public.offer_drafts d where d.id = p_draft for update;
  if not found then
    raise exception 'lettre introuvable' using errcode = 'P0002';
  end if;
  if v_d.kind <> 'prise_de_contact' or v_d.status <> 'envoye' or v_d.sent_via is distinct from 'courrier' or v_d.group_member then
    raise exception 'Cette lettre n''est pas partie par la poste : pas de relance par la poste.' using errcode = '55000';
  end if;
  if v_d.outcome in ('gagne', 'perdu') then
    raise exception 'Le suivi de cette lettre est terminé : pas de relance.' using errcode = '55000';
  end if;
  if exists (select 1 from public.relances_postales r where r.draft_id = p_draft and r.statut = 'preparation') then
    raise exception 'Une relance par la poste est déjà en préparation pour cette lettre.' using errcode = '55000';
  end if;
  insert into public.relances_postales (draft_id, rang, objet, texte, recipient_civilite, recipient_name, recipient_address, prepare_par)
  values (p_draft, coalesce((select max(r.rang) from public.relances_postales r where r.draft_id = p_draft), 0) + 1,
    nullif(btrim(p_objet), ''), p_texte, v_d.recipient_civilite, v_d.recipient_name, v_d.recipient_address, (select auth.uid()))
  returning * into v_r;
  return jsonb_build_object('id', v_r.id, 'draft', v_r.draft_id, 'rang', v_r.rang, 'statut', v_r.statut);
end;
$$;

-- Corriger une relance en préparation : texte, objet, destinataire (sur la relance seule). Un changement la remet « à imprimer ».
create function public.relance_postale_modifier(p_relance uuid, p_modifs jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r public.relances_postales;
  v_n public.relances_postales;
  k text;
begin
  perform public.relance_postale_equipe();
  if p_modifs is null or jsonb_typeof(p_modifs) <> 'object' or exists (
       select 1 from jsonb_each(p_modifs) e
       where e.key not in ('texte', 'objet', 'recipient_civilite', 'recipient_name', 'recipient_address')
          or jsonb_typeof(e.value) not in ('string', 'null')) then
    raise exception 'relance_postale_modifier : texte, objet, recipient_civilite, recipient_name, recipient_address (texte ou null)' using errcode = '22023';
  end if;
  select * into v_r from public.relances_postales r where r.id = p_relance for update;
  if not found then
    raise exception 'relance introuvable' using errcode = 'P0002';
  end if;
  if v_r.statut = 'postee' then
    raise exception 'Cette relance est postée : elle ne change plus.' using errcode = '55000';
  end if;
  v_n := v_r;
  foreach k in array array(select jsonb_object_keys(p_modifs)) loop
    case k
      when 'texte' then
        if char_length(btrim(coalesce(p_modifs ->> k, ''))) not between 1 and 20000 then
          raise exception 'relance_postale_modifier : le texte ne se vide pas (20 000 caractères au plus)' using errcode = '22023';
        end if;
        v_n.texte := p_modifs ->> k;
      when 'objet' then
        if char_length(coalesce(p_modifs ->> k, '')) > 300 then
          raise exception 'relance_postale_modifier : un objet de 300 caractères au plus' using errcode = '22023';
        end if;
        v_n.objet := nullif(btrim(p_modifs ->> k), '');
      when 'recipient_civilite' then v_n.recipient_civilite := nullif(btrim(p_modifs ->> k), '');
      when 'recipient_name' then v_n.recipient_name := nullif(btrim(p_modifs ->> k), '');
      when 'recipient_address' then v_n.recipient_address := nullif(btrim(p_modifs ->> k), '');
    end case;
  end loop;
  if (v_n.texte, v_n.objet, v_n.recipient_civilite, v_n.recipient_name, v_n.recipient_address)
     is distinct from (v_r.texte, v_r.objet, v_r.recipient_civilite, v_r.recipient_name, v_r.recipient_address) then
    update public.relances_postales r
    set texte = v_n.texte, objet = v_n.objet, recipient_civilite = v_n.recipient_civilite, recipient_name = v_n.recipient_name,
      recipient_address = v_n.recipient_address, imprimee_le = null
    where r.id = p_relance
    returning * into v_n;
  else
    v_n := v_r;
  end if;
  return jsonb_build_object('id', v_n.id, 'statut', v_n.statut, 'imprimee_le', v_n.imprimee_le);
end;
$$;

-- La route du PDF, juste avant de rendre le fichier : en préparation, l'impression notée (et la date de la lettre, aujourd'hui
-- à Zurich) ; postée, rien ne change (le PDF reprend la date figée).
create function public.relance_postale_imprimee(p_relance uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r public.relances_postales;
  v_manque text;
begin
  perform public.relance_postale_equipe();
  select * into v_r from public.relances_postales r where r.id = p_relance for update;
  if not found then
    raise exception 'relance introuvable' using errcode = 'P0002';
  end if;
  if v_r.statut = 'preparation' then
    v_manque := public.relance_postale_manque(v_r.id);
    if v_manque is not null then
      raise exception '%', v_manque using errcode = '55000';
    end if;
    update public.relances_postales r set imprimee_le = now(), date_lettre = (now() at time zone 'Europe/Zurich')::date
    where r.id = p_relance
    returning * into v_r;
  end if;
  return jsonb_build_object('id', v_r.id, 'statut', v_r.statut, 'date_lettre', v_r.date_lettre, 'imprimee_le', v_r.imprimee_le);
end;
$$;

-- « Oui, postée » : le seul chemin vers « postee », un geste du patron. La prochaine relance de la lettre : la date choisie
-- (de demain à 180 jours), sinon la règle d'une relance partie (7 jours) plus 3 pour la poste, un week-end avancé au lundi.
create function public.relance_postale_postee(p_relance uuid, p_prochaine date default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r public.relances_postales;
  v_manque text;
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_prochaine date;
begin
  perform public.relance_postale_equipe();
  if p_prochaine is not null and p_prochaine not between v_jour + 1 and v_jour + 180 then
    raise exception 'relance_postale_postee : une date de relance entre demain et dans 180 jours' using errcode = '22023';
  end if;
  select * into v_r from public.relances_postales r where r.id = p_relance for update;
  if not found then
    raise exception 'relance introuvable' using errcode = 'P0002';
  end if;
  if v_r.statut = 'postee' then
    raise exception 'Cette relance est déjà notée postée.' using errcode = '55000';
  end if;
  v_manque := public.relance_postale_manque(v_r.id);
  if v_manque is not null then
    raise exception '%', v_manque using errcode = '55000';
  end if;
  v_prochaine := coalesce(p_prochaine, v_jour + 10);
  if p_prochaine is null then
    v_prochaine := v_prochaine + case extract(isodow from v_prochaine) when 6 then 2 when 7 then 1 else 0 end;
  end if;
  update public.relances_postales r
  set statut = 'postee', postee_le = now(), postee_par = (select auth.uid()), date_lettre = coalesce(r.date_lettre, v_jour),
    prochaine_relance_le = v_prochaine
  where r.id = p_relance
  returning * into v_r;
  update public.offer_drafts d set next_action_on = v_prochaine where d.id = v_r.draft_id;
  return jsonb_build_object('id', v_r.id, 'postee_le', v_r.postee_le, 'date_lettre', v_r.date_lettre, 'prochaine_relance_le', v_r.prochaine_relance_le);
end;
$$;

-- Abandonner une relance en préparation (elle est supprimée) ; une relance postée reste.
create function public.relance_postale_retirer(p_relance uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r public.relances_postales;
begin
  perform public.relance_postale_equipe();
  select * into v_r from public.relances_postales r where r.id = p_relance for update;
  if not found then
    raise exception 'relance introuvable' using errcode = 'P0002';
  end if;
  if v_r.statut = 'postee' then
    raise exception 'Cette relance est postée : elle ne se retire plus.' using errcode = '55000';
  end if;
  delete from public.relances_postales r where r.id = p_relance;
  return jsonb_build_object('id', p_relance, 'retiree', true);
end;
$$;

revoke execute on function public.relance_postale_preparer(uuid, text, text) from public, anon;
revoke execute on function public.relance_postale_modifier(uuid, jsonb) from public, anon;
revoke execute on function public.relance_postale_imprimee(uuid) from public, anon;
revoke execute on function public.relance_postale_postee(uuid, date) from public, anon;
revoke execute on function public.relance_postale_retirer(uuid) from public, anon;
grant execute on function public.relance_postale_preparer(uuid, text, text) to authenticated, service_role;
grant execute on function public.relance_postale_modifier(uuid, jsonb) to authenticated, service_role;
grant execute on function public.relance_postale_imprimee(uuid) to authenticated, service_role;
grant execute on function public.relance_postale_postee(uuid, date) to authenticated, service_role;
grant execute on function public.relance_postale_retirer(uuid) to authenticated, service_role;

-- lettres_et_offres : la relance par la poste suit ses trois familles (le type rendu change : la fonction est remplacée).
drop function public.lettres_et_offres(uuid[]);
create function public.lettres_et_offres(p_companies uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(famille text, famille_ordre integer, rang integer, draft_id uuid, project_id uuid, company_id uuid, nom_court text, commune text, titre_court text, kind text, canal text, urgence timestamp with time zone, prete boolean, trous integer, sans_destinataire boolean, fiche_manques integer, texte_vide boolean, manque text[], ouverte_le timestamp with time zone, envoi_non_confirme boolean, remise timestamp with time zone, dossier text, bordereau text, prix_postes integer, prix_sans_valeur integer, pieces_manquantes integer, pieces text[], questions_parties boolean, relance_le date, relance_proposee boolean, envoye_le timestamp with time zone, envoye_par text, depose_le timestamp with time zone, resultat text, relance_sorte text, passages_lettre integer, bordereau_raison text, relire_sorte text, partie_sorte text, quote_id uuid, carte_manques text[], devis_numero text, bordereau_telecharge_le timestamp with time zone, bordereau_telecharge_prix integer, relance_postale_id uuid)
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
  -- 20261117330000 : la relance par la poste en préparation de chaque lettre (une au plus), ses passages à compléter (même
  -- règle que la lettre : relance_postale_trous) et son destinataire (un nom et une adresse avec un NPA). Prête : aucun des
  -- deux ne manque. Une lettre au suivi terminé (gagné, perdu) n'en montre aucune.
  rp as materialized (
    select x.*, x.trous = 0 and not x.sans_dest as prete
    from (
      select r.id, r.draft_id, r.prepare_le, r.imprimee_le,
        -- Sans crochet, aucun passage : content_holes n'est lu que pour les textes qui en ont.
        case when strpos(coalesce(r.objet, '') || r.texte, '[') = 0 then 0
          else (select count(*) from public.relance_postale_trous(r.id))::integer end as trous,
        (nullif(btrim(coalesce(r.recipient_name, '')), '') is null or coalesce(r.recipient_address, '') !~ '[1-9][0-9]{3}') as sans_dest
      from public.relances_postales r
      join d on d.id = r.draft_id
      where r.statut = 'preparation' and (d.outcome is null or d.outcome not in ('gagne', 'perdu'))
    ) x
  ),
  lignes as (
    -- Est-elle partie ?
    select 'est_elle_partie'::text as famille, 2 as famille_ordre, d.id as draft_id,
      coalesce(case when coalesce(d.channel, 'email') = 'email' then d.ouverte_messagerie_le end, d.sent_at) as urgence,
      case when coalesce(d.channel, 'email') = 'email' then d.ouverte_messagerie_le end as ouverte_le,
      d.status = 'envoye' as envoi_non_confirme, null::uuid as rp_id
    from d
    where d.kind = 'prise_de_contact' and d.outcome is distinct from 'pas_joint'
      and ((d.status in ('brouillon', 'pret') and d.ouverte_messagerie_le is not null and coalesce(d.channel, 'email') = 'email')
        or (d.status = 'envoye' and d.send_error is not distinct from 'Envoi en cours'))
    union all
    -- 20261116190000 : une relance réservée pour l'envoi (« Envoi en cours ») n'est pas partie : « Relance : est-elle partie ? ».
    select 'est_elle_partie', 2, d.id,
      (select min(f.sent_at) from public.follow_ups f where f.draft_id = d.id and f.status = 'envoye' and f.send_error = 'Envoi en cours'),
      null, true, null::uuid
    from d
    where exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'envoye' and f.send_error = 'Envoi en cours')
    union all
    -- Lettres à imprimer.
    select 'lettres_a_imprimer', 4, d.id, d.fin, null, false, null::uuid
    from d join rd on rd.draft_id = d.id
    where d.kind = 'prise_de_contact' and d.channel = 'courrier' and d.status = 'pret'
      and d.outcome is distinct from 'pas_joint'
      and rd.window_closed_on is null and not rd.common_message and d.garde
    union all
    -- Lettres à relire.
    select 'lettres_a_relire', 1, d.id, d.fin, null, false, null::uuid
    from d join rd on rd.draft_id = d.id
    where d.kind = 'prise_de_contact' and d.outcome is distinct from 'pas_joint'
      and (d.ouverte_messagerie_le is null or coalesce(d.channel, 'email') <> 'email')
      and not (d.channel = 'courrier' and d.status = 'pret')
      and rd.window_closed_on is null and not rd.common_message and d.garde
    union all
    -- Offres à préparer.
    select 'offres_a_preparer', 3, d.id, d.offer_deadline, null, false, null::uuid
    from d
    where d.kind = 'offre' and d.status <> 'ignore' and d.depose_le is null and d.offer_deadline > now() and d.garde
    union all
    -- À relancer aujourd'hui.
    select 'a_relancer', 5, d.id, coalesce(d.next_action_on::timestamp at time zone 'Europe/Zurich', d.sent_at, d.depose_le), null, false, null::uuid
    from d
    where ((d.status = 'envoye' and d.send_error is distinct from 'Envoi en cours') or d.depose_le is not null)
      and not d.group_member
      and (d.outcome is null or d.outcome not in ('gagne', 'perdu'))
      and (d.next_action_on <= (select j from jour)
        or exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'a_valider'))
      and not (d.kind = 'offre' and d.depose_le is null and d.offer_deadline > now() and d.garde)
      and not exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'envoye' and f.send_error = 'Envoi en cours')
      -- 20261117330000 : une lettre dont la relance par la poste est en préparation suit sa relance (lignes ci-dessous).
      and not exists (select 1 from rp where rp.draft_id = d.id)
    union all
    -- 20261116140000 : à rappeler (« Personne n'a répondu », outcome pas_joint) : la lettre n'est pas partie, le chantier
    -- reste gardé ; la date de rappel (next_action_on) est aujourd'hui ou passée, ou pas encore choisie.
    select 'a_relancer', 5, d.id, coalesce(d.next_action_on::timestamp at time zone 'Europe/Zurich', d.outcome_updated_at, d.updated_at), null, false, null::uuid
    from d
    where d.kind = 'prise_de_contact' and d.status in ('brouillon', 'pret') and d.outcome = 'pas_joint' and d.garde
      and (d.next_action_on is null or d.next_action_on <= (select j from jour))
    union all
    -- 20261117330000 : la relance par la poste suit trois familles : à relancer (pas prête : passages ou destinataire), à
    -- imprimer (prête, pas imprimée), est-elle partie ? (imprimée, pas encore notée postée). Jamais deux à la fois.
    select case when not rp.prete then 'a_relancer' when rp.imprimee_le is null then 'lettres_a_imprimer' else 'est_elle_partie' end,
      case when not rp.prete then 5 when rp.imprimee_le is null then 4 else 2 end,
      d.id, coalesce(rp.imprimee_le, rp.prepare_le), rp.imprimee_le, rp.imprimee_le is not null, rp.id
    from rp
    join d on d.id = rp.draft_id
    where not d.group_member
  ),
  sortie as (
  select l.famille, l.famille_ordre,
    (row_number() over (partition by l.famille order by l.urgence nulls last, d.created_at, d.id))::integer,
    d.id, d.project_id, d.company_id, d.nom_court, d.commune, d.titre_court, d.kind, d.channel,
    l.urgence,
    -- 20261117330000 : pour une relance par la poste, prête, passages et destinataire sont ceux de la relance.
    case when l.rp_id is not null then rp.prete else rd.letter_ready end,
    case when l.rp_id is not null then rp.trous else coalesce(rd.holes_depart, 0) end,
    case when l.rp_id is not null then rp.sans_dest else coalesce(rd.missing_recipient, false) end,
    case when l.rp_id is not null then 0 else coalesce(rd.fiche_manques, 0) end,
    case when l.rp_id is not null then false else coalesce(rd.empty_text, false) end,
    case when l.rp_id is not null then array_remove(array[
      case when rp.sans_dest then 'destinataire' end,
      case when rp.trous > 0 then 'trous' end], null)
    when rd.draft_id is not null then array_remove(array[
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
    case when l.rp_id is not null then 'relance_postale'
      when l.famille = 'a_relancer' then case when d.outcome = 'pas_joint' and d.status in ('brouillon', 'pret') then 'rappel' else 'relance' end end,
    case when l.rp_id is not null then rp.trous else rd.holes_lettre end,
    bo.raison,
    -- 20261116180000 : « Appel à préparer » (une lettre par téléphone) ou une lettre à relire.
    case when l.famille = 'lettres_a_relire' then case when d.channel = 'telephone' then 'appel' else 'lettre' end end,
    -- 20261116190000 : « Est-elle partie ? » d'une lettre ou d'une relance.
    case when l.famille = 'est_elle_partie' then
      case when l.rp_id is not null then 'relance_postale'
        when d.kind = 'offre' or (d.status = 'envoye' and d.send_error is distinct from 'Envoi en cours') then 'relance' else 'lettre' end end,
    null::uuid,
    rd.carte_manques,
    null::text,
    -- 20261117310000 : le dernier téléchargement du bordereau rempli (« Bordereau téléchargé le … · N prix »).
    case when d.kind = 'offre' then es.bordereau_telecharge_le end,
    case when d.kind = 'offre' then es.bordereau_telecharge_prix end,
    l.rp_id
  from lignes l
  join d on d.id = l.draft_id
  left join rd on rd.draft_id = d.id
  left join rp on rp.id = l.rp_id
  left join public.tender_dossiers td on td.project_id = d.project_id and d.kind = 'offre'
  left join public.estimates es on es.project_id = d.project_id and es.company_id = d.company_id and d.kind = 'offre'
  -- 20261116170000 : les séries de prix gardées du projet ; la retenue (la choisie, ou la seule) ; celle du chiffrage.
  -- 20261116210000 : n compte les séries lisibles seulement (t : toutes) ; la retenue : la choisie, sinon la seule lisible,
  -- sinon (aucune lisible) la plus récente, qui dit pourquoi elle ne se remplit pas.
  left join lateral (
    select (count(*) filter (where s.lisible))::integer as n, count(*)::integer as t
    from public.dossier_series s where s.project_id = d.project_id and d.kind = 'offre'
  ) sn on true
  -- 20261116250000 : le choix de l'entreprise de la ligne (dossier_series_choix), pas celui d'une autre entreprise du groupe.
  left join public.dossier_series_choix ch on ch.project_id = d.project_id and ch.company_id = d.company_id and d.kind = 'offre'
  left join lateral (
    select s.* from public.dossier_series s
    where s.project_id = d.project_id and d.kind = 'offre'
      and (s.id = ch.serie_id or (ch.serie_id is null and ((sn.n = 1 and s.lisible) or (sn.n = 0 and sn.t >= 1))))
    order by (s.id = ch.serie_id) desc nulls last, s.lisible desc, s.deposee_le desc, s.id limit 1
  ) sc on true
  left join public.dossier_series se on se.id = es.serie_id
  -- 20261116210000 : une série lisible arrivée après celle du chiffrage (le patron n'a pas choisi celle-ci).
  left join lateral (
    select exists (select 1 from public.dossier_series s2
                   where s2.project_id = d.project_id and s2.lisible and s2.id <> se.id
                     -- 20261116220000 : après le choix de la série chiffrée (choisie_le), sinon après son dépôt.
                     -- 20261116250000 : après le choix de l'entreprise, quand elle a choisi la série chiffrée.
                     and s2.deposee_le > case when ch.serie_id = se.id then ch.choisie_le else se.deposee_le end) as plus_recente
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
        -- 20261116240000 : une série lisible plus récente que celle du chiffrage attend (et aucune autre n'a été choisie) :
        -- à choisir, avant l'échec du dernier chiffrage (qui ne cache plus la série plus récente).
        when es.status = 'done' and nv.plus_recente and (sc.id is null or sc.id = se.id) then 'a_choisir'
        -- 20261116230000 : le dernier chiffrage a échoué (son message dans error), l'ancien reste affiché : un état à part.
        when es.status = 'done' and nullif(btrim(es.error), '') is not null then 'dernier_echec'
        when es.status = 'done' and (es.lecture is null or es.source_empreinte is null) then 'a_relancer'
        when es.status = 'done' and se.id is null then 'a_relancer'
        when es.status = 'done' and se.empreinte <> es.source_empreinte then 'a_relancer'
        when es.status = 'done' and sc.id is not null and sc.id <> se.id then 'a_relancer'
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
        when es.status = 'done' and nv.plus_recente and (sc.id is null or sc.id = se.id)
          then 'Une série de prix plus récente est arrivée : choisissez laquelle chiffrer.'
            || case when nullif(btrim(es.error), '') is not null then ' Le dernier chiffrage a échoué : ' || rtrim(regexp_replace(btrim(es.error), '^le dernier chiffrage a échoué\s*:\s*', '', 'i'), ' .') || '.' else '' end
        when es.status = 'done' and nullif(btrim(es.error), '') is not null
          -- La raison seule (le préfixe d'une ancienne ligne n'est pas répété), le nom de la série entre guillemets.
          then format('Le dernier chiffrage a échoué : %s. Le chiffrage affiché est celui de %s.',
            rtrim(regexp_replace(btrim(es.error), '^le dernier chiffrage a échoué\s*:\s*', '', 'i'), ' .'),
            coalesce('« ' || coalesce(se.name, nullif(btrim(es.file_name), '')) || ' »', 'la série d''avant'))
        when es.status = 'done' and (es.lecture is null or es.source_empreinte is null)
          then 'Chiffrage d''avant la lecture fidèle : relancez-le pour pouvoir remplir le bordereau.'
        when es.status = 'done' and se.id is null
          then case when es.source is null then 'Relancez le chiffrage de ce bordereau.'
            else 'La série de prix chiffrée n''est plus gardée : déposez-la de nouveau et relancez le chiffrage.' end
        when es.status = 'done' and se.empreinte <> es.source_empreinte
          then 'Le fichier gardé n''est pas celui qui a été chiffré : relancez le chiffrage.'
        when es.status = 'done' and sc.id is not null and sc.id <> se.id
          then 'Une autre série de prix a été choisie : relancez le chiffrage sur celle-ci.'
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
    'relance_devis', q.id, null::text[], nullif(btrim(q.number), ''), null::timestamptz, null::integer, null::uuid
  from public.follow_ups f
  join public.quotes q on q.id = f.quote_id
  join entreprises e on e.id = q.company_id
  left join public.projects p on p.id = q.project_id
  where f.status = 'envoye' and f.send_error = 'Envoi en cours'
  order by 2, 3;
$function$
;
revoke execute on function public.lettres_et_offres(uuid[]) from public, anon;
grant execute on function public.lettres_et_offres(uuid[]) to authenticated, service_role;
