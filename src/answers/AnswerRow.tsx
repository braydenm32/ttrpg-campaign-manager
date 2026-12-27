import { ArrowUUpLeft, BookOpen, CalendarBlank, Timer, Coins, DiceFive, Gift, Info, ListNumbers, MonitorPlay, PawPrint, Ruler, type Icon } from '@phosphor-icons/react'
import { Ico } from '../icons'
import type { Answer, AnswerIcon } from './answers'

// Timer, not Clock: Clock here pulled the clock's screen and its styles onto the first page (tests/style-order.spec.ts).
const ICONS: Record<AnswerIcon, Icon> = { dice: DiceFive, date: CalendarBlank, clock: Timer, coins: Coins, ruler: Ruler, table: ListNumbers, beast: PawPrint, rule: BookOpen, gift: Gift, show: MonitorPlay, hint: Info }

/**
 * One answer as a row: what it is, the answer or what it does, and what Enter (a tap on a phone) will
 * do, lit on the row the keyboard is on. An act says whether it reaches players (straight away, or
 * after asking first) and that it leaves an Undo. Put it inside the button or option that runs it.
 */
export function AnswerRow({ answer: a, active, phone }: { answer: Answer; active: boolean; phone: boolean }) {
  return (
    <div className={`search-answer ${a.example ? 'answer-example' : a.changes ? 'answer-act' : 'answer-answer'}`}>
      <span className="answer-icon">
        <Ico as={ICONS[a.icon]} />
      </span>
      <span className="answer-body">
        {a.label && <span className="answer-label">{a.label}</span>}
        <span className={`answer-big${a.example ? ' answer-typed' : ''}`}>{a.title}</span>
        {a.sub && <span className="answer-sub">{a.sub}</span>}
        {a.more && <span className="answer-more">{a.more}</span>}
        {(a.reaches || (a.undo && a.changes)) && (
          <span className="answer-chips">
            {a.reaches && (
              <span className={`answer-chip${a.reaches === 'asks' ? ' answer-asks' : ''}`}>
                <Ico as={MonitorPlay} /> {a.reaches === 'asks' ? 'Reaches players: asks first' : 'Reaches players'}
              </span>
            )}
            {a.undo && a.changes && (
              <span className="answer-chip">
                <Ico as={ArrowUUpLeft} /> Undo after
              </span>
            )}
          </span>
        )}
      </span>
      <span className={`answer-enter${active ? ' on' : ''}`}>
        {phone ? (
          `Tap: ${a.enter}`
        ) : (
          <>
            <kbd>Enter</kbd> {a.enter}
          </>
        )}
      </span>
    </div>
  )
}
