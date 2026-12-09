---
version: 1 # raise by one to offer everyone with an older copy of this example a fresh one
name: Meridew
system: A setting (no game rules)
color: "#a8741c"
cover: cover:meridew
# There is no "campaign:" here on purpose. A world with no campaign is a worldbuilding world:
# the app hides its game tools and says Private and Public instead of GM only and Players.
calendar:
  preset: custom
  months: # ten months of thirty-six days: the beekeeper's year
    - { name: Snowsleep, days: 36 }
    - { name: Firstwing, days: 36 }
    - { name: Blossom, days: 36 }
    - { name: Swarmtide, days: 36 }
    - { name: Clover, days: 36 }
    - { name: Linden, days: 36 }
    - { name: Goldflow, days: 36 }
    - { name: Heather, days: 36 }
    - { name: Capping, days: 36 }
    - { name: Stillhive, days: 36 }
  weekdays:
    - Dawnday
    - Fieldday
    - Waxday
    - Marketday
    - Mootday
    - Stillday
  era: AH
  moons:
    - { name: The Skep, cycle: 36, offset: 17 } # full on the 18th of every month
  holidays:
    - { name: Candle Night, day: 18 Snowsleep }
    - { name: First Flight, day: 1 Firstwing }
    - { name: Hiving Day, day: 1 Blossom }
    - { name: The Telling of the Bees, day: 18 Swarmtide }
    - { name: "Saint Orla's Hush", day: 27 Heather }
    - { name: Bridge Fair, day: 9 Capping }
    - { name: Last Comb, day: 36 Capping }
  today: 12 Clover 412 # "now" in the vale: the date the maps and the timeline open at
ages: # the parts of history on the timeline; events pick one with "age: <key>"
  - key: before
    name: Before the Hiving
    span: before 1 AH
    summary: The fens belong to the Heronfolk and the lake belongs to nobody. The first valefolk come down through Hartsgap with barley, goats and no bees at all.
  - key: hive
    name: The Hive-Crown
    span: 1 to 187 AH
    summary: Ysolde Amberhand hives the first swarm at Combe and is crowned for it. For six generations every queen tastes the Queen-Comb and remembers the queens before her, until the comb burns and the bees leave.
  - key: weirs
    name: The League of Weirs
    span: 187 to 334 AH
    summary: With the bees gone, honey is only honey, and the vale is ruled by whoever holds the water. The Weir-Lords dam the Meadwater, drain the fens, grind the barley and charge for all three.
  - key: free
    name: The Free Vale
    span: 334 AH to now
    summary: The towns throw down the League and govern themselves from the Moot at Three Bridges, badly but together. The bees come back. Lately, so has the sound of a bell under the lake.
sheets: # which details each kind of page has, and what sort each one is (see the README in this folder)
  location:
    - heading: At a glance
    - { name: Kind, kind: pick, options: [ Town, Village, Abbey, Stronghold, Ruin, Wild place, Road, Quarter, Hall ] }
    - { name: Realm, kind: link, of: faction }
    - { name: Known for }
    - heading: Through the years
    - { name: Founded, kind: date }
    - { name: Lost, kind: date }
    - { name: Still lived in, kind: check }
    - { name: Hearths, kind: number }
  npc:
    - heading: Life
    - { name: People, kind: pick, options: [ Valefolk, Heronfolk, Cairnfolk ] }
    - { name: Born, kind: date }
    - { name: Died, kind: date }
    - heading: Standing
    - { name: Role }
    - { name: Serves, kind: link, of: faction }
    - { name: Home, kind: link, of: location }
  faction:
    - { name: Kind, kind: pick, options: [ Crown, League, Moot, Order, People ] }
    - { name: Seat, kind: link, of: location }
    - { name: Led by, kind: link, of: npc }
    - { name: Founded, kind: date }
    - { name: Ended, kind: date }
    - { name: Still stands, kind: check }
  item:
    - { name: Made of }
    - { name: Kept at, kind: link, of: location }
    - { name: Keeper, kind: link, of: npc }
    - { name: Lost, kind: check }
---

One valley, three crowns, four hundred years. Meridew is a lake ringed by hills, where the bees keep the records and a bell nobody can find rings before a crown falls. A small setting with no game in it, built to be looked round, borrowed from and taken apart.
