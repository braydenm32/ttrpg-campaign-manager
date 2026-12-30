# Vael Ardith: cheat sheet

This folder **is** the Vael Ardith example world. Every page in the app is one file here.
The full step-by-step guide is [docs/EDITING.md](../../docs/EDITING.md).

## Where things are

| To change… | Look in |
| --- | --- |
| The world's name, blurb, calendar, moons, holidays, history ages, the faction sheet, table rules (safety tools), party coin | `world.md` |
| Player characters and NPCs | `people/` |
| Continents, nations, towns, taverns, shops, dungeons | `places/` |
| Factions and companies | `factions/` |
| Gods, ancestries, magic, the wards | `lore/` |
| History on the timeline | `history/` |
| Items | `items/` |
| Random tables | `tables/` |
| Quests (hooks and loose threads too), handouts, endings, campaign events | `campaign/` |
| The eight sessions (the plan, what happened, recap, prep, fights (`encounters`), Lectern) | `sessions/` |
| The GM's guides (Start Here, Running The Lantern Gutters, The Clocks) and the Player's Guide | `guides/` |
| Stories and their chapters | `stories/` |
| Page templates | `templates/` |
| Maps (drawn by code; pins point at pages by key; the Glass Barrow's tokens and fog) | `src/example/maps/` |

Can't find a page? Search for its name across the folder (Mac: Cmd+Shift+F in VS Code, Windows: Ctrl+Shift+F).
The folders are only for tidiness: a page works in any folder.

## A page file

```
---
type: npc
name: Fennick Bottlebrook
players: true
summary: Halfling quartermaster of the Ninth Lantern.
parent: lantern-keep
tags: [ npc, ninth-lantern, halfling ]
---

The page text, in Markdown. Link other pages by name: [[Cinderford]].

:::gm
Only the GM sees this passage.
:::

== GM notes ==

Notes players never see.
```

- The **file name is the page's key** (`fennick.md` is `fennick`). Other files point at pages by key: `parent`, `relations`, `heldBy`, session `pages` and scene cards.
- Text links use the page's **name** instead: `[[Fennick Bottlebrook]]`, or `[[Fennick Bottlebrook|the quartermaster]]`.
- Pages are **GM only** unless they say `players: true`.
- Secrets go in a `:::gm` block (closed with `:::`) or under `== GM notes ==`. **Rumour lists are player-visible**: write the rumours plain and put the truth key in a `:::gm` block straight after the list ("Which are true: 1. … 2. …").
- A link from player text to a GM-only page shows players a locked name. Use it only for places they will find; otherwise write the name as plain text.
- `type` is one of: location, npc, pc, faction, item, event, quest, shop, deity, lore, table, custom, story, chapter, beast, family.

A few settings show off newer parts of the app (the full table is in [docs/EDITING.md](../../docs/EDITING.md#every-setting)):

- `arms:` a coat of arms, the small shield by a page's name (three factions have one: `factions/f-ninth-lantern.md`, `f-barge-clans.md`, `f-rook-court.md`).
- `Dress:` under `fields:`, naming a period or a people (`Dress: Landsknecht`), links to what was worn then (the Ninth Lantern and the Church of the Unburnt Saint).
- `shopOpen: true` on a shop lets players buy what it holds (items with `heldBy:` the shop and a `Price:` detail) from the party's purse. Hesk's Chandlery is open.
- `hooks:` and `gmHooks:` on a player character are their wants and hooks: the first list players know, the second is yours alone. Varra has both.
- `steps:` and `gmSteps:`, `rewards:` and `gmRewards:` on a quest fill its Objectives and Rewards boxes: the first of each pair players know, the second is yours alone (`campaign/quests/q-kettles-cargo.md`, `q-drowned-man.md`, `q-payday.md`).
- `type: story` and `type: chapter` make a book on the Stories screen (`stories/`). [How they work](../../docs/EDITING.md#6j-stories-beasts-and-families).

## The faction sheet

`world.md` has a `sheets:` block with one sheet, for factions. It says which details every faction has, under which heading, and what each one is, so on a faction's page **Seat** and **Leader** are links, **Founded** is a date the table of factions sorts by, and **People in Cinderford** is a tick box:

```
sheets:
  faction:
    - heading: At a glance
    - { name: Seat, kind: link, of: location }
    - { name: Leader, kind: link, of: npc }
    - { name: Strength }
    - heading: In the Ashenreach
    - { name: People in Cinderford, kind: check }
    - { name: Founded, kind: date }
    - heading: Arms
    - { name: Crest }
```

On the faction's file the details are still written plainly under `fields:` (or `gmFields:`):

```
fields:
  Seat: Caer Ardith
  Leader: Marius Vell
  Founded: Frostcall 2981 AW
  People in Cinderford: yes
```

- A **link** is a page's name, exactly and nothing else (`Seat: The Low Quay`, not `The Low Quay, Cinderford`). `npm run check` warns when no page has that name. Put anything more in a detail of its own (`Second camp: Tally's Cut`).
- A **date** written in full (`1 Highsun 3007`) is a day on the calendar; anything else (`1611 AW`, `About 31 AW`) stays as plain words, which is fine.
- A **tick box** is `yes`; leave the line out for no.
- A faction can still have details that aren't on the sheet (`Skipper in town`). They show first, above the headings.

Other kinds of page can have a sheet the same way. The full table of what a sheet can hold is in [Meridew's cheat sheet](../meridew/README.md#details-and-the-sheet).

## A scene and its scene card

In a session file, each scene under `== Scenes ==` is one line starting with `- `. The lines indented two spaces under it are its scene card, which **First scene** and **Next scene** at the Lectern put on screen:

```
- Noon at the Ford: Dannic Rook climbs out of the river.
  where: the-ford
  who: [ npc-gerda-hollin, dannic-rook ]
  fight: The drowned walk
  > Down at the Ford the bell-ward's mallet strikes three, then three again.
```

- `where` (the place) and `who` (who's there) are page **keys**. `fight` is the **name** of one of the session's `encounters`.
- `>` lines are the read-aloud text, one paragraph per line. Players hear it: no secrets.
- `show: <key>` puts a page on players' screens and `reveal: [ … ]` reveals GM-only pages, both when the scene starts. Only use them for pages players may read in full.
- Every part is optional. A scene with nothing under it still works. More in [docs/EDITING.md](../../docs/EDITING.md#6f-sessions-quests-and-loose-threads).

## Tokens on a battle map

The Glass Barrow's map (`src/example/maps/glass-barrow.ts`) has the party's tokens down and the fog on in Party's view. Under its `pins:` are two more settings:

```ts
tokens: [
  { page: 'varra', side: 'pc', at: s(7.5, 5.5) },
  { name: 'Glass-spider', side: 'foe', at: s(10.5, 2.5) },
],
partyView: true,
```

- `page` is whose token it is, by key; the app names it as players may see it, so it takes no `name`. A token with no page has a `name` instead, which players see: never a secret.
- `side` is `pc`, `ally` or `foe`. `at` is squares across and down (`s(7.5, 5.5)`, the middle of a square).
- `partyView: true`: the fog starts with everything covered and uncovers itself wherever the player characters' tokens can see.

More in [docs/EDITING.md](../../docs/EDITING.md#6i-maps).

## The five rules that stop mistakes

1. The settings sit between the two `---` lines, one per line, as `setting: value`.
2. Indent with **spaces**, never tabs.
3. If a value has **a colon and a space** in it (`summary: Wanted: Dannic Rook`), put the whole value in "double quotes".
4. If a value has a `#` in it, put it in quotes too, or everything from the `#` on is dropped.
5. File names: small letters, numbers and dashes only (`old-mill.md`). Renaming a file changes its key, so update everything that points at it, map pins in `src/example/maps/` included (search the project for the old key; `npm run check` lists any you miss).

## Before you commit

Open the Terminal in VS Code and run:

```
npm run check
```

It lists every mistake with the file and line. **ERROR** must be fixed (the site won't build). **warning** is worth a look.

To see your edits in the app: `npm run dev`, open http://localhost:5173, and in Vael Ardith's World settings press **Reset the example world**.

When the change is ready for everyone, raise `version:` at the top of `world.md` by one. Anyone with an older copy is then offered the new one.
