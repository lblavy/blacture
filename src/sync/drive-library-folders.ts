import { isFolderEvent, type FolderEvent } from "../domain/library-folders";
import { maxProgressObjectBytes } from "../domain/progress-sync";
import { sha256 } from "../import/identity";
import { mergeFolderSync, readFolderSync } from "../storage";
import type { ConnectedDrive } from "./drive-library";
import { DriveDigestMismatch, type DriveFile } from "./drive-transport";
import {
  uploadDriveObject,
  type DriveWriter,
  type TransferStore,
} from "./drive-upload";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const batchSize = 25;

function decodeFolderBatch(bytes: Uint8Array): FolderEvent[] {
  if (!bytes.length || bytes.length > maxProgressObjectBytes)
    throw new InvalidFolderBatch();
  let value: unknown;
  try {
    value = JSON.parse(decoder.decode(bytes));
  } catch {
    throw new InvalidFolderBatch();
  }
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > batchSize ||
    !value.every(isFolderEvent)
  )
    throw new InvalidFolderBatch();
  if (new Set(value.map(({ id }) => id)).size !== value.length)
    throw new InvalidFolderBatch();
  return value;
}

class InvalidFolderBatch extends Error {
  constructor() {
    super("Un lot de dossiers de bibliothèque sur Google Drive est invalide.");
  }
}

export function createDriveLibraryFoldersSync(
  drive: DriveWriter,
  transferStore: (accountId: string) => TransferStore,
) {
  const scope = sha256(encoder.encode(JSON.stringify(["library-folders", 1])));

  async function receive(
    { auth }: ConnectedDrive,
    remote: ReadonlyMap<string, DriveFile>,
    localChanged: () => void,
  ) {
    const { verified } = await readFolderSync(auth.signal);
    const known = new Set(verified);
    const incoming: FolderEvent[] = [];
    const digests: string[] = [];
    let invalid: Error | undefined;
    for (const [digest, file] of remote) {
      if (known.has(digest)) continue;
      try {
        const bytes = await drive.download(auth, file);
        if ((await sha256(bytes)) !== digest) throw new InvalidFolderBatch();
        incoming.push(...decodeFolderBatch(bytes));
        digests.push(digest);
      } catch (error) {
        if (!(
          error instanceof DriveDigestMismatch ||
          error instanceof InvalidFolderBatch
        ))
          throw error;
        invalid ??= new InvalidFolderBatch();
      }
    }
    if (digests.length) {
      const received = new Set(incoming.map(({ id }) => id));
      if (await mergeFolderSync(incoming, digests, received, auth.signal))
        localChanged();
    }
    return invalid;
  }

  async function publish(
    { auth, accountId }: ConnectedDrive,
    editionHash: string,
  ) {
    const { events, pending } = await readFolderSync(auth.signal);
    const pendingIds = new Set(pending);
    const unsent = events.filter(({ id }) => pendingIds.has(id));
    for (let offset = 0; offset < unsent.length;) {
      let end = offset + batchSize;
      let batch = unsent.slice(offset, end);
      let bytes = encoder.encode(JSON.stringify(batch));
      while (bytes.byteLength > maxProgressObjectBytes && batch.length > 1) {
        end = offset + Math.floor(batch.length / 2);
        batch = unsent.slice(offset, end);
        bytes = encoder.encode(JSON.stringify(batch));
      }
      const { digest } = await uploadDriveObject(
        auth,
        { kind: "progress", editionHash, bytes },
        transferStore(accountId),
        drive,
      );
      await mergeFolderSync(
        [],
        [digest],
        new Set(batch.map(({ id }) => id)),
        auth.signal,
      );
      offset = end;
    }
  }

  return async (
    connection: ConnectedDrive,
    files: readonly DriveFile[],
    localChanged: () => void,
  ) => {
    const editionHash = await scope;
    const remote = new Map(
      files
        .filter(
          (file) =>
            file.kind === "progress" && file.editionHash === editionHash,
        )
        .map((file) => [file.digest, file]),
    );
    const invalid = await receive(connection, remote, localChanged);
    await publish(connection, editionHash);
    if (invalid) throw invalid;
  };
}
