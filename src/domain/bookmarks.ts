import type { ReadingIndex, ReadingPosition, ReadingSection } from "./progress";

export interface BookmarkTarget {
  editionId: string;
  sectionId: string;
  title: string;
  excerpt: string;
  position: ReadingPosition;
}

interface BookmarkStamp {
  id: string;
  deviceId: string;
  clock: number;
}

export type Bookmark = BookmarkTarget &
  BookmarkStamp & {
    deleted: false;
    portable?: true;
  };

export type BookmarkRecord = Bookmark | (BookmarkStamp & { deleted: true });

const maxSnapshotBytes = 700_000;
const maxRecords = 4_096;
export const maxBookmarkClock = 2 ** 48;
const maxIdentifierLength = 2_048;
export const bookmarkTitleLength = 240;
export const bookmarkExcerptLength = 200;
const generatedSection = /^(section-[a-z\d]{14})(?:-\d+)?$/u;
const generatedBlock =
  /^(section-(?:[a-z\d]{14}(?:-\d+)?|prelude)-block-[a-z\d]{14})(?:-\d+)?$/u;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function invalidSnapshot(): never {
  throw new Error("Données de signets invalides ou trop volumineuses.");
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    invalidSnapshot();
  return value as Record<string, unknown>;
}

function boundedText(value: unknown, max: number, required = false): string {
  if (typeof value !== "string" || value.length > max || (required && !value))
    invalidSnapshot();
  return value;
}

function identifier(value: unknown, max = maxIdentifierLength) {
  return boundedText(value, max, true);
}

function readStamp(record: Record<string, unknown>): BookmarkStamp {
  const id = identifier(record.id, 64);
  const deviceId = identifier(record.deviceId, 128);
  const { clock } = record;
  if (
    !/^[a-f0-9]{64}$/u.test(id) ||
    typeof clock !== "number" ||
    !Number.isSafeInteger(clock) ||
    clock < 1 ||
    clock > maxBookmarkClock
  )
    invalidSnapshot();
  return { id, deviceId, clock };
}

export function readBookmarkTarget(value: unknown): BookmarkTarget {
  const data = asRecord(value);
  const { fragmentId, blockId, anchor } = asRecord(data.position);
  if (anchor !== undefined) invalidSnapshot();
  return {
    editionId: identifier(data.editionId),
    sectionId: identifier(data.sectionId),
    title: boundedText(data.title, bookmarkTitleLength),
    excerpt: boundedText(data.excerpt, bookmarkExcerptLength),
    position: {
      fragmentId: identifier(fragmentId),
      ...(blockId === undefined ? {} : { blockId: identifier(blockId) }),
    },
  };
}

function readBookmarkRecord(value: unknown): BookmarkRecord {
  const data = asRecord(value);
  const stamp = readStamp(data);
  if (data.deleted === true) return { ...stamp, deleted: true };
  if (
    data.deleted !== false ||
    (data.portable !== undefined && data.portable !== true)
  )
    invalidSnapshot();
  const target = readBookmarkTarget(data);
  return {
    ...stamp,
    ...target,
    deleted: false,
    ...(data.portable === true ? { portable: true } : {}),
  };
}

function compareText(left: string, right: string) {
  return left === right ? 0 : left < right ? -1 : 1;
}

function bookmarkPayload(bookmark: BookmarkRecord) {
  if (bookmark.deleted) return "";
  const { editionId, sectionId, title, excerpt, portable, position } = bookmark;
  return JSON.stringify([
    editionId,
    sectionId,
    position.fragmentId,
    position.blockId,
    title,
    excerpt,
    portable,
  ]);
}

function compareUpdates(left: BookmarkRecord, right: BookmarkRecord) {
  return (
    left.clock - right.clock ||
    Number(left.deleted) - Number(right.deleted) ||
    compareText(left.deviceId, right.deviceId) ||
    compareText(bookmarkPayload(left), bookmarkPayload(right))
  );
}

export function mergeBookmarkRecords(
  current: readonly BookmarkRecord[],
  incoming: readonly BookmarkRecord[],
): BookmarkRecord[] {
  const merged = new Map(current.map((entry) => [entry.id, entry]));
  for (const entry of incoming) {
    const previous = merged.get(entry.id);
    if (!previous || compareUpdates(entry, previous) > 0)
      merged.set(entry.id, entry);
    if (merged.size > maxRecords) invalidSnapshot();
  }
  return [...merged.values()].sort((left, right) =>
    compareText(left.id, right.id),
  );
}

function readBookmarkRecords(value: unknown) {
  if (!Array.isArray(value) || value.length > maxRecords) invalidSnapshot();
  const records = (value as unknown[]).map(readBookmarkRecord);
  if (new Set(records.map(({ id }) => id)).size !== records.length)
    invalidSnapshot();
  return records.sort((left, right) => compareText(left.id, right.id));
}

export function readBookmarkSnapshot(value: unknown, workId: string) {
  const data = asRecord(value);
  if (data.schemaVersion !== 1 || identifier(data.workId) !== workId)
    invalidSnapshot();
  const records = readBookmarkRecords(data.records);
  snapshotBytes({ schemaVersion: 1, workId, records });
  return records;
}

function canonicalSnapshot(workId: string, records: readonly BookmarkRecord[]) {
  return {
    schemaVersion: 1,
    workId: identifier(workId),
    records: readBookmarkRecords(records),
  };
}

function snapshotBytes(value: ReturnType<typeof canonicalSnapshot>) {
  const bytes = encoder.encode(JSON.stringify(value));
  if (bytes.byteLength > maxSnapshotBytes) invalidSnapshot();
  return bytes;
}

export function bookmarkSnapshot(
  workId: string,
  records: readonly BookmarkRecord[],
) {
  const snapshot = canonicalSnapshot(workId, records);
  snapshotBytes(snapshot);
  return snapshot;
}

export function encodeBookmarkSnapshot(
  workId: string,
  records: readonly BookmarkRecord[],
) {
  return snapshotBytes(canonicalSnapshot(workId, records));
}

export function decodeBookmarkSnapshot(bytes: Uint8Array, workId: string) {
  if (bytes.byteLength > maxSnapshotBytes) invalidSnapshot();
  let value: unknown;
  try {
    value = JSON.parse(decoder.decode(bytes)) as unknown;
  } catch {
    invalidSnapshot();
  }
  return readBookmarkSnapshot(value, workId);
}

interface SectionIndex {
  sections: ReadonlyMap<string, ReadingSection>;
  ambiguous: ReadonlySet<string>;
}

const byIndex = new WeakMap<ReadingIndex, SectionIndex>();

function sectionBase(id: string) {
  return generatedSection.exec(id)?.[1] ?? id;
}

function getSections(index: ReadingIndex) {
  const cached = byIndex.get(index);
  if (cached) return cached;
  const sections = new Map(
    index.sections.map((section) => [section.id, section]),
  );
  const visited = new Set<string>();
  const ambiguous = new Set<string>();
  for (const id of sections.keys()) {
    const base = sectionBase(id);
    if (visited.has(base)) ambiguous.add(base);
    visited.add(base);
  }
  const prepared = { sections, ambiguous };
  byIndex.set(index, prepared);
  return prepared;
}

function units(index: ReadingIndex, fragmentId: string) {
  return Object.hasOwn(index.fragments, fragmentId)
    ? (index.fragments[fragmentId] ?? [])
    : [];
}

function uniqueSectionPath(section: ReadingSection, index: SectionIndex) {
  const visited = new Set<string>();
  let current = section;
  for (;;) {
    if (visited.has(current.id) || index.ambiguous.has(sectionBase(current.id)))
      return false;
    visited.add(current.id);
    if (current.parentId === null) return true;
    const parent = index.sections.get(current.parentId);
    if (!parent) return false;
    current = parent;
  }
}

function stableFragment(
  index: ReadingIndex,
  section: ReadingSection,
  blockId: string,
) {
  const base = generatedBlock.exec(blockId)?.[1];
  if (!base || base !== blockId) return;
  let match: string | undefined;
  for (const fragment of section.fragmentIds) {
    for (const { id } of units(index, fragment)) {
      if (generatedBlock.exec(id)?.[1] !== base) continue;
      if (match !== undefined || id !== blockId) return;
      match = fragment;
    }
  }
  return match;
}

export function bookmarkLocation(target: BookmarkTarget, index: ReadingIndex) {
  const { fragmentId, blockId } = target.position;
  const section = getSections(index).sections.get(target.sectionId);
  if (!section?.fragmentIds.includes(fragmentId)) return;
  if (blockId && !units(index, fragmentId).some(({ id }) => id === blockId))
    return;
  return target.position;
}

export function canMoveBookmark(target: BookmarkTarget, index: ReadingIndex) {
  const { blockId, fragmentId } = target.position;
  const sections = getSections(index);
  const section = sections.sections.get(target.sectionId);
  return Boolean(
    blockId &&
    section &&
    uniqueSectionPath(section, sections) &&
    stableFragment(index, section, blockId) === fragmentId,
  );
}

export function resolveBookmark(
  bookmark: Bookmark,
  editionId: string,
  index: ReadingIndex,
) {
  if (bookmark.editionId === editionId)
    return bookmarkLocation(bookmark, index);
  const { blockId } = bookmark.position;
  if (!bookmark.portable || !blockId) return;
  const sections = getSections(index);
  const section = sections.sections.get(bookmark.sectionId);
  if (!section || !uniqueSectionPath(section, sections)) return;
  const fragmentId = stableFragment(index, section, blockId);
  return fragmentId ? { fragmentId, blockId } : undefined;
}
