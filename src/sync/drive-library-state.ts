import {
  decodeLibraryChanges,
  encodeLibraryChanges,
  maxLibraryDeltaCount,
  mergeLibraryChanges,
  type LibraryChange,
} from "../domain/library-state";
import { sha256 } from "../import/identity";
import {
  acknowledgeLibraryChanges,
  mergeRemoteLibraryChanges,
  readLibraryChanges,
  readLibraryDriveDigests,
  writeLibraryDriveDigests,
} from "../storage";
import type { ConnectedDrive } from "./drive-library";
import type { DriveFile } from "./drive-transport";
import {
  uploadDriveObject,
  type DriveWriter,
  type TransferStore,
} from "./drive-upload";

const downloadConcurrency = 4;

export function createDriveLibraryStateSync(
  drive: DriveWriter,
  transferStore: (accountId: string) => TransferStore,
) {
  // B09 skips progress files outside the scope of its editions and signets.
  const scope = sha256(
    new TextEncoder().encode(JSON.stringify(["library-state", 1])),
  );
  async function readRemote(
    { auth }: ConnectedDrive,
    files: readonly DriveFile[],
  ) {
    let records: LibraryChange[] = [];
    for (let offset = 0; offset < files.length; offset += downloadConcurrency) {
      const batch = files.slice(offset, offset + downloadConcurrency);
      const decoded = await Promise.all(
        batch.map(async (file) =>
          decodeLibraryChanges(await drive.download(auth, file)),
        ),
      );
      records = mergeLibraryChanges(records, decoded.flat());
    }
    return records;
  }

  async function publishPending(
    connection: ConnectedDrive,
    editionHash: string,
    digests: Set<string>,
    pending: readonly LibraryChange[],
  ) {
    const { auth, accountId } = connection;
    for (
      let offset = 0;
      offset < pending.length;
      offset += maxLibraryDeltaCount
    ) {
      const batch = pending.slice(offset, offset + maxLibraryDeltaCount);
      const bytes = encodeLibraryChanges(batch);
      const digest = await sha256(bytes);
      if (!digests.has(digest)) {
        await uploadDriveObject(
          auth,
          { kind: "progress", editionHash, bytes },
          transferStore(accountId),
          drive,
        );
        digests.add(digest);
      }
      await acknowledgeLibraryChanges(batch, auth.signal);
    }
  }

  return async (
    connection: ConnectedDrive,
    files: readonly DriveFile[],
    localChanged: () => void = () => {},
  ): Promise<ReadonlySet<string>> => {
    const editionHash = await scope;
    const batches = new Map(
      files
        .filter(
          (file) =>
            file.kind === "progress" && file.editionHash === editionHash,
        )
        .map((file) => [file.digest, file]),
    );
    const {
      accountId,
      auth: { signal },
    } = connection;
    const verified = new Set(await readLibraryDriveDigests(accountId, signal));
    const unknown = [...batches.values()].filter(
      ({ digest }) => !verified.has(digest),
    );
    const remote = await readRemote(connection, unknown);
    if (await mergeRemoteLibraryChanges(remote, signal)) localChanged();
    const { records, pending } = await readLibraryChanges(signal);
    const digests = new Set(batches.keys());
    await publishPending(connection, editionHash, digests, pending);
    if (
      verified.size !== digests.size ||
      [...digests].some((digest) => !verified.has(digest))
    )
      await writeLibraryDriveDigests(accountId, [...digests], signal);
    return new Set(
      records
        .filter(({ kind }) => kind === "delete")
        .map(({ workId }) => workId),
    );
  };
}
