---
version: 1 # raise by one when the kit's content changes
name: The Restless Heron
system: Any system
color: "#2f5d6b"
campaign:
  name: Three Days to Cold Harbour
  description: A small ship, a sealed chest, a passenger who pays too well, and three days at sea. A first adventure for a new party, ready for the first night.
calendar:
  preset: custom
  months: # twelve plain months of thirty days: rename them in World settings, or keep them
    - { name: Deepwinter, days: 30 }
    - { name: Thaw, days: 30 }
    - { name: Sowing, days: 30 }
    - { name: Blossom, days: 30 }
    - { name: Greening, days: 30 }
    - { name: Midsummer, days: 30 }
    - { name: High Sun, days: 30 }
    - { name: Harvest, days: 30 }
    - { name: Leaffall, days: 30 }
    - { name: Mist, days: 30 }
    - { name: First Frost, days: 30 }
    - { name: Long Night, days: 30 }
  weekdays: [ Moonday, Ironday, Waterday, Woodday, Marketday, Fireday, Restday ]
  moons:
    - { name: The Moon, cycle: 30, offset: 0 }
  holidays:
    - { name: Midsummer Tide, day: 1 Midsummer }
  today: 24 Greening 1 # a week before Midsummer Tide
safety:
  lines: []
  veils: []
  notes: "Agree your table's lines and veils before the first game. Nobody needs to explain why."
  xcard: true
partyCoin:
  - { name: Silver, amount: 10 }
kit:
  line: A small ship, a sealed chest and three days at sea with a traitor aboard
  holds: A ship and its three decks, two ports, five people, a band of raiders, a hook, and session 1 with three scenes, four clues and a fight
  names: # what the "Make it yours" card offers to change, in its order: the page, what it is, one line on its role
    - page: the-restless-heron
      what: The ship
      role: A two-masted trader, small and quick
      surprise: ship
    - page: gullhaven
      what: The home port
      role: Where the voyage begins and someone talks too much
    - page: cold-harbour
      what: The far port
      role: An island town at the end of the crossing
    - page: bryn-halloway
      what: The captain
      role: Wants a clean run and her ship paid off
    - page: osk-tamber
      what: The first mate
      role: Loyal, capable, and not what he seems
    - page: merriam-vosk
      what: The passenger
      role: Pays well for a sealed chest delivered unopened
    - page: pip-wray
      what: The cabin boy
      role: Missing when the chest is found open (the hook)
    - page: red-annet
      what: The raiders' captain
      role: Waits at the rocks for a lamp to show
    - page: the-black-gulls
      what: The raiders
      role: Wreckers who take what the rocks leave
      surprise: faction
---

A small ship, a sealed chest, and three days at sea with a traitor aboard. Everything a first night needs, with names you can change in one go.
