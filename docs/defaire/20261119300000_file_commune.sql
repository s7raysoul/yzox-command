-- Défaire 20261119300000_file_commune : coupe la file commune des lectures lourdes et retire son crochet.
-- À passer tel quel dans le SQL Editor de Supabase (le fichier entier, en une seule exécution), ou :
--   psql -v ON_ERROR_STOP=1 -f docs/defaire/20261119300000_file_commune.sql
--
-- En une transaction : retire le réglage pgrst.db_pre_request du rôle authenticator, demande à PostgREST de relire sa
-- configuration (le message part à la fin de la transaction), retire la fonction public.file_commune() et la ligne
-- d'historique de la migration. Passé une seconde fois : rien ne change (réglage déjà absent, fonction déjà retirée).
--
-- Pour seulement couper la file, sans rien retirer (la fonction, sans le réglage, n'est plus appelée par personne) :
--   alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';
--
-- À savoir : PostgREST relit sa configuration quelques millisecondes après la fin de la transaction. Une requête de
-- l'API qui tombe dans cet instant appelle encore le crochet, déjà retiré, et reçoit une erreur (404, code 42883) ; elle
-- seule, la suivante passe. Pour n'en avoir aucune : d'abord la commande ci-dessus, puis ce script une seconde plus tard.

begin;

alter role authenticator reset pgrst.db_pre_request;
notify pgrst, 'reload config';

drop function if exists public.file_commune();

delete from supabase_migrations.schema_migrations where version = '20261119300000';

commit;
