# Meridew: cheat sheet

This folder **is** the Meridew example: a small setting with **no game in it**. No campaign, no sessions, no quests: only a place, its people and its history. It is the example for people who build worlds for their own sake, and it shows the worldbuilding tools at work (Private and Public, the timeline as a line, details that are links and dates, tables of pages, maps through time).

Every page in the app is one file here, written exactly like a Vael Ardith page. The full step-by-step guide is [docs/EDITING.md](../../docs/EDITING.md); this page only lists what is different.

## Where things are

| To change… | Look in |
| --- | --- |
| The world's name, blurb, calendar, holidays, today's date, the ages of history, the sheets | `world.md` |
| The vale, its towns, roads and wild places | `places/` |
| The halls and streets of Combe | `combe/` |
| People, three generations of the Millwards among them | `people/` |
| The three realms, the abbey's order, the two older peoples, and the Millward family | `realms/` |
| The two gods | `faith/` |
| Customs, money, the calendar, the stories people tell (the app's **Legends**), the Weir-Eel and the table of pots | `legends/` |
| The short story and its two chapters | `stories/` |
| Things | `items/` |
| History on the timeline | `history/` |
| The "Start Here" tour | `guides/guide-start.md` |
| The two maps (the vale through time, and Combe) | `src/example/meridew/maps/` |
| The picture on its book | `src/example/meridew/cover.ts` |

The folders are only for tidiness: a page works in any folder. The file name is the page's key.

## What is different from Vael Ardith

- **No `campaign:` in `world.md`.** That is what makes it a worldbuilding world: the app tucks the game tools away and says **Private** and **Public**. So there is no `sessions/` folder, and no quests. (`npm run check` complains if a session file turns up here.)
- **Private and Public** are written the same way as GM only and revealed: a page is Private unless it says `players: true`; a `:::gm` passage and anything under `== GM notes ==` are Private.
- **Sheets.** `world.md` has a `sheets:` block: for each kind of page, the details it has, in order. That is what makes a detail a link, a date, a pick-list or a tick box, and gives the table of pages its columns.
- **Pages of other kinds.** `type: story`, `chapter`, `family` and `beast` are here too, one of each kind to copy from. [How they work](../../docs/EDITING.md#6j-stories-beasts-and-families).

## Details and the sheet

A line called `Dress:` that names a real period or people (`Dress: 1480s court`, `Dress: Early medieval`) gets a link to what was worn then, and people who serve that realm show it too (three of the realms have one).

Three of the realms and one town also have a coat of arms, written as an `arms:` line above their details (the Hive-Crown's honeycomb and three bees, the League's silver key, the Cairnfolk's three stones, Combe's tower among bees). The line is the design in words, as the app's coat-of-arms maker keeps it; `docs/EDITING.md` says what goes in it. A person with no arms of their own shows the arms of the realm their `Serves` detail names, so the queens of the Hive-Crown and the first Weir-Lords carry their realm's shield with nothing written on their own pages.

A page's details are still written plainly under `fields:`, one per line:

```
fields:
  Kind: Town
  Realm: The Moot of Free Towns
  Founded: 1 Blossom 1
  Still lived in: yes
  Hearths: 900
```

The sheet in `world.md` says what each one is:

```
sheets:
  location:
    - heading: At a glance
    - { name: Kind, kind: pick, options: [ Town, Village, Abbey ] }
    - { name: Realm, kind: link, of: faction }
    - { name: Known for }
    - heading: Through the years
    - { name: Founded, kind: date }
    - { name: Still lived in, kind: check }
    - { name: Hearths, kind: number }
```

| `kind:` | What to write on the page | What the app does with it |
| --- | --- | --- |
| (none) or `text` | anything | shows it as written |
| `link` | a page's **name** (or key), exactly | links it to that page. `of:` says which kind of page is offered first |
| `date` | a full date, `14 Clover 331` | sorts by it in a table. Anything else ("about 248") stays as plain words |
| `pick` | one of the `options` | a coloured chip; a table can group by it |
| `check` | `yes` (leave the line out for no) | a tick |
| `number` | a number | sorts as a number |
| `heading:` | nothing: it is a title between details | groups the details under it |

Any kind of page can have a sheet (`location`, `npc`, `faction`, `item`, `event`, `deity`, `lore`, `shop`…). `npm run check` warns when a link names no page or a pick isn't one of the options.

## Maps

Both maps are drawn by code in `src/example/meridew/maps/` (`vale.ts`, `combe.ts`). The pins, roads and realms are a list near the top of each file, written like Vael Ardith's (see [Maps](../../docs/EDITING.md#6i-maps)), with two extras:

- `layers:` lists the map's layers in order; `{ name: 'Secrets', hidden: true }` starts one switched off.
- `secret: true` on a pin keeps that pin Private even though its page is Public.

## Before you send a change

Raise `version:` at the top of `world.md` by one, then run `npm run check`.
