#!/bin/sh
# Essai à deux sessions de rouvrir_question (migration 20261117450000 appliquée) : une réponse qui part pendant qu'on rouvre.
#   1. La session A réserve la réponse (l'écriture d'envoyerReponse : status « envoye », « Envoi en cours ») sans finir ; la
#      session B rouvre la question. B attend A ; A valide ; B est refusée (409, « déjà partie ») : la question reste traitée.
#   2. Dans l'autre sens : B rouvre sans finir ; A réserve. A attend B ; B valide (question en attente) ; A part (la question
#      redevient traitée par marquerRepondue, côté code).
# Ni l'un ni l'autre ne doit finir en interblocage. Les lignes d'essai sont retirées à la fin.
#
#   sh supabase/tests/rouvrir_question_verrous.sh            copie jetable de la base locale, créée puis supprimée
#   sh supabase/tests/rouvrir_question_verrous.sh <base>     une base donnée du même serveur

# Jamais sur la base partagée (postgres) : ces essais valident des lignes « [Essai] » le temps de l'essai, ce qui fausse les
# relevés et les tests des autres pendant qu'elles existent. Sans argument, une copie jetable est faite (et supprimée).
if [ "$1" = postgres ]; then
  echo "refusé : jamais sur la base partagée (postgres) ; lancez sans argument pour une copie jetable"
  exit 1
fi
CONTENEUR=supabase_db_yzox-command
if [ -n "$1" ]; then
  BASE="$1"
else
  BASE="essai_verrous_$$"
  echo "copie jetable : $BASE"
  docker exec "$CONTENEUR" sh -c "pg_dump -U supabase_admin -d postgres -Fc -f /tmp/$BASE.dump \
    && psql -U supabase_admin -d postgres -qAt -c 'create database $BASE' -c 'alter database $BASE owner to postgres' \
    && pg_restore -U supabase_admin -d $BASE /tmp/$BASE.dump > /dev/null 2>&1; rm -f /tmp/$BASE.dump" || exit 1
  SUPPRIMER=1
fi
PSQL="docker exec -i $CONTENEUR psql -U postgres -d $BASE -X -q -At"
U=e5bc0000-0000-4000-8000-00000000ad02
E=00000000-0000-4000-8000-00000000adb0
Q=00000000-0000-4000-8000-0000000ad0c1
M=00000000-0000-4000-8000-0000000ad0d1
R=00000000-0000-4000-8000-0000000ad0e1
MARQUE="2026-11-17 10:00:00+01"
SERVEUR="set local role service_role; select set_config('request.jwt.claims', '{\"role\":\"service_role\"}', true) \\g /dev/null"
EQUIPE="set local role authenticated; select set_config('request.jwt.claims', '{\"sub\":\"$U\",\"role\":\"authenticated\"}', true) \\g /dev/null"
DIR=$(mktemp -d)
fin() {
  $PSQL -c "delete from public.quotes where company_id = '$E'" -c "delete from public.companies where id = '$E'" -c "delete from auth.users where id = '$U'" > /dev/null 2>&1
  rm -rf "$DIR"
  if [ -n "$SUPPRIMER" ]; then docker exec "$CONTENEUR" psql -U supabase_admin -d postgres -qAt -c "drop database if exists $BASE" > /dev/null; fi
}
trap fin EXIT

$PSQL -v ON_ERROR_STOP=1 <<SQL || exit 1
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('$U', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-rouvrir-verrous@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = '$U';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values ('$E', '[Essai] Rouvrir verrou', '[Essai] RV', '{9977}', '{VD}', true);
-- Un devis jamais envoyé : un devis parti ne se supprime plus, et les lignes d'essai doivent partir à la fin.
insert into public.quotes (id, company_id, title, description, status, positions, total, version, client_name) values
  ('$Q', '$E', '[Essai] rouvrir verrou', '[Essai]', 'done', '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client');
insert into public.quote_messages (id, quote_id, kind, body, quote_version, handled_at, handled_by) values
  ('$M', '$Q', 'question', '[Essai] Question', 1, '$MARQUE', '$U');
insert into public.quote_message_replies (id, message_id, quote_id, body, recipient_email) values ('$R', '$M', '$Q', '[Essai] Réponse', 'client@exemple.local');
SQL

attente() { echo "select '$1 attend : ' || exists (select 1 from pg_locks l join pg_stat_activity a on a.pid = l.pid
  where a.application_name = 'essai_$1' and l.locktype = 'transactionid' and not l.granted);"; }
RESERVE="with x as (update public.quote_message_replies set status = 'envoye', sent_at = now(), send_error = 'Envoi en cours'
  where id = '$R' and status = 'a_valider' returning 1) select 'A réserve : ' || count(*) from x;"
ROUVRE="do \$\$ declare q uuid; d text; begin
  q := public.rouvrir_question('$M', '$MARQUE'); raise notice 'B rouvre : %', q;
exception when sqlstate 'PGRST' then get stacked diagnostics d = pg_exception_detail; raise notice 'B refusée : % %', sqlerrm, d;
end \$\$;"
remettre() { $PSQL -c "update public.quote_message_replies set status = 'a_valider', sent_at = null, send_error = null where id = '$R'" \
  -c "update public.quote_messages set handled_at = '$MARQUE', handled_by = '$U' where id = '$M'" > /dev/null; }
etat() { $PSQL -c "select 'fin : question ' || case when m.handled_at is null then 'en attente' else 'traitée' end || ', réponse ' || r.status
  from public.quote_messages m join public.quote_message_replies r on r.message_id = m.id where m.id = '$M'"; }

# 1. A réserve d'abord ; B rouvre pendant ce temps.
{ printf 'set application_name = %s;\nbegin;\n%s\n%s\nselect pg_sleep(2);\n%s\ncommit;\n' essai_a "$SERVEUR" "$RESERVE" "$(attente b)"; } | $PSQL > "$DIR/a1" 2>&1 &
A=$!; sleep 1
{ printf 'set application_name = %s;\nbegin;\nset local lock_timeout = %s;\n%s\n%s\ncommit;\n' essai_b "'20s'" "$EQUIPE" "$ROUVRE"; } | $PSQL > "$DIR/b1" 2>&1 &
B=$!; wait $A; wait $B
echo "1. A réserve, B rouvre :"; cat "$DIR/a1" "$DIR/b1" | sed 's/^psql:[^N]*NOTICE: */NOTICE: /'; etat | tee "$DIR/e1"
remettre

# 2. B rouvre d'abord ; A réserve pendant ce temps.
{ printf 'set application_name = %s;\nbegin;\n%s\n%s\nselect pg_sleep(2);\n%s\ncommit;\n' essai_b "$EQUIPE" "$ROUVRE" "$(attente a)"; } | $PSQL > "$DIR/b2" 2>&1 &
B=$!; sleep 1
{ printf 'set application_name = %s;\nbegin;\nset local lock_timeout = %s;\n%s\n%s\ncommit;\n' essai_a "'20s'" "$SERVEUR" "$RESERVE"; } | $PSQL > "$DIR/a2" 2>&1 &
A=$!; wait $A; wait $B
echo "2. B rouvre, A réserve :"; cat "$DIR/b2" "$DIR/a2" | sed 's/^psql:[^N]*NOTICE: */NOTICE: /'; etat | tee "$DIR/e2"

cat "$DIR/a1" "$DIR/b1" > "$DIR/r1"; cat "$DIR/a2" "$DIR/b2" > "$DIR/r2"
if grep -q "b attend : true" "$DIR/r1" && grep -q "B refusée : .*déjà partie" "$DIR/r1" && grep -q "A réserve : 1" "$DIR/r1" \
   && grep -q "fin : question traitée, réponse envoye" "$DIR/e1" \
   && grep -q "a attend : true" "$DIR/r2" && grep -q "B rouvre : $Q" "$DIR/r2" && grep -q "A réserve : 1" "$DIR/r2" \
   && grep -q "fin : question en attente, réponse envoye" "$DIR/e2" && ! grep -qi "deadlock\|interblocage" "$DIR/r1" "$DIR/r2"; then
  echo "rouvrir_question_verrous : tout est passé"
else
  echo "rouvrir_question_verrous : ÉCHEC"; exit 1
fi
