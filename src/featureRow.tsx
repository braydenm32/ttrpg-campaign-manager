import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { Icon } from '@phosphor-icons/react'
import { Help, type HelpTopic } from './help'
import { Ico } from './icons'

/** Where a feature's choice is kept, said on a small chip. */
export type KeptIn = 'world' | 'device' | 'account'
const KEPT: Record<KeptIn, string> = { world: 'This world', device: 'This device', account: 'Your account' }

/**
 * One line of World settings › Features: a big tool, what it is for in a line, where its choice
 * is kept, an On/Off switch where the tool has a real one, and the way to set it up.
 */
export function FeatureRow({
  id,
  icon,
  name,
  pitch,
  kept,
  help,
  on,
  onChange,
  status,
  setUp,
  children,
}: {
  /** Its anchor: `settings-<id>` (?at=<id> scrolls here). */
  id: string
  icon: Icon
  name: string
  pitch: ReactNode
  kept?: KeptIn
  help?: HelpTopic
  /** With onChange: the switch. */
  on?: boolean
  onChange?: (on: boolean) => unknown
  /** In place of a switch: a word on how it stands ("On", "Off"). */
  status?: string
  /** "Set up ›": an address in the app, or a button of the row's own. */
  setUp?: { to: string; label?: string } | { onClick: () => void; label?: string; open?: boolean }
  /** Under the line: a note, or the setting opened out. */
  children?: ReactNode
}) {
  const label = setUp?.label ?? 'Set up'
  return (
    <li id={`settings-${id}`} className="feature-row" data-feature={id}>
      <div className="feature-line">
        <Ico as={icon} size="1.3em" />
        <div className="feature-text">
          <strong>
            {name} {help && <Help topic={help} />}
          </strong>
          <small className="muted">{pitch}</small>
        </div>
        <div className="feature-tools">
          {kept && <span className="feature-kept">{KEPT[kept]}</span>}
          {onChange ? (
            <button type="button" role="switch" className="feature-switch" aria-checked={!!on} aria-label={name} onClick={() => onChange(!on)}>
              <span className="switch-knob" aria-hidden="true" />
              <span className="switch-word">{on ? 'On' : 'Off'}</span>
            </button>
          ) : (
            status && <span className="feature-status">{status}</span>
          )}
          {setUp &&
            ('to' in setUp ? (
              <Link className="feature-setup" to={setUp.to}>
                {label} ›
              </Link>
            ) : (
              <button type="button" className="link feature-setup" aria-expanded={!!setUp.open} onClick={setUp.onClick}>
                {label} {setUp.open ? '‹' : '›'}
              </button>
            ))}
        </div>
      </div>
      {children && <div className="feature-more">{children}</div>}
    </li>
  )
}
