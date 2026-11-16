-- Lot 4 « la lettre et l'offre » : la carte de l'entreprise dans la lettre (demandes du développeur et du relecteur, côté
-- serveur de la lettre, branche decisions-par-entreprise).
--
--   - offer_drafts.recipient_civilite (monsieur, madame, ou rien) : la civilité saisie prime sur celle lue dans le nom.
--   - offer_drafts.repris_de_la_carte (tableau, vide par défaut) : la trace de ce que la carte de l'entreprise a rempli dans
--     la lettre, [{ champ, libelle, valeur, le }], écrite par le code à chaque report, lue par l'écran.
--   - content_holes et draft_holes rendent la zone de chaque trou (objet, corps, signature) et relient aussi à la carte de
--     l'entreprise les trous « raison sociale », « adresse », « numéro postal », « fonction du signataire » (champ_fiche :
--     raison_sociale, adresse, npa_localite, fonction ; mêmes noms que src/offers/carte-lettres.ts), mais seulement sur un
--     libellé sans équivoque ; un libellé qui peut désigner le chantier (« adresse », « numéro postal », « fonction »,
--     « ville ») seulement dans la signature. « l'adresse » sans libellé n'est plus prise pour un e-mail, sauf après
--     « joindre », « contacter » ou « écrire ». Le nombre de trous ne change pas.
--
-- Aucune donnée n'est écrite (colonnes nouvelles : vide, tableau vide). Défaire :
-- docs/defaire/20261116130000_carte_dans_la_lettre.sql.

alter table public.offer_drafts
  add column recipient_civilite text,
  add column repris_de_la_carte jsonb not null default '[]'::jsonb,
  add constraint offer_drafts_recipient_civilite_check check (recipient_civilite is null or recipient_civilite in ('monsieur', 'madame')),
  add constraint offer_drafts_repris_de_la_carte_check check (jsonb_typeof(repris_de_la_carte) = 'array');

comment on column public.offer_drafts.recipient_civilite is 'Civilité du destinataire (monsieur, madame ; vide : on ne sait pas). Prime sur celle lue dans le nom.';
comment on column public.offer_drafts.repris_de_la_carte is 'Ce que la carte de l''entreprise a rempli dans la lettre : [{ champ, libelle, valeur, le }] (écrit par le code à chaque report).';

drop function public.draft_holes(uuid);
drop function public.content_holes(jsonb, text, text);

CREATE FUNCTION public.content_holes(p_content jsonb, p_kind text, p_canal text DEFAULT NULL::text)
 RETURNS TABLE(champ text, indice integer, rang integer, ordre integer, jeton text, libelle text, contexte text, champ_fiche text, zone text)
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
      nullif(btrim((regexp_match(tr.jeton, '^\[\s*[àaÀA]\s+compl[éeÉE]ter\s*:?\s*([^\]\n]*)', 'i'))[1]), '') as libelle,
      -- 20261116130000 : où est le trou. objet : l'objet de l'e-mail, ou la ligne « Objet : » d'une lettre avant la formule
      -- d'appel (« Madame, Monsieur, », même sur la même ligne) ; signature : après la formule de politesse (cordialement, salutations…) ; corps : ailleurs (et tous les
      -- textes d'une offre). Les textes n'ont pas d'en-tête : l'application l'ajoute (src/offers/draft.ts).
      case
        when tr.champ = 'email_subject' then 'objet'
        when tr.champ in ('email_body', 'cover_letter')
          and substr(tr.texte, 1, tr.pos - 1) ~* '(cordialement|salutations|veuillez agr[ée]er|bien à vous|nos respectueuses|recevez[^.]{0,40}\mnos\M)'
          then 'signature'
        when tr.champ = 'cover_letter' and substr(tr.texte, 1, tr.pos - 1) ~* '^\s*objet\s*:'
          and substr(tr.texte, 1, tr.pos - 1) !~* '\m(madame|monsieur|mesdames|messieurs|bonjour)\s*,'
          then 'objet'
        else 'corps'
      end as zone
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
      when l.libelle ~* '^(t[ée]l[ée]phone|t[ée]l\.?|num[ée]ro de t[ée]l[ée]phone|t[ée]l[ée]phone de l[''’]entreprise)$'
        or (l.libelle is null and l.contexte ~* '((joindre|atteindre|appeler)\s+au|t[ée]l[ée]phone\s*:?|t[ée]l\.\s*:?)\s*$')
        then 'telephone'
      -- 20261116130000 : « l'adresse » seule ne dit pas e-mail (elle peut être postale) : seulement après « joindre »,
      -- « contacter », « écrire » dans la même phrase.
      when l.libelle ~* '^(e-?mail|adresse e-?mail|courriel|e-?mail de l[''’]entreprise)$'
        or (l.libelle is null and l.contexte ~* '(e-?mail|courriel)\s*(à|:)?\s*$')
        or (l.libelle is null and l.avant ~* '\m(joindre|joints?|jointes?|contacter|contactez|[ée]crire|[ée]crivez)\M[^.\n]{0,60}l[''’]adresse\s*$')
        then 'email'
      when l.libelle ~* '^(localit[ée]|localit[ée] de base|localit[ée] de l[''’]entreprise)$'
        or (l.libelle ~* '^ville$' and l.zone = 'signature')
        or (l.libelle is null and l.contexte ~* 'bas[ée]e?s?\s+à\s*$')
        then 'localite'
      when l.libelle ~* '^(nom du signataire|signataire)$'
        or (l.libelle is null and l.contexte ~* 'signataire\s*:?\s*$')
        then 'signataire'
      -- 20261116130000 : les autres champs de la carte de l'entreprise (mêmes noms que src/offers/carte-lettres.ts), sur le
      -- libellé exact et sans équivoque ; un libellé qui peut désigner le chantier (« adresse », « numéro postal »,
      -- « fonction », « ville », « nom de la société ») seulement dans la signature.
      when l.libelle ~* '^(raison sociale|raison sociale de l[''’]entreprise|nom de l[''’]entreprise)$'
        or (l.libelle ~* '^(nom de la soci[ée]t[ée]|d[ée]nomination)$' and l.zone = 'signature')
        then 'raison_sociale'
      when l.libelle ~* '^(adresse de l[''’]entreprise|adresse postale de l[''’]entreprise|localit[ée] et adresse de l[''’]entreprise)$'
        or (l.libelle ~* '^(adresse|adresse postale|localit[ée] et adresse)$' and l.zone = 'signature')
        then 'adresse'
      when l.libelle ~* '^(npa|code postal|num[ée]ro postal|npa et localit[ée]|code postal et localit[ée]|num[ée]ro postal et localit[ée])( de l[''’]entreprise)$'
        or (l.libelle ~* '^(npa|code postal|num[ée]ro postal|npa et localit[ée]|code postal et localit[ée]|num[ée]ro postal et localit[ée])$' and l.zone = 'signature')
        then 'npa_localite'
      when l.libelle ~* '^(fonction du signataire|titre du signataire)$'
        or (l.libelle ~* '^fonction$' and l.zone = 'signature')
        then 'fonction'
    end,
    l.zone
  from lus l
  order by 4;
$function$;

CREATE FUNCTION public.draft_holes(p_draft uuid DEFAULT NULL::uuid)
 RETURNS TABLE(draft_id uuid, company_id uuid, project_id uuid, champ text, indice integer, rang integer, ordre integer, jeton text, libelle text, contexte text, champ_fiche text, zone text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select d.id, d.company_id, d.project_id, h.champ, h.indice, h.rang, h.ordre, h.jeton, h.libelle, h.contexte, h.champ_fiche, h.zone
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
