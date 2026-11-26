-- Prix d'achat fournisseurs (20261128100000) : une liste à part, pour tout le groupe, des prix lus sur les factures, offres
-- et confirmations des fournisseurs. Jamais mélangée à la bibliothèque de prix : price_items n'est touchée en rien
-- (ni structure, ni lignes, ni déclencheurs, ni droits).
--
-- 1. public.prix_achat_documents : un document d'un fournisseur (facture, avoir, offre, confirmation de commande, autre),
--    tel qu'il a été déposé : fournisseur, type, numéro, version, date, monnaie, total hors TVA imprimé ; la somme des
--    lignes, l'écart et le verdict, calculés par la base ; l'explication (pourquoi « non lu », d'où vient un écart) ;
--    l'empreinte du fichier et son chemin dans le stockage ; qui l'a déposé et quand. Jamais le nom d'origine du fichier :
--    il porte souvent le nom d'un chantier ou d'un client, et toute l'équipe lit cette table (« nom_fichier » envoyé à la
--    fonction est ignoré). Pas de company_id obligatoire (les prix valent pour tout le groupe) ; l'entreprise acheteuse
--    peut être notée.
--    Trois règles d'unicité, parce que les vraies données (dossier du 26.11.2026) en ont besoin :
--      - l'empreinte du fichier (md5 ou sha-256) : un même fichier n'entre qu'une fois ; redéposé, il remplace sa lecture ;
--      - la clé du contenu (fournisseur, type, numéro, version, date, monnaie, total imprimé et lignes) : un autre fichier
--        au même contenu (téléchargé deux fois, « … (1).pdf ») n'est pas compté deux fois ;
--      - pour une facture ou un avoir, le fournisseur (sans accents ni majuscules), le type et le numéro, quand le numéro
--        existe : une même facture lue deux fois un peu différemment (une désignation, un complément) n'est pas comptée
--        deux fois. Les offres et les confirmations n'ont pas cette règle : le dossier en contient de même numéro, même
--        date et sans version, au contenu différent (une offre revue, une confirmation refaite) ; ce sont deux documents,
--        gardés tous les deux.
--    Ce que l'écran « Déposer des factures » demande (maquette validée par le patron le 26.11.2026) :
--      - compte : les prix du document comptent-ils ? Vrai d'eux-mêmes si le total est juste ; ou si le total diffère
--        mais que l'écart est expliqué par les lignes mises de côté : il y en a, chacune porte son montant imprimé, et
--        l'écart du document (total imprimé − somme des lignes lues) égale la somme de ces montants à 0,05 près. Faux dans
--        tous les autres cas (un écart que rien n'explique, une ligne de côté sans montant, un document non lu, un doute de
--        la lecture), jusqu'à « Garder quand même » (garde_par, garde_le). prix_achat_articles ne lit que les documents qui
--        comptent. (Une ligne de côté ne suffit pas : sinon une seule ligne illisible couperait le contrôle du total.)
--      - lignes_de_cote : les lignes mises de côté (illisibles ou incohérentes, jamais devinées), telles qu'imprimées :
--        [{ rang, texte, raison, montant (s'il se lit), etat : a_voir | laissee | saisie }] ; lignes_non_lues en est le
--        nombre (pour un document chargé avec le nombre seul, sans les lignes : rien n'explique l'écart).
--      - doute : quand les deux lectures de l'IA ne s'accordent pas sur la nature du document (une vente, autre chose qu'un
--        achat…), le texte du doute ; les prix ne comptent pas d'office, quel que soit le verdict, jusqu'à « Garder quand
--        même » ; le doute reste ensuite comme trace.
--      - a_regarder, tenue par la base : compte faux, ou une ligne de côté encore « a_voir ». L'écran lit les documents à
--        regarder par une lecture simple de la table (where a_regarder), index à l'appui.
-- 2. public.prix_achat_lignes : les lignes d'un document (cascade : le document retiré emporte ses lignes), dans l'ordre
--    du document (rang). Le contrôle de chaque ligne est enregistré avec elle : « exact », « écart expliqué », « sans objet »
--    (acompte : son montant est une part d'une base, pas quantité × prix). saisie_main : une ligne tapée par l'équipe à la
--    place d'une ligne mise de côté.
-- 3. public.prix_achat_enregistrer(p_document jsonb, p_lignes jsonb) : la seule porte d'écriture. Contrôle tout, puis écrit
--    le document et ses lignes dans la même transaction (une erreur : rien n'est écrit) :
--      - chaque ligne : montant = quantité × prix net par unité, à la tolérance d'arrondi près (un demi-centime, plus un
--        demi-dix-millième par unité de quantité : le prix par unité est tenu à 4 décimales). Une ligne hors tolérance
--        sans explication fait refuser tout le document (22023, la ligne et les deux nombres dans le message) ; avec une
--        explication (par exemple « quantité imprimée arrondie »), elle entre marquée « écart expliqué », et son écart est
--        gardé (colonne ecart). Rien n'entre en silence.
--      - chaque ligne qui donne un prix net : prix net par unité × « prix pour » (1, 100, 1000) = prix net, à 1 % près
--        (1 centime au moins). Sinon la ligne est refusée, sans explication possible : c'est un « prix pour 100 » mal
--        divisé, le prix par unité serait faux d'un facteur 100. Aucune des 468 lignes du dossier n'est refusée.
--      - les pourcentages : un rabais s'écrit toujours négatif (-25 pour 25 % de moins), une majoration toujours
--        positive ; un rabais positif ou une majoration négative est refusé (toutes les lignes du dossier suivent cette
--        convention : 132 rabais négatifs, 47 majorations positives).
--      - le document : la somme des lignes comptées (hors variantes, hors_total) contre le total imprimé donne le verdict :
--        « juste » au centime près, ou en francs quand la somme arrondie aux 5 centimes égale le total (arrondi suisse,
--        sur trois factures du dossier) ; sinon « écart » ; « non lu » sans total imprimé ou sans ligne.
--      - rejouée avec le même fichier (même empreinte) : le document garde son identifiant, ses lignes sont remplacées ;
--        avec un autre fichier au même contenu, ou une facture (un avoir) du même fournisseur au même numéro : rien
--        n'est écrit, elle répond « double » et l'identifiant du document déjà là. Une relecture du même fichier qui le
--        ferait rejoindre un autre document (même contenu, ou même numéro de facture) est refusée (23505).
--    Rend un jsonb : id, action (« cree », « remplace », « double »), verdict, compte, somme_des_lignes, ecart, nombre_lignes,
--    lignes_expliquees.
--    Contrôle, écriture et verdict passent par trois aides privées (prix_achat_ligne_controler, prix_achat_ligne_ecrire,
--    prix_achat_verdict), que personne ne peut appeler : la saisie d'une ligne de côté suit exactement les mêmes règles.
-- 3c. public.prix_achat_garder(p_document uuid) : « Garder quand même » ; rend { action : garde | deja | absent }.
-- 3d. public.prix_achat_ligne_de_cote(p_document, p_rang, p_action, p_ligne) : « Laisser de côté » (laisser) ou « Taper le
--    prix » (saisir : la ligne tapée entre avec les mêmes contrôles, somme, écart et verdict recalculés, compte jamais remis
--    à faux, vrai si le total devient juste et qu'il n'y a pas de doute) ; refus si la ligne n'existe pas ou est déjà décidée ; rend { action : laissee | saisie, verdict, ecart }.
-- 4. public.prix_achat_retirer(p_document uuid) : retire un document déposé par erreur, et ses lignes. Rend le chemin du
--    fichier dans le stockage (l'application le supprime ensuite par l'API du stockage : la base ne peut pas le faire), ou
--    null si le document n'existe pas (déjà retiré : sans effet).
-- 5. public.prix_achat_articles(p_recherche, p_sorte, p_limite, p_decalage) : la lecture de l'écran. Une ligne par article
--    (fournisseur + numéro d'article, ou à défaut la désignation + unité + monnaie) : dernier prix net par unité, sa date
--    et son document, prix le plus bas et le plus haut vus, nombre d'achats (documents), de lignes, quantité totale,
--    lignes à écart expliqué ; seulement les documents qui comptent (compte). Le « dernier » est celui de la date de document la plus récente (sans date : en dernier),
--    puis du dépôt le plus récent, puis du numéro, de la version et de l'identifiant du document les plus grands, puis
--    de la dernière ligne du document : toujours le même, même pour des documents déposés à la même heure.
--    p_sorte « factures » (prix payés : factures, nature « article », hors variantes) ou « offres »
--    (prix proposés : offres et confirmations de commande, variantes comprises). Seules les lignes de quantité et de prix
--    positifs comptent (un rabais, un retour, une correction comptent dans le total du document, pas dans le prix d'un
--    article). Recherche par mots (désignation, complément, numéro d'article, fournisseur ; sans accents ni majuscules,
--    public.cle_texte comme la recherche générale) : un article est trouvé si l'une de ses lignes contient tous les mots.
--    Légère : toutes les lignes d'achat sont lues et regroupées en une instruction ; quelques millisecondes pour quelques
--    milliers de lignes (sur le Mac : 2,5 ms pour les 468 lignes du dossier, 35 ms pour 5000 ; supabase/tests/prix_achat.sql,
--    partie 8). Elle n'entre pas dans public.file_commune(), qui ne change pas.
-- 6. Le stockage : un seau privé « achats » pour les fichiers déposés (PDF ou image, 20 Mo au plus). Chemin :
--    « <empreinte du fichier>.<extension> », sans nom de personne ni de chantier. Règles réservées à l'équipe
--    (is_team_member()) : dépôt, lecture, suppression ; jamais de remplacement (update), rien pour anon, rien de public.
-- 7. Les tâches de fond : le type « achats » (une tâche par fichier déposé, qui le lit) entre dans jobs_type_check. C'est
--    la seule énumération des types en base ; la prise d'une tâche (une seule fois, update … where status = 'queued'), le
--    filet du matin et le choix du traitement sont dans le code (src/jobs/run.ts, JobType). Rien d'autre ne change pour
--    les autres types. Un même fichier n'est lu que par une tâche à la fois : index unique partiel sur l'empreinte
--    (payload ->> 'md5') des tâches « achats » en file ou en cours ; un second dépôt au même instant est refusé par la
--    base (23505, unique_violation), l'application le dit « déjà en lecture ». Une tâche finie (done, error) ne gêne pas
--    une nouvelle lecture.
--    Les verrous sur jobs, en dernier dans la migration pour être tenus le moins longtemps (jusqu'à la fin de la
--    transaction) : ACCESS EXCLUSIVE (la contrainte remplacée, qui relit la table), puis SHARE (l'index). Quelques
--    millisecondes pour quelques milliers de tâches ; une tâche qui écrit dans jobs à ce moment-là attend jusque-là. Si
--    jobs est tenue par une autre transaction, la migration attend 5 s au plus (lock_timeout), puis renonce sans rien
--    changer.
--
-- Les droits : lecture des deux tables pour l'équipe (authenticated, règle is_team_member(), comme price_items) et pour
-- le serveur (service_role) ; aucune écriture directe, pour personne (ni l'équipe, ni la clé de service) : les deux
-- fonctions d'écriture sont la seule porte. Elles sont security definer, et c'est la raison : l'équipe n'a aucun droit
-- d'écriture sur ces tables, sinon le navigateur (supabase-js avec le jeton de l'utilisateur) pourrait écrire une ligne
-- fausse sans passer par les contrôles ; la fonction écrit à la place de l'appelant, après avoir vérifié qu'il est de
-- l'équipe (is_team_member()) ou le serveur (auth.role() = service_role), et après tous les contrôles. search_path vide,
-- noms tous qualifiés. La lecture est security invoker (les règles de la table s'appliquent). Rien pour anon.
-- Écritures en file : verrou consultatif de la transaction (7323, 1) ; la file commune tient 7320, la bibliothèque de prix
-- 7321, le tri 7322.
--
-- Compatible avec le code déjà en ligne : il ne connaît ni ces tables, ni ces fonctions, ni ce seau, ni le type « achats »
-- (la contrainte des tâches ne fait qu'accepter un type de plus). Aucune donnée écrite
-- (les prix du dossier seront chargés à part, après relecture), aucune fonction de note touchée : pas de recalcul.
-- Essais : supabase/tests/prix_achat.sql. Défaire : docs/defaire/20261128100000_prix_achat.sql.

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- =====================================================================================================================
-- 1. Les documents d'achat.

create table public.prix_achat_documents (
  id uuid primary key default gen_random_uuid(),
  fournisseur text not null
    constraint prix_achat_documents_fournisseur check (btrim(fournisseur) <> '' and char_length(fournisseur) <= 200),
  type_document text not null
    constraint prix_achat_documents_type check (type_document in ('facture', 'avoir', 'offre', 'confirmation de commande', 'autre')),
  numero_document text
    constraint prix_achat_documents_numero check (btrim(numero_document) <> '' and char_length(numero_document) <= 60),
  version text
    constraint prix_achat_documents_version check (btrim(version) <> '' and char_length(version) <= 20),
  date_document date,
  monnaie text not null default 'CHF'
    constraint prix_achat_documents_monnaie check (monnaie ~ '^[A-Z]{3}$'),
  total_ht_imprime numeric(14, 2),
  -- Calculés par prix_achat_enregistrer : les lignes comptées (hors variantes) et le verdict.
  somme_des_lignes numeric(14, 2) not null default 0,
  ecart numeric(14, 2) generated always as (total_ht_imprime - somme_des_lignes) stored,
  nombre_lignes integer not null default 0 constraint prix_achat_documents_nombre_lignes check (nombre_lignes >= 0),
  lignes_non_lues integer not null default 0 constraint prix_achat_documents_lignes_non_lues check (lignes_non_lues >= 0),
  verdict text not null
    constraint prix_achat_documents_verdict check (verdict in ('juste', 'écart', 'non lu')),
  -- Les prix du document comptent-ils (prix_achat_articles) ? Posé par prix_achat_enregistrer, puis prix_achat_garder.
  compte boolean not null,
  garde_par uuid references auth.users (id) on delete set null,
  garde_le timestamptz,
  -- [{ rang, texte, raison, etat : a_voir | laissee | saisie }], tenu par prix_achat_enregistrer et prix_achat_ligne_de_cote.
  lignes_de_cote jsonb not null default '[]'::jsonb
    constraint prix_achat_documents_lignes_de_cote check (jsonb_typeof(lignes_de_cote) = 'array'),
  a_regarder boolean generated always as (not compte or lignes_de_cote @> '[{"etat": "a_voir"}]'::jsonb) stored,
  -- Le doute de la lecture (les deux lectures ne s'accordent pas sur la nature du document) : compte faux d'office.
  doute text constraint prix_achat_documents_doute check (btrim(doute) <> '' and char_length(doute) <= 200),
  explication text constraint prix_achat_documents_explication check (char_length(explication) <= 2000),
  -- md5 (32) ou sha-256 (64) du fichier, en hexadécimal minuscule.
  empreinte_fichier text not null
    constraint prix_achat_documents_empreinte check (empreinte_fichier ~ '^([0-9a-f]{32}|[0-9a-f]{64})$'),
  -- md5 du contenu lu (fournisseur, type, numéro, version, date, monnaie, total, lignes), posée par la fonction.
  cle_contenu text not null constraint prix_achat_documents_cle_contenu check (cle_contenu ~ '^[0-9a-f]{32}$'),
  cle_fournisseur text generated always as (coalesce(public.cle_texte(fournisseur), '')) stored,
  -- Dans le seau « achats » : <empreinte>.<extension>, rien d'autre (aucun nom de personne dans le chemin).
  chemin_fichier text
    constraint prix_achat_documents_chemin check (chemin_fichier ~ ('^' || empreinte_fichier || '\.(pdf|jpg|jpeg|png|webp|heic)$')),
  company_id uuid references public.companies (id) on delete set null,
  depose_par uuid references auth.users (id) on delete set null,
  depose_le timestamptz not null default now(),
  remplace_le timestamptz,
  constraint prix_achat_documents_empreinte_unique unique (empreinte_fichier),
  constraint prix_achat_documents_garde check (garde_le is null or compte),
  constraint prix_achat_documents_de_cote_nombre check (
    jsonb_array_length(lignes_de_cote) = 0 or jsonb_array_length(lignes_de_cote) = lignes_non_lues)
);

-- Un même contenu, une fois (sans numéro, deux documents illisibles auraient le même contenu vide : la règle ne vaut pas).
create unique index prix_achat_documents_contenu_unique on public.prix_achat_documents (cle_contenu)
  where numero_document is not null;
-- Une facture (un avoir) par fournisseur et numéro.
create unique index prix_achat_documents_numero_unique on public.prix_achat_documents (cle_fournisseur, type_document, numero_document)
  where numero_document is not null and type_document in ('facture', 'avoir');
create index prix_achat_documents_company_idx on public.prix_achat_documents (company_id) where company_id is not null;
create index prix_achat_documents_depose_par_idx on public.prix_achat_documents (depose_par) where depose_par is not null;
create index prix_achat_documents_garde_par_idx on public.prix_achat_documents (garde_par) where garde_par is not null;
-- Les documents à regarder (l'écran : where a_regarder, du plus récent au plus ancien).
create index prix_achat_documents_a_regarder_idx on public.prix_achat_documents (date_document desc nulls last, depose_le desc)
  where a_regarder;

alter table public.prix_achat_documents enable row level security;
revoke all on public.prix_achat_documents from public, anon, authenticated, service_role;
grant select on public.prix_achat_documents to authenticated, service_role;
create policy "Équipe : lecture des documents d'achat" on public.prix_achat_documents
  for select to authenticated using ((select public.is_team_member()));

comment on table public.prix_achat_documents is
  'Prix d''achat fournisseurs : les documents déposés (factures, avoirs, offres, confirmations), pour tout le groupe ; jamais mélangés à price_items. Écrits par prix_achat_enregistrer et prix_achat_retirer seulement, lus par l''équipe (20261128100000).';
comment on column public.prix_achat_documents.verdict is
  'Calculé par la base : « juste » si la somme des lignes comptées (hors variantes) égale le total imprimé au centime (en francs : ou arrondie aux 5 centimes), « écart » sinon, « non lu » sans total ou sans ligne.';
comment on column public.prix_achat_documents.empreinte_fichier is
  'md5 ou sha-256 du fichier (hexadécimal) : un fichier, un document ; redéposé, il remplace sa lecture.';
comment on column public.prix_achat_documents.cle_contenu is
  'md5 du contenu lu : un autre fichier au même contenu (même numéro) n''est pas compté deux fois.';
comment on column public.prix_achat_documents.compte is
  'Les prix du document comptent : vrai si le total est juste, ou si l''écart égale (à 0,05 près) la somme des montants des lignes mises de côté, chacune avec son montant ; jamais d''office s''il y a un doute ; sinon après « Garder quand même » (garde_par, garde_le).';
comment on column public.prix_achat_documents.doute is
  'Le doute de la lecture sur la nature du document (200 caractères au plus) : les prix ne comptent pas d''office ; gardé comme trace après « Garder quand même ».';
comment on column public.prix_achat_documents.lignes_de_cote is
  'Les lignes mises de côté, telles qu''imprimées : [{ rang, texte, raison, montant (s''il se lit), etat : a_voir | laissee | saisie }].';
comment on column public.prix_achat_documents.a_regarder is
  'Tenue par la base : les prix ne comptent pas encore, ou une ligne mise de côté attend une décision.';
comment on column public.prix_achat_documents.chemin_fichier is
  'Chemin dans le seau privé « achats » : <empreinte>.<extension>.';

-- =====================================================================================================================
-- 2. Les lignes.

create table public.prix_achat_lignes (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.prix_achat_documents (id) on delete cascade,
  rang integer not null constraint prix_achat_lignes_rang check (rang >= 1),
  rubrique text constraint prix_achat_lignes_rubrique check (char_length(rubrique) <= 100),
  commande text constraint prix_achat_lignes_commande check (char_length(commande) <= 40),
  position text constraint prix_achat_lignes_position check (char_length(position) <= 20),
  -- Numéro d'article du fournisseur.
  article text constraint prix_achat_lignes_article check (char_length(article) <= 60),
  designation text constraint prix_achat_lignes_designation check (char_length(designation) <= 500),
  complement text constraint prix_achat_lignes_complement check (char_length(complement) <= 2000),
  quantite numeric not null,
  unite text constraint prix_achat_lignes_unite check (char_length(unite) <= 20),
  prix_brut numeric,
  -- Un rabais toujours négatif (-25 : 25 % de moins), une majoration toujours positive.
  rabais_pct numeric constraint prix_achat_lignes_rabais check (rabais_pct <= 0),
  majoration_pct numeric constraint prix_achat_lignes_majoration check (majoration_pct >= 0),
  prix_net numeric,
  -- Le prix net est donné pour 1, 100 ou 1000 unités ; prix_net_unitaire est le prix pour une.
  prix_pour numeric not null default 1 constraint prix_achat_lignes_prix_pour check (prix_pour > 0),
  prix_net_unitaire numeric not null,
  montant numeric(14, 2) not null,
  hors_total boolean not null default false,
  nature text not null constraint prix_achat_lignes_nature check (nature in ('article', 'frais', 'gratuit', 'acompte')),
  controle text not null
    constraint prix_achat_lignes_controle check (controle in ('exact', 'écart expliqué', 'sans objet')),
  explication text constraint prix_achat_lignes_explication check (char_length(explication) <= 500),
  -- Tapée par l'équipe à la place d'une ligne mise de côté (prix_achat_ligne_de_cote, « saisir »).
  saisie_main boolean not null default false,
  ecart numeric generated always as (montant - quantite * prix_net_unitaire) stored,
  -- Regroupement par article : le numéro d'article, à défaut la désignation sans accents ni majuscules.
  cle_article text generated always as (
    coalesce('n:' || nullif(btrim(article), ''), 'd:' || coalesce(public.cle_texte(designation), ''))) stored,
  cle_recherche text generated always as (
    coalesce(public.cle_texte(coalesce(article, '') || ' ' || coalesce(designation, '') || ' ' || coalesce(complement, '')), '')) stored,
  constraint prix_achat_lignes_rang_unique unique (document_id, rang),
  constraint prix_achat_lignes_designation_ou_article check (
    nullif(btrim(designation), '') is not null or nullif(btrim(article), '') is not null),
  constraint prix_achat_lignes_ecart_explique check (controle <> 'écart expliqué' or nullif(btrim(explication), '') is not null)
);

-- La fiche d'un article (src/achats/lecture.ts, lireLignesArticle) lit ses lignes par cle_article : le plan passe par cet
-- index (mesuré sur les 468 lignes du dossier et sur 5000 lignes ; sans lui, toutes les lignes sont lues).
create index prix_achat_lignes_cle_article_idx on public.prix_achat_lignes (cle_article);

alter table public.prix_achat_lignes enable row level security;
revoke all on public.prix_achat_lignes from public, anon, authenticated, service_role;
grant select on public.prix_achat_lignes to authenticated, service_role;
create policy "Équipe : lecture des lignes d'achat" on public.prix_achat_lignes
  for select to authenticated using ((select public.is_team_member()));

comment on table public.prix_achat_lignes is
  'Prix d''achat fournisseurs : les lignes d''un document, dans son ordre (rang), avec leur contrôle. Écrites par prix_achat_enregistrer seulement, lues par l''équipe (20261128100000).';
comment on column public.prix_achat_lignes.controle is
  '« exact » : montant = quantité × prix net par unité à l''arrondi près ; « écart expliqué » : hors tolérance, entrée avec une explication ; « sans objet » : acompte.';

-- =====================================================================================================================
-- 3. Enregistrer un document et ses lignes.

-- 3a. Trois aides privées : personne ne peut les appeler (aucun droit d'exécution) ; seules les fonctions d'écriture
--     ci-dessous s'en servent, sous leur propriétaire. Elles font que l'enregistrement d'un document et la saisie d'une
--     ligne mise de côté contrôlent, écrivent et jugent exactement de la même façon.

create function public.prix_achat_ligne_controler(p_ligne jsonb, p_libelle text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
-- p_ligne : { rubrique, commande, position, article, designation, complement, quantite, unite, prix_brut, rabais_pct,
--   majoration_pct, prix_net, prix_pour, prix_net_unitaire, montant, hors_total, nature, explication } (ces clés seulement ;
--   quantite, prix_net_unitaire, montant et nature obligatoires ; designation ou article ; rabais_pct négatif,
--   majoration_pct positive ; si prix_net est donné, prix_net_unitaire × prix_pour = prix_net à 1 % près).
-- Rend le contrôle de la ligne (« exact », « écart expliqué », « sans objet ») ou la refuse (22023 ; le message commence
-- par p_libelle : « Ligne 3 », « Ligne saisie »).
declare
  e jsonb := p_ligne;
  v_cle text;
  v_max integer;
  v_q numeric;
  v_pnu numeric;
  v_m numeric;
  v_pn numeric;
  v_pp numeric;
begin
  if e is null or jsonb_typeof(e) <> 'object' then
    raise exception '% : illisible.', p_libelle using errcode = '22023';
  end if;
  select k into v_cle from jsonb_object_keys(e) k
  where k not in ('rubrique', 'commande', 'position', 'article', 'designation', 'complement', 'quantite', 'unite',
                  'prix_brut', 'rabais_pct', 'majoration_pct', 'prix_net', 'prix_pour', 'prix_net_unitaire', 'montant',
                  'hors_total', 'nature', 'explication')
  limit 1;
  if v_cle is not null then
    raise exception '% : clé inconnue « % ».', p_libelle, v_cle using errcode = '22023';
  end if;
  for v_cle, v_max in
    select * from (values ('rubrique', 100), ('commande', 40), ('position', 20), ('article', 60), ('designation', 500),
                          ('complement', 2000), ('unite', 20), ('nature', 10), ('explication', 500)) t(k, m)
  loop
    if coalesce(jsonb_typeof(e -> v_cle), 'null') not in ('null', 'string') then
      raise exception '% : « % » doit être un texte.', p_libelle, v_cle using errcode = '22023';
    end if;
    if char_length(e ->> v_cle) > v_max then
      raise exception '% : « % » dépasse % caractères.', p_libelle, v_cle, v_max using errcode = '22023';
    end if;
  end loop;
  for v_cle in select unnest(array['quantite', 'prix_net_unitaire', 'montant', 'prix_brut', 'rabais_pct',
                                   'majoration_pct', 'prix_net', 'prix_pour']) loop
    if coalesce(jsonb_typeof(e -> v_cle), 'null') not in ('null', 'number') then
      raise exception '% : « % » doit être un nombre.', p_libelle, v_cle using errcode = '22023';
    end if;
    if abs((e ->> v_cle)::numeric) >= 1e10 then
      raise exception '% : « % » hors des bornes.', p_libelle, v_cle using errcode = '22023';
    end if;
  end loop;
  if coalesce(jsonb_typeof(e -> 'hors_total'), 'null') not in ('null', 'boolean') then
    raise exception '% : « hors_total » doit être vrai ou faux.', p_libelle using errcode = '22023';
  end if;
  if coalesce(e ->> 'nature', '') not in ('article', 'frais', 'gratuit', 'acompte') then
    raise exception '% : nature « % » inconnue (article, frais, gratuit, acompte).', p_libelle, e ->> 'nature'
      using errcode = '22023';
  end if;
  if nullif(btrim(e ->> 'designation'), '') is null and nullif(btrim(e ->> 'article'), '') is null then
    raise exception '% : il faut une désignation ou un numéro d''article.', p_libelle using errcode = '22023';
  end if;
  v_q := (e ->> 'quantite')::numeric;
  v_pnu := (e ->> 'prix_net_unitaire')::numeric;
  v_m := (e ->> 'montant')::numeric;
  if v_q is null or v_pnu is null or v_m is null then
    raise exception '% : quantité, prix net par unité et montant sont obligatoires.', p_libelle using errcode = '22023';
  end if;
  if scale(v_m) > 2 then
    raise exception '% : montant % illisible (centimes au plus).', p_libelle, v_m using errcode = '22023';
  end if;
  v_pp := coalesce((e ->> 'prix_pour')::numeric, 1);
  if v_pp <= 0 then
    raise exception '% : « prix_pour » doit être positif (1, 100, 1000).', p_libelle using errcode = '22023';
  end if;
  -- Le prix net et le prix par unité vont ensemble : un « prix pour 100 » mal divisé ne s'explique pas, il se corrige.
  v_pn := (e ->> 'prix_net')::numeric;
  if v_pn is not null and abs(v_pnu * v_pp - v_pn) > greatest(0.01, abs(v_pn) * 0.01) then
    raise exception '% : prix net par unité % × prix pour % = % ≠ prix net %. Corriger la ligne (un prix pour 100 ou pour 1000 mal divisé ?).',
      p_libelle, v_pnu, v_pp, round(v_pnu * v_pp, 4), v_pn using errcode = '22023';
  end if;
  if (e ->> 'rabais_pct')::numeric > 0 then
    raise exception '% : rabais % : un rabais s''écrit négatif (-25 pour 25 %% de moins).', p_libelle, e ->> 'rabais_pct'
      using errcode = '22023';
  end if;
  if (e ->> 'majoration_pct')::numeric < 0 then
    raise exception '% : majoration % : une majoration s''écrit positive (un rabais va dans rabais_pct).', p_libelle,
      e ->> 'majoration_pct' using errcode = '22023';
  end if;
  -- Le contrôle : quantité × prix net par unité = montant, à un demi-centime près, plus un demi-dix-millième par unité
  -- de quantité (le prix par unité est tenu à 4 décimales). L'acompte n'y est pas soumis (une part d'une base).
  if e ->> 'nature' = 'acompte' then
    return 'sans objet';
  end if;
  if abs(v_m - v_q * v_pnu) <= 0.005 + abs(v_q) * 0.00005 then
    return 'exact';
  end if;
  if nullif(btrim(e ->> 'explication'), '') is null then
    raise exception '% : quantité × prix net par unité = % ≠ montant %. Corriger la ligne, ou dire pourquoi (explication).',
      p_libelle, round(v_q * v_pnu, 4), v_m using errcode = '22023';
  end if;
  return 'écart expliqué';
end;
$$;
revoke all on function public.prix_achat_ligne_controler(jsonb, text) from public, anon, authenticated, service_role;
comment on function public.prix_achat_ligne_controler(jsonb, text) is
  'Prix d''achat fournisseurs, aide privée : contrôle une ligne et rend son contrôle, ou la refuse (22023). Personne ne l''appelle directement (20261128100000).';

create function public.prix_achat_ligne_ecrire(p_document uuid, p_rang integer, p_ligne jsonb, p_saisie_main boolean)
returns void
language plpgsql
volatile
set search_path = ''
as $$
-- Écrit une ligne déjà contrôlée (le contrôle est refait ici : la même règle, jamais une autre).
begin
  insert into public.prix_achat_lignes (document_id, rang, rubrique, commande, position, article, designation, complement,
    quantite, unite, prix_brut, rabais_pct, majoration_pct, prix_net, prix_pour, prix_net_unitaire, montant, hors_total,
    nature, controle, explication, saisie_main)
  values (p_document, p_rang,
    nullif(btrim(p_ligne ->> 'rubrique'), ''), nullif(btrim(p_ligne ->> 'commande'), ''), nullif(btrim(p_ligne ->> 'position'), ''),
    nullif(btrim(p_ligne ->> 'article'), ''), nullif(btrim(p_ligne ->> 'designation'), ''), nullif(btrim(p_ligne ->> 'complement'), ''),
    (p_ligne ->> 'quantite')::numeric, nullif(btrim(p_ligne ->> 'unite'), ''),
    (p_ligne ->> 'prix_brut')::numeric, (p_ligne ->> 'rabais_pct')::numeric, (p_ligne ->> 'majoration_pct')::numeric,
    (p_ligne ->> 'prix_net')::numeric, coalesce((p_ligne ->> 'prix_pour')::numeric, 1), (p_ligne ->> 'prix_net_unitaire')::numeric,
    (p_ligne ->> 'montant')::numeric, coalesce((p_ligne ->> 'hors_total')::boolean, false), p_ligne ->> 'nature',
    public.prix_achat_ligne_controler(p_ligne, 'Ligne ' || p_rang), nullif(btrim(p_ligne ->> 'explication'), ''),
    coalesce(p_saisie_main, false));
end;
$$;
revoke all on function public.prix_achat_ligne_ecrire(uuid, integer, jsonb, boolean) from public, anon, authenticated, service_role;
comment on function public.prix_achat_ligne_ecrire(uuid, integer, jsonb, boolean) is
  'Prix d''achat fournisseurs, aide privée : écrit une ligne contrôlée. Personne ne l''appelle directement (20261128100000).';

create function public.prix_achat_verdict(p_total numeric, p_somme numeric, p_lignes integer, p_monnaie text)
returns text
language sql
immutable
set search_path = ''
as $$
  -- « juste » : au centime ; ou, en francs, la somme arrondie aux 5 centimes égale le total (l'arrondi suisse, imprimé
  -- par plusieurs fournisseurs du dossier). Un écart d'un centime qui n'est pas cet arrondi reste un « écart ».
  select case
    when p_total is null or coalesce(p_lignes, 0) = 0 then 'non lu'
    when p_somme = p_total then 'juste'
    when p_monnaie = 'CHF' and round(p_somme * 20) / 20 = p_total then 'juste'
    else 'écart' end;
$$;
revoke all on function public.prix_achat_verdict(numeric, numeric, integer, text) from public, anon, authenticated, service_role;
comment on function public.prix_achat_verdict(numeric, numeric, integer, text) is
  'Prix d''achat fournisseurs, aide privée : le verdict d''un document (juste, écart, non lu). Personne ne l''appelle directement (20261128100000).';

-- 3b. Enregistrer.

create function public.prix_achat_enregistrer(p_document jsonb, p_lignes jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
-- p_document : { fournisseur, type_document, numero_document, version, date_document (AAAA-MM-JJ), monnaie, total_ht_imprime,
--   explication, empreinte_fichier, nom_fichier, chemin_fichier, lignes_non_lues, lignes_de_cote, doute, company_id } (ces
--   clés seulement ; fournisseur, type_document et empreinte_fichier obligatoires ; nom_fichier est accepté et ignoré,
--   jamais gardé ; lignes_de_cote : un tableau d'objets { texte, raison, montant (facultatif) }, les lignes mises de côté
--   telles qu'imprimées ; doute : texte facultatif, 200 caractères au plus).
-- p_lignes : un tableau (vide permis : document non lu) de lignes (clés et règles : prix_achat_ligne_controler).
-- Rend { id, action (cree, remplace, double), verdict, compte, somme_des_lignes, ecart, nombre_lignes, lignes_expliquees }.
declare
  v_type text;
  v_cle text;
  v_max integer;
  e jsonb;
  v_rang bigint;
  v_n integer;
  v_date date;
  v_total numeric;
  v_empreinte text;
  v_chemin text;
  v_company uuid;
  v_non_lues_n numeric;
  v_non_lues integer;
  v_de_cote jsonb := '[]'::jsonb;
  v_compte boolean;
  v_doute text;
  v_montants numeric;
  v_sans_montant integer;
  v_cle_fournisseur text;
  v_meme_numero public.prix_achat_documents;
  v_somme numeric;
  v_verdict text;
  v_contenu text;
  v_meme_fichier public.prix_achat_documents;
  v_meme_contenu public.prix_achat_documents;
  v_id uuid;
  v_action text;
  v_expliquees integer;
begin
  if not (coalesce((select public.is_team_member()), false) or (select auth.role()) = 'service_role') then
    raise exception 'Réservé à l''équipe.' using errcode = '42501';
  end if;

  -- ---- Le document.
  if p_document is null or jsonb_typeof(p_document) <> 'object' then
    raise exception 'Document illisible.' using errcode = '22023';
  end if;
  select k into v_cle from jsonb_object_keys(p_document) k
  where k not in ('fournisseur', 'type_document', 'numero_document', 'version', 'date_document', 'monnaie',
                  'total_ht_imprime', 'explication', 'empreinte_fichier', 'nom_fichier', 'chemin_fichier',
                  'lignes_non_lues', 'lignes_de_cote', 'doute', 'company_id')
  limit 1;
  if v_cle is not null then
    raise exception 'Document : clé inconnue « % ».', v_cle using errcode = '22023';
  end if;
  for v_cle, v_max in
    select * from (values ('fournisseur', 200), ('type_document', 30), ('numero_document', 60), ('version', 20),
                          ('date_document', 10), ('monnaie', 3), ('explication', 2000), ('empreinte_fichier', 64),
                          ('chemin_fichier', 80), ('doute', 200), ('company_id', 36)) t(k, m)
  loop
    if coalesce(jsonb_typeof(p_document -> v_cle), 'null') not in ('null', 'string') then
      raise exception 'Document : « % » doit être un texte.', v_cle using errcode = '22023';
    end if;
    if char_length(p_document ->> v_cle) > v_max then
      raise exception 'Document : « % » dépasse % caractères.', v_cle, v_max using errcode = '22023';
    end if;
  end loop;
  if nullif(btrim(p_document ->> 'fournisseur'), '') is null then
    raise exception 'Document : le fournisseur est obligatoire.' using errcode = '22023';
  end if;
  v_type := p_document ->> 'type_document';
  if v_type is null or v_type not in ('facture', 'avoir', 'offre', 'confirmation de commande', 'autre') then
    raise exception 'Document : type « % » inconnu (facture, avoir, offre, confirmation de commande, autre).', v_type
      using errcode = '22023';
  end if;
  if p_document ->> 'date_document' is not null then
    if p_document ->> 'date_document' !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'Document : date « % » illisible (AAAA-MM-JJ).', p_document ->> 'date_document' using errcode = '22023';
    end if;
    begin
      v_date := (p_document ->> 'date_document')::date;
    exception when others then
      raise exception 'Document : date « % » impossible.', p_document ->> 'date_document' using errcode = '22023';
    end;
  end if;
  if coalesce(p_document ->> 'monnaie', 'CHF') !~ '^[A-Z]{3}$' then
    raise exception 'Document : monnaie « % » illisible (CHF, EUR…).', p_document ->> 'monnaie' using errcode = '22023';
  end if;
  if coalesce(jsonb_typeof(p_document -> 'total_ht_imprime'), 'null') not in ('null', 'number') then
    raise exception 'Document : le total imprimé doit être un nombre.' using errcode = '22023';
  end if;
  v_total := (p_document ->> 'total_ht_imprime')::numeric;
  if v_total is not null and (scale(v_total) > 2 or abs(v_total) >= 1e11) then
    raise exception 'Document : total imprimé % illisible (centimes au plus).', v_total using errcode = '22023';
  end if;
  v_empreinte := lower(p_document ->> 'empreinte_fichier');
  if v_empreinte is null or v_empreinte !~ '^([0-9a-f]{32}|[0-9a-f]{64})$' then
    raise exception 'Document : l''empreinte du fichier (md5 ou sha-256, en hexadécimal) est obligatoire.' using errcode = '22023';
  end if;
  v_chemin := nullif(btrim(p_document ->> 'chemin_fichier'), '');
  if v_chemin is not null and v_chemin !~ ('^' || v_empreinte || '\.(pdf|jpg|jpeg|png|webp|heic)$') then
    raise exception 'Document : le chemin du fichier doit être « <empreinte>.pdf » (ou .jpg, .png…).' using errcode = '22023';
  end if;
  if coalesce(jsonb_typeof(p_document -> 'lignes_non_lues'), 'null') not in ('null', 'number') then
    raise exception 'Document : « lignes_non_lues » doit être un nombre.' using errcode = '22023';
  end if;
  -- Contrôlé en nombre, avant d'être rangé dans un entier (qui arrondirait 1,5 en 2, ou déborderait sans message clair).
  v_non_lues_n := coalesce((p_document ->> 'lignes_non_lues')::numeric, 0);
  if v_non_lues_n < 0 or v_non_lues_n <> trunc(v_non_lues_n) or v_non_lues_n > 10000 then
    raise exception 'Document : « lignes_non_lues » doit être un nombre entier de 0 à 10000 (reçu : %).', v_non_lues_n
      using errcode = '22023';
  end if;
  v_non_lues := v_non_lues_n::integer;
  v_doute := nullif(btrim(p_document ->> 'doute'), '');

  -- Les lignes mises de côté (illisibles ou incohérentes, jamais devinées) : la base les numérote et les pose « a_voir ».
  if coalesce(jsonb_typeof(p_document -> 'lignes_de_cote'), 'null') not in ('null', 'array') then
    raise exception 'Document : « lignes_de_cote » doit être un tableau.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_document -> 'lignes_de_cote') = 'array' then
    if jsonb_array_length(p_document -> 'lignes_de_cote') > 500 then
      raise exception 'Document : 500 lignes mises de côté au plus.' using errcode = '22023';
    end if;
    for e, v_rang in select t.e, t.o from jsonb_array_elements(p_document -> 'lignes_de_cote') with ordinality t(e, o) loop
      if jsonb_typeof(e) <> 'object' then
        raise exception 'Ligne de côté % : illisible.', v_rang using errcode = '22023';
      end if;
      select k into v_cle from jsonb_object_keys(e) k where k not in ('texte', 'raison', 'montant') limit 1;
      if v_cle is not null then
        raise exception 'Ligne de côté % : clé inconnue « % » (texte, raison, montant).', v_rang, v_cle using errcode = '22023';
      end if;
      if coalesce(jsonb_typeof(e -> 'montant'), 'null') not in ('null', 'number') then
        raise exception 'Ligne de côté % : le montant doit être un nombre.', v_rang using errcode = '22023';
      end if;
      if scale((e ->> 'montant')::numeric) > 2 or abs((e ->> 'montant')::numeric) >= 1e10 then
        raise exception 'Ligne de côté % : montant % illisible (centimes au plus).', v_rang, e ->> 'montant' using errcode = '22023';
      end if;
      if coalesce(jsonb_typeof(e -> 'texte'), 'null') <> 'string' or btrim(e ->> 'texte') = '' or char_length(e ->> 'texte') > 1000 then
        raise exception 'Ligne de côté % : le texte (la ligne telle qu''imprimée, 1000 caractères au plus) est obligatoire.', v_rang
          using errcode = '22023';
      end if;
      if coalesce(jsonb_typeof(e -> 'raison'), 'null') <> 'string' or btrim(e ->> 'raison') = '' or char_length(e ->> 'raison') > 200 then
        raise exception 'Ligne de côté % : la raison (200 caractères au plus) est obligatoire.', v_rang using errcode = '22023';
      end if;
    end loop;
    -- Le montant n'est gardé que s'il a été lu (absent ou nul : pas de clé).
    select coalesce(jsonb_agg(jsonb_build_object('rang', t.o, 'texte', btrim(t.e ->> 'texte'), 'raison', btrim(t.e ->> 'raison'),
                                                 'etat', 'a_voir')
                              || case when jsonb_typeof(t.e -> 'montant') = 'number'
                                      then jsonb_build_object('montant', (t.e ->> 'montant')::numeric) else '{}'::jsonb end
                              order by t.o), '[]'::jsonb)
    into v_de_cote
    from jsonb_array_elements(p_document -> 'lignes_de_cote') with ordinality t(e, o);
    if coalesce(jsonb_typeof(p_document -> 'lignes_non_lues'), 'null') <> 'null'
       and v_non_lues <> jsonb_array_length(v_de_cote) then
      raise exception 'Document : « lignes_non_lues » (%) ne s''accorde pas avec les % ligne(s) mise(s) de côté envoyée(s).',
        v_non_lues, jsonb_array_length(v_de_cote) using errcode = '22023';
    end if;
    v_non_lues := jsonb_array_length(v_de_cote);
  end if;

  if p_document ->> 'company_id' is not null then
    begin
      v_company := (p_document ->> 'company_id')::uuid;
    exception when others then
      raise exception 'Document : entreprise « % » illisible.', p_document ->> 'company_id' using errcode = '22023';
    end;
    if not exists (select 1 from public.companies c where c.id = v_company) then
      raise exception 'Document : entreprise introuvable.' using errcode = '22023';
    end if;
  end if;

  -- ---- Les lignes : la première qui ne répond pas fait tout refuser, rien n'est écrit.
  if p_lignes is null or jsonb_typeof(p_lignes) <> 'array' then
    raise exception 'Lignes illisibles (un tableau, vide pour un document non lu).' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lignes) > 2000 then
    raise exception 'Trop de lignes : 2000 au plus par document.' using errcode = '22023';
  end if;
  for e, v_rang in select t.e, t.o from jsonb_array_elements(p_lignes) with ordinality t(e, o) loop
    perform public.prix_achat_ligne_controler(e, 'Ligne ' || v_rang);
  end loop;

  -- ---- Le calcul : somme des lignes comptées, verdict, compte, clé du contenu.
  select coalesce(sum((t.e ->> 'montant')::numeric) filter (where not coalesce((t.e ->> 'hors_total')::boolean, false)), 0),
         count(*)::integer
  into v_somme, v_n
  from jsonb_array_elements(p_lignes) t(e);
  v_verdict := public.prix_achat_verdict(v_total, v_somme, v_n, coalesce(p_document ->> 'monnaie', 'CHF'));
  -- Les prix comptent d'eux-mêmes si le total est juste ; ou si l'écart est expliqué par les lignes mises de côté : il y
  -- en a, chacune porte son montant, et l'écart (total imprimé − somme des lignes lues) égale leur somme à 0,05 près.
  -- Sinon (écart que rien n'explique, ligne de côté sans montant, non lu), et toujours en cas de doute : « Garder quand
  -- même » (prix_achat_garder).
  select coalesce(sum((x.e ->> 'montant')::numeric), 0), count(*) filter (where x.e -> 'montant' is null)
  into v_montants, v_sans_montant
  from jsonb_array_elements(v_de_cote) x(e);
  v_compte := v_doute is null and (
    v_verdict = 'juste'
    or (v_verdict = 'écart' and jsonb_array_length(v_de_cote) > 0 and v_sans_montant = 0
        and abs((v_total - v_somme) - v_montants) <= 0.05));
  v_contenu := md5(jsonb_build_array(
    coalesce(public.cle_texte(p_document ->> 'fournisseur'), ''), v_type,
    nullif(btrim(p_document ->> 'numero_document'), ''), nullif(btrim(p_document ->> 'version'), ''), v_date,
    coalesce(p_document ->> 'monnaie', 'CHF'), trim_scale(v_total),
    coalesce((
      select jsonb_agg(jsonb_build_array(
        nullif(btrim(t.e ->> 'article'), ''), public.cle_texte(t.e ->> 'designation'),
        trim_scale((t.e ->> 'quantite')::numeric), trim_scale((t.e ->> 'prix_net_unitaire')::numeric),
        trim_scale((t.e ->> 'montant')::numeric), coalesce((t.e ->> 'hors_total')::boolean, false), t.e ->> 'nature')
        order by t.o)
      from jsonb_array_elements(p_lignes) with ordinality t(e, o)), '[]'::jsonb)
  )::text);

  -- ---- L'écriture, une à la fois (rendu à la fin de la transaction).
  perform pg_advisory_xact_lock(7323, 1);

  select * into v_meme_fichier from public.prix_achat_documents d where d.empreinte_fichier = v_empreinte;
  if nullif(btrim(p_document ->> 'numero_document'), '') is not null then
    select * into v_meme_contenu from public.prix_achat_documents d
    where d.cle_contenu = v_contenu and d.numero_document is not null;
  end if;

  -- Une facture ou un avoir : un seul document par fournisseur et numéro (même clé que l'index unique).
  v_cle_fournisseur := coalesce(public.cle_texte(btrim(p_document ->> 'fournisseur')), '');
  if v_type in ('facture', 'avoir') and nullif(btrim(p_document ->> 'numero_document'), '') is not null then
    select * into v_meme_numero from public.prix_achat_documents d
    where d.cle_fournisseur = v_cle_fournisseur and d.type_document = v_type
      and d.numero_document = btrim(p_document ->> 'numero_document');
  end if;

  if v_meme_fichier.id is null and coalesce(v_meme_contenu.id, v_meme_numero.id) is not null then
    -- Un autre fichier au même contenu, ou la même facture lue autrement : déjà enregistré, rien n'est écrit.
    if v_meme_contenu.id is null then
      v_meme_contenu := v_meme_numero;
    end if;
    return jsonb_build_object('id', v_meme_contenu.id, 'action', 'double', 'verdict', v_meme_contenu.verdict,
      'compte', v_meme_contenu.compte, 'somme_des_lignes', v_meme_contenu.somme_des_lignes, 'ecart', v_meme_contenu.ecart,
      'nombre_lignes', v_meme_contenu.nombre_lignes,
      'lignes_expliquees', (select count(*) from public.prix_achat_lignes l
                            where l.document_id = v_meme_contenu.id and l.controle = 'écart expliqué'));
  end if;
  if v_meme_fichier.id is not null and v_meme_contenu.id is not null and v_meme_contenu.id <> v_meme_fichier.id then
    raise exception 'Cette nouvelle lecture du fichier a le même contenu qu''un autre document déjà enregistré (%) : retirer l''un des deux d''abord.',
      v_meme_contenu.id using errcode = '23505';
  end if;
  if v_meme_fichier.id is not null and v_meme_numero.id is not null and v_meme_numero.id <> v_meme_fichier.id then
    raise exception 'Cette nouvelle lecture du fichier porte le numéro d''une autre % du même fournisseur, déjà enregistrée (%) : retirer l''une des deux d''abord.',
      v_type, v_meme_numero.id using errcode = '23505';
  end if;

  if v_meme_fichier.id is not null then
    -- Une nouvelle lecture du même fichier repart de zéro : ses lignes, ses lignes de côté, son doute, son « compte » ; un
    -- « Garder quand même » donné à l'ancienne lecture ne vaut pas pour la nouvelle.
    v_id := v_meme_fichier.id;
    v_action := 'remplace';
    delete from public.prix_achat_lignes l where l.document_id = v_id;
    update public.prix_achat_documents d set
      fournisseur = btrim(p_document ->> 'fournisseur'),
      type_document = v_type,
      numero_document = nullif(btrim(p_document ->> 'numero_document'), ''),
      version = nullif(btrim(p_document ->> 'version'), ''),
      date_document = v_date,
      monnaie = coalesce(p_document ->> 'monnaie', 'CHF'),
      total_ht_imprime = v_total,
      somme_des_lignes = v_somme,
      nombre_lignes = v_n,
      lignes_non_lues = v_non_lues,
      lignes_de_cote = v_de_cote,
      verdict = v_verdict,
      compte = v_compte,
      doute = v_doute,
      garde_par = null,
      garde_le = null,
      explication = nullif(btrim(p_document ->> 'explication'), ''),
      cle_contenu = v_contenu,
      -- Un chemin déjà connu n'est jamais perdu (le fichier resterait dans le seau sans document).
      chemin_fichier = coalesce(v_chemin, d.chemin_fichier),
      company_id = coalesce(v_company, d.company_id),
      remplace_le = now()
    where d.id = v_id;
  else
    v_action := 'cree';
    insert into public.prix_achat_documents (fournisseur, type_document, numero_document, version, date_document, monnaie,
      total_ht_imprime, somme_des_lignes, nombre_lignes, lignes_non_lues, lignes_de_cote, verdict, compte, doute, explication,
      empreinte_fichier, cle_contenu, chemin_fichier, company_id, depose_par)
    values (btrim(p_document ->> 'fournisseur'), v_type, nullif(btrim(p_document ->> 'numero_document'), ''),
      nullif(btrim(p_document ->> 'version'), ''), v_date, coalesce(p_document ->> 'monnaie', 'CHF'), v_total, v_somme, v_n,
      v_non_lues, v_de_cote, v_verdict, v_compte, v_doute, nullif(btrim(p_document ->> 'explication'), ''), v_empreinte, v_contenu,
      v_chemin, v_company, (select auth.uid()))
    returning id into v_id;
  end if;

  for e, v_rang in select t.e, t.o from jsonb_array_elements(p_lignes) with ordinality t(e, o) loop
    perform public.prix_achat_ligne_ecrire(v_id, v_rang::integer, e, false);
  end loop;

  select count(*) into v_expliquees from public.prix_achat_lignes l where l.document_id = v_id and l.controle = 'écart expliqué';
  return jsonb_build_object('id', v_id, 'action', v_action, 'verdict', v_verdict, 'compte', v_compte,
    'somme_des_lignes', v_somme, 'ecart', v_total - v_somme, 'nombre_lignes', v_n, 'lignes_expliquees', v_expliquees);
end;
$$;

revoke all on function public.prix_achat_enregistrer(jsonb, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.prix_achat_enregistrer(jsonb, jsonb) to authenticated, service_role;

comment on function public.prix_achat_enregistrer(jsonb, jsonb) is
  'Prix d''achat fournisseurs : la seule porte d''écriture d''un document. Contrôle le document et chaque ligne (prix_achat_ligne_controler), range les lignes mises de côté (« a_voir »), calcule la somme, le verdict et « compte » (juste, ou écart égal aux montants des lignes de côté à 0,05 près ; jamais d''office en cas de doute), écrit le tout en une transaction ; même fichier : remplacé (lecture neuve) ; autre fichier au même contenu, ou facture (avoir) du même fournisseur au même numéro : « double », rien d''écrit. L''équipe ou le serveur (20261128100000).';

-- 3c. « Garder quand même » : les prix d'un document à écart, non lu ou douteux comptent (le doute reste comme trace).

create function public.prix_achat_garder(p_document uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
declare
  v_compte boolean;
begin
  if not (coalesce((select public.is_team_member()), false) or (select auth.role()) = 'service_role') then
    raise exception 'Réservé à l''équipe.' using errcode = '42501';
  end if;
  if p_document is null then
    raise exception 'Document obligatoire.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(7323, 1);
  select d.compte into v_compte from public.prix_achat_documents d where d.id = p_document;
  if not found then
    return jsonb_build_object('action', 'absent');
  end if;
  if v_compte then
    return jsonb_build_object('action', 'deja');
  end if;
  update public.prix_achat_documents d
  set compte = true, garde_par = (select auth.uid()), garde_le = now()
  where d.id = p_document;
  return jsonb_build_object('action', 'garde');
end;
$$;

revoke all on function public.prix_achat_garder(uuid) from public, anon, authenticated, service_role;
grant execute on function public.prix_achat_garder(uuid) to authenticated, service_role;

comment on function public.prix_achat_garder(uuid) is
  'Prix d''achat fournisseurs : « Garder quand même ». Les prix du document comptent (compte, garde_par, garde_le) ; sans effet si déjà vrai. Rend { action : garde, deja, absent }. L''équipe ou le serveur (20261128100000).';

-- 3d. Décider d'une ligne mise de côté : « Laisser de côté » ou « Taper le prix ».

create function public.prix_achat_ligne_de_cote(p_document uuid, p_rang integer, p_action text, p_ligne jsonb default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
-- p_action « laisser » : la ligne de côté devient « laissee ». « saisir » : p_ligne (mêmes clés et mêmes contrôles qu'une
-- ligne de prix_achat_enregistrer) est ajoutée au document (saisie_main, au rang suivant), la ligne de côté devient
-- « saisie », la somme, l'écart et le verdict sont recalculés ; « compte » ne repasse jamais à faux (il devient vrai si le
-- total est désormais juste, sauf doute de la lecture : seul prix_achat_garder lève un doute). La clé du contenu ne change pas : elle dit ce qui a été lu du fichier, pas ce qui a été tapé.
-- Rend { action : laissee, saisie ; verdict ; ecart }.
declare
  d public.prix_achat_documents;
  v_ligne jsonb;
  v_rang_ligne integer;
  v_somme numeric;
  v_n integer;
  v_verdict text;
  v_etat text;
  v_ecart numeric;
begin
  if not (coalesce((select public.is_team_member()), false) or (select auth.role()) = 'service_role') then
    raise exception 'Réservé à l''équipe.' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('laisser', 'saisir') then
    raise exception 'Action « % » inconnue (laisser, saisir).', p_action using errcode = '22023';
  end if;
  if p_document is null or p_rang is null then
    raise exception 'Le document et le numéro de la ligne mise de côté sont obligatoires.' using errcode = '22023';
  end if;
  if p_action = 'laisser' and p_ligne is not null then
    raise exception 'Laisser de côté : aucune ligne à taper.' using errcode = '22023';
  end if;
  if p_action = 'saisir' and p_ligne is null then
    raise exception 'Taper le prix : la ligne tapée est obligatoire.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(7323, 1);
  select * into d from public.prix_achat_documents x where x.id = p_document;
  if not found then
    raise exception 'Document introuvable (déjà retiré ?).' using errcode = '22023';
  end if;
  select t.e into v_ligne from jsonb_array_elements(d.lignes_de_cote) t(e) where (t.e ->> 'rang')::integer = p_rang;
  if v_ligne is null then
    raise exception 'Ligne mise de côté n° % introuvable sur ce document.', p_rang using errcode = '22023';
  end if;
  if v_ligne ->> 'etat' <> 'a_voir' then
    raise exception 'Ligne mise de côté n° % : déjà décidée (%).', p_rang,
      case v_ligne ->> 'etat' when 'laissee' then 'laissée de côté' when 'saisie' then 'prix tapé' else v_ligne ->> 'etat' end
      using errcode = '22023';
  end if;

  if p_action = 'saisir' then
    perform public.prix_achat_ligne_controler(p_ligne, 'Ligne saisie');
    select coalesce(max(l.rang), 0) + 1 into v_rang_ligne from public.prix_achat_lignes l where l.document_id = d.id;
    perform public.prix_achat_ligne_ecrire(d.id, v_rang_ligne, p_ligne, true);
    v_etat := 'saisie';
  else
    v_etat := 'laissee';
  end if;

  select coalesce(sum(l.montant) filter (where not l.hors_total), 0), count(*)::integer into v_somme, v_n
  from public.prix_achat_lignes l where l.document_id = d.id;
  v_verdict := public.prix_achat_verdict(d.total_ht_imprime, v_somme, v_n, d.monnaie);

  update public.prix_achat_documents x set
    lignes_de_cote = (
      select jsonb_agg(case when (t.e ->> 'rang')::integer = p_rang then t.e || jsonb_build_object('etat', v_etat) else t.e end
                       order by t.o)
      from jsonb_array_elements(x.lignes_de_cote) with ordinality t(e, o)),
    somme_des_lignes = v_somme,
    nombre_lignes = v_n,
    verdict = v_verdict,
    -- Un doute ne se lève que par « Garder quand même » (prix_achat_garder), jamais par un total devenu juste.
    compte = x.compte or (v_verdict = 'juste' and x.doute is null)
  where x.id = d.id
  returning x.ecart into v_ecart;

  return jsonb_build_object('action', case v_etat when 'saisie' then 'saisie' else 'laissee' end,
    'verdict', v_verdict, 'ecart', v_ecart);
end;
$$;

revoke all on function public.prix_achat_ligne_de_cote(uuid, integer, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.prix_achat_ligne_de_cote(uuid, integer, text, jsonb) to authenticated, service_role;

comment on function public.prix_achat_ligne_de_cote(uuid, integer, text, jsonb) is
  'Prix d''achat fournisseurs : décide d''une ligne mise de côté. « laisser » : laissée ; « saisir » : la ligne tapée (mêmes contrôles) est ajoutée, somme, écart et verdict recalculés, « compte » jamais remis à faux. Refus si la ligne n''existe pas ou est déjà décidée. L''équipe ou le serveur (20261128100000).';

-- =====================================================================================================================
-- 4. Retirer un document déposé par erreur.

create function public.prix_achat_retirer(p_document uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
declare
  v_chemin text;
  v_trouve boolean;
begin
  if not (coalesce((select public.is_team_member()), false) or (select auth.role()) = 'service_role') then
    raise exception 'Réservé à l''équipe.' using errcode = '42501';
  end if;
  if p_document is null then
    raise exception 'Document obligatoire.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(7323, 1);
  delete from public.prix_achat_documents d where d.id = p_document
  returning d.chemin_fichier, true into v_chemin, v_trouve;
  -- Le chemin, pour que l'application supprime le fichier du seau ; '' si le document n'avait pas de fichier ; null s'il
  -- n'existait pas (déjà retiré).
  return case when v_trouve then coalesce(v_chemin, '') end;
end;
$$;

revoke all on function public.prix_achat_retirer(uuid) from public, anon, authenticated, service_role;
grant execute on function public.prix_achat_retirer(uuid) to authenticated, service_role;

comment on function public.prix_achat_retirer(uuid) is
  'Prix d''achat fournisseurs : retire un document et ses lignes. Rend le chemin du fichier dans le seau « achats » (à supprimer ensuite par l''API du stockage), '''' sans fichier, null si le document n''existe pas. L''équipe ou le serveur (20261128100000).';

-- =====================================================================================================================
-- 5. La lecture de l'écran : par article.

create function public.prix_achat_articles(
  p_recherche text default null,
  p_sorte text default 'factures',
  p_limite integer default 200,
  p_decalage integer default 0
)
returns table (
  cle_fournisseur text,
  cle_article text,
  cle_unite text,
  fournisseur text,
  article text,
  designation text,
  complement text,
  unite text,
  monnaie text,
  dernier_prix numeric,
  dernier_le date,
  dernier_document_id uuid,
  dernier_type text,
  dernier_numero text,
  prix_min numeric,
  prix_max numeric,
  achats integer,
  lignes integer,
  quantite_totale numeric,
  lignes_expliquees integer,
  total integer
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
-- (Les colonnes rendues, fournisseur, article…, sont aussi des variables : dans une requête, le nom est celui de la colonne.)
declare
  v_motifs text[];
begin
  if p_sorte is null or p_sorte not in ('factures', 'offres') then
    raise exception 'prix_achat_articles : sorte « % » inconnue (factures, offres).', p_sorte using errcode = '22023';
  end if;
  if p_limite is null or p_limite < 1 or p_limite > 1000 then
    raise exception 'prix_achat_articles : de 1 à 1000 articles par page (p_limite = %).', p_limite using errcode = '22023';
  end if;
  if p_decalage is null or p_decalage < 0 then
    raise exception 'prix_achat_articles : décalage négatif.' using errcode = '22023';
  end if;
  -- Les mots (10 au plus), sans accents ni majuscules ; % et _ sont pris tels quels.
  select array_agg('%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%')
  into v_motifs
  from (select w from regexp_split_to_table(coalesce(public.cle_texte(left(p_recherche, 100)), ''), ' ') with ordinality s(w, o)
        where w <> '' order by o limit 10) m;

  return query
  with l as (
    select d.cle_fournisseur as kf, li.cle_article as ka, lower(coalesce(btrim(li.unite), '')) as ku, d.monnaie as km,
      d.fournisseur, li.article, li.designation, li.complement, li.unite, li.prix_net_unitaire as pnu, li.quantite,
      li.controle, d.id as doc, d.date_document, d.type_document, d.numero_document,
      li.cle_recherche || ' ' || d.cle_fournisseur as texte,
      row_number() over (
        partition by d.cle_fournisseur, li.cle_article, lower(coalesce(btrim(li.unite), '')), d.monnaie
        order by d.date_document desc nulls last, d.depose_le desc, d.numero_document desc nulls last,
                 d.version desc nulls last, d.id desc, li.rang desc) as r
    from public.prix_achat_lignes li
    join public.prix_achat_documents d on d.id = li.document_id
    where d.compte and li.nature = 'article' and li.quantite > 0 and li.prix_net_unitaire > 0
      and case p_sorte
            when 'factures' then d.type_document = 'facture' and not li.hors_total
            else d.type_document in ('offre', 'confirmation de commande') end
  ), g as (
    select l.kf, l.ka, l.ku, l.km,
      max(l.fournisseur) filter (where l.r = 1) as fournisseur,
      max(l.article) filter (where l.r = 1) as article,
      max(l.designation) filter (where l.r = 1) as designation,
      max(l.complement) filter (where l.r = 1) as complement,
      max(l.unite) filter (where l.r = 1) as unite,
      max(l.pnu) filter (where l.r = 1) as dernier_prix,
      max(l.date_document) filter (where l.r = 1) as dernier_le,
      (array_agg(l.doc) filter (where l.r = 1))[1] as dernier_document_id,
      max(l.type_document) filter (where l.r = 1) as dernier_type,
      max(l.numero_document) filter (where l.r = 1) as dernier_numero,
      min(l.pnu) as prix_min, max(l.pnu) as prix_max,
      count(distinct l.doc)::integer as achats, count(*)::integer as lignes, sum(l.quantite) as quantite_totale,
      (count(*) filter (where l.controle = 'écart expliqué'))::integer as lignes_expliquees,
      bool_or(v_motifs is null or l.texte like all (v_motifs)) as trouve
    from l
    group by l.kf, l.ka, l.ku, l.km
  )
  select g.kf, g.ka, g.ku, g.fournisseur, g.article, g.designation, g.complement, g.unite, g.km, g.dernier_prix,
    g.dernier_le, g.dernier_document_id, g.dernier_type, g.dernier_numero, g.prix_min, g.prix_max, g.achats, g.lignes,
    g.quantite_totale, g.lignes_expliquees, (count(*) over ())::integer
  from g
  where g.trouve
  order by coalesce(public.cle_texte(g.designation), g.ka), g.kf, g.ku, g.km, g.ka
  limit p_limite offset p_decalage;
end;
$$;

revoke all on function public.prix_achat_articles(text, text, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.prix_achat_articles(text, text, integer, integer) to authenticated, service_role;

comment on function public.prix_achat_articles(text, text, integer, integer) is
  'Prix d''achat fournisseurs, par article (fournisseur + numéro d''article ou désignation + unité + monnaie), seulement les documents qui comptent : dernier prix net par unité, sa date et son document, plus bas et plus haut, achats, lignes, quantité totale. p_sorte : « factures » (prix payés) ou « offres » (offres et confirmations). Recherche par mots. Légère, hors de la file commune (20261128100000).';

-- =====================================================================================================================
-- 6. Le seau des fichiers déposés : privé, réservé à l'équipe.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('achats', 'achats', false, 20971520,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;

-- Les règles de storage.objects valent pour tous les seaux : chacune est limitée au seau « achats ». Pas de règle
-- « update » : un fichier déposé n'est jamais remplacé (même empreinte, même fichier).
create policy "Équipe : dépôt des pièces d'achat" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'achats' and (select public.is_team_member())
    and name ~ '^([0-9a-f]{32}|[0-9a-f]{64})\.(pdf|jpg|jpeg|png|webp|heic)$');
create policy "Équipe : lecture des pièces d'achat" on storage.objects
  for select to authenticated using (bucket_id = 'achats' and (select public.is_team_member()));
create policy "Équipe : suppression des pièces d'achat" on storage.objects
  for delete to authenticated using (bucket_id = 'achats' and (select public.is_team_member()));

-- =====================================================================================================================
-- 7. Le type de tâche « achats » : la lecture d'un fichier déposé (une tâche par fichier). Les autres types, inchangés.

alter table public.jobs drop constraint jobs_type_check;
alter table public.jobs
  add constraint jobs_type_check check (type in ('collect','dossier','draft','drafts','daily','followups','architects','digest','estimate','quote','contact','achats'));

-- Un même fichier, une lecture à la fois.
create unique index jobs_achats_un_fichier_unique on public.jobs ((payload ->> 'md5'))
  where type = 'achats' and status in ('queued', 'running');
comment on index public.jobs_achats_un_fichier_unique is
  'Une seule tâche « achats » en file ou en cours par fichier (empreinte md5) : un second dépôt simultané reçoit 23505 (20261128100000).';
