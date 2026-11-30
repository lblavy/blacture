import {
  decodeBookmarkSnapshot,
  encodeBookmarkSnapshot,
  mergeBookmarkRecords,
  type BookmarkRecord,
} from "../domain/bookmarks";
import { sha256 } from "../import/identity";
import {
  acknowledgeBookmarkSync,
  mergeRemoteBookmarks,
  readBookmarkSyncState,
} from "../storage";
import type { DriveFile } from "./drive-transport";
import type { ConnectedDrive } from "./drive-library";
import {
  uploadDriveObject,
  type DriveWriter,
  type TransferStore,
} from "./drive-upload";

const encoder = new TextEncoder();

interface BookmarkCache {
  digests: Set<string>;
  records: BookmarkRecord[];
}

export function createDriveBookmarkSync(
  drive: DriveWriter,
  transferStore: (accountId: string) => TransferStore,
) {
  const known = new Map<string, BookmarkCache>();

  async function remoteRecords(
    connection: ConnectedDrive,
    workId: string,
    snapshots: ReadonlyMap<string, DriveFile>,
  ) {
    const cached = known.get(workId);
    if (!snapshots.size) {
      known.delete(workId);
      return [];
    }
    const retained =
      cached && [...cached.digests].every((id) => snapshots.has(id));
    let records = retained ? cached.records : [];
    for (const [digest, file] of snapshots) {
      if (retained && cached.digests.has(digest)) continue;
      const bytes = await drive.download(connection.auth, file);
      records = mergeBookmarkRecords(
        records,
        decodeBookmarkSnapshot(bytes, workId),
      );
    }
    encodeBookmarkSnapshot(workId, records);
    known.set(workId, { digests: new Set(snapshots.keys()), records });
    return records;
  }

  return async (
    connection: ConnectedDrive,
    workId: string,
    files: DriveFile[],
    localChanged: () => void = () => {},
  ) => {
    // B08 recognizes the progress file kind and skips scopes outside its editions.
    const scope = await sha256(
      encoder.encode(JSON.stringify(["bookmarks", 1, workId])),
    );
    const snapshots = new Map(
      files
        .filter(
          ({ kind, editionHash }) =>
            kind === "progress" && editionHash === scope,
        )
        .map((file) => [file.digest, file]),
    );
    const { signal } = connection.auth;
    const remote = await remoteRecords(connection, workId, snapshots);
    const before = await readBookmarkSyncState(workId, signal);
    let state = before;
    if (remote.length) {
      const merged = await mergeRemoteBookmarks(workId, remote, signal);
      if (JSON.stringify(merged) !== JSON.stringify(before.records))
        localChanged();
      state = await readBookmarkSyncState(workId, signal);
    }
    const { records, pendingClock } = state;
    if (pendingClock === undefined) return;

    const bytes = encodeBookmarkSnapshot(workId, records);
    if (!snapshots.has(await sha256(bytes))) {
      const uploaded = await uploadDriveObject(
        connection.auth,
        { kind: "progress", editionHash: scope, bytes },
        transferStore(connection.accountId),
        drive,
      );
      files.push(uploaded);
      known.set(workId, {
        digests: new Set([...snapshots.keys(), uploaded.digest]),
        records,
      });
    }
    await acknowledgeBookmarkSync(workId, pendingClock, signal);
  };
}
