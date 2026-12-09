-- Tests 20261210000000_players_shop.sql on a scratch database: what players receive before and after
-- (only wants and hooks and pages' "updated" times may change), buying from an open shop, a new
-- character's portrait, and a player's own wants and hooks.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas6 -f supabase/tests/players_shop.sql
-- It stops with an error if any check fails, after listing them.
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = warning;

-- Everything that is live before this migration.
\ir ../migrations/20261022000000_cloud_sync_and_sharing.sql
\ir ../migrations/20261022010000_share_sessions_allowlist.sql
\ir ../migrations/20261022020000_player_invites.sql
\ir ../migrations/20261022030000_player_secrets_and_notes.sql
\ir ../migrations/20261022040000_for_passage_names.sql
\ir ../migrations/20261022050000_cogm_schedule_loot.sql
\ir ../migrations/20261022060000_boards_sounds_status_questions.sql
\ir ../migrations/20261023000000_fog_showing_relations_clocks.sql
\ir ../migrations/20261025000000_audit_fixes.sql
\ir ../migrations/20261025010000_features.sql
\ir ../migrations/20261026000000_round_two.sql
\ir ../migrations/20261026100000_delete_my_account.sql
\ir ../migrations/20261028000000_cover_without_reveal.sql
\ir ../migrations/20261028010000_map_secrets.sql
\ir ../migrations/20261029000000_gm_replies_and_new_characters.sql
\ir ../migrations/20261029010000_review_fixes.sql
\ir ../migrations/20261029020000_ai_keys.sql
\ir ../migrations/20261030000000_new_features.sql
\ir ../migrations/20261102000000_review_round5.sql
\ir ../migrations/20261103000001_between_sessions.sql
\ir ../migrations/20261103000003_reputation.sql
\ir ../migrations/20261105000000_map_packs.sql
\ir ../migrations/20261106000000_rename_players.sql
\ir ../migrations/20261107000000_security_audit.sql
\ir ../migrations/20261120000000_one_shot_reset.sql
\ir ../migrations/20261130000000_player_gaps.sql
\ir ../migrations/20261201000000_players_round5.sql
\ir ../migrations/20261202000000_page_suggestions.sql
\ir ../migrations/20261203000000_review_server_fixes.sql
\ir ../migrations/20261209000000_link_details.sql

\ir lib.sql
\ir seed.sql
insert into public.records (world_id, table_name, id, data) values ('20000000-0000-4000-8000-000000000002', 'worlds', '20000000-0000-4000-8000-000000000002',
  '{"id": "20000000-0000-4000-8000-000000000002", "name": "Vael Ardith"}');
-- Supabase's files table names who sent a file in owner_id (text); the stub only has the older owner.
alter table storage.objects add column if not exists owner_id text;
insert into storage.buckets (id, name) values ('assets', 'assets') on conflict do nothing;

-- What this migration is about, added to Test Realm. Wren's wants and hooks as the GM wrote the ones
-- players know: one linking to Sister Vey (GM only) behind other words, one that is all a GM-only
-- passage, one done. A shop the GM opened, with a stack of three ropes, a costly cloak, a GM-only
-- item and one priced in silver; a shop that isn't open; and the party's purse.
update public.records set data = data || $${"hooks": [{"id": "h1", "text": "Avenge [[Sister Vey|her mentor]]", "at": 5}, {"id": "h2", "text": ":::gm::: Her mentor is alive :::", "at": 6},
    {"id": "h3", "text": "Pay off the debt", "done": true, "at": 7, "touched": 9}]}$$::jsonb
  where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'entities' and id = 'ent-wren';
update public.records set data = data || $${"partyCoin": [{"name": "gp", "amount": 10}, {"name": "Silver", "amount": 5}, {"name": "Gold", "amount": 3}]}$$::jsonb
  where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'worlds';
insert into public.records (world_id, table_name, id, data)
select '10000000-0000-4000-8000-000000000001', 'entities', d->>'id', d from (values
($${"id": "ent-shop", "worldId": "10000000-0000-4000-8000-000000000001", "type": "shop", "name": "Rope and Rigging", "visibility": "players", "shopOpen": true, "summary": "", "body": "", "gmNotes": "", "tags": [], "fields": [], "createdAt": 1700000000100, "updatedAt": 1700000000100}$$::jsonb),
($${"id": "ent-shut", "worldId": "10000000-0000-4000-8000-000000000001", "type": "shop", "name": "The Shut Door", "visibility": "players", "summary": "", "body": "", "gmNotes": "", "tags": [], "fields": [], "createdAt": 1700000000101, "updatedAt": 1700000000101}$$::jsonb),
($${"id": "ent-rope", "worldId": "10000000-0000-4000-8000-000000000001", "type": "item", "name": "Silk Rope", "visibility": "players", "heldBy": "ent-shop", "quantity": 3, "summary": "", "body": "", "gmNotes": "Frays at the worst time", "tags": [], "fields": [{"key": "Price", "value": "2 gp each"}, {"key": "Price", "value": "1 gp", "gm": true}], "createdAt": 1700000000102, "updatedAt": 1700000000102}$$::jsonb),
($${"id": "ent-cloak", "worldId": "10000000-0000-4000-8000-000000000001", "type": "item", "name": "Velvet Cloak", "visibility": "players", "heldBy": "ent-shop", "summary": "", "body": "", "gmNotes": "", "tags": [], "fields": [{"key": "Price", "value": "1,200 gold"}], "createdAt": 1700000000103, "updatedAt": 1700000000103}$$::jsonb),
($${"id": "ent-hidden", "worldId": "10000000-0000-4000-8000-000000000001", "type": "item", "name": "Cursed Hook", "visibility": "gm", "heldBy": "ent-shop", "summary": "", "body": "", "gmNotes": "", "tags": [], "fields": [{"key": "Price", "value": "1 gp"}], "createdAt": 1700000000104, "updatedAt": 1700000000104}$$::jsonb),
($${"id": "ent-pin", "worldId": "10000000-0000-4000-8000-000000000001", "type": "item", "name": "Tin Brooch", "visibility": "players", "heldBy": "ent-shop", "summary": "", "body": "", "gmNotes": "", "tags": [], "fields": [{"key": "Value", "value": "4 Silver Pieces"}], "createdAt": 1700000000105, "updatedAt": 1700000000105}$$::jsonb),
($${"id": "ent-latch", "worldId": "10000000-0000-4000-8000-000000000001", "type": "item", "name": "Iron Latch", "visibility": "players", "heldBy": "ent-shut", "summary": "", "body": "", "gmNotes": "", "tags": [], "fields": [{"key": "Price", "value": "1 gp"}], "createdAt": 1700000000106, "updatedAt": 1700000000106}$$::jsonb),
($${"id": "ent-gift", "worldId": "10000000-0000-4000-8000-000000000001", "type": "item", "name": "Free Map", "visibility": "players", "heldBy": "ent-shop", "summary": "", "body": "", "gmNotes": "", "tags": [], "fields": [], "createdAt": 1700000000107, "updatedAt": 1700000000999}$$::jsonb)
) x(d);

\o /dev/null
\set phase before
\ir snapshot.sql
\ir ../migrations/20261210000000_players_shop.sql
\set phase after
\ir snapshot.sql
\ir ../migrations/20261210000000_players_shop.sql
\set phase again
\ir snapshot.sql

create function t.is(name text, actual jsonb, expected jsonb) returns void language sql as $$
  select t.check(name, actual is not distinct from expected,
    'got ' || coalesce(actual::text, 'null') || ', wanted ' || coalesce(expected::text, 'null'))
$$;
create function t.has(view jsonb, words text) returns boolean language sql immutable as $$
  select exists (select 1 from t.strings(view) s where strpos(lower(s), lower(words)) > 0)
$$;
create function t.rec(id text) returns jsonb language sql stable as $$
  select data from public.records where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'entities' and id = $1
$$;
create function t.purse() returns jsonb language sql stable as $$
  select data->'partyCoin' from public.records where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'worlds'
$$;
/* Wren's wants and hooks as Alice's copy has them. */
create function t.alice_hooks() returns jsonb language sql stable as $$
  select coalesce(e->'hooks', '[]') from jsonb_array_elements(public.player_view('10000000-0000-4000-8000-000000000001', t.who('alice'))->'entities') e where e->>'id' = 'ent-wren'
$$;
create function t.buy(id text, price text, who text default 'alice') returns jsonb language sql as $$
  select t.ask(format('public.buy_item(%L, %L, %L)', '10000000-0000-4000-8000-000000000001', id, price), t.who(who))
$$;

-- ============ 0. What players receive: only wants and hooks and the "updated" times change ============
create table t.diffs as
select s.label, d.path, d.before, d.after,
  case when d.path like '%.hooks%' then 'wants and hooks'
       when d.path like '%.updatedAt' then 'a page''s updated time' end as why
from t.snap s cross join lateral t.jdiff(s.view, t.v('after', s.label)) d
where s.phase = 'before' and s.label not in ('functions', 'table rights');
select t.check('nothing changes but wants and hooks and updated times (' || l.label || ')',
  not exists (select 1 from t.diffs d where d.label = l.label and d.why is null),
  coalesce((select string_agg(d.path || ': ' || left(coalesce(d.before::text, 'none'), 200) || ' -> ' || left(coalesce(d.after::text, 'none'), 200), E'\n')
    from t.diffs d where d.label = l.label and d.why is null), ''))
from (select label from t.snap where phase = 'before' and label not in ('functions', 'table rights')) l;
select t.check('running the migration again changes nothing (' || a.label || ')', a.view is not distinct from t.v('again', a.label))
from t.snap a where a.phase = 'after';
select t.check('the functions keep their arguments, rights and settings', t.v('before', 'functions') is not distinct from t.v('after', 'functions'));

-- ============ 1. Wants and hooks, and updated times ============
select t.check('before: the GM-only passage in a want went out (W1 p2)', t.has(t.v('before', 'W1 p2'), 'Her mentor is alive'));
select t.check('a GM-only passage in a want reaches nobody (' || label || ')', not t.has(t.v('after', label), 'Her mentor is alive'))
from t.snap where phase = 'after' and label like 'W1 %';
select t.check('Sister Vey''s name in a want reaches nobody who can''t see her (' || label || ')', not t.has(t.ent(t.v('after', label), 'ent-wren')->'hooks', 'Sister Vey'))
from t.snap where phase = 'after' and label like 'W1 %' and label <> 'W1 cogm';
select t.is('Alice gets the two wants she may read, as players read them, without the GM''s "came up" marks', t.alice_hooks(),
  '[{"id": "h1", "text": "Avenge her mentor", "at": 5}, {"id": "h3", "text": "Pay off the debt", "at": 7, "done": true}]');
select t.check('a page''s updated time is when it was made (' || label || ')',
  not exists (select 1 from jsonb_array_elements(t.v('after', label)->'entities') e where e->'updatedAt' is distinct from e->'createdAt'))
from t.snap where phase = 'after' and label like '%W1%';

-- ============ 2. A player's own wants and hooks ============
create table t.seen as select t.alice_hooks() as s;
grant select on t.seen to authenticated;
select t.is('set_my_hooks: Alice ticks one off, rewords another and adds one',
  t.ask($q$public.set_my_hooks('10000000-0000-4000-8000-000000000001', 'ent-wren',
    '[{"id": "h1", "text": "Avenge her mentor", "done": true, "at": 5}, {"id": "h3", "text": "Pay off the whole debt", "done": true, "at": 7}, {"id": "new1", "text": "  Learn to sail  "}]',
    (select s from t.seen))$q$, t.who('alice')), '{"ok": true}');
select t.is('...her untouched words keep the GM''s link, the line she never got stays, and her own are hers', (select jsonb_agg(h - 'at') from jsonb_array_elements(t.rec('ent-wren')->'hooks') h),
  '[{"id": "h1", "text": "Avenge [[Sister Vey|her mentor]]", "done": true}, {"id": "h3", "text": "Pay off the whole debt", "done": true}, {"id": "new1", "text": "Learn to sail"}, {"id": "h2", "text": ":::gm::: Her mentor is alive :::"}]');
select t.check('...a new line gets a time', jsonb_typeof((select h->'at' from jsonb_array_elements(t.rec('ent-wren')->'hooks') h where h->>'id' = 'new1')) = 'number');
select t.is('set_my_hooks: from a stale form, nothing is written and the list comes back',
  t.ask($q$public.set_my_hooks('10000000-0000-4000-8000-000000000001', 'ent-wren', '[]', (select s from t.seen))$q$, t.who('alice'))->'ok', 'false');
select t.check('...still all there', jsonb_array_length(t.rec('ent-wren')->'hooks') = 4);
select t.check('set_my_hooks: the same line twice is refused', t.fails(format('select public.set_my_hooks(%L, %L, %L, %L)', '10000000-0000-4000-8000-000000000001', 'ent-wren',
  '[{"id": "x", "text": "One"}, {"id": "x", "text": "Two"}]', t.alice_hooks()), t.who('alice')) like '%twice%');
select t.is('set_my_hooks: a line using the id of the secret one gets its own id', t.ask(format('public.set_my_hooks(%L, %L, %L, %L)', '10000000-0000-4000-8000-000000000001', 'ent-wren',
  (t.alice_hooks() || '[{"id": "h2", "text": "Find out about Vey"}]')::text, t.alice_hooks()), t.who('alice')), '{"ok": true}');
select t.check('...so the secret line is kept as it was, once', (select count(*) from jsonb_array_elements(t.rec('ent-wren')->'hooks') h where h->>'id' = 'h2') = 1
  and exists (select 1 from jsonb_array_elements(t.rec('ent-wren')->'hooks') h where h->>'id' = 'h2' and h->>'text' like ':::gm%')
  and exists (select 1 from jsonb_array_elements(t.rec('ent-wren')->'hooks') h where h->>'id' <> 'h2' and h->>'text' = 'Find out about Vey'));
select t.check('set_my_hooks: Bob can''t change Wren', t.fails($q$select public.set_my_hooks('10000000-0000-4000-8000-000000000001', 'ent-wren', '[]', '[]')$q$, t.who('bob')) like '%only change a character you play%');
select t.check('set_my_hooks: Cara (claim not approved) can''t change Mira', t.fails($q$select public.set_my_hooks('10000000-0000-4000-8000-000000000001', 'ent-mira', '[]', '[]')$q$, t.who('cara')) like '%only change a character you play%');
select t.check('set_my_hooks: not signed in, not allowed', t.fails($q$select public.set_my_hooks('10000000-0000-4000-8000-000000000001', 'ent-wren', '[]', '[]')$q$, null) like '%permission denied%');

-- ============ 3. Buying from an open shop ============
select t.is('buy_item: Alice buys one of three ropes at the price she saw', t.buy('ent-rope', '2 gp each') - 'id',
  '{"ok": true, "name": "Silk Rope", "amount": 2, "coin": "gp", "left": 11}');
select t.is('...two are left in the shop', t.rec('ent-rope')->'quantity', '2');
select t.is('...the purse lost 2 gp, all its gold on one line, the silver as it was', t.purse(), '[{"name": "gp", "amount": 11}, {"name": "Silver", "amount": 5}]');
select t.check('...and one rope is the party''s, seen by players, without a stack size',
  (select count(*) from public.records where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'entities' and data->>'name' = 'Silk Rope'
     and data->>'heldBy' = 'party' and data->>'visibility' = 'players' and not data ? 'quantity') = 1);
select t.check('...which Alice now gets', t.has(t.v('after', 'W1 p1'), 'Silk Rope') and
  exists (select 1 from jsonb_array_elements(public.player_view('10000000-0000-4000-8000-000000000001', t.who('alice'))->'entities') e where e->>'name' = 'Silk Rope' and e->>'heldBy' = 'party'));
select t.check('buy_item: a price that changed since stops it', t.buy('ent-rope', '3 gp')->>'error' like '%price changed since you looked%');
select t.check('buy_item: too little in the purse stops it, and says what is there', t.buy('ent-cloak', '1,200 gold')->>'error' like '%purse has 11 gold, and this costs 1200 gold%');
select t.is('...and nothing moved', t.rec('ent-cloak')->'heldBy', '"ent-shop"');
select t.check('buy_item: a GM-only item can''t be bought', t.buy('ent-hidden', '1 gp')->>'error' like '%isn’t for sale%');
select t.check('buy_item: nor from a shop that isn''t open', t.buy('ent-latch', '1 gp')->>'error' like '%isn’t open for buying%');
select t.check('buy_item: nor something with no price', t.buy('ent-gift', '')->>'error' like '%no price%');
select t.check('buy_item: the silver line pays for silver', t.buy('ent-pin', '4 Silver Pieces')->>'left' = '1');
select t.is('...and the purse shows it', t.purse(), '[{"name": "gp", "amount": 11}, {"name": "Silver", "amount": 1}]');
select t.is('...the last one goes as it is', t.rec('ent-pin')->'heldBy', '"party"');
select t.check('buy_item: Alice buys the second rope', (t.buy('ent-rope', '2 gp each')->>'ok') = 'true');
select t.check('...which leaves one, with no stack size', t.rec('ent-rope')->>'heldBy' = 'ent-shop' and not t.rec('ent-rope') ? 'quantity');
select t.is('buy_item: the last of a stack goes as it is', t.buy('ent-rope', '2 gp each')->'id', '"ent-rope"');
select t.check('...to the party, without a stack size', t.rec('ent-rope')->>'heldBy' = 'party' and not t.rec('ent-rope') ? 'quantity');
select t.check('buy_item: the co-GM isn''t a buyer', t.buy('ent-cloak', '1,200 gold', 'cogm')->>'error' like '%Only players%');
select t.check('buy_item: nor someone outside the world', t.buy('ent-cloak', '1,200 gold', 'stranger')->>'error' like '%Only players%');
select t.check('buy_item: not signed in, not allowed', t.fails($q$select public.buy_item('10000000-0000-4000-8000-000000000001', 'ent-cloak', '1,200 gold')$q$, null) like '%permission denied%');
select t.check('nobody signed in can use the price helpers', t.fails($q$select public.item_price('{}')$q$, t.who('alice')) like '%permission denied%'
  and t.fails($q$select public.coin_key('gold')$q$, t.who('alice')) like '%permission denied%');

-- ============ 4. A new character's portrait ============
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('assets', '10000000-0000-4000-8000-000000000001/portrait-00000000-0000-4000-8000-0000000000b2-11111111-1111-4111-8111-111111111111', '00000000-0000-4000-8000-0000000000b2', '{"mimetype": "image/jpeg", "size": 50000}'),
  ('assets', '10000000-0000-4000-8000-000000000001/portrait-00000000-0000-4000-8000-0000000000b1-22222222-2222-4222-8222-222222222222', '00000000-0000-4000-8000-0000000000b1', '{"mimetype": "image/jpeg", "size": 50000}'),
  ('assets', '10000000-0000-4000-8000-000000000001/portrait-00000000-0000-4000-8000-0000000000b2-33333333-3333-4333-8333-333333333333', '00000000-0000-4000-8000-0000000000b2', '{"mimetype": "text/html", "size": 500}');
create table t.req as select t.ask($q$public.request_character('10000000-0000-4000-8000-000000000001', '{"name": "Pell", "portrait": "portrait-00000000-0000-4000-8000-0000000000b2-11111111-1111-4111-8111-111111111111"}')$q$, t.who('bob')) as id;
select t.check('request_character: Bob sends a character with his portrait', jsonb_typeof((select id from t.req)) = 'string', (select id::text from t.req));
select t.is('...which the request keeps', (select sheet->'portrait' from public.character_requests where id = (select (id #>> '{}')::uuid from t.req)),
  '"portrait-00000000-0000-4000-8000-0000000000b2-11111111-1111-4111-8111-111111111111"');
select t.check('request_character: not with someone else''s picture', t.ask($q$public.request_character('10000000-0000-4000-8000-000000000001', '{"name": "Pell", "portrait": "portrait-00000000-0000-4000-8000-0000000000b1-22222222-2222-4222-8222-222222222222"}')$q$, t.who('bob'))->>'error' like '%isn’t one you sent%');
select t.check('request_character: nor with a file that isn''t a picture', t.ask($q$public.request_character('10000000-0000-4000-8000-000000000001', '{"name": "Pell", "portrait": "portrait-00000000-0000-4000-8000-0000000000b2-33333333-3333-4333-8333-333333333333"}')$q$, t.who('bob'))->>'error' like '%Use a picture%');
select t.check('request_character: without a picture, as before', jsonb_typeof(t.ask($q$public.request_character('10000000-0000-4000-8000-000000000001', '{"name": "Quill"}')$q$, t.who('bob'))) = 'string');
create table t.ans as select t.ask(format('public.answer_character_request(%L::uuid, true, %L, %L)', (select id #>> '{}' from t.req), 'Welcome', 'ent-pell'), t.who('gm')) as a;
select t.check('answer_character_request: the GM says yes', not (select a from t.ans) ? 'error', (select a::text from t.ans));
select t.is('...and the portrait is one of the world''s files, GM only, named after the character',
  (select data - 'createdAt' - 'updatedAt' from public.records where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'assets' and id = 'portrait-00000000-0000-4000-8000-0000000000b2-11111111-1111-4111-8111-111111111111'),
  '{"id": "portrait-00000000-0000-4000-8000-0000000000b2-11111111-1111-4111-8111-111111111111", "worldId": "10000000-0000-4000-8000-000000000001", "name": "Pell (portrait).jpg", "mime": "image/jpeg", "size": 50000, "tags": ["portrait"], "visibility": "gm"}');

\o
\pset footer off
\echo
\echo 'What changed in what each viewer receives:'
select label as "view", coalesce(why, 'NOT EXPLAINED') as "change", count(*) as "places" from t.diffs group by 1, 2 order by 1, 2;
\echo 'Checks that failed (none is good):'
select seq as "#", name as "check", detail from t.results where not ok order by seq;
select count(*) filter (where ok) as "passed", count(*) filter (where not ok) as "failed" from t.results;
do $$
declare
  bad integer := (select count(*) from t.results where not ok);
begin
  if bad > 0 then
    raise exception '% of % checks failed', bad, (select count(*) from t.results);
  end if;
end $$;
