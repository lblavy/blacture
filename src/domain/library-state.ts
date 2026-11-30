export type LibraryChange =
  | Readonly<{ kind: "visit"; workId: string; at: number }>
  | Readonly<{ kind: "delete"; workId: string }>;

const maxVisitAt = Date.UTC(2100, 0, 1) - 1;
// Even 50 full-length work identities consisting of JSON escapes fit the transfer limit.
export const maxLibraryDeltaCount = 50;
const maxDeltaBytes = 768_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function invalidLibraryDelta(): never {
  throw new Error("Delta de bibliothèque Google Drive invalide.");
}

function compareWork(left: LibraryChange, right: LibraryChange) {
  return left.workId < right.workId ? -1 : Number(left.workId > right.workId);
}

function visitAt(change: LibraryChange) {
  return change.kind === "visit" ? change.at : 0;
}

export function nextLibraryVisitAt(records: readonly LibraryChange[]) {
  const newest = records.reduce(
    (latest, change) => Math.max(latest, visitAt(change)),
    0,
  );
  return Math.min(maxVisitAt, Math.max(Date.now(), newest + 1));
}

export function sameLibraryChange(left: LibraryChange, right: LibraryChange) {
  return (
    left.workId === right.workId &&
    left.kind === right.kind &&
    visitAt(left) === visitAt(right)
  );
}

export function mergeLibraryChanges(
  records: readonly LibraryChange[],
  incoming: readonly LibraryChange[],
): LibraryChange[] {
  const result = new Map<string, LibraryChange>();
  for (const change of [...records, ...incoming]) {
    const previous = result.get(change.workId);
    if (!previous || supersedes(change, previous))
      result.set(change.workId, change);
  }
  return [...result.values()].sort(compareWork);
}

function supersedes(change: LibraryChange, previous: LibraryChange) {
  return (
    previous.kind !== "delete" &&
    (change.kind === "delete" || change.at > previous.at)
  );
}

function fields(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    invalidLibraryDelta();
  return value as Record<string, unknown>;
}

function workIdentity(value: unknown) {
  if (typeof value !== "string" || !value || value.length > 2048)
    invalidLibraryDelta();
  return value;
}

function readVisitAt(value: unknown) {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value <= 0 ||
    value > maxVisitAt
  )
    invalidLibraryDelta();
  return value;
}

function readLibraryChange(value: unknown): LibraryChange {
  const record = fields(value);
  const workId = workIdentity(record.workId);
  const count = Object.keys(record).length;
  if (record.kind === "delete" && count === 2)
    return { kind: "delete", workId };
  if (record.kind === "visit" && count === 3)
    return { kind: "visit", workId, at: readVisitAt(record.at) };
  invalidLibraryDelta();
}

function canonicalRecords(value: unknown) {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > maxLibraryDeltaCount
  )
    invalidLibraryDelta();
  const parsed = value.map(readLibraryChange).sort(compareWork);
  if (new Set(parsed.map(({ workId }) => workId)).size !== parsed.length)
    invalidLibraryDelta();
  return parsed;
}

export function encodeLibraryChanges(records: readonly LibraryChange[]) {
  const bytes = encoder.encode(
    JSON.stringify({ schemaVersion: 1, records: canonicalRecords(records) }),
  );
  if (bytes.length > maxDeltaBytes) invalidLibraryDelta();
  return bytes;
}

export function decodeLibraryChanges(bytes: Uint8Array): LibraryChange[] {
  if (!bytes.length || bytes.length > maxDeltaBytes) invalidLibraryDelta();
  let value: unknown;
  try {
    value = JSON.parse(decoder.decode(bytes));
  } catch {
    invalidLibraryDelta();
  }
  const payload = fields(value);
  if (payload.schemaVersion !== 1 || Object.keys(payload).length !== 2)
    invalidLibraryDelta();
  return canonicalRecords(payload.records);
}
