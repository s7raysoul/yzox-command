-- Lot 4 « la lettre et l'offre » : corrections de la relecture finale (17.11.2026). Formes : maquettes/lot-4-lettres/
-- formes-base.md, section 15, « Corrections de la relecture finale du lot 4 ».
--
--   1, 7. Une lettre partie se réimprime comme elle est partie : offer_drafts.depart_appel et depart_politesse (écrites par
--      le code avec le départ, figées ensuite), lettre_imprimee_le (lettre_imprimee, la route du PDF) et depart_date_lettre
--      (posée par la base au départ : le jour de la dernière impression, sinon du départ) ; relances_postales.formule_appel
--      et formule_politesse (passées à relance_postale_imprimee, figées avec la relance postée).
--   2. relance_postale_postee exige l'impression (imprimee_le).
--   3. Suivi terminé : relance_postale_imprimee et _postee refusent ; la relance en préparation d'une lettre dont le suivi
--      passe à gagné ou perdu est annulée d'office (statut « annulee », annulee_le, annulee_raison).
--   4. Une relance postée ne se supprime pas, ni la lettre qui en porte une ; seule la suppression du chantier ou de
--      l'entreprise les emporte.
--   5. estimates.version (+1 à chaque changement, même règle que updated_at) ; bordereau_telecharge(p_estimate, p_prix,
--      p_version) garde la version du fichier (bordereau_telecharge_version) ; lettres_et_offres dit s'il est périmé.
--   6. dossier_series.company_id : une série ajoutée depuis l'offre d'une entreprise ne concerne qu'elle
--      (lettres_et_offres, serie_choisir).
--   + lettres_et_offres rend, sur les lignes de relance par la poste, relance_postale_numero (2 : la deuxième lettre…) et
--     derniere_lettre_le (la date de la dernière lettre partie).
--
-- Aucune donnée écrite (version : 1 pour les chiffrages existants). Peut partir avant le code : l'ancien code n'écrit ni ne
-- lit les colonnes nouvelles ; bordereau_telecharge et relance_postale_imprimee gardent leurs appels d'avant (paramètres
-- ajoutés à la fin, avec défaut) ; ce qui change pour lui : « postée » refuse une relance jamais imprimée, et une lettre
-- partie ne peut plus changer depart_*. Défaire : docs/defaire/20261117340000_relecture_lot_4.sql.

-- =====================================================================================================================
-- 1, 7. La lettre partie : sa mise en page et sa date.
alter table public.offer_drafts
  add column depart_appel text,
  add column depart_politesse text,
  add column lettre_imprimee_le timestamptz,
  add column depart_date_lettre date;
comment on column public.offer_drafts.depart_appel is
  'Formule d''appel telle que la lettre est partie (écrite par le code avec le départ ; figée ensuite ; nulle avant 20261117340000).';
comment on column public.offer_drafts.depart_politesse is
  'Formule de politesse telle que la lettre est partie (écrite par le code avec le départ ; figée ensuite).';
comment on column public.offer_drafts.lettre_imprimee_le is
  'Dernière impression du PDF d''une lettre par la poste avant son départ (lettre_imprimee).';
comment on column public.offer_drafts.depart_date_lettre is
  'Date imprimée sur la lettre partie : jour (Zurich) de la dernière impression avant le départ, sinon du départ ; posée par la base.';

create function public.offer_drafts_depart_garde()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_api boolean := current_user in ('authenticated', 'anon', 'service_role');
begin
  -- L'impression ne se note que par lettre_imprimee (un membre ne l'écrit pas à la main).
  if current_user in ('authenticated', 'anon')
     and ((tg_op = 'INSERT' and new.lettre_imprimee_le is not null)
       or (tg_op = 'UPDATE' and new.lettre_imprimee_le is distinct from old.lettre_imprimee_le)) then
    raise exception 'L''impression d''une lettre se note par lettre_imprimee.' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    if v_api then
      new.depart_date_lettre := case when new.status = 'envoye' then
        (coalesce(case when new.channel = 'courrier' then new.lettre_imprimee_le end, new.sent_at, now()) at time zone 'Europe/Zurich')::date end;
    end if;
    return new;
  end if;
  if old.status = 'envoye' and new.status = 'envoye' then
    -- Partie : sa mise en page et sa date ne changent plus (même pour le serveur ; les migrations le peuvent).
    if v_api and (new.depart_appel, new.depart_politesse, new.depart_date_lettre, new.lettre_imprimee_le)
                 is distinct from (old.depart_appel, old.depart_politesse, old.depart_date_lettre, old.lettre_imprimee_le) then
      raise exception 'Cette lettre est partie : sa mise en page et sa date ne changent plus.' using errcode = '55000';
    end if;
  elsif new.status = 'envoye' then
    -- Le départ : la date de la lettre, celle de la dernière impression (par la poste), sinon du départ.
    new.depart_date_lettre :=
      (coalesce(case when new.channel = 'courrier' then new.lettre_imprimee_le end, new.sent_at, now()) at time zone 'Europe/Zurich')::date;
  elsif v_api then
    -- Pas partie (ou plus partie) : pas de date de départ.
    new.depart_date_lettre := null;
  end if;
  return new;
end;
$$;
revoke execute on function public.offer_drafts_depart_garde() from public, anon, authenticated, service_role;
create trigger offer_drafts_depart_garde
  before insert or update on public.offer_drafts
  for each row execute function public.offer_drafts_depart_garde();

-- Une impression seule ne rend pas la lettre « touchée » (updated_at ne bouge pas).
create or replace function public.offer_drafts_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(current_setting('erigo.tri_rendre', true), '') <> 'on'
     -- 20261117340000 : sauf quand seule l'impression change (lettre_imprimee).
     and not (new.lettre_imprimee_le is distinct from old.lettre_imprimee_le
              and (to_jsonb(new) - 'lettre_imprimee_le' - 'updated_at') = (to_jsonb(old) - 'lettre_imprimee_le' - 'updated_at')) then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

-- Noter l'impression d'une lettre par la poste (la route du PDF, juste avant de rendre le fichier).
create function public.lettre_imprimee(p_draft uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d public.offer_drafts;
begin
  if not (coalesce((select public.is_team_member()), false) or (select auth.role()) = 'service_role') then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  select * into v_d from public.offer_drafts d where d.id = p_draft for update;
  if not found then
    raise exception 'lettre introuvable' using errcode = 'P0002';
  end if;
  -- Partie : rien ne change ; la date figée est rendue (le PDF la reprend).
  if v_d.status = 'envoye' then
    return jsonb_build_object('draft', v_d.id, 'imprimee_le', v_d.lettre_imprimee_le, 'date_lettre', v_d.depart_date_lettre);
  end if;
  if v_d.channel is distinct from 'courrier' then
    raise exception 'Cette lettre ne part pas par la poste.' using errcode = '55000';
  end if;
  update public.offer_drafts d set lettre_imprimee_le = now() where d.id = p_draft returning * into v_d;
  return jsonb_build_object('draft', v_d.id, 'imprimee_le', v_d.lettre_imprimee_le,
    'date_lettre', (v_d.lettre_imprimee_le at time zone 'Europe/Zurich')::date);
end;
$$;
revoke execute on function public.lettre_imprimee(uuid) from public, anon;
grant execute on function public.lettre_imprimee(uuid) to authenticated, service_role;

-- =====================================================================================================================
-- 1, 2, 3, 4. La deuxième lettre.
alter table public.relances_postales
  add column formule_appel text,
  add column formule_politesse text,
  add column annulee_le timestamptz,
  add column annulee_raison text check (annulee_raison is null or annulee_raison in ('suivi_termine')),
  drop constraint relances_postales_statut_check,
  add constraint relances_postales_statut_check check (statut in ('preparation', 'postee', 'annulee')),
  drop constraint relances_postales_postee_check,
  add constraint relances_postales_postee_check check ((statut = 'postee') = (postee_le is not null)
    and (statut <> 'postee' or (date_lettre is not null and prochaine_relance_le is not null))
    and (statut = 'annulee') = (annulee_le is not null and annulee_raison is not null));

-- Une relance postée ou annulée ne change plus.
create or replace function public.relances_postales_garde()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.statut = 'postee' then
    raise exception 'Cette relance est postée : elle ne change plus.' using errcode = '55000';
  end if;
  -- 20261117340000 : annulée d'office (suivi terminé), elle reste telle quelle.
  if old.statut = 'annulee' then
    raise exception 'Cette relance est annulée : le suivi de la lettre est terminé.' using errcode = '55000';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- 4. Une relance postée ne se supprime pas, sauf quand sa lettre part avec le chantier ou l'entreprise (la lettre n'existe
-- alors déjà plus : la suppression en cascade passe après elle).
create function public.relances_postales_suppression_garde()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.statut = 'postee' and exists (select 1 from public.offer_drafts d where d.id = old.draft_id) then
    raise exception 'Cette relance est postée : elle ne se supprime pas.' using errcode = '55000';
  end if;
  return old;
end;
$$;
revoke execute on function public.relances_postales_suppression_garde() from public, anon, authenticated, service_role;
create trigger relances_postales_suppression_garde
  before delete on public.relances_postales
  for each row execute function public.relances_postales_suppression_garde();

-- 4. Une lettre qui porte une relance postée ne se supprime pas, sauf avec son chantier ou son entreprise (ils n'existent
-- déjà plus quand la cascade arrive à la lettre).
create function public.offer_drafts_relance_garde()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.relances_postales r where r.draft_id = old.id and r.statut = 'postee')
     and exists (select 1 from public.projects p where p.id = old.project_id)
     and exists (select 1 from public.companies c where c.id = old.company_id) then
    raise exception 'Cette lettre porte une deuxième lettre postée : elle ne se supprime pas.' using errcode = '55000';
  end if;
  return old;
end;
$$;
revoke execute on function public.offer_drafts_relance_garde() from public, anon, authenticated, service_role;
create trigger offer_drafts_relance_garde
  before delete on public.offer_drafts
  for each row execute function public.offer_drafts_relance_garde();

-- 3. Le suivi passe à gagné ou perdu : la relance en préparation est annulée d'office (elle reste lisible).
create function public.offer_drafts_relance_annulee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.outcome in ('gagne', 'perdu') and new.outcome is distinct from old.outcome then
    update public.relances_postales r
    set statut = 'annulee', annulee_le = now(), annulee_raison = 'suivi_termine'
    where r.draft_id = new.id and r.statut = 'preparation';
  end if;
  return null;
end;
$$;
revoke execute on function public.offer_drafts_relance_annulee() from public, anon, authenticated, service_role;
create trigger offer_drafts_relance_annulee
  after update of outcome on public.offer_drafts
  for each row execute function public.offer_drafts_relance_annulee();

CREATE OR REPLACE FUNCTION public.relance_postale_modifier(p_relance uuid, p_modifs jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- 20261117340000 : une relance annulée (suivi terminé) ne change plus.
  if v_r.statut = 'annulee' then
    raise exception 'Cette relance est annulée : le suivi de la lettre est terminé.' using errcode = '55000';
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
$function$
;

-- L'impression (la route du PDF) : les formules imprimées ; refusée pour un suivi terminé ; deux paramètres de plus.
drop function public.relance_postale_imprimee(uuid);
create function public.relance_postale_imprimee(p_relance uuid, p_appel text default null, p_politesse text default null)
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
  if v_r.statut = 'annulee' then
    raise exception 'Cette relance est annulée : le suivi de la lettre est terminé.' using errcode = '55000';
  end if;
  if v_r.statut = 'preparation' then
    -- 20261117340000 : pas de deuxième lettre pour un suivi terminé (comme relance_postale_preparer).
    if exists (select 1 from public.offer_drafts d where d.id = v_r.draft_id and d.outcome in ('gagne', 'perdu')) then
      raise exception 'Le suivi de cette lettre est terminé : pas de relance.' using errcode = '55000';
    end if;
    v_manque := public.relance_postale_manque(v_r.id);
    if v_manque is not null then
      raise exception '%', v_manque using errcode = '55000';
    end if;
    update public.relances_postales r
    set imprimee_le = now(), date_lettre = (now() at time zone 'Europe/Zurich')::date,
      formule_appel = coalesce(nullif(btrim(p_appel), ''), r.formule_appel),
      formule_politesse = coalesce(nullif(btrim(p_politesse), ''), r.formule_politesse)
    where r.id = p_relance
    returning * into v_r;
  end if;
  return jsonb_build_object('id', v_r.id, 'statut', v_r.statut, 'date_lettre', v_r.date_lettre, 'imprimee_le', v_r.imprimee_le,
    'formule_appel', v_r.formule_appel, 'formule_politesse', v_r.formule_politesse);
end;
$$;
revoke execute on function public.relance_postale_imprimee(uuid, text, text) from public, anon;
grant execute on function public.relance_postale_imprimee(uuid, text, text) to authenticated, service_role;

-- « Oui, postée » : exige l'impression (le papier) et un suivi en cours.
create or replace function public.relance_postale_postee(p_relance uuid, p_prochaine date default null)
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
  if v_r.statut = 'annulee' then
    raise exception 'Cette relance est annulée : le suivi de la lettre est terminé.' using errcode = '55000';
  end if;
  -- 20261117340000 : pas de relance (ni de prochaine date) pour un suivi terminé.
  if exists (select 1 from public.offer_drafts d where d.id = v_r.draft_id and d.outcome in ('gagne', 'perdu')) then
    raise exception 'Le suivi de cette lettre est terminé : pas de relance.' using errcode = '55000';
  end if;
  v_manque := public.relance_postale_manque(v_r.id);
  if v_manque is not null then
    raise exception '%', v_manque using errcode = '55000';
  end if;
  -- 20261117340000 : ce qui part est ce qui a été imprimé (une correction depuis l'impression remet imprimee_le à nul).
  if v_r.imprimee_le is null then
    raise exception 'Imprimez-la d''abord : le texte a changé depuis l''impression.' using errcode = '55000';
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

-- =====================================================================================================================
-- 5. La version du chiffrage, et celle du bordereau téléchargé.
alter table public.estimates
  add column version integer not null default 1 check (version >= 1),
  add column bordereau_telecharge_version integer check (bordereau_telecharge_version is null or bordereau_telecharge_le is not null);
comment on column public.estimates.version is
  'Version du chiffrage : +1 à chaque changement (même règle que updated_at : ni la confirmation ni la trace du téléchargement).';
comment on column public.estimates.bordereau_telecharge_version is
  'Version du chiffrage d''où le dernier bordereau téléchargé a été fabriqué ; plus petite que version : périmé.';

create or replace function public.estimates_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  -- Le chiffrage lui-même (sans la confirmation, la trace du téléchargement, updated_at ni version) a-t-il changé ?
  v_change boolean := (to_jsonb(new) - 'confirmation' - 'bordereau_telecharge_le' - 'bordereau_telecharge_prix'
                         - 'bordereau_telecharge_version' - 'updated_at' - 'version')
                      is distinct from (to_jsonb(old) - 'confirmation' - 'bordereau_telecharge_le' - 'bordereau_telecharge_prix'
                         - 'bordereau_telecharge_version' - 'updated_at' - 'version');
begin
  -- updated_at : la règle d'avant (elle ne bouge pas quand seules la confirmation et la trace changent).
  if not v_change and (new.confirmation, new.bordereau_telecharge_le, new.bordereau_telecharge_prix, new.bordereau_telecharge_version)
       is distinct from (old.confirmation, old.bordereau_telecharge_le, old.bordereau_telecharge_prix, old.bordereau_telecharge_version) then
    new.updated_at := old.updated_at;
  else
    new.updated_at := now();
  end if;
  -- 20261117340000 : la version ne monte que quand le chiffrage change ; elle ne s'écrit pas à la main.
  new.version := old.version + case when v_change then 1 else 0 end;
  return new;
end;
$$;

create or replace function public.estimates_bordereau_garde()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon')
     and ((tg_op = 'INSERT' and (new.bordereau_telecharge_le is not null or new.bordereau_telecharge_prix is not null
                                 or new.bordereau_telecharge_version is not null))
       or (tg_op = 'UPDATE' and (new.bordereau_telecharge_le, new.bordereau_telecharge_prix, new.bordereau_telecharge_version)
                                is distinct from (old.bordereau_telecharge_le, old.bordereau_telecharge_prix, old.bordereau_telecharge_version))) then
    raise exception 'Le téléchargement du bordereau se note par bordereau_telecharge.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (new.lecture, new.serie_id, new.source_empreinte) is distinct from (old.lecture, old.serie_id, old.source_empreinte) then
    new.bordereau_telecharge_le := null;
    new.bordereau_telecharge_prix := null;
    new.bordereau_telecharge_version := null;
  end if;
  return new;
end;
$$;

-- bordereau_telecharge : la version lue au moment de fabriquer le fichier (nulle : celle en place) ; jamais refusé pour une
-- version d'avant (le fichier est parti) : il est dit périmé.
drop function public.bordereau_telecharge(uuid, integer);
create function public.bordereau_telecharge(p_estimate uuid, p_prix integer, p_version integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_e public.estimates;
  v_le timestamptz := now();
  v_version integer;
begin
  if not (coalesce((select public.is_team_member()), false) or (select auth.role()) = 'service_role') then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if p_prix is null or p_prix < 0 then
    raise exception 'bordereau_telecharge : un nombre de prix, 0 ou plus' using errcode = '22023';
  end if;
  if p_version is not null and p_version < 1 then
    raise exception 'bordereau_telecharge : une version de 1 ou plus' using errcode = '22023';
  end if;
  select * into v_e from public.estimates e where e.id = p_estimate for update;
  if not found then
    raise exception 'chiffrage introuvable' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.offer_drafts d where d.project_id = v_e.project_id and d.company_id = v_e.company_id
             and d.kind = 'offre' and d.depose_le is not null) then
    raise exception 'L''offre est déposée : son chiffrage ne se relance plus.' using errcode = '55000';
  end if;
  v_version := least(coalesce(p_version, v_e.version), v_e.version);
  update public.estimates e
  set bordereau_telecharge_le = v_le, bordereau_telecharge_prix = p_prix, bordereau_telecharge_version = v_version
  where e.id = p_estimate;
  return jsonb_build_object('estimate', p_estimate, 'telecharge_le', v_le, 'prix', p_prix, 'version', v_version,
    'perime', v_version < v_e.version);
end;
$$;
revoke execute on function public.bordereau_telecharge(uuid, integer, integer) from public, anon;
grant execute on function public.bordereau_telecharge(uuid, integer, integer) to authenticated, service_role;

-- =====================================================================================================================
-- 6. Une série ajoutée depuis l'offre d'une entreprise ne concerne qu'elle.
alter table public.dossier_series add column company_id uuid references public.companies (id) on delete cascade;
create index dossier_series_company_id_idx on public.dossier_series (company_id) where company_id is not null;
comment on column public.dossier_series.company_id is
  'Nulle : arrivée par le dossier du chantier, pour toutes les entreprises ; remplie : ajoutée depuis l''offre de cette entreprise, pour elle seule.';

CREATE OR REPLACE FUNCTION public.serie_choisir(p_project uuid, p_company uuid, p_serie uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_le timestamptz := now();
begin
  if not (coalesce((select public.is_team_member()), false) or (select auth.role()) = 'service_role') then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project)
     or not exists (select 1 from public.companies c where c.id = p_company and c.is_active) then
    raise exception 'chantier ou entreprise introuvable' using errcode = 'P0002';
  end if;
  -- 20261116260000 : le verrou de chiffrage_reserver (même clé, au même endroit : après les vérifications d'existence, avant
  -- toute lecture de l'offre ou du choix) : un choix ne passe plus entre la vérification et la réservation d'un chiffrage.
  perform pg_advisory_xact_lock(7314, hashtext(p_project::text || '/' || p_company::text));
  if exists (select 1 from public.offer_drafts d where d.project_id = p_project and d.company_id = p_company
             and d.kind = 'offre' and d.depose_le is not null) then
    raise exception 'L''offre est déposée : son chiffrage ne se relance plus.' using errcode = '55000';
  end if;
  if p_serie is null then
    delete from public.dossier_series_choix c where c.project_id = p_project and c.company_id = p_company;
    return jsonb_build_object('project', p_project, 'company', p_company, 'serie', null, 'retire', found);
  end if;
  -- 20261117340000 : une série ajoutée depuis l'offre d'une autre entreprise n'existe pas pour celle-ci.
  if not exists (select 1 from public.dossier_series s where s.id = p_serie and s.project_id = p_project
                 and (s.company_id is null or s.company_id = p_company)) then
    raise exception 'série introuvable pour ce chantier' using errcode = 'P0002';
  end if;
  -- 20261116260000 : seulement une série lisible (comme serieRetenuePour), et pour une entreprise qui a une offre sur ce
  -- chantier (le choix ne sert qu'à son offre). Retirer un choix (p_serie nul, plus haut) reste permis.
  if not exists (select 1 from public.dossier_series s where s.id = p_serie and s.lisible) then
    raise exception 'cette série ne se lit pas : elle ne peut pas être chiffrée' using errcode = '22023';
  end if;
  if not exists (select 1 from public.offer_drafts d where d.project_id = p_project and d.company_id = p_company and d.kind = 'offre') then
    raise exception 'offre introuvable pour cette entreprise sur ce chantier' using errcode = 'P0002';
  end if;
  insert into public.dossier_series_choix as c (project_id, company_id, serie_id, choisie_le, choisie_par)
  values (p_project, p_company, p_serie, v_le, (select auth.uid()))
  on conflict (project_id, company_id) do update
    set serie_id = excluded.serie_id, choisie_le = excluded.choisie_le, choisie_par = excluded.choisie_par;
  return jsonb_build_object('project', p_project, 'company', p_company, 'serie', p_serie, 'choisie_le', v_le);
end;
$function$
;

-- lettres_et_offres : les séries de l'entreprise de la ligne, le bordereau périmé (une colonne de plus : remplacée).
drop function public.lettres_et_offres(uuid[]);
create function public.lettres_et_offres(p_companies uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(famille text, famille_ordre integer, rang integer, draft_id uuid, project_id uuid, company_id uuid, nom_court text, commune text, titre_court text, kind text, canal text, urgence timestamp with time zone, prete boolean, trous integer, sans_destinataire boolean, fiche_manques integer, texte_vide boolean, manque text[], ouverte_le timestamp with time zone, envoi_non_confirme boolean, remise timestamp with time zone, dossier text, bordereau text, prix_postes integer, prix_sans_valeur integer, pieces_manquantes integer, pieces text[], questions_parties boolean, relance_le date, relance_proposee boolean, envoye_le timestamp with time zone, envoye_par text, depose_le timestamp with time zone, resultat text, relance_sorte text, passages_lettre integer, bordereau_raison text, relire_sorte text, partie_sorte text, quote_id uuid, carte_manques text[], devis_numero text, bordereau_telecharge_le timestamp with time zone, bordereau_telecharge_prix integer, relance_postale_id uuid, bordereau_telecharge_perime boolean, relance_postale_numero integer, derniere_lettre_le date)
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
        -- 20261117340000 : le numéro de la lettre (la première relance est la deuxième lettre) et la date de la dernière
        -- lettre partie (la lettre elle-même, ou la dernière relance postée), pour « Nous vous avons écrit le … ».
        r.rang + 1 as numero,
        greatest(coalesce(d.depart_date_lettre, (d.sent_at at time zone 'Europe/Zurich')::date),
          (select max(r2.date_lettre) from public.relances_postales r2 where r2.draft_id = r.draft_id and r2.statut = 'postee')) as derniere,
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
    l.rp_id,
    -- 20261117340000 : le dernier fichier téléchargé est d'une version d'avant du chiffrage (un prix changé depuis).
    case when d.kind = 'offre' and es.bordereau_telecharge_le is not null
      then coalesce(es.bordereau_telecharge_version < es.version, false) end,
    rp.numero,
    rp.derniere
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
      -- 20261117340000 : une série ajoutée depuis l'offre d'une autre entreprise ne compte pas pour celle-ci.
      and (s.company_id is null or s.company_id = d.company_id)
  ) sn on true
  -- 20261116250000 : le choix de l'entreprise de la ligne (dossier_series_choix), pas celui d'une autre entreprise du groupe.
  left join public.dossier_series_choix ch on ch.project_id = d.project_id and ch.company_id = d.company_id and d.kind = 'offre'
  left join lateral (
    select s.* from public.dossier_series s
    where s.project_id = d.project_id and d.kind = 'offre'
      and (s.company_id is null or s.company_id = d.company_id)
      and (s.id = ch.serie_id or (ch.serie_id is null and ((sn.n = 1 and s.lisible) or (sn.n = 0 and sn.t >= 1))))
    order by (s.id = ch.serie_id) desc nulls last, s.lisible desc, s.deposee_le desc, s.id limit 1
  ) sc on true
  left join public.dossier_series se on se.id = es.serie_id
  -- 20261116210000 : une série lisible arrivée après celle du chiffrage (le patron n'a pas choisi celle-ci).
  left join lateral (
    select exists (select 1 from public.dossier_series s2
                   where s2.project_id = d.project_id and s2.lisible and s2.id <> se.id
                     -- 20261117340000 : « plus récente » pour l'entreprise de la ligne seulement.
                     and (s2.company_id is null or s2.company_id = d.company_id)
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
    'relance_devis', q.id, null::text[], nullif(btrim(q.number), ''), null::timestamptz, null::integer, null::uuid, null::boolean, null::integer, null::date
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
