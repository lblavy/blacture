import {
  isTabActivityTime,
  mergeTabRecords,
  readingTabClockAdvance,
  tabStampTime,
  type ReadingTabPosition,
  type ReadingTabRecord,
} from "../domain/reading-tabs";
import { sha256 } from "../import/identity";
import { mergeReadingTabBatches, readReadingTabsSync } from "../storage";
import type { ConnectedDrive } from "./drive-library";
import {
  DriveDigestMismatch,
  type DriveAuthorization,
  type DriveFile,
} from "./drive-transport";
import {
  uploadDriveObject,
  type DriveWriter,
  type TransferStore,
} from "./drive-upload";

const maxBatchCount = 5;
const downloadConcurrency = 4;
const maxBatchBytes = 768_000;
const maxGeometry = 20_000_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

class InvalidTabBatch extends Error {
  constructor() {
    super(
      "Un lot d’onglets Google Drive est invalide. Les autres lots sont synchronisés.",
    );
  }
}

function invalidBatch(): never {
  throw new InvalidTabBatch();
}

function fields(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    invalidBatch();
  return value as Record<string, unknown>;
}

function identifier(value: unknown, limit: number): string {
  if (typeof value !== "string" || !value.length || value.length > limit)
    invalidBatch();
  return value;
}

function stamp(value: unknown): string {
  const id = identifier(value, 50);
  if (
    !/^\d{13}-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u.test(id) ||
    tabStampTime(id) > Date.now() + readingTabClockAdvance
  )
    invalidBatch();
  return id;
}

function bounded(value: unknown, min: number, max: number): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  )
    invalidBatch();
  return value;
}

function parseJSON(source: string): unknown {
  try {
    return JSON.parse(source);
  } catch {
    invalidBatch();
  }
}

function readPosition(value: unknown, workId: string): ReadingTabPosition {
  const data = fields(value);
  const editionKey = identifier(data.editionKey, 16_384);
  const key = parseJSON(editionKey);
  if (!Array.isArray(key) || key.length !== 2 || key[0] !== workId)
    invalidBatch();
  identifier(key[1], 2048);
  const blockId =
    data.blockId === undefined ? undefined : identifier(data.blockId, 2048);
  return {
    editionKey,
    fragmentId: identifier(data.fragmentId, 2048),
    blockId,
    offsetRatio: bounded(data.offsetRatio, 0, 1),
    offsetPx: bounded(data.offsetPx, -10_000, maxGeometry),
    blockHeight: bounded(data.blockHeight, 0, maxGeometry),
  };
}

function readTabRecord(value: unknown): ReadingTabRecord {
  const { workId, opening, rank, revision, kind, position, at } = fields(value);
  const identity = identifier(workId, 2048);
  const revisionStamp = stamp(revision);
  if (at !== undefined && !isTabActivityTime(at, tabStampTime(revisionStamp)))
    invalidBatch();
  const record = {
    workId: identity,
    opening: stamp(opening),
    rank: stamp(rank),
    revision: revisionStamp,
    ...(at === undefined ? {} : { at }),
  };
  if (record.rank > record.opening || record.opening > record.revision)
    invalidBatch();
  if (kind === "closed" && position === undefined) return { ...record, kind };
  if (kind !== "open") invalidBatch();
  return {
    ...record,
    kind,
    position:
      position === undefined ? undefined : readPosition(position, identity),
  };
}

function decodeBatch(bytes: Uint8Array): ReadingTabRecord[] {
  if (!bytes.length || bytes.length > maxBatchBytes) invalidBatch();
  let source: string;
  try {
    source = decoder.decode(bytes);
  } catch {
    invalidBatch();
  }
  const { schemaVersion, records } = fields(parseJSON(source));
  if (
    schemaVersion !== 1 ||
    !Array.isArray(records) ||
    !records.length ||
    records.length > maxBatchCount
  )
    invalidBatch();
  const parsed = mergeTabRecords([], records.map(readTabRecord));
  if (parsed.length !== records.length) invalidBatch();
  return parsed;
}

function encodeBatch(records: readonly ReadingTabRecord[]) {
  return encoder.encode(
    JSON.stringify({
      schemaVersion: 1,
      records: records.map(readTabRecord),
    }),
  );
}

export function createDriveReadingTabsSync(
  drive: DriveWriter,
  transferStore: (accountId: string) => TransferStore,
) {
  // Older clients ignore progress objects outside of their known scopes.
  const scope = sha256(encoder.encode(JSON.stringify(["reading-tabs", 1])));

  async function readBatch(auth: DriveAuthorization, file: DriveFile) {
    try {
      return {
        digest: file.digest,
        records: decodeBatch(await drive.download(auth, file)),
      };
    } catch (error) {
      if (
        error instanceof InvalidTabBatch ||
        error instanceof DriveDigestMismatch
      )
        return undefined;
      throw error;
    }
  }

  async function pull(
    connection: ConnectedDrive,
    unknown: readonly DriveFile[],
    localChanged: () => void,
  ) {
    const { auth, accountId } = connection;
    let rejectedBatch = false;
    for (
      let offset = 0;
      offset < unknown.length;
      offset += downloadConcurrency
    ) {
      auth.signal?.throwIfAborted();
      const downloaded = await Promise.all(
        unknown
          .slice(offset, offset + downloadConcurrency)
          .map((file) => readBatch(auth, file)),
      );
      const verified = downloaded.filter((batch) => batch !== undefined);
      rejectedBatch ||= verified.length !== downloaded.length;
      if (
        verified.length &&
        (await mergeReadingTabBatches(accountId, verified, auth.signal))
      )
        localChanged();
    }
    return rejectedBatch;
  }

  async function publish(
    connection: ConnectedDrive,
    editionHash: string,
    pending: readonly ReadingTabRecord[],
  ) {
    const { auth, accountId } = connection;
    for (let offset = 0; offset < pending.length; offset += maxBatchCount) {
      const records = pending.slice(offset, offset + maxBatchCount);
      const bytes = encodeBatch(records);
      const { digest } = await uploadDriveObject(
        auth,
        { kind: "progress", editionHash, bytes },
        transferStore(accountId),
        drive,
      );
      await mergeReadingTabBatches(
        accountId,
        [{ digest, records }],
        auth.signal,
      );
    }
  }

  return async (
    connection: ConnectedDrive,
    files: readonly DriveFile[],
    localChanged: () => void,
  ): Promise<void> => {
    const editionHash = await scope;
    const {
      accountId,
      auth: { signal },
    } = connection;
    const state = await readReadingTabsSync(accountId, signal);
    const verified = new Set(state.digests);
    const unknown = new Map(
      files
        .filter(
          (file) =>
            file.kind === "progress" &&
            file.editionHash === editionHash &&
            !verified.has(file.digest),
        )
        .map((file) => [file.digest, file]),
    );
    const rejectedBatch =
      unknown.size > 0 &&
      (await pull(connection, [...unknown.values()], localChanged));
    const { pending } = unknown.size
      ? await readReadingTabsSync(accountId, signal)
      : state;
    await publish(connection, editionHash, pending);
    if (rejectedBatch) invalidBatch();
  };
}
