import { db } from './db'
import { changeCoin, coinKey, tidyPurse } from './purse'
import { sure } from './review'

/**
 * Takes coins out of the party's purse, and asks first when there aren't that many (SESSION-44: a slip
 * took it to -25 without a word). A debt can be kept on purpose, so it is a question, asked once: a purse
 * already below nothing isn't asked about again. Says whether they were taken.
 */
export async function takeCoin(worldId: string, name: string, amount: number) {
  const have = tidyPurse((await db.worlds.get(worldId))?.partyCoin).find((c) => coinKey(c.name) === coinKey(name))?.amount ?? 0
  if (have >= 0 && amount > have) {
    const left = Math.round((have - amount) * 100) / 100
    const ok = await sure({
      title: `Take ${amount} ${name} out of the purse?`,
      note: `The purse has ${have ? `only ${have}` : 'no'} ${name}, so it would go below zero, to ${left}. Players see the purse too.`,
      confirm: 'Take them out',
    })
    if (!ok) return false
  }
  await changeCoin(worldId, name, -amount)
  return true
}
