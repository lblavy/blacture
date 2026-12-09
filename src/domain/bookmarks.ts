import type { ReadingIndex, ReadingPosition, ReadingSection } from "./progress";

interface BookmarkEndpoint {
  fragmentId: string;
  blockId: string;
  offset: number;
}

export interface BookmarkSelection {
  start: BookmarkEndpoint;
  end: BookmarkEndpoint;
  quote: string;
}

export interface BookmarkTarget {
  editionId: string;
  sectionId: string;
  title: string;
  excerpt: string;
  position: ReadingPosition;
  selection?: BookmarkSelection;
}

interface BookmarkRevision {
  deviceId: string;
  clock: number;
}

interface BookmarkStamp extends BookmarkRevision {
  id: string;
  generation?: number;
}

export interface BookmarkEdit {
  highlighted?: boolean;
  toReview?: boolean;
  note?: string;
}

const annotationFields = ["highlighted", "toReview", "note"] as const;
type AnnotationField = keyof BookmarkEdit;
type AnnotationUpdates = Partial<Record<AnnotationField, BookmarkRevision>>;

export type Bookmark = BookmarkTarget &
  BookmarkStamp & {
    deleted: false;
    portable?: true;
    annotationUpdates?: AnnotationUpdates;
  } & BookmarkEdit;

export type BookmarkRecord = Bookmark | (BookmarkStamp & { deleted: true });

const maxSnapshotBytes = 700_000;
const maxRecords = 4_096;
export const maxBookmarkClock = 2 ** 48;
const maxIdentifierLength = 2_048;
export const bookmarkTitleLength = 240;
export const bookmarkExcerptLength = 200;
export const bookmarkQuoteLength = 2_000;
export const bookmarkNoteLength = 500;
const maxBookmarkOffset = 2 ** 28;
const maxBookmarkFragments = 5;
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

function readRevision(record: Record<string, unknown>): BookmarkRevision {
  const deviceId = identifier(record.deviceId, 128);
  const { clock } = record;
  if (
    typeof clock !== "number" ||
    !Number.isSafeInteger(clock) ||
    clock < 1 ||
    clock > maxBookmarkClock
  )
    invalidSnapshot();
  return { deviceId, clock };
}

function readStamp(record: Record<string, unknown>): BookmarkStamp {
  const id = identifier(record.id, 64);
  if (!/^[a-f0-9]{64}$/u.test(id)) invalidSnapshot();
  const revision = readRevision(record);
  const { generation } = record;
  if (generation === undefined) return { id, ...revision };
  if (
    typeof generation !== "number" ||
    !Number.isSafeInteger(generation) ||
    generation < 1 ||
    generation > revision.clock
  )
    invalidSnapshot();
  return { id, ...revision, generation };
}

function readEndpoint(value: unknown): BookmarkEndpoint {
  const data = asRecord(value);
  const { offset } = data;
  if (
    typeof offset !== "number" ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset > maxBookmarkOffset
  )
    invalidSnapshot();
  return {
    fragmentId: identifier(data.fragmentId),
    blockId: identifier(data.blockId),
    offset,
  };
}

function readSelection(value: unknown, position: ReadingPosition) {
  const data = asRecord(value);
  const start = readEndpoint(data.start);
  const end = readEndpoint(data.end);
  if (
    start.fragmentId !== position.fragmentId ||
    start.blockId !== position.blockId
  )
    invalidSnapshot();
  if (start.blockId === end.blockId && end.offset <= start.offset)
    invalidSnapshot();
  const quote = boundedText(data.quote, bookmarkQuoteLength, true);
  if (!quote.trim()) invalidSnapshot();
  return { start, end, quote };
}

export function readBookmarkTarget(value: unknown): BookmarkTarget {
  const data = asRecord(value);
  const { fragmentId, blockId, anchor } = asRecord(data.position);
  if (anchor !== undefined) invalidSnapshot();
  const position = {
    fragmentId: identifier(fragmentId),
    ...(blockId === undefined ? {} : { blockId: identifier(blockId) }),
  };
  return {
    editionId: identifier(data.editionId),
    sectionId: identifier(data.sectionId),
    title: boundedText(data.title, bookmarkTitleLength),
    excerpt: boundedText(data.excerpt, bookmarkExcerptLength),
    position,
    ...(data.selection === undefined
      ? {}
      : { selection: readSelection(data.selection, position) }),
  };
}

export function readBookmarkEdit(value: unknown): BookmarkEdit {
  const { highlighted, toReview, note } = asRecord(value);
  if (highlighted !== undefined && typeof highlighted !== "boolean")
    invalidSnapshot();
  if (toReview !== undefined && typeof toReview !== "boolean")
    invalidSnapshot();
  return {
    ...(highlighted === undefined ? {} : { highlighted }),
    ...(toReview === undefined ? {} : { toReview }),
    ...(note === undefined
      ? {}
      : { note: boundedText(note, bookmarkNoteLength) }),
  };
}

function readAnnotationUpdates(
  value: unknown,
  edit: BookmarkEdit,
  clock: number,
) {
  if (value === undefined) return {};
  const data = asRecord(value);
  const annotationUpdates: AnnotationUpdates = {};
  for (const field of annotationFields) {
    if (data[field] === undefined) continue;
    const revision = readRevision(asRecord(data[field]));
    if (edit[field] === undefined || revision.clock > clock) invalidSnapshot();
    annotationUpdates[field] = revision;
  }
  return { annotationUpdates };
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
  const edit = readBookmarkEdit(data);
  if (edit.highlighted && !target.selection) invalidSnapshot();
  return {
    ...stamp,
    ...target,
    deleted: false,
    ...(data.portable === true ? { portable: true } : {}),
    ...edit,
    ...readAnnotationUpdates(data.annotationUpdates, edit, stamp.clock),
  };
}

function compareText(left: string, right: string) {
  return left === right ? 0 : left < right ? -1 : 1;
}

function bookmarkPayload(bookmark: BookmarkRecord) {
  if (bookmark.deleted) return "";
  const {
    editionId,
    sectionId,
    title,
    excerpt,
    portable,
    position,
    selection,
  } = bookmark;
  return JSON.stringify([
    editionId,
    sectionId,
    position.fragmentId,
    position.blockId,
    title,
    excerpt,
    portable,
    selection,
    annotationFields.map((field) => bookmark[field]),
  ]);
}

function compareRevisions(left: BookmarkRevision, right: BookmarkRevision) {
  return left.clock - right.clock || compareText(left.deviceId, right.deviceId);
}

function mergeAnnotationField<Field extends AnnotationField>(
  winner: Bookmark,
  other: Bookmark,
  field: Field,
) {
  const value = other[field];
  if (value === undefined) return;
  const revision = other.annotationUpdates?.[field] ?? other;
  if (winner[field] !== undefined) {
    const difference = compareRevisions(
      revision,
      winner.annotationUpdates?.[field] ?? winner,
    );
    if (
      difference < 0 ||
      (difference === 0 && String(value) <= String(winner[field]))
    )
      return;
  }
  return {
    value,
    revision: { clock: revision.clock, deviceId: revision.deviceId },
  };
}

function mergeRecord(previous: BookmarkRecord, incoming: BookmarkRecord) {
  const replace = compareUpdates(incoming, previous) > 0;
  const winner = replace ? incoming : previous;
  const other = replace ? previous : incoming;
  if (
    winner.deleted ||
    other.deleted ||
    bookmarkGeneration(winner) !== bookmarkGeneration(other)
  )
    return winner;
  let merged = winner;
  for (const field of annotationFields) {
    const update = mergeAnnotationField(winner, other, field);
    if (!update || (field === "highlighted" && !winner.selection)) continue;
    merged = {
      ...merged,
      [field]: update.value,
      annotationUpdates: {
        ...merged.annotationUpdates,
        [field]: update.revision,
      },
    };
  }
  return merged;
}

export function bookmarkGeneration(record: BookmarkRecord) {
  const copied = /^bookmark-([1-9]\d{0,14}):/u.exec(record.deviceId);
  const generation = copied ? Number(copied[1]) : record.clock;
  // An older client can republish the same revision using only its stamp.
  return record.generation ?? Math.min(record.clock, generation);
}

export function bookmarkRevisionDeviceId(deviceId: string, generation: number) {
  return `bookmark-${generation}:${deviceId}`;
}

export function bookmarkAnnotationChanged(
  previous: Bookmark | undefined,
  edit: BookmarkEdit,
) {
  return annotationFields.some(
    (field) => edit[field] !== undefined && edit[field] !== previous?.[field],
  );
}

export function updateBookmarkAnnotation(
  bookmark: Bookmark,
  edit: BookmarkEdit,
  revision: BookmarkRevision,
): Bookmark {
  const updates = { ...bookmark.annotationUpdates };
  for (const field of annotationFields) {
    if (edit[field] !== undefined && edit[field] !== bookmark[field])
      updates[field] = revision;
  }
  return { ...bookmark, ...edit, ...revision, annotationUpdates: updates };
}

function compareUpdates(left: BookmarkRecord, right: BookmarkRecord) {
  return (
    bookmarkGeneration(left) - bookmarkGeneration(right) ||
    Number(left.deleted) - Number(right.deleted) ||
    compareRevisions(left, right) ||
    Number(left.generation !== undefined) -
      Number(right.generation !== undefined) ||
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
    merged.set(entry.id, previous ? mergeRecord(previous, entry) : entry);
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
  fragmentOrder: ReadonlyMap<string, number>;
  fragmentIds: readonly string[];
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
  const fragmentIds = index.sections.flatMap((section) => section.fragmentIds);
  const fragmentOrder = new Map(fragmentIds.map((id, rank) => [id, rank]));
  const prepared = { sections, ambiguous, fragmentOrder, fragmentIds };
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

export function bookmarkSelectionFragments(
  target: BookmarkTarget,
  index: ReadingIndex,
) {
  const selection = target.selection;
  const { sections, fragmentOrder, fragmentIds } = getSections(index);
  const section = sections.get(target.sectionId);
  if (!selection || !section?.fragmentIds.includes(selection.start.fragmentId))
    return;
  const first = fragmentOrder.get(selection.start.fragmentId)!;
  const last = fragmentOrder.get(selection.end.fragmentId) ?? -1;
  if (last >= first && last - first < maxBookmarkFragments)
    return fragmentIds.slice(first, last + 1);
  return undefined;
}

export function canMoveBookmark(target: BookmarkTarget, index: ReadingIndex) {
  if (
    target.selection &&
    target.selection.start.blockId !== target.selection.end.blockId
  )
    return false;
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
  if (bookmark.editionId === editionId) {
    if (!bookmark.selection) return bookmarkLocation(bookmark, index);
    if (bookmarkSelectionFragments(bookmark, index)) return bookmark.position;
    return;
  }
  const { blockId } = bookmark.position;
  if (!bookmark.portable || !blockId) return;
  const sections = getSections(index);
  const section = sections.sections.get(bookmark.sectionId);
  if (!section || !uniqueSectionPath(section, sections)) return;
  const fragmentId = stableFragment(index, section, blockId);
  return fragmentId ? { fragmentId, blockId } : undefined;
}

export function resolveBookmarkSelection(
  bookmark: Bookmark,
  editionId: string,
  index: ReadingIndex,
) {
  if (bookmark.editionId === editionId)
    return bookmarkSelectionFragments(bookmark, index)
      ? bookmark.selection
      : undefined;
  const selection = bookmark.selection;
  if (!selection || selection.start.blockId !== selection.end.blockId) return;
  const position = resolveBookmark(bookmark, editionId, index);
  if (!position) return;
  return {
    ...selection,
    start: { ...selection.start, fragmentId: position.fragmentId },
    end: { ...selection.end, fragmentId: position.fragmentId },
  };
}
