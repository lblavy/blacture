import { sha256 } from "../import/identity";
import type { ImportedBook } from "../import/types";
import {
  adoptDriveEdition,
  applyRemoteProgress,
  bindDriveAccount,
  ensureProgressJournal,
  exportEdition,
  indexFromBook,
  listBooks,
  readDriveBinding,
  readDriveProgressCursor,
  readDriveSelections,
  readDriveTicket,
  readFragment,
  readManifest,
  readProgressJournal,
  readRestoredProgressJournals,
  readReadingIndex,
  saveEdition,
  trackDriveEdition,
  writeDriveProgressCursor,
  writeDriveTicket,
  WorkDeletedError,
  type CatalogEntry,
} from "../storage";
import { createDriveBookmarkSync } from "./drive-bookmarks";
import { createDriveLibraryStateSync } from "./drive-library-state";
import {
  createDriveTransport,
  DriveHttpError,
  type DriveAuthorization,
  type DriveFile,
} from "./drive-transport";
import {
  automaticDriveEditions,
  editionDigest,
  revisionDigests,
  revisionLinksFromHeader,
  revisionSuffix,
  visibleDriveEditions,
} from "./drive-revisions";
import { uploadDriveObject, type TransferStore } from "./drive-upload";
import {
  assembleEditionPackage,
  editionRenderDigest,
  encodeEditionPackage,
  type EditionPackage,
} from "./edition-package";
import {
  decodeProgressBatch,
  fingerprintProgressIndex,
  nextProgressBatch,
} from "./progress-batches";
import { validateDriveProgressReferences } from "./progress-references";
import { validateDriveEdition } from "./validate-edition";
import type { ProgressJournal } from "./local-progress";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const maxRenderProofs = 256;
type RevisionIdentity = Pick<
  EditionPackage["manifest"],
  "workId" | "sourceEditionId" | "replacesEditionId"
>;

interface VerifiedRender {
  rendering: string;
  lineage: RevisionIdentity;
  size: number;
}

export interface ConnectedDrive {
  readonly auth: DriveAuthorization;
  readonly accountId: string;
}

type Transport = ReturnType<typeof createDriveTransport>;

export interface DriveReplacementReview {
  readonly id: string;
  readonly digest: string;
  readonly predecessorKey: string;
  readonly title: string;
}

export class DriveEditionRenderConflict extends Error {
  constructor(readonly title: string) {
    super("Cette édition est déjà présente dans Drive avec un autre rendu.");
  }
}

interface DriveSyncResult {
  changed: boolean;
  conflicts: number;
  review?: DriveReplacementReview;
  failure?: unknown;
}

interface AutomaticSyncOptions {
  reviewed?: DriveReplacementReview;
  canReplace?: () => boolean;
  localChanged?: () => void;
  downloadActivity?: (active: boolean) => void;
  editionInstalled?: () => void;
}

interface InstallOptions {
  confirmReplacement?: ((title: string) => boolean) | undefined;
  accountId?: string | undefined;
  canReplace?: (() => boolean) | undefined;
}

interface RemoteSyncContext {
  files: DriveFile[];
  local: ReadonlyMap<string, CatalogEntry>;
  deleted: ReadonlySet<string>;
  options: AutomaticSyncOptions;
  result: DriveSyncResult;
  unresolved: Set<string>;
  uninspectable: boolean;
}

function transferStore(accountId: string): TransferStore {
  return {
    read: (key) => readDriveTicket(accountId, key),
    write: (key, ticket) => writeDriveTicket(accountId, key, ticket),
  };
}

function editionFiles(files: readonly DriveFile[], editionHash: string) {
  return files.filter(
    (file) => file.kind === "edition" && file.editionHash === editionHash,
  );
}

function resourceFiles(files: readonly DriveFile[]) {
  return new Map(
    files
      .filter(({ kind }) => kind === "resource")
      .map((file) => [file.digest, file]),
  );
}

export function createDriveLibrary(drive: Transport = createDriveTransport()) {
  const syncBookmarks = createDriveBookmarkSync(drive, transferStore);
  const syncLibraryChanges = createDriveLibraryStateSync(drive, transferStore);
  const verifiedEditionWorks = new Map<string, string>();
  const knownRenders = new Map<string, VerifiedRender>();
  const knownRevisionLinks = new Map<
    string,
    { predecessorHash: string; sourceHash: string }
  >();
  const knownProgress = new Map<
    string,
    { signature: string; fingerprint: string }
  >();

  async function resolvePredecessor(auth: DriveAuthorization, file: DriveFile) {
    if (
      (file.predecessorHash && file.sourceHash) ||
      !file.title?.endsWith(revisionSuffix)
    )
      return file;
    const fromCache = knownRevisionLinks.get(file.digest);
    if (fromCache) return { ...fromCache, ...file };
    try {
      const header = await drive.readEditionHeader(auth, file);
      const links = header && (await revisionLinksFromHeader(header, file));
      if (links) {
        knownRevisionLinks.set(file.digest, links);
        return { ...links, ...file };
      }
    } catch {
      auth.signal?.throwIfAborted();
    }
    return file;
  }

  async function checkBinding(accountId: string) {
    const bound = await readDriveBinding();
    if (bound && bound !== accountId)
      throw new Error(
        "Ce profil Blacture est associé à un autre compte Google Drive.",
      );
  }

  async function connect(auth: DriveAuthorization): Promise<ConnectedDrive> {
    const accountId = await drive.account(auth);
    await checkBinding(accountId);
    return { auth, accountId };
  }

  async function list(connection: ConnectedDrive) {
    await checkBinding(connection.accountId);
    const local = await listBooks();
    const files = await drive.list(connection.auth);
    await checkBinding(connection.accountId);
    const localHashes = new Set(
      await Promise.all(local.map(({ key }) => editionDigest(key))),
    );
    const resolved = await resolvedEditions(connection.auth, files);
    return {
      local: local.map(({ key, title }) => ({ key, title })),
      remote: visibleDriveEditions(resolved, localHashes).map(
        ({ id, title }) => ({
          key: id,
          title: title || "Ouvrage Blacture",
        }),
      ),
    };
  }

  async function resolvedEditions(
    auth: DriveAuthorization,
    files: DriveFile[],
  ) {
    const editions = new Map<string, DriveFile>();
    for (const file of files) {
      const identity = editionIdentity(file);
      if (
        file.kind === "edition" &&
        file.editionHash &&
        !editions.has(identity)
      )
        editions.set(identity, file);
    }
    const resolved: DriveFile[] = [];
    for (const file of editions.values())
      resolved.push(await resolvePredecessor(auth, file));
    return resolved;
  }

  async function publishEdition(
    connection: ConnectedDrive,
    key: string,
    scope: string,
    files: DriveFile[],
    preserveLocal?: () => void,
  ) {
    const { accountId, auth } = connection;
    const book = await exportEdition(key, auth.signal);
    const bytes = encoder.encode(encodeEditionPackage(book));
    const digest = await sha256(bytes);
    const existing = editionFiles(files, scope);
    if (existing.some((file) => file.digest !== digest))
      await requireSameRendering(auth, book, existing, preserveLocal);
    const tickets = transferStore(accountId);
    const resources = resourceFiles(files);
    for (const resource of book.resources) {
      if (resources.has(resource.id)) continue;
      const uploaded = await uploadDriveObject(
        auth,
        { kind: "resource", bytes: resource.bytes },
        tickets,
        drive,
      );
      files.push(uploaded);
      resources.set(resource.id, uploaded);
    }
    if (!existing.length) {
      const links = await revisionDigests(book);
      const title = links ? `${book.title}${revisionSuffix}` : book.title;
      const uploaded = await uploadDriveObject(
        auth,
        {
          kind: "edition",
          bytes,
          editionHash: scope,
          title,
          ...links,
        },
        tickets,
        drive,
      );
      files.push(uploaded);
    }
  }

  async function pullProgress(
    connection: ConnectedDrive,
    key: string,
    scope: string,
    files: DriveFile[],
  ) {
    const { auth } = connection;
    const manifest = await readManifest(key, auth.signal);
    if (!manifest) throw new Error("Ouvrage indisponible sur cet appareil.");
    const index = await readReadingIndex(key, manifest, auth.signal);
    const fingerprint = await fingerprintProgressIndex(index);
    const events = await readRemoteProgress(
      auth,
      key,
      scope,
      fingerprint,
      files,
    );
    await validateDriveProgressReferences(events, index, manifest, (id) =>
      readFragment(key, id, auth.signal),
    );
    await ensureProgressJournal(key, auth.signal);
    if (events.length)
      await applyRemoteProgress(key, index, events, auth.signal);
    return fingerprint;
  }

  async function readRemoteProgress(
    auth: DriveAuthorization,
    key: string,
    scope: string,
    fingerprint: string,
    files: readonly DriveFile[],
  ) {
    const unique = new Map<string, DriveFile>();
    for (const file of files) {
      if (file.kind === "progress" && file.editionHash === scope)
        unique.set(file.digest, file);
    }
    const events = [];
    for (const file of unique.values()) {
      const json = decoder.decode(await drive.download(auth, file));
      for (const event of decodeProgressBatch(json, key, fingerprint))
        events.push(event);
    }
    return events;
  }

  async function pushProgress(
    connection: ConnectedDrive,
    key: string,
    scope: string,
    fingerprint: string,
  ) {
    const journal = await readProgressJournal(key, connection.auth.signal);
    if (!journal) return;
    const owner = { key, deviceId: journal.deviceId };
    const journals = await readRestoredProgressJournals(
      key,
      connection.auth.signal,
    );
    for (const { journal, cursorKey } of journals)
      await pushJournal(
        connection,
        key,
        scope,
        fingerprint,
        journal,
        cursorKey,
        owner,
      );
    await pushJournal(connection, key, scope, fingerprint, journal, key, owner);
  }

  async function pushJournal(
    connection: ConnectedDrive,
    key: string,
    scope: string,
    fingerprint: string,
    journal: ProgressJournal,
    cursorKey: string,
    owner: { key: string; deviceId: string },
  ) {
    const { accountId, auth } = connection;
    const tickets = transferStore(accountId);
    let cursor = await readDriveProgressCursor(accountId, cursorKey);
    for (;;) {
      const next = nextProgressBatch(key, fingerprint, journal, cursor);
      if (!next) return;
      if (cursor.pendingThrough === undefined)
        await writeDriveProgressCursor(
          accountId,
          cursorKey,
          {
            sentThrough: cursor.sentThrough,
            pendingThrough: next.through,
          },
          owner,
        );
      await uploadDriveObject(
        auth,
        { kind: "progress", editionHash: scope, bytes: next.bytes },
        tickets,
        drive,
      );
      cursor = { sentThrough: next.through };
      await writeDriveProgressCursor(accountId, cursorKey, cursor, owner);
    }
  }

  async function synchronize(
    connection: ConnectedDrive,
    key: string,
    progressOnly = false,
  ) {
    await bindDriveAccount(connection.accountId);
    const scope = await editionDigest(key);
    const files = await drive.list(connection.auth);
    const deleted = await syncLibraryChanges(connection, files);
    if (deleted.has(workIdentity(key))) throw new WorkDeletedError();
    if (progressOnly && !editionFiles(files, scope).length)
      throw new Error("L’ouvrage associé manque dans Google Drive.");
    if (!progressOnly) await publishEdition(connection, key, scope, files);
    const fingerprint = await pullProgress(connection, key, scope, files);
    await pushProgress(connection, key, scope, fingerprint);
    await syncBookmarks(connection, workIdentity(key), files);
  }

  async function readDriveBook(
    auth: DriveAuthorization,
    pkg: EditionPackage,
    files: readonly DriveFile[],
  ) {
    const resources = resourceFiles(files);
    return assembleEditionPackage(pkg, (descriptor) => {
      const remote = resources.get(descriptor.id);
      if (!remote || remote.size !== descriptor.size)
        throw new Error("Une image de l’ouvrage est absente de Google Drive.");
      return drive.download(auth, remote);
    });
  }

  async function installDriveEdition(
    auth: DriveAuthorization,
    pkg: EditionPackage,
    files: readonly DriveFile[],
    { confirmReplacement, accountId, canReplace }: InstallOptions,
  ) {
    const { workId, editionId, replacesEditionId } = pkg.manifest;
    const key = JSON.stringify([workId, editionId]);
    const predecessor =
      replacesEditionId && JSON.stringify([workId, replacesEditionId]);
    const previous = predecessor
      ? await readManifest(predecessor, auth.signal)
      : undefined;
    if (previous && !confirmReplacement?.(previous.title))
      throw new Error("Remplacement annulé. L’édition locale est conservée.");
    const book = await readDriveBook(auth, pkg, files);
    if (!previous) {
      if (accountId) await trackDriveEdition(accountId, key);
      const saved = await saveEdition(
        book,
        auth.signal,
        accountId !== undefined,
      );
      if (saved.key !== key)
        throw new Error(
          "Une autre édition de cet ouvrage est déjà présente dans la bibliothèque.",
        );
      return false;
    }
    await replaceDriveBook(auth, book, key, predecessor!, files, {
      accountId,
      canReplace,
    });
    return true;
  }

  async function replaceDriveBook(
    auth: DriveAuthorization,
    book: ImportedBook,
    key: string,
    predecessor: string,
    files: readonly DriveFile[],
    { accountId, canReplace }: Pick<InstallOptions, "accountId" | "canReplace">,
  ) {
    const index = indexFromBook(book);
    const scope = await editionDigest(key);
    const fingerprint = await fingerprintProgressIndex(index);
    const events = await readRemoteProgress(
      auth,
      key,
      scope,
      fingerprint,
      files,
    );
    const fragments = new Map(
      book.fragments.map((fragment) => [fragment.id, fragment]),
    );
    await validateDriveProgressReferences(events, index, book, (id) =>
      Promise.resolve(fragments.get(id)),
    );
    if (accountId) await trackDriveEdition(accountId, key);
    if (canReplace?.() === false) throw new ReplacementDeferred();
    await adoptDriveEdition(predecessor, book, index, events, auth.signal);
  }

  async function download(
    connection: ConnectedDrive,
    id: string,
    confirmReplacement?: (title: string) => boolean,
  ) {
    const { auth, accountId } = connection;
    await bindDriveAccount(accountId);
    const files = await drive.list(auth);
    const file = files.find(
      (entry) => entry.id === id && entry.kind === "edition",
    );
    if (!file?.editionHash)
      throw new Error("Cet ouvrage est absent de Google Drive.");
    const deleted = await syncLibraryChanges(connection, files);
    const deletedScopes = await deletedEditionScopes([file], deleted);
    if (deletedScopes.has(file.editionHash)) throw new WorkDeletedError();
    const { key, pkg, scope } = await readPackage(auth, file);
    if (deleted.has(pkg.manifest.workId)) throw new WorkDeletedError();
    const existing = await readManifest(key, auth.signal);
    let adopted = false;
    if (existing) {
      const current = encoder.encode(
        encodeEditionPackage(await exportEdition(key, auth.signal)),
      );
      if ((await sha256(current)) !== file.digest)
        throw new Error(
          "Une copie locale de cette édition possède un autre rendu.",
        );
    } else {
      adopted = await installDriveEdition(auth, pkg, files, {
        confirmReplacement,
      });
    }
    if (!adopted) await pullProgress(connection, key, scope, files);
    await syncBookmarks(connection, pkg.manifest.workId, files);
    return key;
  }

  async function readPackage(auth: DriveAuthorization, file: DriveFile) {
    const pkg = await validateDriveEdition(
      await drive.download(auth, file),
      auth.signal,
    );
    const key = JSON.stringify([pkg.manifest.workId, pkg.manifest.editionId]);
    const scope = await editionDigest(key);
    if (scope !== file.editionHash)
      throw new Error(
        "La clé de l’ouvrage ne correspond pas au fichier Google Drive.",
      );
    await verifyRevisionMetadata(file, pkg.manifest);
    verifiedEditionWorks.set(editionIdentity(file), pkg.manifest.workId);
    return { key, pkg, scope };
  }

  async function verifyRendering(auth: DriveAuthorization, file: DriveFile) {
    auth.signal?.throwIfAborted();
    const identity = editionIdentity(file);
    const cached = knownRenders.get(identity);
    if (cached?.size === file.size) {
      await verifyRevisionMetadata(file, cached.lineage);
      return cached;
    }
    const { pkg } = await readPackage(auth, file);
    const { workId, replacesEditionId, sourceEditionId } = pkg.manifest;
    const lineage = {
      workId,
      ...(replacesEditionId === undefined ? {} : { replacesEditionId }),
      ...(sourceEditionId === undefined ? {} : { sourceEditionId }),
    };
    const rendering = await editionRenderDigest(pkg);
    if (knownRenders.size >= maxRenderProofs) {
      const oldest = knownRenders.keys().next().value;
      if (oldest !== undefined) knownRenders.delete(oldest);
    }
    const proof = { rendering, lineage, size: file.size };
    knownRenders.set(identity, proof);
    return proof;
  }

  async function sameRendering(
    auth: DriveAuthorization,
    variants: readonly DriveFile[],
    expected: string,
  ) {
    for (const variant of variants)
      if ((await verifyRendering(auth, variant)).rendering !== expected)
        return false;
    return true;
  }

  async function requireSameRendering(
    auth: DriveAuthorization,
    local: ImportedBook,
    variants: readonly DriveFile[],
    preserveLocal?: () => void,
  ) {
    try {
      if (
        !(await sameRendering(auth, variants, await editionRenderDigest(local)))
      )
        throw new DriveEditionRenderConflict(local.title);
    } catch (error) {
      preserveLocal?.();
      throw error;
    }
  }

  async function collapseEquivalentVariants(
    auth: DriveAuthorization,
    editions: readonly DriveFile[],
    result: DriveSyncResult,
    conflictingLocal: ReadonlyMap<string, string>,
  ) {
    const groups = new Map<string, DriveFile[]>();
    for (const file of editions) {
      const group = groups.get(file.editionHash!) ?? [];
      group.push(file);
      groups.set(file.editionHash!, group);
    }
    const equivalent = new Set<string>();
    const representatives = new Map<string, DriveFile>();
    for (const [scope, group] of groups) {
      if (group.length < 2 || conflictingLocal.has(scope)) continue;
      await independently(auth, result, async () => {
        const [chosen, ...alternatives] = group.sort((a, b) =>
          a.digest.localeCompare(b.digest),
        );
        const proof = await verifyRendering(auth, chosen!);
        if (!(await sameRendering(auth, alternatives, proof.rendering))) return;
        for (const file of alternatives) equivalent.add(file.id);
        const links = await revisionDigests(proof.lineage);
        if (links) representatives.set(chosen!.id, { ...chosen!, ...links });
      });
    }
    return editions
      .filter(({ id }) => !equivalent.has(id))
      .map((file) => representatives.get(file.id) ?? file);
  }

  function lineageIdentified(file: DriveFile) {
    return (
      Boolean(file.predecessorHash) ||
      verifiedEditionWorks.has(editionIdentity(file))
    );
  }

  async function syncLocalEdition(
    connection: ConnectedDrive,
    { key }: CatalogEntry,
    scope: string,
    files: DriveFile[],
    tracked: boolean,
    localChanged: () => void,
    preserveLocal: () => void,
  ) {
    const editions = editionFiles(files, scope);
    if (tracked && editions.length === 0)
      throw new Error("L’ouvrage associé manque dans Google Drive.");
    if (tracked) {
      if (new Set(editions.map(({ digest }) => digest)).size > 1) {
        const local = await exportEdition(key, connection.auth.signal);
        await requireSameRendering(
          connection.auth,
          local,
          editions,
          preserveLocal,
        );
      }
    } else {
      await publishEdition(connection, key, scope, files, preserveLocal);
      await trackDriveEdition(connection.accountId, key);
    }
    await syncEditionProgress(connection, key, scope, files, localChanged);
    await syncBookmarks(connection, workIdentity(key), files, localChanged);
  }

  async function syncEditionProgress(
    connection: ConnectedDrive,
    key: string,
    scope: string,
    files: DriveFile[],
    localChanged: () => void,
  ) {
    const signature = remoteProgressSignature(files, scope);
    const cached = knownProgress.get(key);
    const before = cached?.signature;
    const fingerprint =
      cached && signature === before
        ? cached.fingerprint
        : await pullProgress(connection, key, scope, files);
    knownProgress.set(key, { signature, fingerprint });
    if (signature && signature !== before) localChanged();
    await pushProgress(connection, key, scope, fingerprint);
  }

  async function syncRemoteEdition(
    connection: ConnectedDrive,
    file: DriveFile,
    context: RemoteSyncContext,
  ) {
    const { files, options, result } = context;
    options.downloadActivity?.(true);
    const installed = await receiveRemoteEdition(
      connection,
      file,
      context,
    ).finally(() => options.downloadActivity?.(false));
    if (!installed) return;
    markLocalChanged(result, options);
    options.editionInstalled?.();
    if (!installed.adopted)
      await pullProgress(connection, installed.key, installed.scope, files);
    await syncBookmarks(connection, installed.workId, files);
  }

  async function receiveRemoteEdition(
    { auth, accountId }: ConnectedDrive,
    file: DriveFile,
    context: RemoteSyncContext,
  ) {
    const { files, local, deleted, options, result } = context;
    const { key, pkg, scope } = await readPackage(auth, file);
    const { workId, replacesEditionId } = pkg.manifest;
    const current = local.get(workId);
    if (deleted.has(workId) || current?.key === key) return;
    if (
      remoteConflict(file, workId, replacesEditionId, context) ||
      (current && !(await isDirectSuccessor(file, current)))
    ) {
      result.conflicts++;
      return;
    }
    if (needsReview(current, file, result, options.reviewed)) return;
    const adopted = await installDriveEdition(auth, pkg, files, {
      confirmReplacement: () => true,
      accountId,
      canReplace: options.canReplace,
    });
    return { key, scope, workId, adopted };
  }

  function remoteConflict(
    file: DriveFile,
    workId: string,
    replacesEditionId: string | undefined,
    { unresolved, uninspectable }: RemoteSyncContext,
  ) {
    if (replacesEditionId && !file.predecessorHash) {
      unresolved.add(workId);
      return true;
    }
    return Boolean(
      file.predecessorHash && (uninspectable || unresolved.has(workId)),
    );
  }

  async function deletedEditionScopes(
    resolved: readonly DriveFile[],
    deleted: ReadonlySet<string>,
  ) {
    const scopes = new Set<string>();
    for (const workId of deleted) {
      const initialEdition = /^work-([a-f0-9]{64})$/u.exec(workId)?.[1];
      if (initialEdition)
        scopes.add(
          await editionDigest(JSON.stringify([workId, initialEdition])),
        );
    }
    for (const file of resolved) {
      const workId = verifiedEditionWorks.get(editionIdentity(file));
      if (workId && deleted.has(workId)) scopes.add(file.editionHash!);
    }
    return scopes;
  }

  async function synchronizeAll(
    connection: ConnectedDrive,
    options: AutomaticSyncOptions = {},
  ): Promise<DriveSyncResult> {
    const { auth, accountId } = connection;
    await bindDriveAccount(accountId);
    const result: DriveSyncResult = { changed: false, conflicts: 0 };
    const files = await drive.list(auth);
    const deleted = await syncLibraryChanges(connection, files, () =>
      markLocalChanged(result, options),
    );
    const [catalog, trackedKeys] = await Promise.all([
      listBooks(),
      readDriveSelections(accountId),
    ]);
    const entries = catalog.filter(
      ({ key }) => !deleted.has(workIdentity(key)),
    );
    const tracked = new Set(trackedKeys);
    const localHashes = new Set<string>();
    const conflictingLocal = new Map<string, string>();
    for (const entry of entries) {
      const scope = await editionDigest(entry.key);
      localHashes.add(scope);
      await independently(auth, result, () =>
        syncLocalEdition(
          connection,
          entry,
          scope,
          files,
          tracked.has(entry.key),
          () => markLocalChanged(result, options),
          () => conflictingLocal.set(scope, workIdentity(entry.key)),
        ),
      );
    }
    const resolved = await resolvedEditions(auth, files);
    const distinct = await collapseEquivalentVariants(
      auth,
      resolved,
      result,
      conflictingLocal,
    );
    const plan = automaticDriveEditions(
      distinct,
      localHashes,
      await deletedEditionScopes(resolved, deleted),
    );
    result.conflicts = plan.conflicts;
    const context: RemoteSyncContext = {
      files,
      local: new Map(entries.map((entry) => [workIdentity(entry.key), entry])),
      deleted,
      options,
      result,
      unresolved: new Set(conflictingLocal.values()),
      uninspectable: false,
    };
    const candidates = [...plan.candidates].sort(
      (left, right) =>
        Number(!!left.predecessorHash) - Number(!!right.predecessorHash),
    );
    for (const file of candidates) {
      if (
        file.predecessorHash &&
        localHashes.has(file.predecessorHash) &&
        options.canReplace &&
        !options.canReplace()
      )
        continue;
      const inspected = await independently(auth, result, () =>
        syncRemoteEdition(connection, file, context),
      );
      // Only an unidentified package may hide a competing revision of another work.
      if (!inspected && !lineageIdentified(file)) context.uninspectable = true;
    }
    return result;
  }

  return { connect, list, synchronize, download, synchronizeAll };
}

class ReplacementDeferred extends Error {}

function markLocalChanged(
  result: DriveSyncResult,
  options: AutomaticSyncOptions,
) {
  if (result.changed) return;
  result.changed = true;
  options.localChanged?.();
}

function remoteProgressSignature(files: DriveFile[], scope: string) {
  return files
    .filter(
      ({ kind, editionHash }) => kind === "progress" && editionHash === scope,
    )
    .map(({ digest }) => digest)
    .sort()
    .join(":");
}

function workIdentity(key: string) {
  return (JSON.parse(key) as [string, string])[0];
}

function editionIdentity(file: DriveFile) {
  return `${file.editionHash}:${file.digest}`;
}

function matchesReview(
  review: DriveReplacementReview | undefined,
  file: DriveFile,
  current: CatalogEntry,
) {
  return (
    review?.id === file.id &&
    review.digest === file.digest &&
    review.predecessorKey === current.key
  );
}

function needsReview(
  current: CatalogEntry | undefined,
  file: DriveFile,
  result: DriveSyncResult,
  reviewed?: DriveReplacementReview,
) {
  if (!current?.hasPreviousEdition || matchesReview(reviewed, file, current))
    return false;
  result.review ??= {
    id: file.id,
    digest: file.digest,
    predecessorKey: current.key,
    title: current.title,
  };
  return true;
}

async function isDirectSuccessor(file: DriveFile, current: CatalogEntry) {
  return Boolean(
    file.predecessorHash &&
    file.predecessorHash === (await editionDigest(current.key)),
  );
}

async function independently(
  auth: DriveAuthorization,
  result: DriveSyncResult,
  operation: () => Promise<void>,
) {
  auth.signal?.throwIfAborted();
  try {
    await operation();
    return true;
  } catch (error) {
    auth.signal?.throwIfAborted();
    if (
      error instanceof DriveHttpError &&
      [401, 403, 429].includes(error.status)
    )
      throw error;
    if (
      error instanceof WorkDeletedError ||
      error instanceof ReplacementDeferred
    )
      return true;
    result.failure ??= error;
    return false;
  }
}

async function verifyRevisionMetadata(
  file: DriveFile,
  manifest: RevisionIdentity,
) {
  if (!file.predecessorHash && !file.sourceHash) return;
  const links = await revisionDigests(manifest);
  if (
    (file.predecessorHash && file.predecessorHash !== links?.predecessorHash) ||
    (file.sourceHash && file.sourceHash !== links?.sourceHash)
  )
    throw new Error(
      "Les références de révision déclarées sur Drive sont incohérentes.",
    );
}
