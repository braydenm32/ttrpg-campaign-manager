---
type: quest
name: Kettle's Cargo
players: true
summary: Kettle Brindlewake needs a barge-load past the toll bridge without the company patrol looking in it.
parent: low-quay
tags: [ side quest ]
questStatus: open
fields:
  Given by: Kettle Brindlewake
  Reward: 20 silver and a favour on the river
gmFields:
  Sessions: 1 to 4 (side quest; offered in session 1)
steps:
  - Learn which night Lieutenant Sallow's patrol will be busy elsewhere.
  - Take the Grey Dumpling under the toll bridge after dark.
  - See the cargo safely tied up on the other side.
gmSteps:
  - "Look in a cask: it is the company's own good oil."
  - Find the thirteenth crate, in the false floor.
rewards:
  - 20 silver
  - A favour on the river
gmRewards:
  - "Once, for the asking: what Kettle has read in the Assessor's clerk's letters"
relations:
  - to: kettle
    kind: given by
    known: true
  - to: fennick
    kind: secretly involves
  - to: aelith-sorn
    kind: secretly involves
---

[[Kettle Brindlewake]] is a halfling barge-captain with a pipe she never lights and a laugh she never stops. She needs her barge, the *Grey Dumpling*, taken under the toll bridge at night while Lieutenant Sallow's patrol is busy elsewhere. "Nothing illegal," she says. "Mostly nothing illegal. Nothing illegal *here*."

She pays in silver, which in Cinderford this month is very nearly a miracle.

:::gm
The cargo is four casks of the company's good lantern oil, sold to Kettle by [[Fennick Bottlebrook]] so he could buy bread. He wrote twelve up as burned, and only eight were. Fennick is not poisoning the flame; he is feeding the company the only way he can. If the party opens a cask, the oil is clean and golden, the opposite of [[The Cut Oil Tin]].

There is also a crate that isn't on Kettle's manifest, the warm thirteenth, in the false floor (DC 18 to find). Inside, wrapped in sacking, is a stone hand dug from the glass, Ketterin's right hand from the Ninth Stone's statue, with Lithic letters on the palm, bound for [[Aelith Sorn]], who paid for it through a Glasser. Kettle didn't ask for it and would like it off her barge. See [[The Glass-Fused Hand]].

Kettle offers it in session 1. The party is at Fort Mercy on session 2's night and session 3 is the vigil, so it runs any night from the 17th: between sessions 3 and 4.

Outcomes: help Kettle and she becomes the party's eyes on the river (she will sell them, once, what she has read in the Assessor's clerk's letters), and owes them one free passage by water in session 7 or 8. Fail, and Sallow's patrol searches the barge, and Sallow starts to weigh the party. Expose Fennick and the company eats better for a fortnight, then much worse. Keep the stone hand and Aelith Sorn will come asking, politely, then less politely.
:::
