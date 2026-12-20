import type { Combatant, LecternState } from './db'

/** “Cutthroat 3” and “Cutthroat 4” are one kind of foe: the name without the number the app adds. */
const kindOf = (name: string) => name.replace(/\s+\d+$/, '').trim() || name

/** Names with repeats counted: “Cutthroat (4) and Bandit”. */
function counted(cs: Combatant[]) {
  const n = new Map<string, number>()
  for (const c of cs) n.set(kindOf(c.name), (n.get(kindOf(c.name)) ?? 0) + 1)
  const parts = [...n].map(([name, k]) => (k > 1 ? `${name} (${k})` : name))
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0] ?? ''
}

/**
 * The one line End fight writes into “What happened” (GM only, like every line there): who fought,
 * how many rounds, and who went down. Nothing for a fight that never started.
 */
export function fightLine(combat: LecternState['combat']) {
  const all = combat.combatants
  if (!all.length || combat.round < 1) return ''
  const foes = all.filter((c) => c.side === 'foe')
  const ours = all.filter((c) => c.side !== 'foe')
  const down = all.filter((c) => c.defeated || c.hp === 0)
  const who = ours.length && foes.length ? `${counted(ours)} against ${counted(foes)}` : counted(all)
  const rounds = `${combat.round} round${combat.round === 1 ? '' : 's'}`
  return `Fight, ${rounds}: ${who}. ${down.length ? `Down: ${counted(down)}.` : 'Nobody went down.'}`
}
