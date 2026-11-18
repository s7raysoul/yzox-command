#!/bin/sh
# Essai à deux sessions de relance_ecarter (migration 20261117550000 appliquée) : « Ne pas relancer » et la tâche du matin.
#   1. La tâche du matin (session A, clé de service) lit la date de relance de la lettre (posée par l'application à l'envoi),
#      puis, plus tard, ses relances, comme src/followups/run.ts (deux lectures). Entre les deux, le patron écarte la relance
#      (session B, relance_ecarter : écart et date effacée en une fois). A voit la relance écartée et veut la reprendre sur la
#      date lue avant : refusé (follow_ups_reprise_garde, la date a été effacée) ; rien n'est repris.
#   2. Le patron écarte (B, sans finir) ; une date est posée pendant ce temps (A) : A attend B, puis la date reste (posée après
#      l'écart) ; la tâche du matin peut alors reprendre la relance.
# Ni l'un ni l'autre ne doit finir en interblocage. Les lignes d'essai sont retirées à la fin.
#
#   sh supabase/tests/relance_ecarter_verrous.sh            copie jetable de la base locale, créée puis supprimée
#   sh supabase/tests/relance_ecarter_verrous.sh <base>     une base donnée du même serveur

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
U=e5cc0000-0000-4000-8000-00000000f201
E=00000000-0000-4000-8000-00000000f2a0
P=00000000-0000-4000-8000-00000000f201
D=00000000-0000-4000-8000-0000000f2001
R=00000000-0000-4000-8000-0000000f2101
SERVEUR="set local role service_role; select set_config('request.jwt.claims', '{\"role\":\"service_role\"}', true) \\g /dev/null"
EQUIPE="set local role authenticated; select set_config('request.jwt.claims', '{\"sub\":\"$U\",\"role\":\"authenticated\"}', true) \\g /dev/null"
DIR=$(mktemp -d)
fin() {
  $PSQL -c "delete from public.follow_ups where draft_id = '$D'" -c "delete from public.offer_drafts where id = '$D'" -c "delete from public.projects where id = '$P'" \
    -c "delete from public.companies where id = '$E'" -c "delete from auth.users where id = '$U'" > /dev/null 2>&1
  rm -rf "$DIR"
  if [ -n "$SUPPRIMER" ]; then docker exec "$CONTENEUR" psql -U supabase_admin -d postgres -qAt -c "drop database if exists $BASE" > /dev/null; fi
}
trap fin EXIT

$PSQL -v ON_ERROR_STOP=1 <<SQL || exit 1
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('$U', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-ecarter-verrous@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = '$U';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values ('$E', '[Essai] Écarter verrou', '[Essai] EV', '{9956}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end) values
  ('$P', 'vd_camac', '[Essai] écarter verrou', 'enquete', 'VD', 'Nyon', '[Essai] écarter verrou', (now() at time zone 'Europe/Zurich')::date + 10);
-- Une lettre partie, sa date de relance posée par l'application à l'envoi (arrivée hier), sa relance proposée à valider.
insert into public.offer_drafts (id, project_id, company_id, kind, status, channel, content, recipient_email, sent_at, sent_via, next_action_on) values
  ('$D', '$P', '$E', 'prise_de_contact', 'envoye', 'email', '{"email_subject": "[Essai]", "email_body": "[Essai]"}', 'client@exemple.local',
   now() - interval '12 days', 'app', (now() at time zone 'Europe/Zurich')::date - 1);
insert into public.follow_ups (id, draft_id, reason, status, subject, body, recipient_email) values
  ('$R', '$D', 'sans_reponse', 'a_valider', '[Essai]', '[Essai]', 'client@exemple.local');
SQL

attente() { echo "select '$1 attend : ' || exists (select 1 from pg_locks l join pg_stat_activity a on a.pid = l.pid
  where a.application_name = 'essai_$1' and l.locktype = 'transactionid' and not l.granted);"; }
ECARTE="select 'B écarte : ' || (public.relance_ecarter('$R', '$E') ->> 'date_effacee');"
REPREND="do \$\$ begin
  update public.follow_ups set status = 'a_valider' where id = '$R' and status = 'ignore';
  raise notice 'A reprend : %', found;
exception when sqlstate 'PGRST' then raise notice 'A refusée : %', sqlerrm::jsonb ->> 'message';
end \$\$;"
etat() { $PSQL -c "select 'fin : relance ' || f.status || ' ' || coalesce(f.ecartee_par, '-') || ', date ' || coalesce(d.next_action_on::text, 'aucune')
  from public.follow_ups f join public.offer_drafts d on d.id = f.draft_id where f.id = '$R'"; }

# 1. A lit la date, B écarte, A lit les relances et veut reprendre.
{ printf 'set application_name = %s;\nbegin;\n%s\n%s\nselect pg_sleep(3);\n%s\n%s\ncommit;\n' essai_a "$SERVEUR" \
    "select 'A lit la date : ' || coalesce(next_action_on::text, 'aucune') from public.offer_drafts where id = '$D';" \
    "select 'A lit la relance : ' || status from public.follow_ups where id = '$R';" "$REPREND"; } | $PSQL > "$DIR/a1" 2>&1 &
A=$!; sleep 1
{ printf 'set application_name = %s;\nbegin;\nset local lock_timeout = %s;\n%s\n%s\ncommit;\n' essai_b "'20s'" "$EQUIPE" "$ECARTE"; } | $PSQL > "$DIR/b1" 2>&1 &
B=$!; wait $A; wait $B
echo "1. A lit, B écarte, A veut reprendre :"; cat "$DIR/a1" "$DIR/b1" | sed 's/^psql:[^N]*NOTICE: */NOTICE: /'; etat | tee "$DIR/e1"

# Remise à l'état de départ : une date (d'abord, pour que le garde laisse revenir la relance), la relance à valider.
$PSQL -c "update public.offer_drafts set next_action_on = (now() at time zone 'Europe/Zurich')::date - 1 where id = '$D'" \
  -c "update public.follow_ups set status = 'a_valider' where id = '$R'" > /dev/null

# 2. B écarte sans finir ; A pose une date pendant ce temps.
{ printf 'set application_name = %s;\nbegin;\n%s\n%s\nselect pg_sleep(2);\n%s\ncommit;\n' essai_b "$EQUIPE" "$ECARTE" "$(attente a)"; } | $PSQL > "$DIR/b2" 2>&1 &
B=$!; sleep 1
{ printf 'set application_name = %s;\nbegin;\nset local lock_timeout = %s;\n%s\n%s\ncommit;\n' essai_a "'20s'" "$EQUIPE" \
    "with x as (update public.offer_drafts set next_action_on = (now() at time zone 'Europe/Zurich')::date where id = '$D' returning 1) select 'A pose une date : ' || count(*) from x;"; } | $PSQL > "$DIR/a2" 2>&1 &
A=$!; wait $A; wait $B
echo "2. B écarte, A pose une date :"; cat "$DIR/b2" "$DIR/a2" | sed 's/^psql:[^N]*NOTICE: */NOTICE: /'; etat | tee "$DIR/e2"
# La date posée après l'écart : la tâche du matin peut reprendre.
{ printf 'begin;\n%s\n%s\ncommit;\n' "$SERVEUR" "$REPREND"; } | $PSQL > "$DIR/a3" 2>&1
cat "$DIR/a3" | sed 's/^psql:[^N]*NOTICE: */NOTICE: /'

cat "$DIR/a1" "$DIR/b1" > "$DIR/r1"; cat "$DIR/a2" "$DIR/b2" > "$DIR/r2"
AUJ=$($PSQL -c "select (now() at time zone 'Europe/Zurich')::date")
if grep -q "A lit la date : [0-9]" "$DIR/r1" && grep -q "A lit la relance : ignore" "$DIR/r1" && grep -q "B écarte : [0-9]" "$DIR/r1" \
   && grep -q "A refusée : Cette relance a été écartée" "$DIR/r1" && grep -q "fin : relance ignore patron, date aucune" "$DIR/e1" \
   && grep -q "a attend : true" "$DIR/r2" && grep -q "B écarte : [0-9]" "$DIR/r2" && grep -q "A pose une date : 1" "$DIR/r2" \
   && grep -q "fin : relance ignore patron, date $AUJ" "$DIR/e2" && grep -q "A reprend : t" "$DIR/a3" \
   && ! grep -qi "deadlock\|interblocage" "$DIR/r1" "$DIR/r2"; then
  echo "relance_ecarter_verrous : tout est passé"
else
  echo "relance_ecarter_verrous : ÉCHEC"; exit 1
fi
