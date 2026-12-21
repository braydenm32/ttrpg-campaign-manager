/**
 * Search that answers and does (the owner's 23b; 7c, 8b, 9c, 10c): one engine for every box that
 * answers typed words, the search box (src/search.tsx) today and the Lectern's bar next.
 *
 * How another screen uses it:
 *
 *   const answers = useAnswers({ world, entities, maps, isGM, onText: setBoxText })
 *   const rows = answers.list(text)            // Answer[], best first (score), for what is in the box
 *   rows.map((a) => <button onClick={() => enter(a)}><AnswerRow answer={a} active={…} phone={onPhone()} /></button>)
 *   const enter = (a) => { if (!answers.staysOpen(a)) closeTheBox(); void answers.run(a, navigate) }
 *
 * Pass the pages, maps and GM flag the screen already reads for its viewer (search's `useSearchable`):
 * the facts are folded once per change of them, never on a key. `list` gives nothing to anyone but the
 * owner or a co-GM in the GM's view except a plain dice roll. Without “>” only answers come back (a
 * roll, today and the moons, the purse, how far, a table, a beast, a rule) and a line offering “>” for
 * words that name an act; after “>” the acts too (move the date or the clock, give, show), a lone “>”
 * an example of each. Each row says what Enter does (`enter`), whether it changes the world
 * (`changes`), whether it reaches players (`reaches`: 'yes' with Undo, 'asks' first) and `undo`.
 * `run` carries it out (asking first through `askFirst` where the row says so, and leaving the Undo);
 * a roll made again is noted in the session being played. The sums are pure (src/answers/answers.ts:
 * `answersFor(text, facts, rolls)`, `prepareAnswers`) and tested without a browser in tests/answers.spec.ts.
 */
export { answersFor, prepareAnswers, readGive, type Answer, type AnswerDo, type AnswerFacts, type AnswerIcon, type Prepared, type Rolls, type RulesEntry } from './answers'
export { runAnswer, staysOpen, rollLine, type RunContext } from './run'
export { useAnswers } from './useAnswers'
export { AnswerRow } from './AnswerRow'
