# Server tests

Tests for the database rules and the `shared-asset` and `ask-archivist` functions, run on a throwaway copy of
Postgres on your own computer. Nothing here touches the real database.

Run them all from the repo folder (needs Postgres 16 or newer and Node 22.18 or newer, after
`npm install`; on a Mac add `PGLOCALE=en_US.UTF-8` in front):

```sh
sh supabase/tests/run.sh
```

It ends with `passed | failed` and a list of anything that failed (nothing, when all is well), then
`all 14 passed` for the file function.

- `security_audit.sql` loads every migration up to `20261106000000_rename_players.sql`, a made-up
  world (`seed.sql`) and the Vael Ardith example world (`example-world.mjs`), saves what every kind of
  viewer receives (`snapshot.sql`), applies `20261107000000_security_audit.sql` twice, and runs
  `checks.sql`: the November 2026 leaks are gone, nothing else players receive changed, and GMs,
  co-GMs and players can still save, join, rename, claim characters and write notes.
- `player_gaps.sql` loads every migration up to `20261120000000_one_shot_reset.sql` on a fresh
  database, adds a few things to the made-up world (party table columns, page types of the GM's own,
  a GM-only random table that a revealed one rolls on, a highlight naming a hidden page, hit points
  on Wren's sheet), applies `20261130000000_player_gaps.sql` twice and checks: only those three
  things change in what players receive, and `set_my_detail` changes one detail, only for the player
  who plays that character, and never over a newer change.
- `review_server.sql` loads every migration before `20261203000000_review_server_fixes.sql`, applies it
  twice and checks each fix from the 2 December 2026 review (squares on builder battle maps, the
  spread, `:::for` names, note and character clashes, GM-looking lines, dates on offer, long
  suggestions, portrait count, look-alike and "GM" names, reputation ids), and that nothing else
  players receive changed.
- `link_details.sql` loads every migration before `20261209000000_link_details.sql`, puts details
  that link to pages on two pages of the made-up world (to a page everyone gets, to a GM-only page
  revealed to one player, to a page that is gone), applies it twice and checks: such a detail reaches
  only a viewer who gets the page it links to, nothing else players receive changed, and a player's
  own edits to their character keep the links and the details they never got.
- `players_shop.sql` loads every migration before `20261210000000_players_shop.sql`, adds a shop the
  GM opened, a party purse and wants and hooks on a character, applies it twice and checks: players
  receive only the changed wants and hooks (links and secret passages as in page text) and pages'
  created time as their updated time, and nothing else; `buy_item` (the price as the player saw it,
  the purse, a stack of several, a GM-only item, a shop that isn't open, the co-GM and strangers);
  a portrait on a new character (only the player's own picture, then one of the world's files on a
  yes); and `set_my_hooks` (only the player's own character, a clash with the GM, the GM's words and
  secret lines kept).
- `pin_dates.sql` loads every migration before `20261211000000_pin_dates.sql`, gives the made-up
  world a calendar whose today is 15 Thaw 1400 and pins dated every way around that day, applies it
  twice and checks: players receive nothing dated after today (a pin not on the map yet, a last day
  still to come, a later spot), nothing the GM marked Private, no mark saying so, and nothing else
  kept on a later spot; a world with no today sends its pins as before; a today that can't be read
  keeps every dated thing back; and nothing else players receive changed. `tests/pin-dates.spec.ts`
  runs the same cases through the app's own sum.
- `scene_art.sql` loads every migration before `20261213000000_scene_art.sql`, puts scene art up in the
  made-up world (a GM-only picture nobody gets otherwise, with something extra kept on it), applies it
  twice and checks: joined players get the art (only its picture's id and when it went up) and its
  picture as a plain "Picture", a public wiki link gets neither, a map picture players must never see
  (a fogged map's clean picture, the GM's copy of a map with secrets) never goes out, art taken down
  sends nothing, and nothing else players receive changed.
- `players_archivist.sql` checks `20261214000000_players_archivist.sql`: only a world's owner reads or
  changes its Archivist settings and spend, only the edge function's key books and settles a
  question, a question is refused when it's switched off, the asker isn't a player of that world, the
  month's cap would be passed (counting what's set aside) or the player asked their share today, and
  nothing players receive or any function that was there before changed.
- `storage_limits.sql` checks `20261215000000_storage_limits.sql`: each account keeps 300 MB of files
  (its worlds' files and its own pack pictures), once full its GMs and co-GMs can't add files to its
  worlds (an upsert over a file there included) nor it pack pictures while other accounts and players'
  portraits carry on, a world's folder spelt another way (no hyphens, capitals) is refused for uploads,
  moves and portraits, a portrait is 3 MB at most, deleting a file makes room, a row in `storage_limits` gives a bigger limit, none
  or nothing at all, the numbers reach only their own account and the world's GMs (nobody reads the
  limits table or asks after someone else's use), and nothing players receive changed.
- `campaign_pages.sql` checks `20261216000000_campaign_pages.sql`: nothing players receive changes
  while characters play in any campaign, and once pages, characters and sessions belong to campaigns
  (in a world with two campaigns players can see) each player gets only the pages, sessions and
  campaigns of the ones their characters play in, plus the shared world's pages, every player
  character and a page shown to them by name; a player with no character approved gets only the shared
  world and the bare names of the campaigns they could join; a page of a campaign the GM keeps hidden
  reaches only a player with a character in it; a character in no campaign or in one that is gone plays
  in all the others; a public wiki link and co-GMs hold nothing back; `member_world` leaves out group
  notes on another campaign's pages and sessions. The app's own sum for the GM's view as one player is
  `src/campaignRule.ts` (`tests/campaign-pages.spec.ts`).
- `invite_preview.sql` checks `20261220000000_invite_preview.sql` (written December 2026, applied by the
  owner after a separate yes): an invite link that works (a player's or a co-GM's) gives a signed-in
  holder its world's name and who sent it (only the name the owner chose to go by at that table, never
  the name on their account or the email, nothing when it isn't a name a table could use) and nothing else; a
  wrong, short, turned off, replaced or used-up link and a share link get the same empty answer; the
  signed out may not call it; and nothing players receive changes.
- `plain_box_passages.sql` checks `20261230100001_plain_box_passages.sql`: a `:::gm` or `:::for` passage
  typed in a world's or campaign's description, a summary or a detail reaches no player and no link,
  a detail that is all passage goes with its name, everything around them still arrives, and a player
  who saves their own character never loses the passages they weren't shown.
- `token_facts.sql` checks `20261230110001_token_facts.sql`: a token goes out as its side, fighter and
  size, whatever else is kept on it, and every other pin as before.
- `link_without_purse.sql` checks `20261230120001_link_without_purse.sql`: a public link gets no purse,
  joined players still do, and nothing else changed.
- `pages_in_play.sql` checks `20261230130001_pages_in_play.sql`: a session's pages reach players only when
  they came up in play, for every way a session can have been started, played or left.
- `shop_prices.sql` checks `20261230140001_shop_prices.sql` against `prices.json` (the list the app is tried
  on too, `tests/prices.spec.ts`), and buying: two coins, none left, a price changed meanwhile, an app that
  reads the price another way, and an app from before.
- `shop_piles.sql` checks `20261230150001_shop_piles.sql` with and without the prices file before it: two of
  the same shop item make one pile, two different items with one name never do.
- `portrait_names.sql` checks `20261231210001_portrait_names.sql`: a new picture is named by a tag that
  doesn't give away the account number, only its own player can use it, and old names still work.
- `any_order.sh` puts the seven above on one database first to last and on another last to first, and
  compares every function and rule: they must end the same, so each can go live by itself. `20270102100000_lift_guard.sql`
  changes `player_view` too, and is tried with them.
- `gms_hear_changes.sql` checks `20261231200000_gms_hear_changes.sql`: a world's owner and co-GMs may
  listen in the room `records:<world id>`; its players, a stranger, another world's GM and the signed
  out may not; nobody at all may send there; odd room names are a no, never an error; the other rooms are
  as they were. Realtime itself isn't on a scratch database, so that it asks this rule is on paper only
  until someone tries a stranger, a player and a GM on a Supabase branch.
- `cloud_limits.sql` checks `20261231201000_cloud_limits.sql`: a page, map or session of at most 2 MB, a
  world of at most 50,000 things (100,000 rows with deleted ones), an account of at most 50 cloud
  worlds, each refused in words, a full world still saving changes and deletes, and the whole Vael
  Ardith example going in as one import.
- `world_places.sql` checks `20261231202000_world_places.sql`: after its owner deletes a world's cloud
  copy only that account can upload it again; a deleted account's places are free; nobody reads the list.
- `cogm_links_run_out.sql` checks `20261231203000_cogm_links_run_out.sql`: a co-GM link works for 7
  days whatever the app sends, a new one starts a new 7 days, one that ran out makes nobody a GM and says
  why, player links and co-GMs who joined are untouched.
- `portraits_make_room.sql` checks `20261231204000_portraits_make_room.sql`: a full world takes no
  portrait, a player keeps at most 10 and 12 MB, takes their own off a character, and deletes only
  portraits they sent that are shown nowhere (a page, a token, a handout, a page's words, notes, a new
  character waiting: each tried).
- `invite_check.sql` checks `20261231205000_invite_check.sql`: a signed-out holder of an invite link gets
  the world's name and nothing else; every dead link gets the same empty answer.
- `newest_claudes.sql` checks `20261231206000_newest_claudes.sql`: the players' Archivist takes the three
  newest Claudes, a world set to an earlier one keeps it, nothing else is taken.
- `live_20261220.sql` loads every migration that was live on 30 December 2026, for the tests above to
  start from, and `finish.sql` ends them.
- `reports.sql` checks `20261230000000_reports.sql` (written December 2026, applied by the owner after a
  separate yes): anyone signed in can send a report about a world (by its id or its wiki link, which is
  never kept), a page, a player, an Archivist answer or a fault; names come from the server where it
  knows them; everything too long is cut; nobody can read, change or empty the reports through the app,
  the sender and the GM included; an account sends 10 in 24 hours at most; an account deleted leaves its
  reports with nobody's name on them; and nothing players receive changes.
- `block_players.sql` checks `20261230100000_block_players.sql` (the same): a player removed the ordinary
  way walks back in with the old invite link, one removed and blocked doesn't (the old link, a new one,
  a co-GM link, another name), is told only what a dead link says, and keeps no claim; Unblock lets them
  in again; only the world's owner blocks, unblocks and sees the list; everyone else and every other
  world joins as before; and nothing players receive changes.
- `invites_together.sql` checks `20261231220000_invites_together.sql`: with blocking, co-GM links that run out
  and `invite_check` all in, a blocked account gets a dead link's answer everywhere, a run-out co-GM link
  names no world and makes nobody a GM, and everyone else's links work as before.
- `send_records.sql` checks `20270102000000_send_records.sql`: a row that moved since a device last saw it is given
  back whole and not written over, one made or deleted meanwhile too, a fight and its pages go whole or not at all,
  and a stranger, a player, a co-GM who was taken off or whose link ran out, a row too big and a full world are
  refused in the very words of an ordinary save. Two devices in the same moment are two real connections, the second
  seen waiting for the first, in both orders. `tests/lib/sendRecords.ts` is the browser tests' copy of it.
  `sh supabase/tests/app_on_sql.sh` runs the app in a browser on the function itself (`app.sql` is its database).
- `latest.sql` loads every migration on a fresh database, as it is live, with both worlds, and checks
  the rules that must always hold: no GM-only field, `:::gm` passage, page, nickname, file name or
  forged `:::foryou` reaches a player, and `:::for` passages reach only their own player. Add each new
  migration to the end of its list. GitHub runs all of this on every pull request that changes
  something under `supabase/` (`.github/workflows/server-tests.yml`).
- `lift_pictures.sql` checks that “Players can lift this” (a layer over a map) needs no change on the server as it
  is live: its picture travels as a pin. The pin and its file go to players and to the public link with a map
  without fog, neither goes with fog on, with the pin GM only or with the map GM only, and no layer's file and no
  other layer's name ever goes. `lift_guard.sql` runs it first.
- `lift_guard.sql` checks `20270102100000_lift_guard.sql` (written 2 January 2027, applied by the owner after a
  separate yes): such a pin goes only while it names the map's players' picture exactly as the cloud has it (the same
  file, time and size), so one made before an older device painted that picture again goes to nobody; its file goes
  by way of such a pin alone, whoever names it in a page or a pin; everything else players receive is the same to the
  letter; and someone signed in is told that it is there.
- `stubs.sql` stands in for the parts of Supabase the migrations use (roles, `auth`, `storage`, a file's `owner_id`
  included).
- `shared-asset.test.mjs` runs `supabase/functions/shared-asset/handler.ts` against a pretend Supabase.
- `ask-archivist.test.mjs` runs `supabase/functions/ask-archivist/handler.ts` against a pretend Supabase
  and a pretend Claude: the world is read only through `member_world` as the player, the GM's key never
  comes back or goes into what Claude reads, players' words stay inside their tags, every refusal
  happens before Claude is asked, and what each question cost is settled even when Claude fails.

To add a check, add a `t.check(...)` line to `checks.sql` (the helpers are in `lib.sql`).
