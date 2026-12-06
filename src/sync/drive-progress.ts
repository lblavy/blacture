import {
  applyVerifiedDriveProgress,
  ensureProgressJournal,
  readDriveProgressState,
  readFragment,
  readManifest,
  readReadingIndex,
} from "../storage";
import type { ConnectedDrive } from "./drive-library";
import type {
  createDriveTransport,
  DriveAuthorization,
  DriveFile,
} from "./drive-transport";
import {
  decodeProgressBatch,
  fingerprintProgressIndex,
} from "./progress-batches";
import { validateDriveProgressReferences } from "./progress-references";

const decoder = new TextDecoder("utf-8", { fatal: true });
type Transport = Pick<ReturnType<typeof createDriveTransport>, "download">;
type ProgressHead = NonNullable<
  Awaited<ReturnType<typeof readDriveProgressState>>
>;

function progressFiles(files: readonly DriveFile[], scope: string) {
  const unique = new Map<string, DriveFile>();
  for (const file of files) {
    if (file.kind === "progress" && file.editionHash === scope)
      unique.set(file.digest, file);
  }
  return [...unique.values()];
}

function unreadFiles(
  files: readonly DriveFile[],
  head: ProgressHead,
  fingerprint: string,
) {
  if (head.receipt?.fingerprint !== fingerprint) return files;
  const received = new Set(head.receipt.digests);
  return files.filter(({ digest }) => !received.has(digest));
}

async function progressHead({ accountId, auth }: ConnectedDrive, key: string) {
  const existing = await readDriveProgressState(accountId, key, auth.signal);
  if (existing) return existing;
  await ensureProgressJournal(key, auth.signal);
  const created = await readDriveProgressState(accountId, key, auth.signal);
  if (!created) throw new Error("Journal de progression introuvable.");
  return created;
}

export function createDriveProgressReceiver(drive: Transport) {
  const fingerprints = new Map<
    string,
    { deviceId: string; fingerprint: string }
  >();

  async function decodeFiles(
    auth: DriveAuthorization,
    key: string,
    fingerprint: string,
    files: readonly DriveFile[],
  ) {
    const events = [];
    for (const file of files) {
      const json = decoder.decode(await drive.download(auth, file));
      for (const event of decodeProgressBatch(json, key, fingerprint))
        events.push(event);
    }
    return events;
  }

  async function readRemoteProgress(
    auth: DriveAuthorization,
    key: string,
    scope: string,
    fingerprint: string,
    files: readonly DriveFile[],
  ) {
    const candidates = progressFiles(files, scope);
    return {
      events: await decodeFiles(auth, key, fingerprint, candidates),
      digests: candidates.map(({ digest }) => digest),
    };
  }

  async function pullProgress(
    connection: ConnectedDrive,
    key: string,
    scope: string,
    files: readonly DriveFile[],
  ) {
    const { accountId, auth } = connection;
    const head = await progressHead(connection, key);
    const candidates = progressFiles(files, scope);
    const cached = fingerprints.get(key);
    if (
      cached?.deviceId === head.deviceId &&
      !unreadFiles(candidates, head, cached.fingerprint).length
    )
      return { fingerprint: cached.fingerprint, changed: false };

    const manifest = await readManifest(key, auth.signal);
    if (!manifest) throw new Error("Ouvrage indisponible sur cet appareil.");
    const index = await readReadingIndex(key, manifest, auth.signal);
    const fingerprint = await fingerprintProgressIndex(index);
    const unread = unreadFiles(candidates, head, fingerprint);
    const events = await decodeFiles(auth, key, fingerprint, unread);
    let changed = false;
    if (events.length) {
      await validateDriveProgressReferences(events, index, manifest, (id) =>
        readFragment(key, id, auth.signal),
      );
      changed = await applyVerifiedDriveProgress(
        key,
        index,
        events,
        {
          accountId,
          deviceId: head.deviceId,
          fingerprint,
          digests: unread.map(({ digest }) => digest),
        },
        auth.signal,
      );
    }
    fingerprints.set(key, { deviceId: head.deviceId, fingerprint });
    return { fingerprint, changed };
  }

  return { pullProgress, readRemoteProgress };
}
