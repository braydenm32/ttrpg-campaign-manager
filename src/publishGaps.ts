import type { Entity, Pin, Relation, WorldMap } from "./db";
import { isChapter, isStory } from "./story";

/**
 * The sums behind “Ready to publish?” (src/readyToPublish.tsx): what a reader of a worldbuilding
 * world's wiki link or one web page gets now, and the gaps (a Public map's Private pins, Private
 * relationships between Public pages, a Public story's Private chapters). They count as the public
 * copy keeps things (src/export/publicCopy.ts): a relationship only when it is marked Public and both
 * its pages are, a chapter only with its story, a pin only on a Public map.
 */

/** The pins a reader could get: not a token, the party marker or a hexcrawl's key note (always Private). */
export const publishable = (p: Pin) =>
  !p.token && !p.party && p.category !== "Hex key";

export const tieId = (from: string, r: Relation) => `tie:${from}:${r.id}`;

export interface PublishState {
  pages: Entity[];
  stories: Entity[];
  maps: WorldMap[];
  pins: Pin[];
}

/** What readers get now and where the gaps are, given the ids about to become Public (`also`). */
export function publishNow(
  { pages, stories, maps, pins }: PublishState,
  also: Set<string> = new Set(),
) {
  const pub = (x: { id: string; visibility: string }) =>
    x.visibility === "players" || also.has(x.id);
  const pubIds = new Set(pages.filter(pub).map((e) => e.id));
  const pubMaps = maps.filter(pub);
  const pubMapIds = new Set(pubMaps.map((m) => m.id));
  const mapPins = pins.filter((p) => publishable(p) && pubMapIds.has(p.mapId));
  const ties = pages
    .filter((e) => pubIds.has(e.id))
    .flatMap((e) =>
      (e.relations ?? [])
        .filter((r) => r.to !== e.id && pubIds.has(r.to))
        .map((r) => ({ from: e, r })),
    );
  const pubStories = stories.filter((e) => isStory(e) && pub(e));
  const pubStoryIds = new Set(pubStories.map((e) => e.id));
  const chapters = stories.filter(
    (e) => isChapter(e) && !!e.parentId && pubStoryIds.has(e.parentId),
  );
  return {
    pages: pubIds.size,
    maps: pubMaps.length,
    pins: mapPins.filter((p) => p.visibility === "players").length,
    ties: ties.filter((t) => t.r.known).length,
    stories: pubStories.length,
    chapters: chapters.filter((c) => c.visibility === "players").length,
    /** Per Public map, its Private pins. */
    privatePins: pubMaps
      .map((m) => ({
        map: m,
        pins: mapPins.filter(
          (p) => p.mapId === m.id && p.visibility !== "players",
        ),
      }))
      .filter((x) => x.pins.length),
    /** Ties between two Public pages that readers don't get. */
    privateTies: ties.filter((t) => !t.r.known),
    /** Per Public story, its Private chapters. */
    privateChapters: pubStories
      .map((s) => ({
        story: s,
        chapters: chapters.filter(
          (c) => c.parentId === s.id && c.visibility !== "players",
        ),
      }))
      .filter((x) => x.chapters.length),
  };
}
