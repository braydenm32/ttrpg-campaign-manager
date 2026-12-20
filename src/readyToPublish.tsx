import { useState, type ReactNode } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Eye } from "@phosphor-icons/react";
import {
  db,
  isStoryPage,
  saveEntity,
  typeLabel,
  type Entity,
  type Pin,
  type Relation,
  type World,
} from "./db";
import { Help } from "./help";
import { Ico } from "./icons";
import { TickBox, TickGroup } from "./playersWillSee";
import { pagesReveal, useReview } from "./reveal";
import { secretNames } from "./SecretNamesWarning";
import { isStory } from "./story";
import { publishable, publishNow, tieId } from "./publishGaps";
import { toast } from "./undo";

/**
 * “Ready to publish?” (the owner's answer 21a, WORLDBUILDING-3): in a worldbuilding world, beside the
 * wiki link and the one web page, what a reader would get now, the gaps that make a published world
 * look broken (a Public map whose pins are all Private, Public pages whose ties are Private, a Public
 * story with Private chapters), and one pass that makes the ticked things Public through the same
 * review a page gets, with one Undo. Nothing is ticked to start with: a pin's label or a tie's note
 * can be a secret of its own, so each goes out only when the owner ticks it.
 */

const count = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

export function ReadyToPublish({
  world,
  anchor,
}: {
  world: World;
  anchor?: boolean;
}) {
  const data = useLiveQuery(async () => {
    const [entities, maps, pins] = await Promise.all([
      db.entities.where({ worldId: world.id }).toArray(),
      db.maps.where({ worldId: world.id }).toArray(),
      db.pins.where({ worldId: world.id }).toArray(),
    ]);
    const real = entities.filter((e) => !e.template);
    return {
      pages: real.filter((e) => !isStoryPage(e)),
      stories: real.filter((e) => isStoryPage(e)),
      maps,
      pins,
    };
  }, [world.id]);
  const { ask, dialog } = useReview();
  const [open, setOpen] = useState(false);
  const [ticks, setTicks] = useState<Set<string>>(new Set());
  if (!data) return null;
  const flip = (ids: string[], on: boolean) => {
    const next = new Set(ticks);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    setTicks(next);
  };
  const now = publishNow(data);
  // The lists follow the ticks: tick a map and its pins are offered, tick a page and its ties are.
  const after = publishNow(data, ticks);
  const pageName = new Map(data.pages.map((e) => [e.id, e.name]));
  const privatePages = data.pages.filter((e) => e.visibility !== "players");
  const privateMaps = data.maps.filter((m) => m.visibility !== "players");
  const privateStories = data.stories.filter(
    (e) => isStory(e) && e.visibility !== "players",
  );
  const groups = new Map<string, Entity[]>();
  for (const e of privatePages) {
    const kind = typeLabel(e, world).many;
    groups.set(kind, [...(groups.get(kind) ?? []), e]);
  }
  const pinName = (p: Pin) =>
    p.label.trim() ||
    (p.entityId && pageName.get(p.entityId)) ||
    (p.kind === "line" ? "A line" : p.kind === "region" ? "A region" : "A pin");
  const tieName = (t: { from: Entity; r: Relation }) => (
    <>
      {t.from.name} <span className="muted">{t.r.kind || "is tied to"}</span>{" "}
      {pageName.get(t.r.to)}
    </>
  );

  // What the ticks would do (only what is still Private and still offered counts).
  const pickPages = privatePages.filter((e) => ticks.has(e.id));
  const pickMaps = privateMaps.filter((m) => ticks.has(m.id));
  const pickStories = privateStories.filter((e) => ticks.has(e.id));
  const pickChapters = after.privateChapters
    .flatMap((x) => x.chapters)
    .filter((c) => ticks.has(c.id));
  const pickPins = after.privatePins
    .flatMap((x) => x.pins)
    .filter((p) => ticks.has(p.id));
  const pickTies = after.privateTies.filter((t) =>
    ticks.has(tieId(t.from.id, t.r)),
  );
  const total =
    pickPages.length +
    pickMaps.length +
    pickStories.length +
    pickChapters.length +
    pickPins.length +
    pickTies.length;

  const tickGap = (ids: string[]) => {
    if (ids.length) flip(ids, true);
    setOpen(true);
  };

  const publish = async () => {
    const entities = [...pickPages, ...pickStories, ...pickChapters];
    const r = pagesReveal(entities, [...data.pages, ...data.stories]);
    // Names of Private pages in a pin's words or a tie's note, read as they will be once the ticked pages are Public.
    const soon = data.pages.map((e) =>
      ticks.has(e.id) ? { ...e, visibility: "players" as const } : e,
    );
    const named = secretNames(
      [
        ...pickPins.flatMap((p) => [p.label, p.note]),
        ...pickTies.map((t) => t.r.note),
      ],
      soon,
    ).filter((n) => !entities.some((e) => e.name === n));
    const see: ReactNode[] = [
      ...(entities.length === 1
        ? [
            <>
              <strong>{entities[0].name}</strong>: {r.see.join("; ")}
            </>,
          ]
        : r.see),
      ...pickMaps.map((m) => (
        <>
          <strong>{m.name}</strong> (map): its picture
          {m.fog?.on ? ", under the fog" : ""}, and its Public pins
        </>
      )),
      ...after.privatePins
        .map((x) => ({
          map: x.map,
          pins: x.pins.filter((p) => ticks.has(p.id)),
        }))
        .filter((x) => x.pins.length)
        .map((x) => (
          <>
            {count(x.pins.length, "pin")} on <strong>{x.map.name}</strong>, with{" "}
            {x.pins.length === 1
              ? "its name and note"
              : "their names and notes"}
            {x.map.fog?.on ? " (only those you’ve uncovered)" : ""}:{" "}
            {x.pins.map(pinName).join(", ")}
          </>
        )),
      ...(pickTies.length
        ? [
            <>
              {count(pickTies.length, "relationship")} between Public pages,
              with {pickTies.length === 1 ? "its note" : "their notes"}
            </>,
          ]
        : []),
    ];
    const warn = [
      r.warn,
      named.length
        ? `These Private pages are named in a pin or a relationship’s note, so readers will read their names: ${named.join(", ")}.`
        : undefined,
    ]
      .filter(Boolean)
      .join(" ");
    const ok = await ask({
      title: `Make ${count(total, "thing")} public?`,
      see,
      kept: r.kept,
      warn: warn || undefined,
      confirm: "Make them public",
    });
    if (ok !== "ok") return;
    // Each page once: its own visibility and the ties written on it.
    const tiesOn = new Map<string, Set<string>>();
    for (const t of pickTies)
      tiesOn.set(
        t.from.id,
        new Set([...(tiesOn.get(t.from.id) ?? []), t.r.id]),
      );
    const shownIds = new Set(entities.map((e) => e.id));
    const before: {
      id: string;
      visibility?: Entity["visibility"];
      revealAt?: number;
      ties: string[];
    }[] = [];
    for (const id of new Set([...shownIds, ...tiesOn.keys()])) {
      const fresh = await db.entities.get(id);
      if (!fresh) continue;
      const show = shownIds.has(id) && fresh.visibility !== "players";
      const tieIds = tiesOn.get(id) ?? new Set<string>();
      const flipTies = (fresh.relations ?? [])
        .filter((x) => tieIds.has(x.id) && !x.known)
        .map((x) => x.id);
      if (!show && !flipTies.length) continue;
      before.push({
        id,
        ...(show
          ? { visibility: fresh.visibility, revealAt: fresh.revealAt }
          : {}),
        ties: flipTies,
      });
      await saveEntity({
        ...fresh,
        ...(show
          ? { visibility: "players" as const, revealAt: undefined }
          : {}),
        ...(flipTies.length
          ? {
              relations: (fresh.relations ?? []).map((x) =>
                flipTies.includes(x.id) ? { ...x, known: true } : x,
              ),
            }
          : {}),
        updatedAt: Date.now(),
      });
    }
    const mapIds = pickMaps.map((m) => m.id);
    const pinIds = pickPins.map((p) => p.id);
    await db.transaction("rw", db.maps, db.pins, async () => {
      for (const id of mapIds)
        await db.maps.update(id, { visibility: "players" });
      for (const id of pinIds)
        await db.pins.update(id, { visibility: "players" });
    });
    setTicks(new Set());
    setOpen(false);
    toast(`Made ${count(total, "thing")} public.`, async () => {
      for (const b of before) {
        const fresh = await db.entities.get(b.id);
        if (!fresh) continue;
        await db.entities.update(b.id, {
          ...(b.visibility
            ? { visibility: b.visibility, revealAt: b.revealAt }
            : {}),
          ...(b.ties.length
            ? {
                relations: (fresh.relations ?? []).map((x) =>
                  b.ties.includes(x.id) ? { ...x, known: undefined } : x,
                ),
              }
            : {}),
          updatedAt: Date.now(),
        });
      }
      await db.transaction("rw", db.maps, db.pins, async () => {
        for (const id of mapIds) await db.maps.update(id, { visibility: "gm" });
        for (const id of pinIds) await db.pins.update(id, { visibility: "gm" });
      });
    });
  };

  const gaps: ReactNode[] = [
    ...now.privatePins.map((x) => (
      <>
        The map “{x.map.name}” is Public but{" "}
        {x.pins.length ===
        data.pins.filter((p) => p.mapId === x.map.id && publishable(p)).length
          ? x.pins.length === 1
            ? "its pin"
            : `its ${x.pins.length} pins`
          : `${x.pins.length} of its pins`}{" "}
        {x.pins.length === 1 ? "is" : "are"} Private.{" "}
        <button
          type="button"
          className="link small"
          onClick={() => tickGap(x.pins.map((p) => p.id))}
        >
          Pick which…
        </button>
      </>
    )),
    ...(now.privateTies.length
      ? [
          <>
            {count(now.privateTies.length, "relationship")} between Public pages{" "}
            {now.privateTies.length === 1 ? "is" : "are"} Private, so readers
            see those pages without{" "}
            {now.privateTies.length === 1 ? "it" : "them"}.{" "}
            <button
              type="button"
              className="link small"
              onClick={() => tickGap([])}
            >
              Pick which…
            </button>
          </>,
        ]
      : []),
    ...now.privateChapters.map((x) => (
      <>
        The story “{x.story.name}” is Public but{" "}
        {count(x.chapters.length, "chapter")} of it{" "}
        {x.chapters.length === 1 ? "is" : "are"} Private.{" "}
        <button
          type="button"
          className="link small"
          onClick={() => tickGap([])}
        >
          Pick which…
        </button>
      </>
    )),
  ];
  const privateAny =
    privatePages.length +
      privateMaps.length +
      privateStories.length +
      now.privatePins.length +
      now.privateTies.length +
      now.privateChapters.length >
    0;

  return (
    <div
      className="players-will-see ready-to-publish"
      {...(anchor ? { id: "settings-ready-to-publish" } : {})}
    >
      <strong>
        Ready to publish? <Help topic="readyToPublish" />
      </strong>
      <p className="small">
        Right now readers get {count(now.pages, "page")},{" "}
        {count(now.maps, "map")} with {count(now.pins, "pin")},{" "}
        {count(now.ties, "relationship")} and{" "}
        {count(now.stories, "story", "stories")}
        {now.stories ? ` with ${count(now.chapters, "chapter")}` : ""}. Still
        Private:{" "}
        {[
          privatePages.length && count(privatePages.length, "page"),
          privateMaps.length && count(privateMaps.length, "map"),
          privateStories.length &&
            count(privateStories.length, "story", "stories"),
        ]
          .filter(Boolean)
          .join(", ") || "nothing"}
        .
      </p>
      {gaps.length > 0 && (
        <ul className="notice small ready-gaps">
          {gaps.map((g, i) => (
            <li key={i}>{g}</li>
          ))}
        </ul>
      )}
      {privateAny && (
        <button
          type="button"
          className="small"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Ico as={Eye} /> {open ? "Close" : "Choose what to make Public…"}
        </button>
      )}
      {open && (
        <div className="players-will-see-pick">
          <p className="muted small">
            Nothing here is ticked for you: a pin’s name or a relationship’s
            note can be a secret of its own. Tick what readers should have; you
            see exactly what goes out before anything changes, and one Undo puts
            it all back.
          </p>
          {[...groups].map(([kind, list]) => (
            <TickGroup
              key={kind}
              title={kind}
              items={list}
              ticks={ticks}
              flip={flip}
            />
          ))}
          {privateMaps.length > 0 && (
            <TickGroup
              title="Maps"
              items={privateMaps}
              ticks={ticks}
              flip={flip}
            />
          )}
          {after.privatePins.map((x) => (
            <TickGroup
              key={x.map.id}
              title={<>Pins on “{x.map.name}”</>}
              items={x.pins.map((p) => ({ id: p.id, name: pinName(p) }))}
              ticks={ticks}
              flip={flip}
            />
          ))}
          {after.privateTies.length > 0 && (
            <TickGroup
              title="Relationships between Public pages"
              items={after.privateTies.map((t) => ({
                id: tieId(t.from.id, t.r),
                name: tieName(t),
              }))}
              ticks={ticks}
              flip={flip}
            />
          )}
          {privateStories.length > 0 && (
            <fieldset>
              <legend>Stories</legend>
              {privateStories.map((e) => (
                <TickBox
                  key={e.id}
                  id={e.id}
                  name={e.name}
                  ticks={ticks}
                  flip={flip}
                />
              ))}
            </fieldset>
          )}
          {after.privateChapters.map((x) => (
            <TickGroup
              key={x.story.id}
              title={<>Chapters of “{x.story.name}”</>}
              items={x.chapters}
              ticks={ticks}
              flip={flip}
            />
          ))}
          <button
            type="button"
            className="primary small"
            disabled={!total}
            onClick={() => void publish()}
          >
            <Ico as={Eye} />{" "}
            {total
              ? `Review and make ${count(total, "thing")} public…`
              : "Tick something to make Public"}
          </button>
        </div>
      )}
      {dialog}
    </div>
  );
}
