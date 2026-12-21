---
version: 1 # raise by one when the kit's content changes
name: Thornwick
system: Any system
color: "#5b6b3a"
campaign:
  name: The Old Road
  description: Wagons are going missing on the road into town, and everyone has someone else to blame. A first adventure for a new party, ready for the first night.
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
    - { name: The Spring Fair, day: 9 Blossom }
  today: 6 Blossom 1 # three days before the fair
safety:
  lines: []
  veils: []
  notes: "Agree your table's lines and veils before the first game. Nobody needs to explain why."
  xcard: true
partyCoin:
  - { name: Silver, amount: 10 }
kit:
  line: A market town, an inn by the bridge and trouble on the road
  holds: A town and four places, five people, a faction, a hook, and session 1 with three scenes, four clues and a fight
  names: # what the "Make it yours" card offers to change, in its order: the page, what it is, one line on its role
    - page: thornwick
      what: The town
      role: A market town where the road crosses the river
    - page: wayward-goose
      what: The inn
      role: By the bridge, where news arrives first
    - page: marta-hale
      what: The innkeeper
      role: Knows everyone and sends the party looking
    - page: odo-penhallow
      what: The reeve
      role: Rules the town, counts every coin and offers the job
    - page: ferrymens-guild
      what: The faction
      role: Put out of work by the bridge and blamed for everything
    - page: dace-fenner
      what: The guild's master
      role: Proud, poor, and knows about the lights
    - page: nell-cotter
      what: The carter
      role: Walks in without their wagon (the hook)
    - page: corwin-vane
      what: The bandit chief
      role: Behind the missing wagons
    - page: moot-hall
      what: The town hall
      role: Where the reeve sits and someone sells the wagon lists
    - page: old-watchtower
      what: The ruin
      role: The bandits' camp above the road
      surprise: ruin
---

A market town at a river crossing, an inn with a good fire, and trouble on the road. Everything a first night needs, with names you can change in one go.
