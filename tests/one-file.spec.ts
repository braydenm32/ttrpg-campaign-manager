import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Browser, Download } from '@playwright/test'
import { CALENDAR_PRESETS } from '../src/calendar'
import type { Campaign, Entity, Pin, Session, World, WorldMap } from '../src/db'
import { openLinks, openText, privateIds, publicCopy, type WorldRows } from '../src/export/publicCopy'
import { isLiftPin, liftFileId, liftPin, liftPinId } from '../src/liftPins'
import { publishNow } from '../src/publishGaps'
import { startPage } from '../src/startHere'
import { expect, open, test, type Page } from './fixtures'
import { allText } from './lib/checks'
import { leaksIn, secretsOf } from './lib/secrets'
import { TEST_STORY, type World as ExampleWorld } from './lib/world'

/**
 * The world as one web page (World settings › Data and backups; src/export), on a laptop.
 *
 * Without a browser, the public copy itself (src/export/publicCopy.ts): a world is made by hand
 * with a marker in every private place the app has (a GM-only page, GM notes, a ":::gm" and a
 * ":::for" passage, a GM-only detail, a detail linking to a hidden page, nicknames, GM tags, a
 * status, link, clock, step or reward players don't know, a name behind a link's label, a "#" line
 * and a hidden table's name in a random table, a GM-only map and pin, a pin under the fog or that
 * ever stood under it, a pin that isn't on the map yet, the day a pin will be gone and where it will
 * move, a token standing on a map players see (table play, never in the file), a map's clean
 * picture, drawing and fog, a hidden campaign and its sessions, a session's plan
 * and notes, a private story, a private chapter and one of a private story, the writer's notes on a
 * chapter, the GM screen, an unused page kind and age, and a field this copy has never heard of),
 * and none of the markers may come out the other side, while every public marker must (a pin's
 * past among them: the day it appeared, the day it was gone, where it stood before).
 *
 * In the example world: the players' copy is saved from World settings and read back, as text and
 * opened in a browser of its own: none of the world's secrets (the same list the player view is
 * checked against, tests/lib/secrets.ts) is anywhere in it, shown or hidden, and no id of anything
 * private; it holds the public pages, lists, the timeline (a line on a laptop, the list on a phone),
 * a map with its pins that steps back through its past and hides a layer, the story marked for
 * readers with its chapters, and the story so far; its links, search and menu work with the network cut off; it asks the network for nothing;
 * and its own security policy lets no script run but its own. The "Everything" copy does hold the
 * secrets (so the check can catch them), each marked, and says it is not for passing on.
 */

test.skip(({ device }) => device !== 'laptop', 'the same file on a phone')

// ---------- the public copy, without a browser ----------

const S = 'SECRETMARK'
const O = 'OPENMARK'
const THEN_SHOWN = 'e1000000-0000-4000-8000-000000000001'
const THEN_HIDDEN = 'e1000000-0000-4000-8000-000000000002'
const ent = (id: string, name: string, more: Partial<Entity> = {}) =>
  ({ id, worldId: 'w', type: 'npc', name, summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: 1, updatedAt: 1, ...more }) as Entity

function madeWorld(): WorldRows {
  const world = {
    id: 'w',
    name: `${O} world`,
    // (LEAKS-6: a secret passage typed where the app offers none, in the world's description, a summary and a detail.)
    description: `About it ${O}-desc, by [[Hidden One|${O}-label]].\n:::gm\n${S} world description passage\n:::`,
    system: 'Any',
    // The world's own look is meant for everyone (docs/notes/looks.md).
    look: 'illuminated',
    createdAt: 1,
    updatedAt: 1,
    customTypes: [
      { id: 'ct-open', one: `${O} ship`, many: `${O} ships`, icon: '⛵' },
      { id: 'ct-secret', one: `${S} cult`, many: `${S} cults`, icon: '🕯' },
    ],
    ages: [
      { id: 'age-open', name: `${O} age` },
      { id: 'age-secret', name: `${S} age`, summary: `${S} age summary` },
    ],
    gmScreen: { pages: ['hidden'], rolls: [{ name: `${S} roll` }], sheets: {
        npc: [
          { name: `${S} sheet field`, kind: 'text' },
          { name: `${O}-heading`, kind: 'heading' },
          { name: `${O}-detail`, kind: 'text' },
          // On the sheet with no lock, but on the page one is locked and one links to a hidden page: neither name goes.
          { name: `${S} kept back`, kind: 'heading' },
          { name: 'Liege', kind: 'link' },
          { name: `${S} whisper`, kind: 'text' },
          { name: `${S} detail no page has`, kind: 'pick', options: [`${S} choice`] },
          { name: `${S} private heading`, kind: 'heading', gm: true },
          { name: 'Ally', kind: 'link', of: 'npc' },
          { name: `${S} heading over nothing shown`, kind: 'heading' },
          { name: `${S} gm detail`, kind: 'text', gm: true },
          { name: `${S} detail nobody has`, kind: 'text' },
        ],
      }, mapLayers: { m1: [{ name: `${S} layer` }] },
      // Pictures laid over a map: one shown to readers (they get one picture it is painted into), one the GM's own. No name, id or file of either goes.
      pictureLayers: { m1: [{ id: 'over-shown', name: `${S} roof`, imageId: 'asset-over-shown', players: true, lift: true }, { id: 'over-key', name: `${S} key`, imageId: 'asset-over-key' }] },
      // A map's earlier pictures: one shown to players (it is a pin too, below), one the GM hasn't.
      mapAges: { m1: [{ id: 'then-shown', until: { year: 800 }, imageId: THEN_SHOWN, note: `${S} date note` }, { id: 'then-hidden', until: { year: 700, note: `${S} date note` }, imageId: THEN_HIDDEN, name: `${S} earlier picture` }] }, storyNotes: { 'ch-open': { session: 's2', used: [`${S} used bit`] } },
      // A keepsake still being written: nobody's but the GM's until it is given.
      keepsakes: { 'c-open': { epilogues: { open: `${S} epilogue draft` }, closing: `${S} closing draft` } },
      // Who the GM lent a token to (it is one of the party's eyes in Party's view): the GM's own.
      tokenLoans: { [`${S}-lent-token`]: [`${S}-borrower`] },
      // How far a foe sees in the dark.
      tokenDark: { [`${S}-foe-token`]: 60 } },
    partyFields: [`${S} party field`],
    handouts: [{ id: 'h', kind: 'text', text: `${S} handout`, at: 1 }],
    showing: { id: 's', kind: 'text', text: `${S} showing`, at: 1 },
    safety: { lines: [`${S} line`], veils: [] },
    cloud: { enabled: true, by: `${S} account` },
    futureThing: `${S} something added later`,
    // Today is in the year 1000: a pin dated 5000 isn't on the map yet.
    calendar: { ...CALENDAR_PRESETS[Object.keys(CALENDAR_PRESETS)[0]].calendar, today: { year: 1000, month: 0, day: 1 } },
  } as unknown as World

  const entities: Entity[] = [
    // (picked as the page to start with, then hidden: neither its id nor its name may be said.)
    ent('hidden', 'Hidden One', { visibility: 'gm', startHere: 99, summary: `${S} hidden summary`, body: `${S} hidden body`, imageId: 'asset-hidden' }),
    ent('template', `${S} template`, { template: true }),
    ent('later', `${S} revealed next year`, { visibility: 'gm', revealAt: Date.now() + 365 * 86_400_000 }),
    ent('due', `${O} revealed already`, { visibility: 'gm', revealAt: Date.now() - 1000, body: `${O}-due-body` }),
    ent('table-hidden', 'Hidden Table', { type: 'table', visibility: 'gm', entries: [`${S} hidden line`] }),
    ent('cult', `${S} cult page`, { type: 'custom', customType: 'ct-secret', visibility: 'gm' }),
    ent('ship', `${O} ship page`, { type: 'custom', customType: 'ct-open' }),
    ent('old-event', `${S} old event`, { type: 'event', visibility: 'gm', eventAge: 'age-secret' }),
    ent('event', `${O} event`, { type: 'event', eventAge: 'age-open', eventDate: `${O}-year` }),
    ent('friend', 'Open Friend', { summary: `${O}-friend`, startHere: 5 }),
    ent('bare', 'Bare Tavern', { body: `## Bare heading\n\n:::gm\n${S} rumour\n:::\n\n## ${O}-kept heading\n\n${O}-under it` }),
    ent('item-hidden', `${S} hidden blade`, { type: 'item', visibility: 'gm' }),
    ent('open', 'Open Page', {
      summary: `${O}-summary by [[Hidden One|${O}-someone]] and [[Open Friend|a friend]]\n:::gm\n${S} summary passage\n:::`,
      body: [
        `${O}-body-top`,
        ':::gm',
        `${S} gm passage`,
        ':::for Wren',
        `${S} nested for passage`,
        ':::',
        ':::',
        `:::for Wren and Silas`,
        `${S} for passage`,
        ':::',
        `:::gm::: ${S} one line :::`,
        `:::foryou`,
        `${S} foryou passage`,
        ':::',
        `Met [[Hidden One|${O}-a stranger]] and [[Open Friend]].`,
        `${O}-body-end`,
        ':::gm',
        `${S} never closed`,
      ].join('\n'),
      gmNotes: `${S} gm notes`,
      revealedTo: [`${S}-user-id`],
      aliases: [`${S} alias`],
      gmTags: [`${S} gm tag`],
      tags: [`${O}-tag`],
      parentId: 'hidden',
      heldBy: 'hidden',
      imageId: 'asset-open',
      // Arms are built again from fixed words: anything else kept beside them stays behind.
      arms: { v: 1, shield: 'heater', field: { kind: 'plain', t: 'gules', note: `${S} in the field` }, main: { what: 'lion', n: 1, t: 'or', posture: 'rampant', note: `${S} on the lion` }, note: `${S} beside the arms` },
      status: 'dead',
      statusKnown: false,
      fields: [
        { key: `${O}-detail`, value: `${O}-value\n:::gm\n${S} detail passage\n:::` },
        // One that is all secret passage goes whole: its name says something too.
        { key: `${S} emptied detail`, value: `:::gm\n${S} all of it\n:::` },
        { key: `${S} gm detail`, value: `${S} gm value`, gm: true },
        { key: 'Liege', value: `${S} linked name`, to: 'hidden' },
        { key: 'Ally', value: 'Open Friend', to: 'friend' },
        { key: 'Mentor', value: `[[Hidden One|${O}-mentor]]` },
        { key: `${S} whisper`, value: `${S} whispered`, gm: true },
      ],
      relations: [
        { id: 'r1', to: 'friend', kind: `${O}-friend-of`, known: true, note: `${O}-note\n:::gm::: ${S} one-line passage :::` },
        { id: 'r2', to: 'friend', kind: `${S} secretly hates` },
        { id: 'r3', to: 'hidden', kind: `${S} serves`, known: true },
      ],
      clocks: [
        { id: 'c1', name: `${O}-clock`, segments: 4, filled: 1, known: true },
        { id: 'c2', name: `${S} clock`, segments: 6, filled: 2 },
      ],
      playerBody: `${O}-player-words`,
      ...({ futureField: `${S} a field added later`, lectern: `${S}` } as object),
    }),
    ent('quest', 'Open Quest', {
      type: 'quest',
      questStatus: 'active',
      objectives: [
        { id: 'o1', text: `${O}-step`, done: true, known: true },
        { id: 'o2', text: `${S} twist`, done: false },
      ],
      rewards: [
        { id: 'w1', text: `${O}-reward`, known: true, itemId: 'item-hidden' },
        { id: 'w2', text: `${S} reward` },
      ],
    }),
    ent('table', 'Open Table', {
      type: 'table',
      entries: [`# ${S} note to self`, `${O}-line with {Hidden Table} and {2d6} and {Open Table}`, `:::gm::: ${S} secret line :::`, '   '],
    }),
  ]

  const maps = [
    { id: 'm1', worldId: 'w', name: `${O} map`, imageId: 'asset-map-clean', playerImageId: 'asset-map-players', width: 1000, height: 1000, visibility: 'players', locationId: 'hidden', drawing: { secret: `${S} drawing` }, createdAt: 1 },
    { id: 'm2', worldId: 'w', name: `${S} gm map`, imageId: 'asset-gm-map', width: 100, height: 100, visibility: 'gm', createdAt: 2 },
    {
      id: 'm3',
      worldId: 'w',
      name: `${O} fogged map`,
      imageId: 'asset-fog-clean',
      width: 100,
      height: 100,
      visibility: 'players',
      fog: {
        on: true,
        imageId: 'asset-fog-players',
        walls: [[[1, 1]]],
        // What each token carries (31a) and how far the characters see on a map with no walls (33a): inside the fog.
        light: {
          level: 'dark',
          // A light's own name and how it looks (its colour is only ever paint in the picture), and how a carried one looks.
          lights: [{ id: `${S}-lamp`, name: `${S} lamp`, kind: 'torch', at: [20, 20], bright: 5, dim: 5, colour: '#8844cc', flicker: true }],
          party: { kind: 'lantern', bright: 5, dim: 5, colour: 'forge', flicker: true },
          carried: { [`${S}-carrier`]: 'torch' },
          carriedLook: { [`${S}-carrier`]: { colour: 'moon', flicker: true } },
        },
        sees: 30,
        shapes: [
          {
            id: 'f',
            mode: 'reveal',
            points: [
              [0, 0],
              [0, 50],
              [50, 50],
              [50, 0],
            ],
          },
        ],
      },
      createdAt: 3,
    },
    { id: 'm4', worldId: 'w', name: `${S} fogged, no picture yet`, imageId: 'asset-fog2-clean', width: 100, height: 100, visibility: 'players', fog: { on: true, shapes: [] }, createdAt: 4 },
  ] as unknown as WorldMap[]

  const pin = (id: string, mapId: string, more: Partial<Pin> = {}) => ({ id, worldId: 'w', mapId, label: `${O}-pin-${id}`, kind: 'point', position: [10, 10], color: '#fff', visibility: 'players', note: '', ...more }) as Pin
  const pins: Pin[] = [
    pin('p1', 'm1', { entityId: 'hidden', childMapId: 'm2', note: `${O}-pin-note\n:::gm\n${S} pin secret\n:::`, category: `${O}-layer`, number: 3, width: 99, straight: true }),
    pin('p2', 'm1', { visibility: 'gm', label: `${S} gm pin`, category: `${S} gm layer` }),
    pin('p3', 'm2', { label: `${S} pin on a gm map` }),
    pin('p4', 'm3', { position: [90, 90], label: `${S} pin under the fog` }),
    pin('p5', 'm3', { position: [10, 10] }),
    pin('p6', 'm1', { label: `${S} not founded yet`, since: { year: 5000 } }),
    // Long gone: a reader can step the map back to when it stood.
    pin('p7', 'm1', { until: { year: 1 } }),
    pin('p8', 'm1', { straight: `${S} not a yes or no` as never, entityId: 'friend', childMapId: 'm3', stages: [{ at: { year: 5000 }, position: [777, 777] }] }),
    pin('p9', 'm4', { label: `${S} pin on a map with no fog picture` }),
    // Its past goes out, its future doesn't: founded in 900, moved in 950, to move again in 5000 and be gone after 6000.
    pin('p10', 'm1', {
      since: { year: 900 },
      until: { year: 6000 },
      stages: [
        { at: { year: 950 }, position: [20, 20] },
        { at: { year: 5000 }, position: [777, 777] },
      ],
    }),
    // In the open now, but it once stood under the fog: left out whole.
    pin('p11', 'm3', { position: [10, 10], label: `${S} pin that came out of the fog`, stages: [{ at: { year: 500 }, position: [90, 90] }, { at: { year: 600 }, position: [12, 12] }] }),
    // Shown to one player alone: a stranger never gets it, nor who it was shown to.
    pin('p12', 'm1', { visibility: 'gm', label: `${S} pin shown to one player`, revealedTo: [`${S}-player-id`] }),
    // The party marker: a pin like any other, that says it is the party.
    pin('p13', 'm1', { label: 'The party', party: true, revealedTo: [`${S}-stale-player-id`] }),
    // A token (src/mapTokens.ts), shown to players on a map they can see: table play, never in the file
    // (nor who could move it, which an early test build kept on the token).
    pin('p14', 'm1', { label: `${S} token`, entityId: 'friend', color: '#e57373', token: { side: 'foe', fighter: `${S}-fighter`, movers: [`${S}-mover`] } as Pin['token'] }),
    // An earlier picture of the map the GM has shown, with stray words no part of the app writes: only the picture and its date go.
    pin('then-shown', 'm1', { position: undefined, picture: true, label: `${S} stray label`, category: `${S} stray layer`, note: `![](asset:${THEN_SHOWN})`, since: { year: 801 }, until: { year: 800 } }),
    // One of a map under fog, and one whose last day is still to come: neither goes.
    pin('then-fogged', 'm3', { position: undefined, picture: true, label: `${S} under fog`, note: `![](asset:${THEN_HIDDEN})`, since: { year: 701 }, until: { year: 700 } }),
    pin('then-ahead', 'm1', { position: undefined, picture: true, label: `${S} ahead`, note: `![](asset:${THEN_HIDDEN})`, since: { year: 5001 }, until: { year: 5000 } }),
    // The map with a layer lifted off (src/liftPins.ts): players on the app get it, the page has no lifting, so neither the picture nor the layer's name goes. One that passes for an earlier picture too is no way in.
    liftPin({ id: 'm1', worldId: 'w' }, 1, `${S} roof`, `${S} beside`),
    { ...liftPin({ id: 'm1', worldId: 'w' }, 2, `${S} snow`, `${S} beside`), since: { year: 801 }, until: { year: 800 } },
  ]

  const tale = (id: string, name: string, more: Partial<Entity> = {}) => ent(id, name, { type: 'custom', customType: more.parentId ? 'chapter' : 'story', ...more })
  const stories: Entity[] = [
    tale('st-open', `${O} story`, {
      summary: `${O}-story-line`,
      imageId: 'asset-story-cover',
      storyOpen: true,
      gmNotes: `${S} story notes`,
      fields: [
        { key: 'Author', value: `${O}-author` },
        { key: `${S} story detail`, value: `${S}`, gm: true },
      ],
    }),
    tale('ch-open', `${O} chapter`, { parentId: 'st-open', storyOrder: 1, imageId: 'asset-chapter-picture', body: `${O}-chapter-top\n:::gm\n${S} chapter passage\n:::\n${O}-chapter-end with [[Hidden One|${O}-chapter-label]]`, gmNotes: `${S} chapter notes` }),
    // A part heading the chapters after it.
    tale('pt-open', `${O} part`, { parentId: 'st-open', storyOrder: 1.5, storyPart: true, body: `${O}-part-line` }),
    tale('ch-gm', `${S} private chapter`, { parentId: 'st-open', storyOrder: 2, visibility: 'gm', body: `${S} private chapter text` }),
    tale('ch-aside', `${O} aside`, { parentId: 'st-open', storyOrder: 3, storyAside: true, storyBy: `${O}-writer`, body: `${O}-aside-text` }),
    tale('st-secret', `${S} private story`, { visibility: 'gm', summary: `${S} private story line`, imageId: 'asset-story-secret' }),
    tale('ch-orphan', `${S} chapter of a private story`, { parentId: 'st-secret', storyOrder: 1, body: `${S} orphan text` }),
  ]

  const campaigns = [
    { id: 'c-open', worldId: 'w', name: `${O} campaign`, description: `${O}-campaign-desc`, system: 'Any', status: 'active', storySoFar: `${O}-story\n:::gm\n${S} story secret\n:::`, schedule: [{ id: 'd', at: '2031-01-01T19:00', note: `${S} schedule note` }], booked: { id: 'b', at: '2031-02-02T19:00', note: `${S} booked` }, createdAt: 1 },
    { id: 'c-secret', worldId: 'w', name: `${S} planned campaign`, description: `${S} plan`, system: 'Any', status: 'planning', visibility: 'gm', createdAt: 2 },
  ] as unknown as Campaign[]

  const session = (id: string, campaignId: string, more: Partial<Session> = {}) =>
    ({ id, worldId: 'w', campaignId, number: 1, title: `${O}-session-${id}`, date: '2020-01-01', notes: `${S} plan notes`, happened: `${S} what happened`, recap: `${O}-recap-${id}`, visibility: 'players', entityIds: ['open', 'hidden'], recordings: [], createdAt: 1, ...more }) as Session
  const sessions: Session[] = [
    session('s1', 'c-open', {
      recap: `${O}-recap\n:::gm\n${S} recap secret\n:::`,
      highlights: [{ id: 'h1', kind: 'quote', text: `${O}-quote`, who: `${O}-who` }],
      present: ['open', 'hidden'],
      ...({ prep: { strongStart: `${S} strong start`, scenes: [], clues: [], encounters: [] }, lectern: { sceneText: `${S} scene` }, recapDraft: { text: `${S} draft` }, ledger: [{ note: `${S} ledger` }] } as object),
    }),
    session('s2', 'c-open', { number: 2, visibility: 'gm', title: `${S} gm session`, recap: `${S} gm recap` }),
    session('s3', 'c-secret', { title: `${S} session of a hidden campaign`, recap: `${S} hidden campaign recap` }),
    session('s4', 'c-open', { number: 4, title: `${O}-next`, date: '2999-12-31', recap: '' }),
    // Started: "ship" and "table" were planned and never came up; "friend" was planned and had its scene, "event" was added in play (SESSION-31).
    session('s5', 'c-open', {
      number: 5,
      title: `${O}-started`,
      entityIds: ['ship', 'table', 'friend', 'hidden', 'event'],
      startedAt: 5,
      ...({ playStart: { entityIds: ['ship', 'table', 'friend', 'hidden'] }, lectern: { sceneId: 'friend' } } as object),
    }),
  ]
  return { world, campaigns, entities, maps, pins, sessions, stories }
}

test('the public copy holds nothing private, whatever kind of private it is', () => {
  const all = madeWorld()
  const { rows, left } = publicCopy(all)
  const text = JSON.stringify(rows)
  // Not one marker from a private place, and none of the private ids.
  expect(text.match(new RegExp(`${S}[^"\\\\]{0,40}`, 'g')) ?? []).toEqual([])
  for (const id of ['hidden', 'template', 'later', 'table-hidden', 'cult', 'old-event', 'item-hidden', 'm2', 'm4', 'p2', 'p3', 'p4', 'p6', 'p9', 'p11', 'p14', 'then-hidden', 'then-fogged', 'then-ahead', 's2', 's3', 'c-secret', 'ct-secret', 'age-secret', 'ch-gm', 'st-secret', 'ch-orphan'])
    expect(text, `the id “${id}”`).not.toContain(`"${id}"`)
  for (const picture of ['asset-map-clean', 'asset-gm-map', 'asset-fog-clean', 'asset-fog2-clean', 'asset-hidden', 'asset-story-secret', 'asset-chapter-picture', 'over-shown', 'over-key', 'asset-over-shown', 'asset-over-key', THEN_HIDDEN]) expect(text).not.toContain(picture)
  expect(text).not.toMatch(/Hidden One|Hidden Table/)
  // “Start reading here” goes with its page: the hidden one's doesn't, though it was picked later, and a heading with nothing left under it doesn't say so (digest 2, question 3).
  expect(startPage(rows.entities)?.id).toBe('friend')
  expect(rows.entities.filter((e) => e.startHere)).toHaveLength(1)
  expect(text).not.toContain('Bare heading')
  // The world's own GM things, and a field this copy has never heard of.
  for (const key of ['gmScreen', 'partyFields', 'handouts', 'showing', 'safety', 'cloud', 'futureThing', 'futureField', 'drawing', 'fog', 'walls', 'playerImageId', 'prep', 'lectern', 'recapDraft', 'ledger', 'happened', 'schedule', 'booked', 'revealedTo', 'revealAt', 'aliases', 'gmTags', 'storyNotes', 'storyOpen', 'token', 'tokenLoans', 'mapAges', 'keepsakes', 'carried', 'carriedLook', 'sees', 'light', 'flicker', 'tokenDark'])
    expect(text, `the field “${key}”`).not.toContain(`"${key}"`)
  // Nothing dated after today (the year 1000): not the day a pin will be gone, not where it will stand.
  expect(text).not.toMatch(/5000|6000|777/)

  // Everything public is still there.
  const page = (id: string) => rows.entities.find((e) => e.id === id)!
  expect(rows.entities.map((e) => e.id).sort()).toEqual(['bare', 'due', 'event', 'friend', 'open', 'quest', 'ship', 'table'])
  const o = page('open')
  expect(o.body).toContain(`${O}-body-top`)
  expect(o.body).toContain(`${O}-body-end`)
  // The name behind a label goes; a link to a page the reader gets stays a link.
  expect(o.body).toContain(`Met ${O}-a stranger and [[Open Friend]].`)
  expect(o.summary).toBe(`${O}-summary by ${O}-someone and [[Open Friend|a friend]]`)
  expect(o.gmNotes).toBe('')
  expect(o.fields).toEqual([
    { key: `${O}-detail`, value: `${O}-value` },
    { key: 'Ally', value: 'Open Friend', to: 'friend' },
    { key: 'Mentor', value: `${O}-mentor` },
  ])
  expect(o.relations).toEqual([{ id: 'r1', to: 'friend', kind: `${O}-friend-of`, known: true, note: `${O}-note` }])
  expect(o.clocks).toEqual([{ id: 'c1', name: `${O}-clock`, segments: 4, filled: 1, known: true }])
  expect(o.parentId).toBeUndefined()
  expect(o.heldBy).toBeUndefined()
  expect(o.status).toBeUndefined()
  expect(o.playerBody).toBe(`${O}-player-words`)
  expect(o.imageId).toBe('asset-open')
  expect(o.arms).toEqual({ v: 1, shield: 'heater', field: { kind: 'plain', t: 'gules' }, main: { what: 'lion', n: 1, t: 'or', posture: 'rampant' } })
  expect(page('due').body).toBe(`${O}-due-body`)
  const q = page('quest')
  expect(q.objectives).toEqual([{ id: 'o1', text: `${O}-step`, done: true, known: true }])
  expect(q.rewards).toEqual([{ id: 'w1', text: `${O}-reward`, known: true }])
  expect(page('table').entries).toEqual([`${O}-line with something and {2d6} and {Open Table}`])

  expect(rows.world.description).toBe(`About it ${O}-desc, by ${O}-label.`)
  expect(rows.world.look).toBe('illuminated')
  // Anything else in that place is no look, and stays behind.
  for (const look of [`${S} look`, 'contrast', 7]) expect(publicCopy({ ...madeWorld(), world: { ...madeWorld().world, look } as World }).rows.world).not.toHaveProperty('look')
  expect(rows.world.customTypes?.map((c) => c.id)).toEqual(['ct-open'])
  expect(rows.world.ages?.map((a) => a.id)).toEqual(['age-open'])
  // The sheet: only the headings and names the file's own pages use (a Private heading's detail goes first, under none).
  expect(rows.world.playerSheets).toEqual({
    npc: [
      { name: 'Ally', kind: 'link' },
      { name: `${O}-heading`, kind: 'heading' },
      { name: `${O}-detail`, kind: 'text' },
    ],
  })

  // Maps: the players' picture, never the clean one; a fogged map only with its fogged picture.
  expect(rows.maps.map((m) => [m.id, m.imageId, m.locationId])).toEqual([
    ['m1', 'asset-map-players', undefined],
    ['m3', 'asset-fog-players', undefined],
  ])
  // Pins: with no link to a hidden page or map, and with their past but not their future.
  expect(rows.pins.map((p) => p.id).sort()).toEqual(['p1', 'p10', 'p13', 'p5', 'p7', 'p8', 'then-shown'])
  expect(rows.pins.find((p) => p.id === 'p13')).toMatchObject({ label: 'The party', party: true })
  expect(rows.pins.find((p) => p.id === 'p13')).not.toHaveProperty('revealedTo')
  expect(rows.pins.find((p) => p.id === 'p7')).toMatchObject({ label: `${O}-pin-p7`, until: { year: 1 } })
  const p10 = rows.pins.find((p) => p.id === 'p10')!
  expect(p10.since).toEqual({ year: 900 })
  expect(p10.until).toBeUndefined()
  expect(p10.position).toEqual([10, 10])
  expect(p10.stages).toEqual([{ at: { year: 950 }, position: [20, 20] }])
  expect(rows.pins.find((p) => p.id === 'p8')!.stages).toBeUndefined()
  const p1 = rows.pins.find((p) => p.id === 'p1')!
  // (a line's own width goes with it, kept to what can be drawn)
  expect(p1).toMatchObject({ note: `${O}-pin-note`, category: `${O}-layer`, number: 3, width: 4, straight: true })
  expect(rows.pins.find((p) => p.id === 'p8')).not.toHaveProperty('width')
  // (whether a realm's border runs straight goes as a yes, and nothing else kept there does)
  expect(rows.pins.find((p) => p.id === 'p8')).not.toHaveProperty('straight')
  expect(p1.entityId).toBeUndefined()
  expect(p1.childMapId).toBeUndefined()
  expect(rows.pins.find((p) => p.id === 'p8')).toMatchObject({ entityId: 'friend', childMapId: 'm3', position: [10, 10] })

  // The story: revealed sessions of a campaign players can see, rebuilt from the safe fields.
  expect(rows.campaigns.map((c) => c.id)).toEqual(['c-open'])
  expect(rows.campaigns[0].storySoFar).toBe(`${O}-story`)
  expect(rows.sessions.map((s) => s.id)).toEqual(['s1', 's4', 's5'])
  const s1 = rows.sessions[0]
  expect(s1).toMatchObject({ recap: `${O}-recap`, notes: '', date: '2020-01-01', entityIds: ['open'], present: [] })
  expect(s1.highlights).toEqual([{ id: 'h1', kind: 'quote', text: `${O}-quote`, who: `${O}-who` }])
  // When the group meets next is nobody else's business.
  expect(rows.sessions[1].date).toBe('')
  // Of a session's pages, the ones that came up in play; of one still to come, none (SESSION-31).
  expect(rows.sessions[1].entityIds).toEqual([])
  expect(rows.sessions[2].entityIds).toEqual(['friend', 'event'])

  // Pins are counted on the maps that are in the copy (the others went with their map).
  // Stories: the Public one, with the chapters marked for readers (one of them kept beside it), rebuilt from what a book shows.
  expect(rows.stories?.map((e) => e.id).sort()).toEqual(['ch-aside', 'ch-open', 'pt-open', 'st-open'])
  const tale = (id: string) => rows.stories!.find((e) => e.id === id)!
  expect(tale('st-open')).toMatchObject({ name: `${O} story`, summary: `${O}-story-line`, gmNotes: '', fields: [{ key: 'Author', value: `${O}-author` }], imageId: 'asset-story-cover' })
  expect(tale('ch-open')).toMatchObject({ parentId: 'st-open', storyOrder: 1, body: `${O}-chapter-top\n${O}-chapter-end with ${O}-chapter-label`, gmNotes: '' })
  expect(tale('ch-aside')).toMatchObject({ parentId: 'st-open', storyAside: true, storyBy: `${O}-writer`, body: `${O}-aside-text` })
  expect(tale('pt-open')).toMatchObject({ parentId: 'st-open', storyPart: true, body: `${O}-part-line` })
  // A story is never listed as a page, even if it turns up among them.
  expect(publicCopy({ ...all, entities: [...all.entities, ...all.stories!], stories: [] }).rows.entities.map((e) => e.id).sort()).toEqual(['bare', 'due', 'event', 'friend', 'open', 'quest', 'ship', 'table'])

  expect(rows.pins.find((p) => p.id === 'then-shown')).toEqual({ id: 'then-shown', worldId: 'w', mapId: 'm1', label: '', kind: 'point', color: '#000000', visibility: 'players', picture: true, note: `![](asset:${THEN_SHOWN})`, since: { year: 801 }, until: { year: 800 } })
  expect(rows.pins.filter((p) => isLiftPin(p) || [1, 2].some((n) => p.id === liftPinId('m1', n)))).toEqual([])
  for (const n of [1, 2, 3]) expect(JSON.stringify(rows), `the map with ${n} lifted`).not.toContain(liftFileId('m1', n))
  // A private chapter or story counts as a page left out; a token isn't a map pin left out (it's never in the file).
  expect(left).toEqual({ pages: 9, maps: 2, pins: 5, sessions: 2 })
  const secret = privateIds(all, rows)
  for (const id of ['hidden', 'later', 'm2', 'm4', 'p2', 'p4', 'p6', 'p11', 'p12', 's2', 's3', 'c-secret', 'ch-gm', 'st-secret', 'ch-orphan', 'asset-map-clean', 'asset-fog-clean', 'asset-gm-map', 'asset-story-secret', 'over-shown', 'over-key', 'asset-over-shown', 'asset-over-key', THEN_HIDDEN, liftFileId('m1', 1), liftFileId('m1', 2), liftFileId('m1', 3)]) expect(secret.has(id), id).toBe(true)
  for (const id of ['open', 'm1', 'p1', 'p7', 's1', 'st-open', 'ch-open', 'pt-open', 'ch-aside', 'asset-map-players', 'asset-fog-players', 'asset-story-cover', THEN_SHOWN]) expect(secret.has(id), id).toBe(false)
})

test('a pin’s dates in the public copy stop at today, to the day', () => {
  const all = madeWorld()
  // Today is the first day of the year 1000.
  const today = all.world.calendar!.today!
  const tomorrow = { ...today, day: today.day + 1 }
  const like = all.pins.find((p) => p.id === 'p5')!
  const pin = (id: string, more: Partial<Pin>) => ({ ...like, id, mapId: 'm1', label: id, ...more }) as Pin
  const pins = [
    pin('since-today', { since: today }),
    pin('since-tomorrow', { since: tomorrow }),
    pin('last-day-today', { until: today }),
    pin('gone-last-year', { until: { year: 999 } }),
    pin('moves', { stages: [{ at: today, position: [30, 30] }, { at: tomorrow, position: [888, 888] }] }),
    // What the owner marked Private stays theirs, whenever it is: a first day, a last day, a move.
    pin('private-first', { since: { year: 900 }, sinceGm: true }),
    pin('private-last', { until: { year: 999 }, untilGm: true }),
    pin('private-move', { stages: [{ at: { year: 990 }, position: [444, 444], gm: true }, { at: { year: 995 }, position: [31, 31] }] }),
    pin('private-later', { since: { year: 5000 }, sinceGm: true }),
    // A region that once lay under the fog (with a stray spot in the open on that stage): left out whole.
    pin('fogged-past', { mapId: 'm3', kind: 'region', position: undefined, points: [[1, 1], [1, 9], [9, 9]], stages: [{ at: { year: 500 }, position: [5, 5], points: [[90, 90], [90, 95], [95, 95]] }, { at: { year: 600 }, points: [[2, 2], [2, 8], [8, 8]] }] }),
  ]
  const copy = (world: World) => publicCopy({ ...all, world, pins }).rows.pins
  const got = copy(all.world)
  expect(got.map((p) => p.id).sort()).toEqual(['gone-last-year', 'last-day-today', 'moves', 'private-first', 'private-last', 'private-move', 'since-today'])
  const one = (id: string, from = got) => from.find((p) => p.id === id)!
  expect(one('since-today').since).toEqual(today)
  // Its last day is today: that it will be gone tomorrow is not for a reader to know yet.
  expect(one('last-day-today').until).toBeUndefined()
  expect(one('gone-last-year').until).toEqual({ year: 999 })
  expect(one('moves').stages).toEqual([{ at: today, position: [30, 30] }])
  expect(JSON.stringify(got)).not.toContain('888')
  expect(one('private-first').since).toBeUndefined()
  expect(one('private-last').until).toBeUndefined()
  expect(one('private-move').stages).toEqual([{ at: { year: 995 }, position: [31, 31] }])
  expect(JSON.stringify(got)).not.toMatch(/444|sinceGm|untilGm|"gm"/)

  // A today that can't be read keeps everything dated later out, rather than letting it through.
  const broken = copy({ ...all.world, calendar: { ...all.world.calendar!, today: { year: 1000 } as never } })
  expect(broken.map((p) => p.id)).not.toContain('since-tomorrow')
  expect(broken.map((p) => p.id)).not.toContain('since-today')
  expect(JSON.stringify(broken)).not.toContain('888')
  expect(one('last-day-today', broken).until).toBeUndefined()
  // With no today in the world (or no calendar), nothing counts as later, as on the players' own time bar in the app.
  for (const world of [{ ...all.world, calendar: { ...all.world.calendar!, today: undefined } }, { ...all.world, calendar: undefined }] as World[]) {
    const open = copy(world)
    expect(open.map((p) => p.id).sort()).toEqual(['gone-last-year', 'last-day-today', 'moves', 'private-first', 'private-last', 'private-later', 'private-move', 'since-today', 'since-tomorrow'])
    expect(JSON.stringify(open)).not.toMatch(/444|sinceGm|untilGm|"gm"/)
    expect(one('moves', open).stages).toHaveLength(2)
  }
})

test('a story is in the public copy only once it is Public, and a chapter only with its story', () => {
  const all = madeWorld()
  const tale = (id: string, more: Partial<Entity>) => ent(id, id, { type: 'custom', customType: more.parentId ? 'chapter' : 'story', ...more })
  const soon = Date.now() + 365 * 86_400_000
  const stories = [
    tale('st-due', { visibility: 'gm', revealAt: Date.now() - 1000 }),
    tale('ch-due', { parentId: 'st-due', visibility: 'gm', revealAt: Date.now() - 1000 }),
    tale('ch-later', { parentId: 'st-due', visibility: 'gm', revealAt: soon }),
    tale('st-later', { visibility: 'gm', revealAt: soon }),
    tale('ch-of-later', { parentId: 'st-later' }),
    tale('st-template', { template: true }),
    tale('ch-of-template', { parentId: 'st-template' }),
    tale('ch-of-nothing', { parentId: 'no-such-story' }),
    tale('ch-of-a-page', { parentId: 'open' }),
    tale('ch-of-a-chapter', { parentId: 'ch-due' }),
  ]
  const { rows } = publicCopy({ ...all, stories })
  expect(rows.stories!.map((e) => e.id).sort()).toEqual(['ch-due', 'st-due'])
  const secret = privateIds({ ...all, stories }, rows)
  for (const id of ['ch-later', 'st-later', 'ch-of-later', 'ch-of-nothing', 'ch-of-a-page', 'ch-of-a-chapter']) expect(secret.has(id), id).toBe(true)
})

test('Ready to publish? counts what readers get as the public copy does, and finds the gaps (WORLDBUILDING-3)', () => {
  const pages = [
    ent('a', 'Isolde', { relations: [{ id: 'r1', to: 'b', kind: 'married to' }, { id: 'r2', to: 'c', kind: 'mother of', known: true }, { id: 'r3', to: 'hidden', kind: 'fears' }] }),
    ent('b', 'Aldric', { relations: [{ id: 'r4', to: 'a', kind: 'married to', known: true }] }),
    ent('c', 'Edric'),
    ent('hidden', 'Hidden', { visibility: 'gm' }),
  ]
  const maps = [
    { id: 'm1', worldId: 'w', name: 'Realm', imageId: '', width: 10, height: 10, visibility: 'players', createdAt: 1 },
    { id: 'm2', worldId: 'w', name: 'Secret', imageId: '', width: 10, height: 10, visibility: 'gm', createdAt: 1 },
  ] as WorldMap[]
  const pin = (id: string, mapId: string, more: Partial<Pin> = {}) => ({ id, worldId: 'w', mapId, label: id, kind: 'point', position: [1, 1], color: '', visibility: 'gm', note: '', ...more }) as Pin
  const pins = [pin('p1', 'm1'), pin('p2', 'm1', { visibility: 'players' }), pin('tok', 'm1', { token: { side: 'foe' } } as Partial<Pin>), pin('key', 'm1', { category: 'Hex key' }), pin('p3', 'm2')]
  const stories = [
    ent('s1', 'Tale', { type: 'custom', customType: 'story' }),
    ent('ch1', 'One', { type: 'custom', customType: 'chapter', parentId: 's1' }),
    ent('ch2', 'Two', { type: 'custom', customType: 'chapter', parentId: 's1', visibility: 'gm' }),
    ent('s2', 'Draft', { type: 'custom', customType: 'story', visibility: 'gm' }),
    ent('ch3', 'Three', { type: 'custom', customType: 'chapter', parentId: 's2', visibility: 'gm' }),
  ]
  const now = publishNow({ pages, stories, maps, pins })
  expect([now.pages, now.maps, now.pins, now.ties, now.stories, now.chapters]).toEqual([3, 1, 1, 2, 1, 1])
  // The map's Private pin is a gap; a token and a hexcrawl's key note never are.
  expect(now.privatePins.map((x) => [x.map.id, x.pins.map((p) => p.id)])).toEqual([['m1', ['p1']]])
  // Isolde married to Aldric is Private between two Public pages; her fear of a Private page is no gap.
  expect(now.privateTies.map((t) => t.r.id)).toEqual(['r1'])
  expect(now.privateChapters.map((x) => x.chapters.map((c) => c.id))).toEqual([['ch2']])
  // Ticking the Private map and story offers their pins and chapters too.
  const after = publishNow({ pages, stories, maps, pins }, new Set(['m2', 's2', 'hidden']))
  expect(after.privatePins.flatMap((x) => x.pins.map((p) => p.id))).toEqual(['p1', 'p3'])
  expect(after.privateTies.map((t) => t.r.id).sort()).toEqual(['r1', 'r3'])
  expect(after.privateChapters.flatMap((x) => x.chapters.map((c) => c.id))).toEqual(['ch2', 'ch3'])
})

test('secret passages and names behind labels come out of any text', () => {
  expect(openText('a\n:::gm\nb\n:::\nc')).toBe('a\nc')
  expect(openText('a\n:::for Wren\nb\n:::\nc')).toBe('a\nc')
  expect(openText('a\n:::foryou\nb\n:::\nc')).toBe('a\nc')
  // A passage never closed keeps the rest secret, and "\r" ends a line as the server reads it.
  expect(openText('a\n:::gm\nb\nc')).toBe('a')
  expect(openText('a\r:::gm\rb\r:::\rc')).toBe('a\nc')
  expect(openText(undefined)).toBe('')
  const names = new Set(['open friend'])
  expect(openLinks('[[Hidden|a stranger]] met [[Open Friend|a friend]] and [[ open friend |x]] and [[Hidden]]', names)).toBe('a stranger met [[Open Friend|a friend]] and [[ open friend |x]] and [[Hidden]]')
})

// ---------- the file itself, from the example world ----------

/** HTML's codes for a few characters ("&#x27;" for an apostrophe) as the characters, so the file's words read as written. */
const letters = (html: string) =>
  html
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')

const DATA_URL = /data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g
const SHOTS = process.env.SHOTS_DIR

/** Saves the world as one file from World settings and reads it back. */
async function saveFile(page: Page, world: ExampleWorld, copy: 'players' | 'public' | 'everything', pictures = true) {
  await open(page, `/w/${world.slug}/settings?tab=data&at=one-file`)
  const panel = page.locator('#settings-one-file')
  await expect(panel.getByRole('heading', { name: 'The world as one web page' })).toBeVisible()
  await panel.getByRole('radio', { name: copy === 'players' ? /^Players’ copy/ : copy === 'public' ? /^Public copy/ : /^Everything/ }).check()
  const tick = panel.getByRole('checkbox', { name: /Include pictures/ })
  if (pictures) await tick.check()
  else await tick.uncheck()
  const wait = page.waitForEvent('download', { timeout: 120_000 })
  await panel.getByRole('button', { name: 'Save as one file' }).click()
  const download: Download = await wait
  await expect(panel.getByRole('status')).toContainText('Saved', { timeout: 120_000 })
  // Kept under its own name: a browser reads a file as a web page by its ".html".
  const path = test.info().outputPath(download.suggestedFilename())
  await download.saveAs(path)
  const html = readFileSync(path, 'utf8')
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true })
    writeFileSync(join(SHOTS, download.suggestedFilename()), html)
  }
  return { html, path, name: download.suggestedFilename(), said: await panel.getByRole('status').innerText() }
}

/** Opens a saved file in a browser of its own with the network cut off, listing what it asked for and what went wrong. */
async function openFile(browser: Browser, path: string, viewport = { width: 1280, height: 860 }) {
  const context = await browser.newContext({ viewport, offline: true })
  const page = await context.newPage()
  const asked: string[] = []
  const errors: string[] = []
  page.on('request', (r) => !/^(file|data|blob):/.test(r.url()) && asked.push(r.url()))
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto(pathToFileURL(path).href)
  return { page, asked, errors, close: () => context.close() }
}

test('the players’ copy holds none of the world’s secrets, and works by itself', async ({ page, world, browser }) => {
  test.setTimeout(240_000)
  const { html, path, name, said } = await saveFile(page, world, 'players')
  expect(name).toMatch(/^Vael_Ardith-wiki-\d{4}-\d{2}-\d{2}\.html$/)
  // A faction's details sit under the sheet's headings, as on a player's page.
  expect(html).toContain('class="detail-heading"')
  expect(html).toContain('In the Ashenreach')
  expect(said).toMatch(/Left out because players can’t see them: \d+ pages/)

  // As text: the words of the file without its pictures, and with its tags taken out.
  const secrets = secretsOf(world.dump)
  expect(secrets.length).toBeGreaterThan(200)
  const bare = letters(html.replace(DATA_URL, ''))
  const words = bare.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, '')
  const found = [...leaksIn(bare, secrets), ...leaksIn(words, secrets)]
  expect(found.map((s) => `“${s.text}” (${s.why})`), 'GM secrets in the players’ copy').toEqual([])
  // No id of a GM-only page, map, pin or session, and no name of a GM-only map picture.
  const d = world.dump
  const openMaps = new Set(d.maps.filter((m) => m.visibility === 'players').map((m) => m.id))
  const hiddenIds = [
    ...d.entities.filter((e) => e.visibility === 'gm' || e.template).map((e) => e.id),
    ...d.maps.filter((m) => m.visibility === 'gm').map((m) => m.id),
    ...d.pins.filter((p) => p.visibility === 'gm' || !openMaps.has(p.mapId)).map((p) => p.id),
    ...d.sessions.filter((s) => s.visibility === 'gm').map((s) => s.id),
  ]
  expect(hiddenIds.length).toBeGreaterThan(100)
  expect(hiddenIds.filter((id) => bare.includes(id))).toEqual([])
  // The app's own secret boxes and marks are for the owner's copy only.
  expect(bare).not.toMatch(/class="[^"]*\b(secret|private-mark|whole-note|hidden-pin)\b/)
  expect(bare).not.toContain(':::')

  // Its own security policy: nothing loads but pictures, nothing runs but its one script.
  const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1] ?? ''
  expect(csp).toContain('default-src &#39;none&#39;')
  expect(csp).toMatch(/script-src &#39;sha256-[A-Za-z0-9+/=]+&#39;/)
  expect(csp).not.toContain('unsafe-eval')
  expect(html.match(/<script/g)?.length).toBe(1)
  // Every address inside the file is one place: no two parts share an id.
  const ids = [...html.replace(DATA_URL, '').matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
  expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([])
  // One file a person can send: the example's is a few megabytes, pictures and all.
  expect(html.length).toBeLessThan(40 * 1024 * 1024)

  // In a browser of its own, with the network cut off.
  const file = await openFile(browser, path)
  try {
    const f = file.page
    await expect(f.locator('#home h1')).toHaveText('Vael Ardith')
    // The front page opens on a picture: the world's cover, or its widest map (WORLDBUILDING-8).
    await expect(f.locator('#home img.cover')).toBeVisible()
    // Everything a person could get at, shown or hidden: still no secrets.
    const leaks = leaksIn(await allText(f), secrets)
    expect(leaks.map((s) => `“${s.text}” (${s.why})`), 'GM secrets in the opened file').toEqual([])
    // Only one part shows at a time; the menu goes to a kind's list, and a row to its page.
    await expect(f.locator('.view.on')).toHaveCount(1)
    const anyone = world.playerPages.find((e) => e.type === 'npc' && e.summary)!
    // A quest is a Lead to the people who get this copy (FIRSTRUN-24).
    await expect(f.locator('#nav')).toContainText('Leads')
    await expect(f.locator('#nav')).not.toContainText('Quests')
    await f.locator('#nav').getByRole('link', { name: /NPCs|People/ }).click()
    await expect(f.locator('.view.on h1')).toHaveText(/NPCs|People/)
    await f.locator('.view.on').getByRole('link', { name: anyone.name, exact: true }).first().click()
    await expect(f.locator('.view.on h1')).toContainText(anyone.name)
    await expect(f).toHaveTitle(new RegExp(`^${anyone.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} · Vael Ardith$`))
    // A [[link]] in the text opens the page it names, and Back comes back.
    const link = f.locator('.view.on .prose a.wikilink').first()
    if (await link.count()) {
      const to = (await link.innerText()).trim()
      await link.click()
      await expect(f.locator('.view.on')).not.toHaveAttribute('data-title', anyone.name)
      expect(to.length).toBeGreaterThan(0)
      await f.goBack()
      await expect(f.locator('.view.on h1')).toContainText(anyone.name)
    }
    // Search finds a page by its name, and Enter opens the first one found.
    await f.locator('#q').fill(anyone.name)
    await expect(f.locator('#results li').first()).toContainText(anyone.name)
    await f.locator('#q').press('Enter')
    await expect(f.locator('.view.on h1')).toContainText(anyone.name)
    // A GM-only page is nowhere: not by search, not by its address.
    const hiddenPage = d.entities.find((e) => e.visibility === 'gm' && !e.template && e.name.split(' ').length > 1)!
    await f.locator('#q').fill(hiddenPage.name)
    await expect(f.locator('#search-note')).toContainText(/Nothing found|result/)
    expect(await f.locator('#results').innerText()).not.toContain(hiddenPage.name)
    // The timeline: on a laptop the line comes first (each event a dot or a bar that opens its page), and List brings the list.
    await f.locator('#nav').getByRole('link', { name: 'Timeline' }).click()
    const timeline = f.locator('#timeline')
    const events = d.entities.filter((e) => e.type === 'event' && e.visibility === 'players' && !e.template)
    await expect(timeline.locator('.tl-ev')).toHaveCount(events.length)
    await expect(timeline.locator('.tl-ev').first()).toBeVisible()
    await expect(timeline.locator('.tl-ev.bar').first()).toBeVisible()
    await expect(timeline.locator('.events li').first()).toBeHidden()
    await timeline.getByRole('button', { name: 'Wider' }).click()
    await expect(timeline.locator('.tl-canvas')).toHaveAttribute('data-z', '1.5')
    // A bar shorter than its name has the name beside it, never cut by the pill's edge (FIRSTRUN-10).
    const cut = await timeline.locator('.tl-ev.bar').evaluateAll((bars) =>
      bars.filter((b) => {
        const name = b.querySelector('span')!.getBoundingClientRect()
        const pill = (b.classList.contains('name-after') ? b.querySelector('i')! : b).getBoundingClientRect()
        return b.classList.contains('name-after') ? name.left < pill.right : name.right > pill.right
      }).map((b) => b.textContent),
    )
    expect(cut).toEqual([])
    // Each name keeps to its own row: none lies on another.
    const names = await timeline.locator('.tl-ev span').evaluateAll((all) => {
      const at = all.map((n) => [n.textContent, n.getBoundingClientRect()] as const)
      return at.flatMap(([a, r], i) => at.slice(i + 1).filter(([, k]) => r.left < k.right && r.right > k.left && r.top < k.bottom - 1 && r.bottom > k.top + 1).map(([b]) => `${a} on ${b}`))
    })
    expect(names).toEqual([])
    // The button not chosen reads as an ordinary button, not a greyed-out one (WORLDBUILDING-8).
    expect(await timeline.getByRole('button', { name: 'List' }).evaluate((b) => getComputedStyle(b).opacity)).toBe('1')
    await timeline.getByRole('button', { name: 'List' }).click()
    await expect(timeline.locator('.events li').first()).toBeVisible()
    await expect(timeline.locator('.tl-ev').first()).toBeHidden()
    await timeline.getByRole('button', { name: 'Line' }).click()
    const dot = timeline.locator('.tl-ev').first()
    const named = (await dot.locator('span').innerText()).trim()
    await dot.click()
    await expect(f.locator('.view.on h1')).toContainText(named)
    // A map with its picture and pins.
    await f.locator('#nav').getByRole('link', { name: /^Maps/ }).click()
    await f.locator('#maps .tiles a').first().click()
    const map = f.locator('.map-view.on')
    await expect(map.locator('.map-canvas img')).toBeVisible()
    expect(await map.locator('.map-canvas img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(200)
    await expect(map.locator('.pin:not([hidden])').first()).toBeVisible()
    await map.getByRole('button', { name: 'Bigger' }).click()
    await expect(map.locator('.map-canvas')).toHaveAttribute('data-z', '1.5')
    await map.getByRole('button', { name: 'Names' }).click()
    await expect(map.locator('.pin-name').first()).toBeHidden()
    // The world's map through time: it opens on today, steps back to before the Regency was drawn on it, and forward again.
    await f.locator('#nav').getByRole('link', { name: /^Maps/ }).click()
    await f.locator('#maps .tiles a', { hasText: 'Vael Ardith' }).click()
    const worldMap = f.locator('.map-view.on')
    const when = worldMap.locator('select[data-when]')
    await expect(when.locator('option:checked')).toHaveText(/^Today, /)
    // Names never lie on each other; pointing at a pin whose name gave way brings it out (FIRSTRUN-9).
    await expect(worldMap.locator('.map-canvas img')).toBeVisible()
    const heaped = () =>
      worldMap.locator('.pin:not([hidden]) .pin-name').evaluateAll((all) => {
        const shown = all.filter((n) => getComputedStyle(n).visibility === 'visible').map((n) => [n.textContent, n.getBoundingClientRect()] as const)
        return shown.flatMap(([a, r], i) => shown.slice(i + 1).filter(([, k]) => r.left < k.right && r.right > k.left && r.top < k.bottom && r.bottom > k.top).map(([b]) => `${a} on ${b}`))
      })
    await expect.poll(heaped).toEqual([])
    expect(await worldMap.locator('.pin.crowded').count()).toBeGreaterThan(0)
    const realm = worldMap.locator('.pin.realm:not([hidden])', { hasText: 'The Regency of Ardith' })
    await expect(realm).toHaveCount(1)
    const today = await worldMap.locator('[data-pin]:not([hidden])').count()
    await when.selectOption({ index: 0 })
    await expect(when.locator('option:checked')).toHaveText(/^Before /)
    await expect(realm).toHaveCount(0)
    expect(await worldMap.locator('[data-pin]:not([hidden])').count()).toBeLessThan(today)
    await worldMap.getByRole('button', { name: 'Later' }).click()
    await expect(when.locator('option:checked')).toHaveText(/The Regency of Ardith appears/)
    await expect(realm).toHaveCount(1)
    // Its border then is not its border now: the older shape shows, today's doesn't.
    const borders = worldMap.locator('.map-lines path[data-layer="Realms"][data-b]:not([hidden])')
    await expect(borders).toHaveCount(1)
    await when.selectOption({ index: (await when.locator('option').count()) - 1 })
    await expect(borders).toHaveCount(0)
    expect(await worldMap.locator('[data-pin]:not([hidden])').count()).toBe(today)
    // Nothing in the file is dated after today in the world: the last moment to pick is today.
    await expect(when.locator('option').last()).toHaveText(/^Today, /)
    // Layers: one button each; Realms off takes the realms off the map and out of the list under it, and on brings them back.
    const realms = worldMap.getByRole('button', { name: 'Realms', exact: true })
    await expect(realms).toHaveAttribute('aria-pressed', 'true')
    await realms.click()
    await expect(realms).toHaveAttribute('aria-pressed', 'false')
    await expect(worldMap.locator('.pin.realm:not([hidden])')).toHaveCount(0)
    await expect(worldMap.locator('.pin-list li:not([hidden])', { hasText: 'The Regency of Ardith' })).toHaveCount(0)
    await expect(worldMap.locator('.pin.spot:not([hidden])').first()).toBeVisible()
    await realms.click()
    await expect(realm).toHaveCount(1)
    // The story marked for readers (the tests add one): its chapter without the passage kept back, no private chapter, and the one kept beside it.
    await f.locator('#nav').getByRole('link', { name: /^Stories/ }).click()
    await f.locator('#stories').getByRole('link', { name: TEST_STORY.name }).click()
    const book = f.locator('.story-view.on')
    await expect(book.locator('h1')).toContainText(TEST_STORY.name)
    await expect(book.locator('.chapter')).toHaveCount(2)
    await expect(book.locator('.chapter').first()).toContainText('A Wagon Short')
    await expect(book.locator('.chapter').first()).toContainText('Nobody on the hill said the word out loud.')
    await expect(book).not.toContainText('Unwritten Ledger')
    await expect(book.locator('.beside')).toContainText('What the Cook Saw')
    await expect(book.locator('.beside')).toContainText('Written by Sam')
    // A story is found by words in a chapter, and is in no list of pages.
    await f.locator('#q').fill('kitchen door')
    await expect(f.locator('#results li', { hasText: TEST_STORY.name })).toHaveCount(1)
    await expect(f.locator('#results li', { hasText: TEST_STORY.name })).toContainText('Story')
    expect(html).not.toMatch(/id="p-(a-wagon-short|what-the-cook-saw|the-ninth-lantern-tale)"/)
    // The example's sessions are all still GM only, so its players' copy has no story to tell yet.
    expect(d.sessions.filter((s) => s.visibility === 'players')).toEqual([])
    await expect(f.locator('#nav').getByRole('link', { name: 'The story so far' })).toHaveCount(0)
    await expect(f.locator('#sessions')).toHaveCount(0)
    if (SHOTS) {
      await f.locator('#nav').getByRole('link', { name: 'Front page' }).click()
      await f.screenshot({ path: join(SHOTS, '1-front-page.png') })
      await f.goto(`${pathToFileURL(path).href}#${await f.locator('article.page:has(.portrait)').first().getAttribute('id')}`)
      await f.screenshot({ path: join(SHOTS, '2-a-page.png') })
      await f.locator('#nav').getByRole('link', { name: 'Timeline' }).click()
      await f.screenshot({ path: join(SHOTS, '3-timeline.png') })
      await f.locator('#nav').getByRole('link', { name: /^Maps/ }).click()
      await f.locator('#maps .tiles a', { hasText: 'Vael Ardith' }).click()
      await f.locator('.map-view.on select[data-when]').selectOption({ index: 1 })
      await f.screenshot({ path: join(SHOTS, '4-a-map-in-the-past.png') })
      await f.locator('#nav').getByRole('link', { name: /^Stories/ }).click()
      await f.locator('#stories a').first().click()
      await f.screenshot({ path: join(SHOTS, '6-a-story.png') })
    }
    // It asked the network for nothing, and nothing went wrong (its policy blocked nothing of its own).
    expect(file.asked).toEqual([])
    expect(file.errors).toEqual([])
  } finally {
    await file.close()
  }

  // On a phone-sized screen the menu is a drawer, and the page doesn't scroll sideways.
  const small = await openFile(browser, path, { width: 390, height: 844 })
  try {
    const f = small.page
    await expect(f.locator('#nav')).not.toBeInViewport()
    await f.getByRole('button', { name: 'Menu' }).click()
    await expect(f.locator('#nav')).toBeInViewport()
    await f.locator('#nav').getByRole('link', { name: 'Timeline' }).click()
    await expect(f.locator('#nav')).not.toBeInViewport()
    // On a phone the timeline opens as the list; the line is one tap away and scrolls inside its own box.
    await expect(f.locator('#timeline .events li').first()).toBeVisible()
    await expect(f.locator('#timeline .tl-frame')).toBeHidden()
    await f.locator('#timeline').getByRole('button', { name: 'Line' }).click()
    await expect(f.locator('#timeline .tl-ev').first()).toBeVisible()
    expect(await f.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
    if (SHOTS) await f.screenshot({ path: join(SHOTS, '5-phone.png') })
    expect(small.errors).toEqual([])
  } finally {
    await small.close()
  }
})

test('text typed into a page can’t run anything in the file', async ({ page, world, browser }) => {
  test.setTimeout(180_000)
  const { getRecord, patchRecord, putBack } = await import('./lib/records')
  // A place players can see that session 1 features.
  const first = world.session(1)
  const featured = (first as unknown as { entityIds: string[] }).entityIds
  const target = world.playerPages.find((e) => e.type === 'location' && featured.includes(e.id))!
  await open(page, `/w/${world.slug}`)
  const before = await getRecord(page, 'entities', target.id)
  await patchRecord(page, 'entities', target.id, {
    body: `${target.body}\n\n<img src="x" onerror="window.hacked = 1">\n\n<script>window.hacked = 2</script>\n\n<a href="javascript:window.hacked = 3">tap me</a>\n\n<style>body{display:none}</style>`,
  })
  // A session revealed to players, with a recap that keeps something back.
  const session = await patchRecord(page, 'sessions', first.id, { visibility: 'players', recap: `The company was paid at last, in [[${target.name}]].\n\n:::gm\nThe paymaster skimmed a tenth of it.\n:::` })
  try {
    const { html, path } = await saveFile(page, world, 'players', false)
    expect(html.match(/<script/g)?.length).toBe(1)
    expect(html).not.toContain('onerror')
    expect(html).not.toContain('javascript:')
    const file = await openFile(browser, path)
    try {
      await file.page.locator('#q').fill(target.name)
      await file.page.locator('#q').press('Enter')
      await expect(file.page.locator('.view.on h1')).toContainText(target.name)
      expect(await file.page.evaluate(() => (window as unknown as { hacked?: number }).hacked)).toBeUndefined()
      // The story so far: the revealed session's recap with its link, without the passage kept back or the GM's plan.
      await file.page.locator('#nav').getByRole('link', { name: 'The story so far' }).click()
      const told = file.page.locator('#sessions .session')
      await expect(told).toHaveCount(1)
      await expect(told.locator('h3')).toHaveText(`#1 ${first.title}`)
      await expect(told).toContainText('The company was paid at last')
      await expect(told).not.toContainText('skimmed')
      expect(html).not.toContain('skimmed')
      await told.locator('.prose a.wikilink').click()
      await expect(file.page.locator('.view.on h1')).toContainText(target.name)
      // That page says which session it turned up in.
      await expect(file.page.locator('.view.on').getByRole('link', { name: `#1 ${first.title}` })).toBeVisible()
      // Without pictures the file is small and asks for none.
      expect(html.length).toBeLessThan(6 * 1024 * 1024)
      expect(html.replace(/@font-face[^}]+}/g, '').match(DATA_URL) ?? []).toEqual([])
    } finally {
      await file.close()
    }
  } finally {
    await putBack(page, 'entities', [[target.id, before]])
    await putBack(page, 'sessions', [[first.id, session]])
  }
})

test('the “Everything” copy holds the secrets, marked, and says it isn’t for passing on', async ({ page, world, browser }) => {
  test.setTimeout(180_000)
  const { html, path, name, said } = await saveFile(page, world, 'everything', false)
  expect(name).toMatch(/^Vael_Ardith-everything-/)
  expect(html).toContain('class="detail-heading"')
  expect(said).toContain('don’t pass it on')
  // The check can catch secrets: this copy is full of them.
  const secrets = secretsOf(world.dump)
  expect(leaksIn(letters(html).replace(/<[^>]+>/g, ''), secrets).length).toBeGreaterThan(50)
  const file = await openFile(browser, path)
  try {
    const f = file.page
    await expect(f.locator('.whole-note')).toContainText('Don’t pass it on')
    const hiddenPage = world.dump.entities.find((e) => e.visibility === 'gm' && !e.template && e.gmNotes.trim())!
    await f.locator('#q').fill(hiddenPage.name)
    await f.locator('#q').press('Enter')
    const view = f.locator('.view.on')
    await expect(view.locator('h1')).toContainText(hiddenPage.name)
    await expect(view.locator('h1 .private-mark')).toHaveText('GM only')
    await expect(view.locator('section.secret .secret-label').last()).toHaveText('GM notes')
    // The owner's copy has the whole story: the private chapter too, marked.
    await f.locator('#nav').getByRole('link', { name: /^Stories/ }).click()
    await f.locator('#stories').getByRole('link', { name: TEST_STORY.name }).click()
    const hiddenChapter = f.locator('.story-view.on .chapter', { hasText: 'The Unwritten Ledger Chapter' })
    await expect(hiddenChapter.locator('h2 .private-mark')).toHaveText('GM only')
    await expect(f.locator('.story-view.on .chapter').first().locator('.secret')).toContainText('paymaster')
    expect(file.asked).toEqual([])
    expect(file.errors).toEqual([])
  } finally {
    await file.close()
  }
})

test('a worldbuilding world saves a public copy: People, no story, Private and Public wording', async ({ page, world, browser }) => {
  test.setTimeout(180_000)
  const { patchRecord, putBack } = await import('./lib/records')
  await open(page, `/w/${world.slug}`)
  const before = await patchRecord(page, 'worlds', world.id, { hideGame: true })
  try {
    const { html, path, name, said } = await saveFile(page, world, 'public', false)
    expect(name).toMatch(/^Vael_Ardith-wiki-/)
    expect(said).toContain('Left out because they’re Private')
    const file = await openFile(browser, path)
    try {
      const nav = file.page.locator('#nav')
      await expect(nav.getByRole('link', { name: /^People/ })).toBeVisible()
      await expect(nav.getByRole('link', { name: /NPCs/ })).toHaveCount(0)
      await expect(nav.getByRole('link', { name: 'The story so far' })).toHaveCount(0)
      expect(leaksIn(await allText(file.page), secretsOf(world.dump))).toEqual([])
      expect(html).not.toContain('GM only')
      expect(file.errors).toEqual([])
    } finally {
      await file.close()
    }
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('the file wears the look the GM gave the world: before its script, with the button to the other side, and High contrast for a device that asks', async ({ page, world, browser }) => {
  test.setTimeout(180_000)
  const { patchRecord, putBack } = await import('./lib/records')
  await open(page, `/w/${world.slug}`)
  const before = await patchRecord(page, 'worlds', world.id, { look: 'moonlit' })
  try {
    const { html, path } = await saveFile(page, world, 'players', false)
    expect(html).toContain('data-dark="moonlit" data-light="parchment" data-opens="dark"')
    // (Playwright's own browser is a device in light mode: the world's look comes first.)
    const file = await openFile(browser, path)
    const f = file.page
    const look = () => f.evaluate(() => document.documentElement.getAttribute('data-theme'))
    try {
      await f.evaluate(() => localStorage.removeItem('warded-wiki-theme'))
      await f.reload()
      expect(await look()).toBe('moonlit')
      const button = f.getByRole('button', { name: 'Light or dark' })
      await button.click()
      expect(await look()).toBe('parchment')
      await f.reload()
      expect(await look()).toBe('parchment')
      await button.click()
      expect(await look()).toBe('moonlit')
      await f.evaluate(() => localStorage.removeItem('warded-wiki-theme'))
      for (const [colorScheme, want] of [['dark', 'contrast'], ['light', 'contrast-light']] as const) {
        await f.emulateMedia({ colorScheme, contrast: 'more' })
        await f.reload()
        expect(await look()).toBe(want)
      }
      expect(file.errors).toEqual([])
      expect(file.asked).toEqual([])
    } finally {
      await file.close()
    }
    // With scripts off, the page itself wears it.
    const context = await browser.newContext({ offline: true, javaScriptEnabled: false, colorScheme: 'light' })
    try {
      const still = await context.newPage()
      await still.goto(pathToFileURL(path).href)
      await expect(still.locator('html')).toHaveCSS('color-scheme', 'dark')
    } finally {
      await context.close()
    }
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('Ready to publish? in a worldbuilding world: nothing ticked to start, one review, one Undo (WORLDBUILDING-3)', async ({ page, world }) => {
  const { patchRecord, putBack } = await import('./lib/records')
  await open(page, `/w/${world.slug}`)
  const before = await patchRecord(page, 'worlds', world.id, { hideGame: true })
  try {
    await open(page, `/w/${world.slug}/settings?tab=data&at=ready-to-publish`)
    const panel = page.locator('#settings-ready-to-publish')
    await expect(panel).toContainText('Ready to publish?')
    await expect(panel).toContainText(/Right now readers get \d+ pages?, \d+ maps? with \d+ pins?/)
    const still = (await panel.locator('p.small').first().innerText()).replace(/^.*Still Private: /, '')
    await panel.getByRole('button', { name: 'Choose what to make Public…' }).click()
    expect(await panel.locator('input[type=checkbox]').count()).toBeGreaterThan(0)
    expect(await panel.locator('input[type=checkbox]:checked').count()).toBe(0)
    await expect(panel.getByRole('button', { name: 'Tick something to make Public' })).toBeDisabled()
    // A kind of page that is open: tick one, review, make it public.
    await panel.locator('details[open]').first().getByRole('checkbox').first().check({ timeout: 10_000 })
    await panel.getByRole('button', { name: 'Review and make 1 thing public…' }).click({ timeout: 10_000 })
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('Make 1 thing public?')
    await dialog.getByRole('button', { name: 'Make them public' }).click()
    await expect(page.getByText('Made 1 thing public.')).toBeVisible()
    await expect(panel.locator('p.small').first()).not.toContainText(`Still Private: ${still}`)
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(panel.locator('p.small').first()).toContainText(`Still Private: ${still}`)
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('a map’s Private chip by its name makes it Public through the review, and back with Undo (WORLDBUILDING-13)', async ({ page, world }) => {
  const { patchRecord, putBack } = await import('./lib/records')
  const map = world.dump.maps.find((m) => m.visibility === 'gm')!
  await open(page, `/w/${world.slug}`)
  const before = await patchRecord(page, 'worlds', world.id, { hideGame: true })
  try {
    await open(page, `/w/${world.slug}/maps/${map.id}`)
    const chip = page.locator('.map-toolbar .vis-control')
    await expect(chip).toContainText('Private')
    await chip.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText(`Make the map “${map.name}” public?`)
    await dialog.getByRole('button', { name: 'Make it public' }).click()
    await expect(chip).toContainText('Public')
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(chip).toContainText('Private')
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})
