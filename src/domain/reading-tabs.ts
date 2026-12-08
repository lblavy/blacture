export interface ReadingTabPosition {
  editionKey: string;
  fragmentId: string;
  blockId?: string | undefined;
  offsetRatio: number;
  offsetPx: number;
  blockHeight: number;
}

export interface ReadingTab {
  workId: string;
  opening: string;
  position?: ReadingTabPosition | undefined;
}

export type ReadingTabChange =
  | {
      kind: "open";
      workId: string;
      position?: ReadingTabPosition | undefined;
      replaces?: string;
      at?: number;
    }
  | { kind: "close"; workId: string; opening: string; at?: number }
  | {
      kind: "use";
      workId: string;
      opening: string;
      at: number;
      position?: ReadingTabPosition | undefined;
    }
  | {
      kind: "position";
      workId: string;
      opening: string;
      position: ReadingTabPosition;
    };

export interface ReadingTabRecord extends ReadingTab {
  kind: "open" | "closed";
  rank: string;
  revision: string;
  at?: number;
}

function compare(left: string, right: string) {
  if (left === right) return 0;
  return left > right ? 1 : -1;
}

export const readingTabClockAdvance = 7 * 24 * 60 * 60 * 1000;

export function tabStampTime(stamp: string) {
  return Number(stamp.slice(0, 13));
}

export function isTabActivityTime(at: unknown, maximum: number): at is number {
  return (
    typeof at === "number" &&
    Number.isSafeInteger(at) &&
    at >= 0 &&
    at <= maximum
  );
}

function activityTime(record: ReadingTabRecord) {
  return (
    record.at ??
    tabStampTime(record.kind === "closed" ? record.revision : record.opening)
  );
}

function compareRecords(left: ReadingTabRecord, right: ReadingTabRecord) {
  return (
    compare(left.opening, right.opening) ||
    // Position updates carry the last presence action, regardless of when they arrive.
    activityTime(left) - activityTime(right) ||
    compare(right.kind, left.kind) ||
    compare(left.revision, right.revision) ||
    compare(left.rank, right.rank) ||
    compare(positionKey(left.position), positionKey(right.position)) ||
    Number(left.at !== undefined) - Number(right.at !== undefined)
  );
}

function positionKey(position: ReadingTabPosition | undefined): string {
  if (!position) return "";
  const {
    editionKey,
    fragmentId,
    blockId,
    offsetRatio,
    offsetPx,
    blockHeight,
  } = position;
  return JSON.stringify([
    editionKey,
    fragmentId,
    blockId,
    offsetRatio,
    offsetPx,
    blockHeight,
  ]);
}

export function sameTabRecord(
  record: ReadingTabRecord,
  other: ReadingTabRecord | undefined,
) {
  return other !== undefined && compareRecords(record, other) === 0;
}

export function mergeTabRecords(
  previous: readonly ReadingTabRecord[],
  incoming: readonly ReadingTabRecord[],
): ReadingTabRecord[] {
  const winners = new Map(previous.map((record) => [record.workId, record]));
  for (const record of incoming) {
    const current = winners.get(record.workId);
    if (!current || compareRecords(record, current) > 0)
      winners.set(record.workId, record);
  }
  return [...winners.values()].sort((a, b) => compare(a.workId, b.workId));
}

export function openedTabs(records: readonly ReadingTabRecord[]): ReadingTab[] {
  return records
    .filter(({ kind }) => kind === "open")
    .sort((a, b) => compare(a.rank, b.rank) || compare(a.workId, b.workId))
    .map(({ workId, opening, position }) => ({ workId, opening, position }));
}

function nextTabStamp(records: readonly ReadingTabRecord[], at = Date.now()) {
  const time = Math.min(
    9_999_999_999_999,
    records.reduce(
      (max, record) => Math.max(max, 1 + tabStampTime(record.revision)),
      Math.max(Date.now(), at),
    ),
  );
  return `${String(time).padStart(13, "0")}-${crypto.randomUUID()}`;
}

function closedTab(
  { workId, opening, rank }: ReadingTabRecord,
  revision: string,
  at: number,
): ReadingTabRecord {
  return {
    kind: "closed",
    workId,
    opening,
    rank,
    revision,
    at,
  };
}

function openTab(
  records: readonly ReadingTabRecord[],
  change: Extract<ReadingTabChange, { kind: "open" }>,
) {
  const at = change.at ?? Date.now();
  if (!isTabActivityTime(at, Date.now() + readingTabClockAdvance)) return [];
  const revision = nextTabStamp(records, at);
  const { workId, position, replaces } = change;
  const replaced = records.find(
    (entry) => entry.workId === replaces && entry.kind === "open",
  );
  const opening: ReadingTabRecord = {
    kind: "open",
    workId,
    opening: revision,
    rank: replaced?.rank ?? revision,
    revision,
    at,
    position,
  };
  return replaced ? [closedTab(replaced, revision, at), opening] : [opening];
}

export function tabChanges(
  records: readonly ReadingTabRecord[],
  change: ReadingTabChange,
): ReadingTabRecord[] {
  const existing = records.find((record) => record.workId === change.workId);
  if (change.kind === "open") {
    return existing?.kind === "open" ? [] : openTab(records, change);
  }
  if (!existing || change.opening !== existing.opening) return [];
  if (change.kind !== "position")
    return updatePresence(records, existing, change);
  if (
    existing.kind !== "open" ||
    positionKey(existing.position) === positionKey(change.position)
  )
    return [];
  return [
    { ...existing, position: change.position, revision: nextTabStamp(records) },
  ];
}

function updatePresence(
  records: readonly ReadingTabRecord[],
  existing: ReadingTabRecord,
  change: Extract<ReadingTabChange, { kind: "use" | "close" }>,
) {
  const at = change.at ?? Date.now();
  if (!isTabActivityTime(at, Date.now() + readingTabClockAdvance)) return [];
  if (
    change.kind === "close" &&
    existing.kind === "closed" &&
    change.at === undefined
  )
    return [];
  const revision = nextTabStamp(records, at);
  const updated: ReadingTabRecord =
    change.kind === "close"
      ? closedTab(existing, revision, at)
      : {
          ...existing,
          kind: "open",
          at: change.at,
          revision,
          position: change.position ?? existing.position,
        };
  return compareRecords(updated, existing) > 0 ? [updated] : [];
}
