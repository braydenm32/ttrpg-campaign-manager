# Rules that come with the app, and their licences

"Look it up" has some games' rules built in, so it works without asking another website. Each file in
`public/rules/` is made by a script in `scripts/` from an open copy of the rules, and every page saved
from it ends with a line naming where it came from and the licence. Keep that line if you share the page.

The app shows these notices on its **Licences page** (`licences.html`), made with every build by
`scripts/licences.ts`: the free code really in that build (a new package gets on by itself; one that
doesn't name its licence stops the build), the fonts, the two D&D SRD notices
(`src/lookup/srdNotices.ts`) and, word for word from this file, the sections “Vael Ardith’s five
characters (SRD 5.2.1)”, “Pathfinder and Starfinder (ORC)” and “Daggerheart (DPCGL)” below: keep those
three headings. The page is a file of its own, linked
from the Terms and World settings › About. The desktop and phone apps also contain free code written in
Rust, which the page doesn't list yet.

| File | Game | Made by | Licence |
|---|---|---|---|
| `daggerheart.json` | Daggerheart SRD 1.0 | `scripts/build-daggerheart.mjs` | Darrington Press Community Gaming License (DPCGL) |
| `pf2e.json` | Pathfinder 2e: Player Core, Player Core 2, GM Core, Monster Core, Monster Core 2, NPC Core | `scripts/build-paizo.mjs` | ORC License |
| `sf2e.json` | Starfinder 2e: Player Core, GM Core, Alien Core, Tech Core (and Pathfinder Player Core's conditions) | `scripts/build-paizo.mjs` | ORC License |
| `bestiary.json` | Beast lore (not a game's rules: Worldbuilding references) | `scripts/build-bestiary.mjs`, from `reference/bestiary/` | The app's own words; see below |

## Beast lore (the app's own)

The 128 beasts under Worldbuilding references are written for the app, in `reference/bestiary/`, from
what writers long out of copyright said (Pliny the Elder, Isidore of Seville, the Physiologus and
others). No licence is attached to them: a page made from one is the GM's to change, share or sell.
Each beast links to its page at The Medieval Bestiary (medievalbestiary.info, by David Badke) as the
place to read more. That site's own text is under a non-commercial licence, so nothing is copied or
reworded from it; only the link is used.

## Tavern menus (the app's own)

The dishes and drinks a tavern's menu is rolled from (`src/menu/dishes.ts`) are written for the app.
The old English and French ones carry the names their dishes have in cookbooks long out of copyright
(The Forme of Cury, the two fifteenth-century cookery books, the Liber Cure Cocorum, the Viandier,
the Ménagier de Paris), the spice road's the names of the old cooking of Baghdad and Persia; what
each one is, is said in the app's own words, and the prices are the app's own sums. No licence is
attached: a menu is the GM's to change, share or sell. The GM's note under a menu links to Medieval
Cookery (medievalcookery.com) as the place to look for a real recipe. That site's text is its
owner's, so nothing is copied or reworded from it; only the search link is used.

## Coats of arms (the app's own)

The coat-of-arms maker (`src/arms/`) draws every shield, band and charge itself. Each charge
(`src/arms/charges/`) is a drawing made for the app from nothing, as a plain outline: none is traced
or copied from another heraldry tool or collection (Armoria's detailed charges, from WappenWiki, are
non-commercial; Heraldicon and DrawShield are GPL), and none is fetched when the app runs. The words
of heraldry (gules, a chevron, rampant) and the way of showing colours as lines (hatching) are
centuries old and nobody's property. The advice about the classic rules is written in the app's own
words; the maker links to the Society for Creative Anachronism's published rules as further reading
and takes no text from them. No licence is attached to arms a GM makes: they are theirs to use,
share or sell. The maker does warn about one design that law protects in most countries whatever the
game: a red cross or red crescent alone on white.

## Real objects (The Met and Smithsonian 3D, CC0)

“Find a real object” (`src/realObjects.ts`) searches two museums that give their pictures to everyone
under Creative Commons Zero (public domain): The Metropolitan Museum of Art's open-access collection
(only objects its own answer marks as public domain) and the Smithsonian's 3D models. The picture a
GM picks is copied into their world at 1280 pixels at most, and the page gets a detail called Source
naming the object, the museum and, for The Met, its credit line, with a link to the object's own page
there. CC0 asks for no credit; the app gives one anyway, as both museums ask as a courtesy. A 3D
model itself is never copied: it opens in the Smithsonian's own viewer in a new tab. The shelf of
about a hundred objects (`src/realObjectsShelf.ts`) keeps only each object's number, name, place and
date and where its picture is. The Warded Atlas is not connected to or endorsed by either museum,
and uses neither museum's name or logo as its own. No key is used: both searches are open.

The Cleveland Museum of Art's open collection is not used: its picture server doesn't let a web app
copy a picture (it sends no cross-origin permission), so the app could only ever link to it.

## Fashion History Timeline (searched live, never kept)

Look it up asks the Fashion History Timeline's own search (Fashion Institute of Technology,
fashionhistory.fitnyc.edu; `src/lookup/fashionSearch.ts`) and shows each article's title, one line
cut short and a small picture loaded straight from the Timeline, every one a link to the article
there. The Timeline's text is CC BY-NC-SA 4.0 and its pictures belong to the museums it borrows them
from, so nothing of it is kept: not in a page, a world, a backup or the app itself.

## Vael Ardith’s five characters (SRD 5.2.1)

The example world Vael Ardith has five ready-made characters for D&D 5e (2024), and a list of what each
gains up to level 5. Their numbers and the names of what they can do come from the free 2024 rules.
Who they are, and the rest of the world, is the app’s own.

This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of the
Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative
Commons Attribution 4.0 International License, available at
https://creativecommons.org/licenses/by/4.0/legalcode.

## Pathfinder and Starfinder (ORC)

Only the remastered core rulebooks are built in, and only entries the data marks as that book's ORC
Licensed Material. Every other Paizo book (the Lost Omens setting books, adventures, and the older
books under the OGL) is left to Archives of Nethys, which Look it up links to. The rules are read from
the data of the Foundry VTT Pathfinder 2e game system (github.com/foundryvtt/pf2e), which keeps both
games' rules with the book and licence of each entry.

**ORC Notice.** This product is licensed under the ORC License held in the Library of Congress at
TX 9-307-067 and available online at various locations including www.paizo.com/orclicense,
www.azoralaw.com/orclicense, www.gencon.com/orclicense and others. All warranties are disclaimed as
set forth therein.

**Attribution.** This product is based on the following Licensed Material:

- Pathfinder Player Core © 2023, Paizo Inc.
- Pathfinder Player Core 2 © 2024, Paizo Inc.
- Pathfinder GM Core © 2023, Paizo Inc.
- Pathfinder Monster Core © 2024, Paizo Inc.
- Pathfinder Monster Core 2 © 2025, Paizo Inc.
- Pathfinder NPC Core © 2025, Paizo Inc.
- Starfinder Player Core © 2025, Paizo Inc.
- Starfinder GM Core © 2025, Paizo Inc.
- Starfinder Alien Core © 2025, Paizo Inc.
- Starfinder Tech Core © 2025, Paizo Inc.

If you use our Licensed Material in your own published works, please credit it as: The Warded Atlas
rules files.

**Reserved Material.** Reserved Material elements in this product include the app's name, logo, art,
and everything in it other than the rules text above.

**Expressly Designated Licensed Material.** The rules text in `public/rules/pf2e.json` and
`public/rules/sf2e.json`, as reorganised for this app.

The Warded Atlas is not published, endorsed or approved by Paizo. Pathfinder and Starfinder are
trademarks of Paizo Inc.

## Daggerheart (DPCGL)

This work includes materials from the Daggerheart System Reference Document 1.0, © Critical Role, LLC.
under the terms of the Darrington Press Community Gaming (DPCGL) License. More information can be found
at https://www.daggerheart.com/. There are minor modifications to format and structure.
