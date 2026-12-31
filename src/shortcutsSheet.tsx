import { Fragment } from 'react'
import { Keyboard } from '@phosphor-icons/react'
import { useDialog } from './components'
import { useLecternKeys } from './deviceChoices'
import { Help } from './help'
import { Ico } from './icons'
import { useFrameContext } from './Sidebar'

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const Ctrl = MAC ? '⌘' : 'Ctrl'
const Alt = MAC ? '⌥' : 'Alt'
/** Each line: the keys (another way after “or”), and what they do. */
type Line = [string[], string]
interface Group {
  name: string
  lines: Line[]
}

/** Every shortcut the reader of the list has. A new one anywhere in the app gets its line here. */
function groups({ gm, reader, building, letters }: { gm: boolean; reader: boolean; building: boolean; letters: boolean }): Group[] {
  const out: Group[] = [
    {
      name: 'Anywhere',
      lines: [
        [[`${Ctrl} K`], 'Search, or go to any page, screen or setting'],
        ...(letters ? ([[['?'], 'This list']] as Line[]) : []),
        [['Esc'], 'Close the nearest thing that’s open'],
        ...(reader ? [] : ([[[`${Alt} U`], 'Go to the note with Undo in it']] as Line[])),
      ],
    },
  ]
  if (gm)
    out.push({
      name: 'Writing',
      lines: [
        [[`${Ctrl} S`], 'Save the page and keep writing'],
        [['@', '[['], 'Link to a page by its name'],
        [[`${Ctrl} B`], 'Bold'],
        [[`${Ctrl} I`], 'Italic'],
        [[`${Ctrl} K`], 'Make the picked words a link'],
        [[`${Ctrl} ${Alt} 1`, '2', '3'], 'A heading, big to small. 0 makes it plain again'],
        [[`${Ctrl} Shift 8`, '7'], 'A list with dots, or with numbers'],
        [[`${Ctrl} Shift 9`], 'A quote'],
        [[`${Ctrl} Z`], 'Undo what you typed'],
        [[`${Ctrl} Shift Z`], 'Put it back'],
        [[`${Ctrl} ${Alt} M`], 'Comment on the picked words, in a story'],
      ],
    })
  out.push({
    name: 'On a map',
    lines: [
      [['Tab'], 'Go from pin to pin'],
      [['Enter'], 'Open the pin'],
      ...(reader ? [] : ([[['←', '→', '↑', '↓'], gm ? 'Move the pin or token you’re on. With Shift, further' : 'Move your token'], [['Esc'], 'Put it back where it was']] as Line[])),
    ],
  })
  if (gm)
    out.push(
      {
        name: 'Drawing a map',
        lines: [
          [['V', 'H'], 'Select, or move about'],
          [['B', 'C', 'D', 'W'], 'Paint, coast, rooms, wall pieces (the ones this map has)'],
          [['L', 'P', 'T', 'E'], 'Line, place a piece, label, erase'],
          [['R'], 'Turn the piece you picked. With Shift, the other way'],
          [[`${Ctrl} D`], 'Make a second one'],
          [['Delete'], 'Take it off the map'],
          [[`${Ctrl} Z`, `${Ctrl} Shift Z`], 'Undo, or put it back'],
        ],
      },
      {
        name: 'On the timeline’s line',
        lines: [
          [['←', '→'], 'Move along it'],
          [['+', '−'], 'Look closer, or further off'],
          [['0'], 'See all of it'],
        ],
      },
    )
  if (gm && !building && letters)
    out.push({
      name: 'At the Lectern',
      lines: [
        [['N', '→'], 'Next turn, once a fight has started'],
        [['B', '←'], 'Back a turn'],
        [['D'], 'Roll a d20'],
        [['?'], 'The Lectern’s own short list'],
      ],
    })
  return out
}

export default function ShortcutsSheet({ onClose }: { onClose: () => void }) {
  const facts = useFrameContext()?.facts
  const letters = useLecternKeys()
  const ref = useDialog(onClose)
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal shortcuts-sheet" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" ref={ref} tabIndex={-1}>
        <header>
          <h2>
            <Ico as={Keyboard} /> Keyboard shortcuts <Help topic="shortcuts" keep />
          </h2>
          <button className="ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <div className="shortcuts-groups">
          {groups({ gm: facts?.viewer === 'gm', reader: facts?.viewer === 'wiki', building: !!facts?.building, letters }).map((g) => (
            <section key={g.name}>
              <h3>{g.name}</h3>
              <dl>
                {g.lines.map(([keys, what]) => (
                  <div key={keys.join() + what}>
                    <dt>
                      {keys.map((k, i) => (
                        <Fragment key={k}>
                          {i > 0 && ' '}
                          <kbd>{k}</kbd>
                        </Fragment>
                      ))}
                    </dt>
                    <dd>{what}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
        {!letters && facts?.viewer === 'gm' && <p className="muted small">Keys of one letter are switched off on this device, so “?” and the Lectern’s are left out. They are switched on again in World settings › This device.</p>}
      </div>
    </div>
  )
}
