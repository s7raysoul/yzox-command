#!/bin/sh
# Essai à deux sessions des notes gardées en table (migration 20261117557000 appliquée) : deux écritures concurrentes ne
# laissent jamais une note d'avant.
#   A (l'analyse d'un avis réécrite, comme la reprise d'analyse) écrit, recalcule les paires de l'avis et ne valide pas
#     encore ; B (la fiche d'une entreprise modifiée : ses cantons) recalcule toutes les paires de l'entreprise, dont celle
#     de cet avis. Sans verrou, B lirait l'analyse d'avant (pas encore validée) et réécrirait la paire après A : une note
#     d'avant resterait. Avec le verrou du recalcul, B attend A, puis lit sa nouvelle analyse : la table = le calcul.
# Ni l'un ni l'autre ne doit finir en interblocage. Les valeurs d'origine sont remises à la fin.
#
#   sh supabase/tests/notes_en_table_verrous.sh            copie jetable de la base locale, créée puis supprimée
#   sh supabase/tests/notes_en_table_verrous.sh <base>     une base donnée du même serveur

# Jamais sur la base partagée (postgres) : cet essai valide des écritures le temps de l'essai.
if [ "$1" = postgres ]; then
  echo "refusé : jamais sur la base partagée (postgres) ; lancez sans argument pour une copie jetable"
  exit 1
fi
CONTENEUR=supabase_db_yzox-command
if [ -n "$1" ]; then
  BASE="$1"
else
  BASE="essai_notes_verrous_$$"
  echo "copie jetable : $BASE"
  docker exec "$CONTENEUR" sh -c "pg_dump -U supabase_admin -d postgres -Fc -f /tmp/$BASE.dump \
    && psql -U supabase_admin -d postgres -qAt -c 'create database $BASE' -c 'alter database $BASE owner to postgres' \
    && pg_restore -U supabase_admin -d $BASE /tmp/$BASE.dump > /dev/null 2>&1; rm -f /tmp/$BASE.dump" || exit 1
  SUPPRIMER=1
fi
PSQL="docker exec -i $CONTENEUR psql -U postgres -d $BASE -X -q -At"
DIR=$(mktemp -d)

# L'avis : une analyse lisible dont la note pour l'entreprise est 0 ; l'entreprise : la première active.
C=$($PSQL -c "select id from public.companies where is_active order by id limit 1")
P=$($PSQL -c "select n.project_id from public.notes_des_paires n join public.project_analyses a on a.project_id = n.project_id
  where n.company_id = '$C' and n.note = 0 and a.error is null and a.is_relevant_work is distinct from false order by n.project_id limit 1")
CODE=$($PSQL -c "select cfc_codes[1] from public.companies where id = '$C'")
if [ -z "$C" ] || [ -z "$P" ] || [ -z "$CODE" ]; then echo "notes_en_table_verrous : pas d'avis ni d'entreprise à essayer"; exit 1; fi
$PSQL -c "select trades::text from public.project_analyses where project_id = '$P'" > "$DIR/trades"
$PSQL -c "select cantons::text from public.companies where id = '$C'" > "$DIR/cantons"

fin() {
  $PSQL -v trades="$(cat "$DIR/trades")" -v cantons="$(cat "$DIR/cantons")" > /dev/null 2>&1 <<SQL
update public.project_analyses set trades = :'trades'::jsonb where project_id = '$P';
update public.companies set cantons = :'cantons'::text[] where id = '$C';
SQL
  rm -rf "$DIR"
  if [ -n "$SUPPRIMER" ]; then docker exec "$CONTENEUR" psql -U supabase_admin -d postgres -qAt -c "drop database if exists $BASE" > /dev/null; fi
}
trap fin EXIT

attente() { echo "select 'b attend : ' || exists (select 1 from pg_locks l join pg_stat_activity a on a.pid = l.pid
  where a.application_name = 'essai_b' and l.locktype = 'advisory' and not l.granted);"; }

# A : la nouvelle analyse (le métier de l'entreprise, sûr), recalcul, puis 3 secondes avant de valider.
{ printf 'set application_name = essai_a;\nbegin;\n'
  printf "update public.project_analyses set trades = '[{\"cfc\": \"%s\", \"confidence\": \"haute\", \"reason\": \"[Essai] métier cité\"}]' where project_id = '%s';\n" "$CODE" "$P"
  printf "select 'A note : ' || note from public.notes_des_paires where project_id = '%s' and company_id = '%s';\n" "$P" "$C"
  printf 'select pg_sleep(3);\n'; attente; printf 'commit;\n'; } | $PSQL > "$DIR/a" 2>&1 &
A=$!; sleep 1
# B : les cantons de l'entreprise, dans un autre ordre (une colonne lue par la note : ses paires sont recalculées).
{ printf 'set application_name = essai_b;\nbegin;\nset local lock_timeout = %s;\n' "'20s'"
  printf "update public.companies set cantons = array(select x from unnest(cantons) x order by x desc) where id = '%s';\n" "$C"
  printf "select 'B note : ' || note from public.notes_des_paires where project_id = '%s' and company_id = '%s';\n" "$P" "$C"
  printf 'commit;\n'; } | $PSQL > "$DIR/b" 2>&1 &
B=$!; wait $A; wait $B
cat "$DIR/a" "$DIR/b"
ECART=$($PSQL -c "select (select count(*) from (select * from public.notes_des_paires where project_id = '$P' or company_id = '$C'
    except all select * from public.notes_par_entreprise_calcul where project_id = '$P' or company_id = '$C') x)
  + (select count(*) from (select * from public.notes_par_entreprise_calcul where project_id = '$P' or company_id = '$C'
    except all select * from public.notes_des_paires where project_id = '$P' or company_id = '$C') y)")
FINALE=$($PSQL -c "select note from public.notes_des_paires where project_id = '$P' and company_id = '$C'")
echo "fin : note $FINALE, écart avec le calcul $ECART"
if grep -q "b attend : true" "$DIR/a" && [ "$ECART" = 0 ] && [ "$FINALE" != 0 ] && ! grep -qi "deadlock\|interblocage\|ERROR" "$DIR/a" "$DIR/b"; then
  echo "notes_en_table_verrous : tout est passé"
else
  echo "notes_en_table_verrous : ÉCHEC"; exit 1
fi
