#!/bin/sh
# Essai à plusieurs sessions du crochet public.file_commune() (migration 20261119300000), comme PostgREST le fait pour
# chaque requête : begin ; rôle ; request.path ; le crochet (une instruction) ; la lecture (une autre instruction) ; commit.
#   1. L'ordre : une session tient la file ; six autres arrivent l'une après l'autre ; elles passent dans l'ordre d'arrivée.
#   2. Ce qui n'attend pas : pendant que la file est tenue, une lecture de table, une fonction hors liste et une requête
#      anonyme passent le crochet tout de suite.
#   3. La renonciation : la file tenue 7,9 s (sous la coupure de 8 s), une lecture qui attend renonce au bout de 7 s avec YZ503 (HTTP 503 par l'API).
#   4. L'attente compte à part : avec la coupure de 8 s de l'API, une lecture qui a attendu 3 s puis lit 6 s passe (9 s en tout).
#   5. Une lecture coupée rend la file : coupée à 2 s (57014), la suivante passe aussitôt après.
# Aucune ligne écrite. Durée : environ 25 s.
#
#   sh supabase/tests/file_commune_verrous.sh           base jetable (vide, avec le seul crochet tiré de la migration), supprimée à la fin
#   sh supabase/tests/file_commune_verrous.sh <base>    une base donnée du même serveur, où la migration est appliquée

# Jamais sur la base partagée (postgres) : l'essai tient la file près de 8 s, et les écrans qu'on y mesure attendraient.
if [ "$1" = postgres ]; then
  echo "refusé : jamais sur la base partagée (postgres) ; lancez sans argument pour une base jetable"
  exit 1
fi
CONTENEUR=${CONTENEUR:-supabase_db_yzox-command}
ICI=$(cd "$(dirname "$0")" && pwd)
if [ -n "$1" ]; then
  BASE="$1"
else
  BASE="essai_file_commune_$$"
  echo "base jetable : $BASE"
  docker exec "$CONTENEUR" psql -U supabase_admin -d postgres -qAt -c "create database $BASE" -c "alter database $BASE owner to postgres" || exit 1
  # Le crochet seul, tel que la plus récente migration qui le définit le crée (20261125100000 : create or replace, avec
  # chantiers_ecran et pastille dans sa liste), avec les droits posés par 20261119300000 (sans le réglage du rôle
  # authenticator, commun à tout le serveur).
  DERNIERE=$(grep -l -E '^create (or replace )?function public\.file_commune\(\)' "$ICI"/../migrations/*.sql | sort | tail -n 1)
  echo "crochet tiré de $(basename "$DERNIERE")"
  { sed -E -n '/^create (or replace )?function public\.file_commune\(\)/,/^\$\$;/p' "$DERNIERE"
    sed -n '/^revoke all on function public.file_commune/p;/^grant execute on function public.file_commune/p' "$ICI/../migrations/20261119300000_file_commune.sql"
  } | docker exec -i "$CONTENEUR" psql -U postgres -d "$BASE" -X -q -v ON_ERROR_STOP=1 || exit 1
  SUPPRIMER=1
fi
DIR=$(mktemp -d)
fin() {
  rm -rf "$DIR"
  if [ -n "$SUPPRIMER" ]; then docker exec "$CONTENEUR" psql -U supabase_admin -d postgres -qAt -c "drop database if exists $BASE" > /dev/null; fi
}
trap fin EXIT
PSQL="docker exec -i $CONTENEUR psql -U postgres -d $BASE -X -q -At"
ECHECS=0
echec() { echo "ÉCHEC : $1"; ECHECS=$((ECHECS + 1)); }
ok() { echo "ok : $1"; }

# Une requête de l'API : $1 rôle, $2 chemin, $3 ce que fait la lecture (SQL), $4 étiquette. Les lignes « t=… » donnent les
# heures (en ms depuis l'époque) d'arrivée et de passage du crochet.
requete() {
  $PSQL -v ON_ERROR_STOP=1 <<SQL
begin;
set local statement_timeout = '8s';
set local lock_timeout = '8s';
set local role $1;
select set_config('request.path', '$2', true) \g /dev/null
select 'arrivee $4 ' || (extract(epoch from clock_timestamp()) * 1000)::bigint;
select public.file_commune();
select 'passee $4 ' || (extract(epoch from clock_timestamp()) * 1000)::bigint;
$3;
select 'finie $4 ' || (extract(epoch from clock_timestamp()) * 1000)::bigint;
commit;
SQL
}
heure() { grep "^$1 $2 " "$3" | awk '{print $3}'; }

# --- 1 et 2 : l'ordre, et ce qui n'attend pas ----------------------------------------------------------------------------
requete authenticated /rpc/chantiers_page "select pg_sleep(2)" tenante > "$DIR/tenante" 2>&1 &
sleep 0.4
for n in 1 2 3 4 5 6; do
  # 20261122100000 : la troisième est la lecture de l'écran Chantiers (chantiers_ecran) ; 20261125100000 : la cinquième est
  # celle de la pastille de l'icône (pastille) : elles attendent leur tour comme les autres.
  CHEMIN=/rpc/accueil; [ "$n" = 3 ] && CHEMIN=/rpc/chantiers_ecran; [ "$n" = 5 ] && CHEMIN=/rpc/pastille
  requete authenticated "$CHEMIN" "select pg_sleep(0.05)" "l$n" > "$DIR/l$n" 2>&1 &
  sleep 0.1
done
requete authenticated /companies "select 1" table > "$DIR/table" 2>&1
requete authenticated /rpc/won_wall "select 1" horsliste > "$DIR/horsliste" 2>&1
requete anon /rpc/chantiers_page "select 1" anonyme > "$DIR/anonyme" 2>&1
wait
ORDRE_ARRIVEE=$(for n in 1 2 3 4 5 6; do echo "$(heure arrivee "l$n" "$DIR/l$n") l$n"; done | sort -n | awk '{printf "%s ", $2}')
ORDRE_PASSAGE=$(for n in 1 2 3 4 5 6; do echo "$(heure passee "l$n" "$DIR/l$n") l$n"; done | sort -n | awk '{printf "%s ", $2}')
if [ "$ORDRE_ARRIVEE" = "$ORDRE_PASSAGE" ] && [ -n "$ORDRE_PASSAGE" ]; then ok "1 : servies dans l'ordre d'arrivée ($ORDRE_PASSAGE)"; else echec "1 : arrivée $ORDRE_ARRIVEE, passage $ORDRE_PASSAGE"; fi
FIN_TENANTE=$(heure finie tenante "$DIR/tenante")
PREMIERE=$(heure passee l1 "$DIR/l1")
if [ -n "$PREMIERE" ] && [ "$PREMIERE" -ge "$FIN_TENANTE" ]; then ok "1 : la première attend la fin de la tenante ($((PREMIERE - FIN_TENANTE)) ms après)"; else echec "1 : la première est passée avant la fin de la tenante"; fi
for q in table horsliste anonyme; do
  A=$(heure arrivee $q "$DIR/$q"); P=$(heure passee $q "$DIR/$q")
  if [ -n "$P" ] && [ $((P - A)) -lt 100 ]; then ok "2 : $q passe le crochet en $((P - A)) ms pendant que la file est tenue"; else echec "2 : $q a attendu ($(cat "$DIR/$q"))"; fi
done

# --- 3 : la renonciation après 7 s -------------------------------------------------------------------------------------
requete service_role /rpc/notes_verifier_tranche "select pg_sleep(7.9)" tenante > "$DIR/tenante3" 2>&1 &
sleep 0.4
requete authenticated /rpc/chantiers_page "select 1" attente > "$DIR/attente3" 2>&1
wait
A=$(heure arrivee attente "$DIR/attente3")
if grep -q 'YZ503' "$DIR/attente3" && ! grep -q '^passee' "$DIR/attente3"; then
  ok "3 : renonce avec YZ503 ($(grep -o 'attendait depuis [0-9]* ms' "$DIR/attente3"))"
else
  echec "3 : $(cat "$DIR/attente3")"
fi
grep -q '^finie tenante' "$DIR/tenante3" && ok "3 : la tenante finit sa lecture" || echec "3 : tenante $(cat "$DIR/tenante3")"

# --- 4 : l'attente compte à part ---------------------------------------------------------------------------------------
requete authenticated /rpc/chantiers_page "select pg_sleep(3)" tenante > "$DIR/tenante4" 2>&1 &
sleep 0.3
requete authenticated /rpc/chantiers_chiffres "select pg_sleep(6)" longue > "$DIR/longue4" 2>&1
wait
A=$(heure arrivee longue "$DIR/longue4"); F=$(heure finie longue "$DIR/longue4")
if [ -n "$F" ] && [ $((F - A)) -gt 8000 ]; then ok "4 : attente puis lecture de 6 s : passée en $((F - A)) ms (plus que la coupure de 8 s)"; else echec "4 : $(cat "$DIR/longue4")"; fi

# --- 5 : une lecture coupée rend la file -------------------------------------------------------------------------------
$PSQL <<SQL > "$DIR/coupee5" 2>&1 &
begin;
set local statement_timeout = '2s';
set local role authenticated;
select set_config('request.path', '/rpc/chantiers_page', true) \g /dev/null
select public.file_commune();
select pg_sleep(5);
commit;
SQL
sleep 0.3
requete authenticated /rpc/accueil "select 1" suivante > "$DIR/suivante5" 2>&1
wait
A=$(heure arrivee suivante "$DIR/suivante5"); P=$(heure passee suivante "$DIR/suivante5")
if grep -q 'statement timeout' "$DIR/coupee5" && [ -n "$P" ] && [ $((P - A)) -lt 2500 ]; then
  ok "5 : la lecture coupée à 2 s rend la file ; la suivante passe après $((P - A)) ms"
else
  echec "5 : coupée $(cat "$DIR/coupee5") ; suivante $(cat "$DIR/suivante5")"
fi

# Rien ne reste : aucun verrou de la file après les essais.
RESTE=$($PSQL -c "select count(*) from pg_locks where locktype = 'advisory' and classid = 7320")
[ "$RESTE" = 0 ] && ok "aucun verrou de la file ne reste" || echec "$RESTE verrous de la file restent"

if [ "$ECHECS" -gt 0 ]; then echo "file_commune_verrous : $ECHECS échec(s)"; exit 1; fi
echo "file_commune_verrous : tous les essais passent"
