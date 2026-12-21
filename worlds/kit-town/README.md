# Thornwick: the town starter kit

This folder **is** the town starter kit. A new GM picks it from **Start from a kit** on the front page, changes the names on the **Make it yours** card, and plays session 1 the same night. The two other kits, `worlds/kit-dungeon/` (Ashcombe) and `worlds/kit-ship/` (The Restless Heron), are written the same way; their READMEs point here.

Every page is one file, written exactly like a Vael Ardith page. The full guide is [docs/EDITING.md](../../docs/EDITING.md) (section 4, "Starter kits"); this page only lists what is different.

## How a kit differs from an example

- **It becomes the GM's own world.** A kit opens as an ordinary game world: no example banner, no Start here tour, no "Reset this example", and a backup of it is a plain backup. (An example is a world to look round; a kit is a world to play in.)
- **Everything starts GM only.** No page in a kit may say `players: true` (the checker refuses it). The campaign is the one thing players see, and the party the GM types on the card joins it.
- **No maps and no guide pages.** A kit is small on purpose: one place and its parts, four to six people, one faction, one hook (a quest), and session 1.
- **It is loaded only when picked.** Nothing of a kit is in the app's first page.
- **No rules named.** A fight says "your game's ordinary bandits", never a monster from a book.

## What a kit must have

`npm run check` checks every kit for:

- a `campaign:` in `world.md`, and a `kit:` block (below);
- `sessions/session-1.md`, not for players, with a **strong start**, three scenes, four clues and one fight (an `encounters:` entry the Lectern can run);
- every page the names list names, each once, none a player character.

Each person should have what they want (`Wants:` under fields) and a secret in their GM part (`### Their secret` inside `:::gm`, or under `== GM notes ==`).

## The names list

The `kit:` block in `world.md` says what the chooser and the card show:

```yaml
kit:
  line: A market town, an inn by the bridge and trouble on the road
  holds: A town and four places, five people, a faction, a hook, and session 1 with three scenes, four clues and a fight
  names:
    - page: marta-hale
      what: The innkeeper
      role: Knows everyone and sends the party looking
    - page: old-watchtower
      what: The ruin
      role: The bandits' camp above the road
      surprise: ruin
```

- `line` is the one line on the kit's card in the chooser; `holds` is "In it: …" under it.
- `names` are the rows of the Make it yours card, in this order. `page` is the page's file name, `what` the row's heading, `role` one line under it.
- `surprise` (optional) says what kind of name **Surprise me** deals: `person`, `place`, `inn`, `ship`, `faction` or `ruin`. Left out, the app works it out from the page (a person, a faction, an inn by its `inn` or `tavern` tag, a ship by `ship`, a ruin by `dungeon`, `ruin`, `crypt`, `tower` or `vault`, else a place).
- Write each item as lines like these, never `{ page: …, role: … }` on one line: a comma in a role breaks the one-line form.

When a GM changes a name, the app changes it everywhere at once: the page, every `[[link]]`, the name written plainly in any text, the scenes, clues, strong start and the fight. A person's first name alone ("Marta") follows too, unless another page uses that word. So write names in full the first time a page mentions someone, and keep the plain words of the trade ("the ferrymen", "the reeve") apart from names.

If the world's name is the name of the place (Thornwick here), it follows the place.

Raise `version:` in `world.md` when the kit's content changes.
