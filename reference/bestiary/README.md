# Beast lore

The beasts that come with the app: Look it up › Worldbuilding references › Beast lore. Each is told
the way the bestiaries of the Middle Ages told it, **in the app's own words**, and links to its page
at [The Medieval Bestiary](https://medievalbestiary.info) for the manuscripts and pictures.

You can change any of it by hand. One file per kind (`beasts.md`, `birds.md`, `serpents.md`,
`fish.md`, `insects.md`, `plants.md`); the `kind:` line at the top of a file is the Kind every beast
in it gets. A beast is a `## Name` heading and one line for each thing said about it:

```
## Pelican
bestiary: 244
also: another name, and another
in: Where it is found (the “Found in” detail)
stands: What it stands for, with no religion in it (the “Stands for” detail)
weak: Its weakness, in a few words (optional)
good: What it or its parts are good for (optional)
line: One sentence that says what it is. It is the summary of a page made from it.
said: What the old books said it looks like and does. Two to five sentences.
meant: What it meant to the people who wrote the bestiaries (the history, religion included).
yours: An idea for using that meaning in a world of your own, with no religion in it.
beat: How it is caught or beaten (optional).
says: The old writers who tell it, by name
```

Each thing is **one line**, however long. `bestiary:` is the number in the address of the beast's
page at The Medieval Bestiary (`…/beasts/beast244.htm`), which the app links to.

After a change, run this from the repository's folder and commit the file it rewrites
(`public/rules/bestiary.json`) with your change:

```
node scripts/build-bestiary.mjs
```

It also says what is wrong (a missing line, a name used twice) and where. The browser tests fail if
the JSON and these files are out of step.

## Where the words come from

They are written from what the old sources say (Pliny the Elder, Isidore of Seville, the Physiologus,
Ambrose, Bartholomaeus Anglicus and others, all centuries out of copyright) and from general
knowledge of the bestiary tradition. **Nothing is copied or reworded from The Medieval Bestiary's own
pages**, whose text is David Badke's under a non-commercial licence, nor from modern translations.
Keep it that way when adding a beast: say what the lore is in your own sentences, and name the old
writers under `says:`.
