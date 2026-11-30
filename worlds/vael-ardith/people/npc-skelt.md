---
type: npc
name: Skelt
players: true
summary: "Fort Mercy Glasser who drinks and sells dig-charts at Gutter Market for two silver, most of them false."
parent: fort-mercy
tags: [ npc, glassers ]
image: sil:npc-skelt
status: alive
statusKnown: true
fields:
  Ancestry: Human
  Role: Glasser digger
  Faction: The Glassers
  Where: "Fort Mercy; Gutter Market on market days; the Ripe One at Tally's Cut when he has walked halfway"
gmFields:
  5e: "Bandit: AC 12 (leather), HP 11, glass-pick +3 for 1d6+1 piercing. Stealth +4 underground. Runs at half HP, and knows where to run."
relations:
  - to: vexa-glassjaw
    kind: digs for
    note: Badly. She keeps him because he knows the Barrow.
    known: true
  - to: gutter-market
    kind: sells charts at
    note: Two silver each, "usually false".
    known: true
  - to: dannic-rook
    kind: guided
    note: Into the Barrow by the culvert on 3 Ashfall. Held the rope. Came out alone.
  - to: glass-barrow
    kind: knows the way through
    note: The culvert, the Quay cut, the Red Seam door, and where the spiders nest.
  - to: q-bakers-hoard
    kind: will claim salvage in
  - to: npc-ferrow-gant
    kind: is suspected by
    note: Missed the grave at dawn on Tally's Day, and came in on the 5th with rope-burns.
---

### Look and voice
A thin man of forty with a digger's stoop, glass-dust grey in every crease of him, and the hands of someone who stopped feeling cuts years ago: white scars to the elbow, two fingers on the left hand that do not quite close. He smells of stone-pear spirit at any hour. He talks fast and looks past you while he does it, at the door.

> "Chart's two silver. Accurate chart's two silver and I don't know you well enough."

:::gm
> "I held the rope. That's all I did. You hold a rope, you're not responsible for what's on the other end of it."
:::

### Who he is
Skelt is one of Vexa's sixty, and not one of her best: a [[Fort Mercy]] digger who is better at knowing where things are than at digging them out. He came east with the first Glasser gangs in 3006 and has been under more glass than most men alive, and he drinks to keep that from mattering. On market days he walks the twenty-two miles to [[Gutter Market]] with a roll of charts under his arm and sells them to pilgrims, treasure-hunters and soldiers with a week's pay: the Barrow, the Rent, the Burned Mill cellars. Most are copied. Some are invented. Two silver either way.

He is known in [[The Last Candle]] and not welcome there.

:::gm
He is not welcome because the Glassers say, and Glassers talk, that he went into [[The Glass Barrow]] with [[Dannic Rook]] a fortnight ago and came out without him.
:::

:::gm
### What he wants
To be paid, to be left alone, and not to go back under the Barrow. He has stopped sleeping well, and he is a man who used to sleep anywhere.

### What he knows
The Barrow's seven rooms and the two ways in and out. Where the spiders nest. That there is a door at the end of the Red Seam with a keyhole and no handle, and a red line under the glass in front of it. A good deal about what Vexa has in her cellar that he has been told, very slowly, not to mention.
:::

:::gm
What sits in the chair in the Cold Room, and that it does not move until you lift something.
:::

:::gm
### How he treats the PCs
As buyers until they ask the wrong question, then as a threat. He sells them a chart. He sells them a better chart if they look like they would notice the difference. He tells them the truth for drink, in the Candle, in a corner, in a whisper; or for his skin, at Fort Mercy, when the party has him against a wall and Vexa is not looking.
:::

:::gm
**Secret.** On 3 Ashfall, for a cut of whatever was in the bundle, Skelt took Dannic Rook into the Barrow by the culvert at low water, past the spiders, down the Cold Stair, and held the rope while Dannic set his stash down in a ring round the Cold Captain's chair and chalked *D.R. 3 Ashfall. Back for the rest* on the wall. Dannic wanted to stay and look at the Red Seam door. Skelt did not. He came out alone by the culvert the next morning; Dannic came out later by the Quay cut, and Skelt did not know that until the wanted bill went up and he realised nobody was asking him questions. He has told nobody what Dannic cached, because he never saw inside the bundle, and he thinks it was Concord coin. It was twelve new Regency shillings and some paper. [[Ferrow Gant]] at [[Tally's Cut]] noticed he was not at the grave at dawn on Tally's Day, was not in the Smokes that night, and came in on the 5th with rope-burns; Ferrow will say so to anyone who asks about Skelt by name over a drink. Ferrow's own charts are honest and he will say which of Skelt's are not.

His Gutter Market chart of the Rent is a copy of Pike's ([[A Glasser's Chart]]) with the Choir and the Halfway Ledge left off, because a chart that gets you killed is bad for repeat trade; the rest of his stock is copied from dig tallies at Fort Mercy and padded.

**Session 2.** At Fort Mercy he is the Glasser who will talk. For a jug of stone-pear spirit, or at knife-point, he gives up the culvert, the chair, and "the lad went back for the rest and didn't come up my way". He does not know [[Ansel Mote]]. He saw a sealed House cart in the yard on the 7th and was sent to the pits before it was unloaded.
:::

== GM notes ==

**Voice:** quick, hoarse, eyes on the exit. Prices everything. Goes quiet at the word "chair".

If the party pressed Fennick or Spoons about the Barrow in session 1, Skelt's name comes up; use him to connect the ford to Fort Mercy before the wagon's trail does. If he is killed, his charts go on sale at Gutter Market the next Coinday at double, which tells the party someone at Fort Mercy clears the dead quickly.
