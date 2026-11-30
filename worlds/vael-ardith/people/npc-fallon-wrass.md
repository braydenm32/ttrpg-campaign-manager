---
type: npc
name: Fallon Wrass
players: true
summary: "The Counting-House clerk who told Kettle the Table had bought the ash down to the last candle, and was promoted for it to a room with no window. Twenty-five, from Keel, and desperate to be demoted."
parent: sevenhaven
tags: [ npc, concord, clerk, far-away ]
image: sil:npc-fallon-wrass
status: alive
statusKnown: true
fields:
  Ancestry: Human
  Role: Clerk of Account (Second Table), the Long Counting-House
  Faction: The Concord Houses
  Where: A windowless room on the third floor of the Long Counting-House, Ledger Island; the Seventh Chair after the closing bell
gmFields:
  5e: "Commoner: AC 10, HP 5. Investigation +6 on any Concord ledger; can recite the Table's Ashenreach account from memory, which is the problem."
relations:
  - to: kettle
    kind: told the secret to
    note: Drunk, at the Seventh Chair, in Emberwane. She tipped him a true thing about Keel and he has not forgotten it.
    known: true
  - to: f-concord-houses
    kind: serves, and is punished by
    note: Promoted to the windowless room the week after he talked.
    known: true
  - to: tollamund
    kind: has read the account of
    note: 'Her Cinderford purchases, line by line. The last line is "lamp (1)".'
  - to: keel
    kind: writes home to
    note: His mother, Hanne Wrass, a bell-pilot's widow on the third tier.
    known: true
  - to: the-seventh-chair
    kind: drinks at
    note: Against orders.
    known: true
---

### Look and voice
Twenty-five and looks nineteen, with Keel's black hair and the pale, slightly startled face of a man who has spent a year in a room without daylight. A Counting-House grey coat with the Second Table's blue thread at the cuff, which he picks at. Ink on his right hand to the wrist; on his left, a pilot's knot tattooed small at the base of the thumb, his father's, done the week after the father drowned. He stands too close to lamps.

He talks in clipped, careful sentences, like a man who has been told his door locks from the outside, and then Keel comes up in his long vowels as the drink reaches him, and then all at once, in a flood.

> "They don't sack you, in the Houses. Sacking is a loss on the books. They promote you to where nobody can hear you. I have a desk, a lamp and a door, and the door has a lock, and the lock is on the outside."

> "'Down to the last candle.' I said that. I thought I was being clever. It turns out the account has a line for it, and the line is worse than the joke."

> "My mother writes that the bells rang on the second of Ashfall. All together, for a breath. She says the pilots came up the sound by them that night as if it were fog, and it was clear."

### Who he is
Fallon Wrass came to [[Sevenhaven]] from [[Keel]] at seventeen with a letter from a Keelmund clerk and a head for figures, and rose the way a clerk rises in the Long Counting-House: slowly, by never being wrong. By Emberwane this year he was a junior Clerk of Account on the Second Table, which keeps the Houses' joint ledgers, and had been given, because he was quiet and quick, the Ashenreach account to copy fair. He copied it. He read it. And one night at [[The Seventh Chair]], over his third bowl, with a halfling on a crate beside him asking kind questions, he told her the Table had bought the ash, the garrison, the town and the Regency's share, "down to the last candle". The halfling was [[Kettle Brindlewake]]. She tipped him with a true thing about his own town that he had not known, and left on the morning tide.

The House found out within the week, because the House finds out everything said under the fourth arch. He was not dismissed. He was promoted, to Clerk of Account (Second Table) with his own room, on the third floor, with no window and a door that locks from the corridor at the closing bell, and the account was taken off his desk and his desk was given the Vessary salt-tithe, which has not changed since 2740. This is how Shellbacks punish. It is very effective.

:::gm
### What he wants
To be demoted. Back to the long table, the window, the noise, the ledgers that change. He has worked out that the only way down is to be caught being wrong in a small way, and he cannot make himself be wrong. Failing that: to tell what he read to someone who can use it, so that the room will have been worth something.

### What he knows
The Table's Ashenreach account, line by line, from memory, because he copied it fair three times. The Regency's garrison share, bought in Hollowfrost 3009 at forty in the hundred. The town's rebuilding loan, the bridge, the kiln-masters, the Reeve's charter "in negotiation". And one line at the foot of the inventory of pledged goods, which he does not understand and cannot stop thinking about.

He also knows, from his mother's letters, that [[Keel]]'s drowned bells rang on the night of 2 Ashfall, for the length of a breath, and that the last time they did that was the night of Cinders.

### How he treats the PCs
With the terrified gratitude of a man who has been alone in a room for a year and has found someone who wants to know what he knows. If they are from the March he will stare at them, and then ask whether the lantern is real. He will not talk in the Counting-House. At the Seventh Chair, at the far end, after the bowl, he talks until Aud sends him home, and then he writes it down, which he must not do, and does.
:::

:::gm
**What he read.** The Ninth Lantern's note, 4,200 and then 4,800, "held by Tollamund & Daughters for the Table". And the last line of the inventory of pledged goods: *lamp (1)*. One, like a chair.

**Secret.** Beside the note's line in the account is a margin note in a hand that is not a clerk's: *secured as per schedule, including the fixture*. It is in [[Grandmother Tollamund]]'s own hand, and Fallon knows her hand because the Second Table keeps her letters. He has also seen, because it was clipped to the back of the account the third time he copied it and should not have been, a letter from Tollamund to the Table dated Thawmere 3009 proposing the purchase of the Ninth Lantern's paper "for the security, which is of a kind the Houses have not held before and should", with the Table's reply beneath: *approved, on the understanding that the Grandmother's interest is the Table's*. It is not. Fallon does not know what the lamp is for. He knows the Table does not know either, and that [[Cousin Pennamund]] was sent east to find out, and that Pennamund's letters are opened at the Assay before the Table reads them.

**Use.** Fallon is the Concord's paper trail in a body: the proof that the Table bought the March as a whole, that Tollamund's note names the lantern as a fixture, and that the Table approved without understanding. A party that reaches him after session 8 (or by letter through Kettle before) can take that to Pennamund, who will be very happy and very frightened, or to the Table's own Syndics, who will be neither. If Fallon is seen talking to the party by a House clerk, he is promoted again, to the fourth floor, and the party will not find him. Kettle can get him out of the Counting-House on a barge; she owes him for the candle line, and says so.

**Keel.** Hanne Wrass's letter about the bells is the only written account of 2 Ashfall from the Bay of Bells, and the pilots' claim that the bells were sounding clear enough to steer by on a cloudless night is the Fifth and Sixth Wards' answer to the Ninth's cracking. The Keel priests wrote to Sevenhaven and had no reply; the reply was filed on the third floor, in a room with no window, by a clerk who was told not to read it, and did.
:::

== GM notes ==

**Voice:** clipped, then Keel's long vowels and a flood. Picks at the blue thread on his cuff. The one funny thing about him is how thoroughly a Shellback house has ruined a young man without raising its voice, and he knows it is funny, and says so.

**Arc.** By letter from session 4 (Kettle brings a note: "The lamp is on a list. I thought you should know. F.W."); in person post-session 8 at the Seventh Chair. If the players get him demoted, he is the happiest man in the Concord and tells them so from the long table, with the window at his back.
