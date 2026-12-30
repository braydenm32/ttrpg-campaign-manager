---
version: 2 # raise by one when the kit's content changes
name: Ashcombe
system: Any system
color: "#4a4f6b"
campaign:
  name: The Bell Under the Hill
  description: A chapel on the hill has fallen into the ground, a boy has gone down after it, and every night a bell rings where no bell should be. A first adventure for a new party, ready for the first night.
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
    - { name: Bell Night, day: 20 Leaffall }
  today: 17 Leaffall 1 # three nights before Bell Night
safety:
  lines: []
  veils: []
  notes: "Agree your table's lines and veils before the first game. Nobody needs to explain why. This starter world has the dead walking and a child in danger."
  xcard: true
partyCoin:
  - { name: Silver, amount: 10 }
kit:
  line: A village, the vaults under its fallen chapel and a bell that rings at night
  holds: A village and four rooms below it, five people, a lost order, a hook, and session 1 with three scenes, four clues and a fight
  names: # what the "Make it yours" card offers to change, in its order: the page, what it is, one line on its role
    - page: ashcombe
      what: The village
      role: A hill village of millers and shepherds
    - page: the-undercroft
      what: The dungeon
      role: The vaults under the fallen chapel
      surprise: ruin
    - page: brand-mill
      what: The mill
      role: Where the party sleeps and the hook begins
      surprise: inn
    - page: hollis-brand
      what: The miller
      role: Begs the party to bring their son back
    - page: tobin-brand
      what: The lost boy
      role: Went down after the bell and hasn't come up
    - page: mother-wenna
      what: The old priest
      role: Knows what the chapel was built to keep
    - page: ivo-sallow
      what: The rival
      role: A treasure hunter already in the dark
    - page: the-bellwarden
      what: The guardian
      role: The order's last keeper, still keeping the vault
    - page: order-of-the-quiet-bell
      what: The lost order
      role: Rang the bell to keep something asleep
      surprise: faction
---

A hill village, a chapel fallen into the ground, and something under it that wants to be woken. Everything a first night needs, with names you can change in one go.
