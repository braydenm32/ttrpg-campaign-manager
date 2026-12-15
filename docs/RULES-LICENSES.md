# Rules that come with the app, and their licences

"Look it up" has some games' rules built in, so it works without asking another website. Each file in
`public/rules/` is made by a script in `scripts/` from an open copy of the rules, and every page saved
from it ends with a line naming where it came from and the licence. Keep that line if you share the page.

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
