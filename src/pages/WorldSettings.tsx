import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { Help, HelpTipsToggle, readHelpTips } from '../help'
import '../more.css'
import { ThemePicker } from '../theme'
import { RecentlyDeleted } from '../History'
import { AiSettingsSection } from '../ai/AiSettingsSection'
import { HideAiSettings } from '../ai/hidden'
import { PlayersAskSettings } from '../ai/playersAsk'
import { GameToolsSettings } from '../building'
import { BackupButton } from '../BackupReminder'
import { DeviceStorage } from '../deviceStorage'
import { backupStore } from '../backup'
import { saveFailed, toast } from '../undo'
import { db, GAME_SYSTEMS, newId, typeLabel, WORLD_COLORS, worldColor, type Asset, type CustomType, type World } from '../db'
import { saveFileAsAsset, useBlobUrl, useTemplates, useWorld } from '../hooks'
import CloudSettings from './CloudSettings'
import { DiscordSettings } from '../discord'
import { ImportPages } from '../ImportPages'
import { Ico, PageIcon } from '../icons'
import { DownloadSimple, GearSix, GlobeHemisphereWest, Monitor, Notebook, Ruler, UsersThree } from '@phosphor-icons/react'
import { pagePath, typePath, worldPath } from '../paths'
import { exampleUpdated, resetExampleWorld } from '../example/load'
import { DraftText, Empty, Skeleton } from '../components'
import { useViewMode } from '../viewMode'
import { starterTemplates } from '../prompts'
import { WorldPacks } from '../packs/WorldPacks'
import { OneShotSettings } from '../oneShotPanel'
import { OneFilePanel } from '../export/OneFilePanel'
import { oneShotOf } from '../oneShot'
import { DeleteWorldButton } from '../worldDelete'
import { ConditionsEditor, SheetSetupEditor } from '../kindsOfPage'

/**
 * World settings opens on six cards; each opens one short screen of its own (?tab=…), a step in
 * Back. Old addresses keep working: ?at=templates (and the other parts) opens the screen that has
 * that part, and ?at=calendar goes to Date and time, where the calendar is set up now.
 */
const SCREENS = [
  { id: 'world', label: 'The world', icon: GlobeHemisphereWest, blurb: 'Name, description, cover picture and colour, game system.' },
  { id: 'sheets', label: 'Sheets and pages', icon: Notebook, blurb: 'What a sheet holds, conditions in a fight, your own page types and templates.' },
  { id: 'players', label: 'Players and sharing', icon: UsersThree, blurb: 'Cloud sync, invites, the wiki link and who plays whom.' },
  { id: 'device', label: 'This device', icon: Monitor, blurb: 'Dark or light look, help tips, Discord, AI keys and voice.' },
  { id: 'data', label: 'Data and backups', icon: DownloadSimple, blurb: 'Download the whole world, save it as one web page, import pages and sheets, Recently deleted.' },
  { id: 'advanced', label: 'Advanced', icon: GearSix, blurb: 'One-shot reset, hide game tools or AI tools, your own map pieces.' },
] as const
type Tab = (typeof SCREENS)[number]['id']
/** Which screen holds each part an old ?at= address points at (anything else is on The world). */
const AT_SCREEN: Record<string, Tab> = { kinds: 'sheets', sheets: 'sheets', conditions: 'sheets', templates: 'sheets', oneshot: 'advanced', packs: 'advanced', ai: 'advanced' }

/** How long ago, in plain words. */
const ago = (t: number) => {
  const days = Math.floor((Date.now() - t) / 86_400_000)
  return days < 1 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`
}

export default function WorldSettings() {
  const { worldId, world } = useWorld()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { isGM } = useViewMode()
  // ?at=templates (or import, deleted, backup) from the More page: scroll to that part.
  const at = params.get('at')
  // No screen asked for: the cards.
  const tab: Tab | undefined = SCREENS.find((x) => x.id === params.get('tab'))?.id ?? (at ? (AT_SCREEN[at] ?? 'world') : undefined)
  // Drawn again after a backup downloads, so "Last backup from this device" says today at once.
  const [, backedUp] = useState(0)
  const ready = !!world
  // The pictures and calendar above it settle a moment later and push it down, so it scrolls again until they have (or you scroll yourself).
  useEffect(() => {
    if (!at || !ready) return
    let moved = false
    const go = () => {
      if (!moved) document.getElementById(`settings-${at}`)?.scrollIntoView({ block: 'start' })
    }
    go()
    const stop = () => {
      moved = true
    }
    const events = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const
    events.forEach((ev) => window.addEventListener(ev, stop, { once: true, passive: true }))
    const page = document.querySelector('.more-screen')
    const watcher = page && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(go) : undefined
    if (page) watcher?.observe(page)
    const done = setTimeout(() => watcher?.disconnect(), 2500)
    return () => {
      clearTimeout(done)
      watcher?.disconnect()
      events.forEach((ev) => window.removeEventListener(ev, stop))
    }
  }, [at, tab, ready])
  if (!world) return <Skeleton />
  // A player's copy of someone else's world has no settings to change.
  if (world.shared) return <Navigate to={worldPath(worldId)} replace />
  // Previewing as a player: settings would show GM-only names, so switch back to change them.
  if (!isGM) return <Empty>World settings are a GM tool. Switch back to the GM view to use them.</Empty>
  const update = (patch: Partial<World>) => db.worlds.update(worldId, { ...patch, updatedAt: Date.now() })

  // The calendar is set up on Date and time now; old links to it go there.
  if (at === 'calendar') return <Navigate to={`${worldPath(worldId)}/date?calendar=edit`} replace />
  const screen = SCREENS.find((x) => x.id === tab)

  if (!screen)
    return (
      <div className="page more-screen settings-home">
        <header className="page-header">
          <div>
            <h1>
              World settings <Help topic="settings" />
            </h1>
            <p className="lead">Pick what you want to change. Each one opens a short screen of its own.</p>
          </div>
        </header>
        <ul className="more-list settings-cards">
          {SCREENS.map((x) => (
            <li key={x.id}>
              <Link className="more-item" data-id={x.id} to={`${worldPath(worldId)}/settings?tab=${x.id}`}>
                <Ico as={x.icon} size="1.3em" />
                <span className="more-text">
                  <b>{x.label}</b>
                  <small className="muted">{x.blurb}</small>
                  <small className="settings-now">{nowLine(x.id, world)}</small>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    )

  return (
    <div className="page more-screen">
      <header className="page-header">
        <div>
          <p className="settings-crumb small">
            <Link to={`${worldPath(worldId)}/settings`}>‹ World settings</Link>
          </p>
          <h1>
            {screen.label} <Help topic={screen.id === 'sheets' ? 'kindsOfPage' : 'settings'} />
          </h1>
        </div>
      </header>
      {tab === 'world' && (
        <>
          <div className="form">
            <label>
              Name
              <DraftText value={world.name} onCommit={(name) => update({ name })} />
            </label>
            <label>
              <span>
                Default game system <Help topic="gameSystem" />
              </span>
              <select value={world.system} onChange={(e) => update({ system: e.target.value })}>
                {GAME_SYSTEMS.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <small className="muted">Used where a campaign doesn’t say its own: each campaign’s game system wins (Campaign settings).</small>
            </label>
            <label>
              Description
              <DraftText multiline rows={4} value={world.description} onCommit={(description) => update({ description })} />
              <small className="muted">Players can see this. Keep secrets in GM notes or a GM-only passage on a page.</small>
            </label>
          </div>

          <WorldLook world={world} update={update} />
          <p className="muted small settings-calendar-note">
            The calendar (months, weekdays, seasons and moons) is set up on <Link to={`${worldPath(worldId)}/date?calendar=edit`}>Date and time</Link>.
          </p>
        </>
      )}

      {tab === 'sheets' && (
        <section id="settings-kinds" className="kinds-of-page">
          <p className="muted small">What a person, a player character or one of your own types is in this world: its sheet, its conditions in a fight, and its templates.</p>
          <CustomTypes world={world} update={update} />
          <div id="settings-sheets">
            <SheetSetupEditor world={world} />
          </div>
          <div id="settings-conditions">
            <ConditionsEditor world={world} />
          </div>
          <div id="settings-templates">
            <Templates world={world} />
          </div>
        </section>
      )}

      {tab === 'advanced' && (
        <>
          <OneShotSettings world={world} />
          <GameToolsSettings world={world} update={update} />
          <HideAiSettings world={world} update={update} />
          {!world.hideAi && <PlayersAskSettings world={world} update={update} />}
          <WorldPacks world={world} />
        </>
      )}

      {tab === 'players' && <CloudSettings world={world} />}

      {tab === 'device' && (
        <>
          <p className="muted">These settings stay on this device: they aren’t synced or put in backups (except AI keys you choose to save to your account).</p>
          <DeviceStorage worldId={worldId} />
          <section>
            <h2>
              Look and help tips <Help topic="theme" />
            </h2>
            <ThemePicker />
            <HelpTipsToggle />
          </section>
          <DiscordSettings worldId={worldId} />
          <AiSettingsSection />
        </>
      )}

      {tab === 'data' && (
        <>
          <section id="settings-backup">
            <h2>
              Backups <Help topic="backup" />
            </h2>
            <p>
              {backupStore.read(worldId, 'last')
                ? `Last backup from this device: ${ago(backupStore.read(worldId, 'last'))}.`
                : 'No backup downloaded from this device yet.'}
            </p>
            <p className="muted">
              A backup is a single file with the whole world in it, including uploaded files. Session recordings are left out unless you tick the box below (they stay on the device that made them). Keep one even if sync is on; you can import it from the
              home screen on any device.
            </p>
            <BackupButton worldId={worldId} onDone={() => backedUp((n) => n + 1)} />
            <DeviceStorage worldId={worldId} backupHere />
          </section>

          <OneFilePanel world={world} />

          <div id="settings-import">
            <ImportPages worldId={worldId} system={world.system} />
          </div>

          <div id="settings-deleted">
            <RecentlyDeleted />
          </div>

          {world.example && (
            <section>
              <h2>
                Example world <Help topic="exampleWorld" />
              </h2>
              <p className="muted">
                {exampleUpdated(world)
                  ? 'A newer version of the example world is available. Resetting gives you the new one.'
                  : 'Changed things while exploring? Reset puts the example world back the way it came.'}{' '}
                Your changes to it are lost, so make a backup first if you want to keep them.
              </p>
              <div className="row wrap">
                <BackupButton worldId={worldId} label="⬇ Back it up first" />
              </div>
              <button
                className="danger"
                onClick={async () => {
                  const cloud = world.cloud?.enabled ? ' Its cloud copy is deleted too, so players who joined it lose it.' : ''
                  if (!confirm(`Reset the example world? Everything you changed in it is lost.${cloud}`)) return
                  try {
                    navigate(worldPath(await resetExampleWorld(worldId)))
                  } catch (e) {
                    alert(`The example world couldn’t be reset (${(e as Error).message}). Your copy is unchanged.`)
                  }
                }}
              >
                Reset the example world
              </button>
            </section>
          )}

          <section>
            <h2>Danger zone</h2>
            <DeleteWorldButton world={world} />
          </section>
        </>
      )}
    </div>
  )
}

/** One line under each card: how that part stands now. */
function nowLine(id: Tab, world: World): string {
  switch (id) {
    case 'world':
      return `${world.name} · ${world.system}`
    case 'sheets': {
      const n = world.customTypes?.length ?? 0
      return n ? `${n} page type${n === 1 ? '' : 's'} of your own` : 'The usual kinds of page'
    }
    case 'players':
      return world.cloud?.enabled ? 'Cloud sync on' : 'Cloud sync off'
    case 'device':
      return readHelpTips() ? 'Help tips on' : 'Help tips off'
    case 'data': {
      const last = backupStore.read(world.id, 'last')
      return last ? `Last backup ${ago(last)}` : 'No backup from this device yet'
    }
    case 'advanced':
      return [oneShotOf(world) ? 'Run as a one-shot' : '', world.hideGame ? 'Game tools hidden' : '', world.hideAi ? 'AI tools hidden' : ''].filter(Boolean).join(' · ') || 'Nothing switched on'
  }
}

function CustomTypes({ world, update }: { world: World; update: (patch: Partial<World>) => unknown }) {
  const types = world.customTypes ?? []
  const [draft, setDraft] = useState<Omit<CustomType, 'id'>>({ one: '', many: '', icon: '📄' })
  const counts =
    useLiveQuery(
      () =>
        db.entities
          .where({ worldId: world.id })
          .filter((e) => e.type === 'custom')
          .toArray(),
      [world.id],
    ) ?? []
  const set = (next: CustomType[]) => update({ customTypes: next })
  return (
    <div>
      <h3>
        🧩 Your own page types <Help topic="customTypes" />
      </h3>
      {types.length > 0 && (
        <ul className="custom-types">
          {types.map((c, i) => {
            const n = counts.filter((e) => e.customType === c.id).length
            const change = (patch: Partial<CustomType>) => set(types.map((x, j) => (j === i ? { ...x, ...patch } : x)))
            return (
              <li key={c.id} className="row">
                <DraftText className="icon-input" value={c.icon} onCommit={(icon) => change({ icon })} aria-label="Icon" />
                <DraftText value={c.one} onCommit={(one) => change({ one })} aria-label="Name for one" />
                <DraftText value={c.many} onCommit={(many) => change({ many })} aria-label="Name for several" />
                <Link className="small" to={`${typePath(world.id, 'custom', c.id)}`}>
                  {n} page{n === 1 ? '' : 's'}
                </Link>
                <button
                  className="ghost small"
                  title={n ? 'Move or delete its pages first' : 'Remove this type'}
                  aria-label={`Remove the type ${c.many}`}
                  disabled={n > 0}
                  onClick={async () => {
                    await set(types.filter((x) => x.id !== c.id))
                    toast(`Page type “${c.many}” removed`, () =>
                      db.worlds
                        .where('id')
                        .equals(world.id)
                        .modify((w) => {
                          const now = w.customTypes ?? []
                          if (now.some((x) => x.id === c.id)) return
                          w.customTypes = [...now.slice(0, i), c, ...now.slice(i)]
                          w.updatedAt = Date.now()
                        }),
                    )
                  }}
                >
                  ×
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <form
        className="row wrap"
        onSubmit={(e) => {
          e.preventDefault()
          const one = draft.one.trim()
          if (!one) return
          set([...types, { id: newId(), one, many: draft.many.trim() || `${one}s`, icon: draft.icon.trim() || '📄' }])
          setDraft({ one: '', many: '', icon: '📄' })
        }}
      >
        <input className="icon-input" value={draft.icon} onChange={(e) => setDraft({ ...draft, icon: e.target.value })} aria-label="Icon" />
        <input value={draft.one} onChange={(e) => setDraft({ ...draft, one: e.target.value })} placeholder="Name, e.g. Ship" />
        <input
          value={draft.many}
          onChange={(e) => setDraft({ ...draft, many: e.target.value })}
          placeholder={draft.one ? `${draft.one}s` : 'Plural, e.g. Ships'}
        />
        <button disabled={!draft.one.trim()}>+ New type</button>
      </form>
    </div>
  )
}

function Templates({ world }: { world: World }) {
  const templates = useTemplates(world.id)
  return (
    <div>
      <h3>
        <Ico as={Ruler} /> Templates <Help topic="templates" />
      </h3>
      {templates.length === 0 ? (
        <>
          <p className="muted">No templates yet. Open any page, edit it, and choose “Save as template”. Or start from three ready-made ones:</p>
          <p className="row wrap">
            <button onClick={() => db.entities.bulkAdd(starterTemplates(world.id))}>Add a person, a town and a quest</button>
            <Help topic="starterTemplates" />
          </p>
        </>
      ) : (
        <ul className="entity-list">
          {templates.map((t) => (
            <li key={t.id}>
              <Link to={`${pagePath(world.id, t.id)}`}>
                <PageIcon page={t} world={world} /> {t.name}
              </Link>{' '}
              <span className="muted small">· for new {typeLabel(t, world).many.toLowerCase()}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** The world's cover picture and colour, shown on Home and on its book on the shelf of worlds. */
function WorldLook({ world, update }: { world: World; update: (patch: Partial<World>) => void }) {
  const pictures = useLiveQuery(() => db.assets.where({ worldId: world.id }).filter((a) => a.mime.startsWith('image/')).toArray(), [world.id]) ?? []
  // The cover is for everyone: players get the picture while it's the cover (the server adds it),
  // and stop getting it if you pick another, unless it's marked for players in Files.
  const choose = (id: string | undefined) => update({ coverId: id })
  // The pictures to pick from stay folded: the cover in use and one button to change it.
  const [picking, setPicking] = useState(false)
  const current = pictures.find((a) => a.id === world.coverId)
  return (
    <section className="world-look">
      <h2>
        Cover and colour <Help topic="worldLook" />
      </h2>
      <div className="row wrap swatches world-colors" role="radiogroup" aria-label="World colour">
        {WORLD_COLORS.map((c) => (
          <button
            key={c.value}
            type="button"
            role="radio"
            aria-checked={worldColor(world) === c.value}
            className={`swatch ${worldColor(world) === c.value ? 'on' : ''}`}
            style={{ background: c.value }}
            title={c.name}
            onClick={() => update({ color: c.value })}
          />
        ))}
      </div>
      <p className="muted small">Cover picture (players see it too):</p>
      <div className="row wrap cover-now">
        {current ? <CoverThumb asset={current} on onPick={() => setPicking(!picking)} /> : <span className="show-thumb no-cover on">None</span>}
        <button type="button" aria-expanded={picking} onClick={() => setPicking(!picking)}>
          {picking ? 'Done' : 'Change picture…'}
        </button>
      </div>
      {picking && (
        <div className="show-thumbs cover-thumbs">
          <button type="button" className={`show-thumb no-cover ${world.coverId ? '' : 'on'}`} onClick={() => choose(undefined)}>
            None
          </button>
          {pictures.map((a) => (
            <CoverThumb key={a.id} asset={a} on={world.coverId === a.id} onPick={() => choose(a.id)} />
          ))}
          <label className="button">
            Upload…
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0]
                if (!f) return
                try {
                  choose(await saveFileAsAsset(world.id, f, f.name, ['cover']))
                } catch (err) {
                  saveFailed(`“${f.name}”`, err)
                }
              }}
            />
          </label>
        </div>
      )}
    </section>
  )
}

function CoverThumb({ asset, on, onPick }: { asset: Asset; on: boolean; onPick: () => void }) {
  const url = useBlobUrl(asset)
  return (
    <button type="button" className={`show-thumb ${on ? 'on' : ''}`} title={asset.name} onClick={onPick}>
      {url && <img src={url} alt={asset.name} />}
    </button>
  )
}
