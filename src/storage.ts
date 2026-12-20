import type { LibraryBackupMetadata } from "./backup/library-archive";
import { restoreBookmarkRange } from "./bookmark-range";
import {
  bookmarkAnnotationChanged,
  bookmarkExcerptLength,
  bookmarkGeneration,
  bookmarkLocation,
  bookmarkRevisionDeviceId,
  bookmarkSelectionFragments,
  bookmarkTitleLength,
  canMoveBookmark,
  encodeBookmarkSnapshot,
  maxBookmarkClock,
  mergeBookmarkRecords,
  readBookmarkEdit,
  readBookmarkTarget,
  resolveBookmarkSelection,
  updateBookmarkAnnotation,
  type BookmarkEdit,
  type BookmarkRecord,
  type BookmarkSelection,
  type BookmarkTarget,
} from "./domain/bookmarks";
import {
  archiveContributions,
  mergeArchivedSnapshot,
} from "./domain/backup-recovery";
import {
  mergeLibraryChanges,
  nextLibraryVisitAt,
  sameLibraryChange,
  type LibraryChange,
} from "./domain/library-state";
import {
  folderEventFor,
  folderPath,
  isFolderEvent,
  maxFolderDepth,
  mergeFolderEvents,
  projectLibraryFolders,
  type LibraryFolder,
  type FolderEvent,
  type FolderIntent,
  type LibraryFolders,
} from "./domain/library-folders";
import {
  EMPTY_PROGRESS,
  readingSamplesWithReset,
  summarizeProgress,
  type ProgressState,
  type ReadingIndex,
  type ReadingPosition,
  type ReadingStatus,
  type ReadingSummary,
  type ReadingUnit,
} from "./domain/progress";
import {
  maxProgressEditionDistance,
  maxProgressObjectBytes,
  mergeProgressEvents,
  type ProgressEvent,
} from "./domain/progress-sync";
import {
  mergeTabRecords,
  openedTabs,
  sameTabRecord,
  tabChanges,
  type ReadingTab,
  type ReadingTabChange,
  type ReadingTabRecord,
} from "./domain/reading-tabs";
import { migrateEditionProgress } from "./domain/edition-migration";
import type {
  ImportedBook,
  ImportedFragment,
  ImportedResource,
} from "./import";
import { fingerprint, sha256 } from "./import/identity";
import { extractReadingUnits } from "./reading-index";
import type { TransferTicket } from "./sync/drive-upload";
import {
  initialProgressChanges,
  maxProgressClock,
  type ProgressChange,
  type ProgressJournal,
} from "./sync/local-progress";

export interface CatalogProgress {
  status: ReadingStatus;
  percent: number;
  hasLast: boolean;
  remainingWeight?: number;
}

export interface CatalogEntry {
  key: string;
  title: string;
  firstFragmentId: string | undefined;
  resourceBytes: number;
  progress?: CatalogProgress;
  consultedAt?: number;
  localConsultationOrder?: number;
  sourceEditionId?: string;
  hasPreviousEdition?: boolean;
}

export type Manifest = Omit<ImportedBook, "fragments" | "resources">;

const fontSizes = [14, 16, 18, 20, 22, 24, 26, 28, 30] as const;
export type FontSize = (typeof fontSizes)[number];
export const defaultFontSize = 20;

const readerAppearanceOptions = {
  fontFamily: ["serif", "sans-serif"],
  textWidth: ["narrow", "standard", "wide"],
  lineSpacing: ["tight", "standard", "airy"],
} as const;
export type ReaderAppearance = {
  [
    Key in keyof typeof readerAppearanceOptions
  ]: (typeof readerAppearanceOptions)[Key][number];
};
export const defaultReaderAppearance: Readonly<ReaderAppearance> = {
  fontFamily: "serif",
  textWidth: "standard",
  lineSpacing: "standard",
};

const stores = ["catalog", "manifests", "fragments", "resources"];
const journalHeads = "progress-journal-heads";
const journalEvents = "progress-journal-events";
const remoteEvents = "progress-remote-events";
const previousEditions = "previous-editions";
const restoredDevices = "restored-progress-devices";
// Leave ample local counter space even when Drive contains an aberrant clock.
const maxRemoteProgressClock = 2 ** 48;
const maxArchiveProgressClock = maxRemoteProgressClock / 2;
const driveTickets = "drive-transfer-tickets";
const driveProgress = "drive-progress-cursors";
const driveSelections = "drive-edition-selections";
const selectedEditions = "selected-editions";
const driveBindingPreference = "drive-account-binding";
const driveEnabledPreference = "drive-sync-enabled";
const removedDriveCopiesPreference = "drive-removed-copies";
const consultationOrderPreference = "local-consultation-order";
const sharedLibraryPreference = "shared-library";
const libraryFoldersPreference = "library-folders";
const libraryDriveDigestsKey = "shared-library-verified-digests-v1";
const bookmarkDevicePreference = "bookmark-device";
const editionLocalStores = [
  ...stores,
  "progress",
  "reading-indexes",
  journalHeads,
  journalEvents,
  remoteEvents,
  previousEditions,
  restoredDevices,
];
const editionDriveStores = ["preferences", driveSelections, driveProgress];
const journalWriteStores = [journalHeads, journalEvents, "manifests"];

interface JournalHead {
  deviceId: string;
  clock: number;
}

interface DriveProgressReceipt {
  accountId: string;
  fingerprint: string;
  digests: readonly string[];
}

interface VerifiedDriveProgress extends DriveProgressReceipt {
  deviceId: string;
}

const libraryName =
  import.meta.env.MODE === "demo"
    ? "blacture-demo-library"
    : "blacture-library";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(libraryName, 5);
    request.onupgradeneeded = ({ oldVersion }) => {
      if (oldVersion === 0) {
        for (const store of stores) request.result.createObjectStore(store);
      }
      if (oldVersion < 2) request.result.createObjectStore("preferences");
      if (oldVersion < 3) {
        request.result.createObjectStore("progress");
        request.result.createObjectStore("reading-indexes");
      }
      if (oldVersion < 4) {
        for (const store of [
          journalHeads,
          journalEvents,
          remoteEvents,
          driveTickets,
          driveProgress,
          driveSelections,
        ])
          request.result.createObjectStore(store);
      }
      request.result.createObjectStore(previousEditions);
      request.result.createObjectStore(restoredDevices);
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

async function transact<T>(
  names: string[],
  mode: IDBTransactionMode,
  work: (
    transaction: IDBTransaction,
    capture: (value: T) => void,
    fail: (error: unknown) => void,
  ) => void,
  signal?: AbortSignal,
): Promise<T> {
  const database = await openDatabase();
  try {
    signal?.throwIfAborted();
    return await new Promise<T>((resolve, reject) => {
      const tx = database.transaction(names, mode);
      let value: T;
      const abort = () => {
        try {
          tx.abort();
        } catch (error) {
          if (!(
            error instanceof DOMException && error.name === "InvalidStateError"
          ))
            throw error;
        }
      };
      tx.oncomplete = () => {
        signal?.removeEventListener("abort", abort);
        resolve(value);
      };
      tx.onabort = () => {
        signal?.removeEventListener("abort", abort);
        reject(signal?.reason ?? tx.error ?? new Error("Transaction annulée"));
      };
      signal?.addEventListener("abort", abort, { once: true });
      work(
        tx,
        (result) => {
          value = result;
        },
        (error) => {
          reject(error);
          abort();
        },
      );
    });
  } finally {
    database.close();
  }
}

function writeEdition(
  transaction: IDBTransaction,
  key: string,
  book: ImportedBook,
) {
  const { fragments, resources, ...manifest } = book;
  transaction.objectStore("manifests").add(manifest, key);
  const fragmentStore = transaction.objectStore("fragments");
  for (const fragment of fragments)
    fragmentStore.add(fragment, [key, fragment.id]);
  const resourceStore = transaction.objectStore("resources");
  for (const resource of resources)
    resourceStore.add(resource, [key, resource.id]);
}

export async function saveEdition(
  book: ImportedBook,
  signal?: AbortSignal,
  automaticDriveDownload = false,
): Promise<CatalogEntry> {
  if (book.diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    throw new Error("L’édition présente une perte de contenu.");
  }
  const entry = catalogEntry(book);
  const { key } = entry;

  return transact(
    [...stores, "preferences"],
    "readwrite",
    (tx, capture, fail) => {
      const catalog = tx.objectStore("catalog");
      const state = libraryChangeRequest(tx);
      const folders = libraryFoldersRequest(tx);
      const existing = catalog.getAll();
      withRemovedDriveCopies(tx, (removed, preferences) => {
        if (
          hasWorkDeletion(state.result, book.workId) ||
          folders.result?.projection.hidden.has(book.workId)
        ) {
          fail(new WorkDeletedError());
          return;
        }
        const entries: CatalogEntry[] = existing.result;
        const saved = entries.find(
          (candidate) =>
            !folders.result?.projection.hidden.has(
              workIdentity(candidate.key),
            ) && matchesBook(candidate, book, automaticDriveDownload),
        );
        forgetRemovedCopy(removed, preferences, book.workId);
        capture(saved ?? entry);
        if (saved) return;
        writeEdition(tx, key, book);
        catalog.add(entry, key);
      });
    },
    signal,
  );
}

function catalogEntry(book: ImportedBook): CatalogEntry {
  return {
    key: JSON.stringify([book.workId, book.editionId]),
    title: book.title,
    ...(book.sourceEditionId ? { sourceEditionId: book.sourceEditionId } : {}),
    firstFragmentId: book.fragments[0]?.id,
    resourceBytes: book.resources.reduce(
      (total, resource) => total + resource.bytes.byteLength,
      0,
    ),
  };
}

function read<T>(
  store: string,
  request: (store: IDBObjectStore) => IDBRequest<T>,
  signal?: AbortSignal,
): Promise<T> {
  return transact(
    [store],
    "readonly",
    (tx, capture) => {
      const result = request(tx.objectStore(store));
      result.onsuccess = () => capture(result.result);
    },
    signal,
  );
}

export function listBooks(): Promise<CatalogEntry[]> {
  return transact(["catalog", "preferences"], "readonly", (tx, capture) => {
    const state = libraryChangeRequest(tx);
    const folders = libraryFoldersRequest(tx);
    const catalog = tx.objectStore("catalog").getAll();
    catalog.onsuccess = () => {
      const works = new Map(
        state.result?.records.map((record) => [record.workId, record]),
      );
      capture(
        (catalog.result as CatalogEntry[]).flatMap((entry) => {
          const workId = workIdentity(entry.key);
          const record = works.get(workId);
          if (
            record?.kind === "delete" ||
            folders.result?.projection.hidden.has(workId)
          )
            return [];
          return [record ? { ...entry, consultedAt: record.at } : entry];
        }),
      );
    };
  });
}

export function backfillCatalogReadingTime(
  key: string,
): Promise<CatalogProgress | undefined> {
  return transact(
    ["catalog", "reading-indexes", "progress"],
    "readwrite",
    (tx, capture, fail) => {
      const catalog = tx.objectStore("catalog");
      const stored = catalog.get(key);
      stored.onsuccess = () => {
        const entry: CatalogEntry | undefined = stored.result;
        const summary = entry?.progress;
        capture(summary);
        if (
          !entry ||
          summary?.status !== "partial" ||
          summary.remainingWeight !== undefined
        )
          return;
        const index = tx.objectStore("reading-indexes").get(key);
        const state = tx.objectStore("progress").get(key);
        state.onsuccess = () => {
          if (!index.result || !state.result) return;
          try {
            const { remainingWeight } = summarizeProgress(
              index.result,
              state.result,
            ).book;
            const progress = { ...summary, remainingWeight };
            catalog.put({ ...entry, progress }, key);
            capture(progress);
          } catch (error) {
            fail(error);
          }
        };
      };
    },
  );
}

interface FolderStorage {
  events: FolderEvent[];
  pending: string[];
  projection: LibraryFolders;
  verified: string[];
}

function workRemoved(
  workId: string,
  library: LibraryState | undefined,
  folders: FolderStorage | undefined,
) {
  return (
    hasWorkDeletion(library, workId) || folders?.projection.hidden.has(workId)
  );
}

function libraryFoldersRequest(tx: IDBTransaction) {
  return tx
    .objectStore("preferences")
    .get(libraryFoldersPreference) as IDBRequest<FolderStorage | undefined>;
}

function emptyFolderStorage(): FolderStorage {
  return {
    events: [],
    pending: [],
    projection: projectLibraryFolders([]),
    verified: [],
  };
}

function visibleLibraryFolders(shelf: LibraryFolders, library: LibraryState) {
  const placements = new Map(shelf.placements);
  for (const change of library.records)
    if (change.kind === "delete") placements.delete(change.workId);
  return { ...shelf, placements };
}

export function readLibraryFolders(): Promise<LibraryFolders> {
  return transact(["preferences"], "readonly", (tx, capture) => {
    const folders = libraryFoldersRequest(tx);
    const library = libraryChangeRequest(tx);
    library.onsuccess = () => {
      const state = folders.result ?? emptyFolderStorage();
      capture(
        visibleLibraryFolders(state.projection, readLibraryState(library)),
      );
    };
  });
}

export function readLibraryBackupMetadata(
  signal?: AbortSignal,
): Promise<LibraryBackupMetadata> {
  return transact(
    ["preferences", "catalog"],
    "readonly",
    (tx, capture) => {
      const folders = libraryFoldersRequest(tx);
      const library = libraryChangeRequest(tx);
      const books = tx.objectStore("catalog").getAllKeys() as IDBRequest<
        string[]
      >;
      books.onsuccess = () => {
        const shelf = folders.result?.projection ?? projectLibraryFolders([]);
        const records = readLibraryState(library).records;
        const active = activeBackupWorks(books.result, records, shelf);
        capture({
          capturedAt: Date.now(),
          folders: [...shelf.folders.values()],
          placements: [...shelf.placements].flatMap(([workId, folderId]) =>
            active.has(workId) ? [{ workId, folderId }] : [],
          ),
          visits: records.flatMap((record) =>
            record.kind === "visit" && active.has(record.workId)
              ? [{ workId: record.workId, at: record.at }]
              : [],
          ),
        });
      };
    },
    signal,
  );
}

function activeBackupWorks(
  keys: readonly string[],
  records: readonly LibraryChange[],
  shelf: LibraryFolders,
) {
  const active = new Set(keys.map(workIdentity));
  for (const record of records)
    if (record.kind === "delete") active.delete(record.workId);
  for (const workId of shelf.hidden) active.delete(workId);
  return active;
}

export async function restoreLibraryBackupMetadata(
  metadata: LibraryBackupMetadata,
  restoredWorks: ReadonlyMap<string, string>,
  signal?: AbortSignal,
): Promise<void> {
  signal?.throwIfAborted();
  const restoreId = await sha256(
    new TextEncoder().encode(
      JSON.stringify([
        metadata.capturedAt,
        metadata.folders,
        metadata.placements,
        [...restoredWorks],
      ]),
    ),
  );
  return transact(
    ["preferences", "catalog"],
    "readwrite",
    (tx, _capture, fail) => {
      const folders = libraryFoldersRequest(tx);
      const library = libraryChangeRequest(tx);
      const books = tx.objectStore("catalog").getAllKeys() as IDBRequest<
        string[]
      >;
      books.onsuccess = () => {
        try {
          const shelf = folders.result ?? emptyFolderStorage();
          const state = readLibraryState(library);
          const active = activeBackupWorks(
            books.result,
            state.records,
            shelf.projection,
          );
          const restored = new Map(
            [...restoredWorks].filter(([, workId]) => active.has(workId)),
          );
          restoreBackupFolders(tx, metadata, shelf, restored, restoreId);
          restoreBackupVisits(tx, metadata.visits, state, restored);
        } catch (error) {
          fail(error);
        }
      };
    },
    signal,
  );
}

function restoreBackupFolders(
  tx: IDBTransaction,
  metadata: LibraryBackupMetadata,
  shelf: FolderStorage,
  restored: ReadonlyMap<string, string>,
  restoreId: string,
) {
  const folders = new Map(shelf.projection.folders);
  const placements = new Set(shelf.projection.placements.keys());
  const archived = new Map(
    metadata.folders.map((folder, index) => [folder.id, { folder, index }]),
  );
  const added: FolderEvent[] = [];
  const known = new Set(shelf.events.map(({ id }) => id));

  function add(
    event:
      | Omit<Extract<FolderEvent, { kind: "folder" }>, "id" | "at">
      | Omit<Extract<FolderEvent, { kind: "place" }>, "id" | "at">,
    index: number,
  ) {
    // At the same timestamp, an ordinary UUID sorts after the recovery event.
    // Include the path because two profiles can already know different moves.
    const pathId = fingerprint(JSON.stringify(event));
    const id = `-backup-${restoreId}-${event.kind}-${String(index).padStart(5, "0")}-${pathId}`;
    if (known.has(id)) return;
    const stamped = { ...event, id, at: metadata.capturedAt };
    if (!isFolderEvent(stamped))
      throw new Error("Un dossier de la sauvegarde ne peut pas être restauré.");
    added.push(stamped);
  }

  function ensureFolder(folder: LibraryFolder, index: number) {
    if (folders.has(folder.id)) return;
    const parent =
      folder.parent === null ? undefined : archived.get(folder.parent);
    if (parent) ensureFolder(parent.folder, parent.index);
    // A folder already on this device can have moved into a deeper branch.
    const path = folderPath(folders, folder.parent)
      .slice(0, maxFolderDepth - 1)
      .map(({ id, name }) => ({ id, name }));
    add(
      { kind: "folder", path: [...path, { id: folder.id, name: folder.name }] },
      index,
    );
    folders.set(folder.id, { ...folder, parent: path.at(-1)?.id ?? null });
  }

  for (const [index, folder] of metadata.folders.entries())
    ensureFolder(folder, index);
  for (const [index, { workId, folderId }] of metadata.placements.entries()) {
    const destination = restored.get(workId);
    if (!destination || placements.has(destination)) continue;
    const path = folderPath(folders, folderId).map(({ id, name }) => ({
      id,
      name,
    }));
    add({ kind: "place", workId: destination, path }, index);
    placements.add(destination);
  }
  if (!added.length) return;
  const events = mergeFolderEvents(shelf.events, added);
  tx.objectStore("preferences").put(
    {
      ...shelf,
      events,
      pending: [...shelf.pending, ...added.map(({ id }) => id)],
      projection: projectLibraryFolders(events),
    } satisfies FolderStorage,
    libraryFoldersPreference,
  );
}

function restoreBackupVisits(
  tx: IDBTransaction,
  visits: LibraryBackupMetadata["visits"],
  state: LibraryState,
  restored: ReadonlyMap<string, string>,
) {
  const incoming = visits.flatMap(({ workId, at }): LibraryChange[] => {
    const destination = restored.get(workId);
    return destination ? [{ kind: "visit", workId: destination, at }] : [];
  });
  const prior = new Set(state.records);
  const records = mergeLibraryChanges(state.records, incoming);
  const added = records.filter((record) => !prior.has(record));
  if (added.length)
    writeLibraryState(tx, {
      records,
      pending: mergeLibraryChanges(state.pending, added),
    });
}

export async function readFolderSync(
  signal?: AbortSignal,
): Promise<FolderStorage> {
  return (
    (await read(
      "preferences",
      (store) =>
        store.get(libraryFoldersPreference) as IDBRequest<
          FolderStorage | undefined
        >,
      signal,
    )) ?? emptyFolderStorage()
  );
}

export function changeLibraryFolders(intent: FolderIntent): Promise<void> {
  return transact(
    ["preferences", "catalog"],
    "readwrite",
    (tx, _capture, fail) => {
      const request = libraryFoldersRequest(tx);
      const library = libraryChangeRequest(tx);
      const books = tx.objectStore("catalog").getAllKeys();
      books.onsuccess = () => {
        try {
          const state = request.result ?? emptyFolderStorage();
          if (
            intent.kind === "place" &&
            (state.projection.hidden.has(intent.workId) ||
              !(books.result as string[]).some(
                (key) => workIdentity(key) === intent.workId,
              ))
          )
            throw new Error("Cet ouvrage n’est plus dans la bibliothèque.");
          const shelf =
            intent.kind === "remove-folder"
              ? visibleLibraryFolders(
                  state.projection,
                  readLibraryState(library),
                )
              : state.projection;
          appendFolderEvent(tx, state, shelf, intent);
        } catch (error) {
          fail(error);
        }
      };
    },
  );
}

function appendFolderEvent(
  tx: IDBTransaction,
  state: FolderStorage,
  shelf: LibraryFolders,
  intent: FolderIntent,
) {
  const event = folderEventFor(shelf, intent, {
    at: Math.max(Date.now(), (state.events.at(-1)?.at ?? 0) + 1),
    id: crypto.randomUUID(),
  });
  if (
    new TextEncoder().encode(JSON.stringify([event])).byteLength >
    maxProgressObjectBytes
  )
    throw new Error(
      "Le dossier contient trop d’éléments pour cette opération.",
    );
  const events = [...state.events, event];
  tx.objectStore("preferences").put(
    {
      ...state,
      events,
      pending: [...state.pending, event.id],
      projection: projectLibraryFolders(events),
    } satisfies FolderStorage,
    libraryFoldersPreference,
  );
}

export function mergeFolderSync(
  incoming: readonly FolderEvent[],
  digests: readonly string[],
  acknowledged: ReadonlySet<string>,
  signal?: AbortSignal,
): Promise<boolean> {
  return transact(
    ["preferences"],
    "readwrite",
    (tx, capture) => {
      const request = libraryFoldersRequest(tx);
      request.onsuccess = () => {
        const state = request.result ?? emptyFolderStorage();
        const events = mergeFolderEvents(state.events, incoming);
        const changed = events.length !== state.events.length;
        const pending = state.pending.filter((id) => !acknowledged.has(id));
        const verified = [...new Set([...state.verified, ...digests])];
        capture(changed);
        if (
          !changed &&
          pending.length === state.pending.length &&
          verified.length === state.verified.length
        )
          return;
        tx.objectStore("preferences").put(
          {
            events,
            pending,
            verified,
            projection: changed
              ? projectLibraryFolders(events)
              : state.projection,
          } satisfies FolderStorage,
          libraryFoldersPreference,
        );
      };
    },
    signal,
  );
}

function workIdentity(key: string) {
  return (JSON.parse(key) as [string, string])[0];
}

function editionRange(key: string) {
  // A compound string prefix ends before the first array value.
  return IDBKeyRange.bound([key], [key, []], false, true);
}

export function matchesBook(
  entry: CatalogEntry,
  book: ImportedBook,
  matchWork = false,
) {
  const [workId, editionId] = JSON.parse(entry.key) as [string, string];
  const hasSource = Boolean(entry.sourceEditionId || book.sourceEditionId);
  if (workId === book.workId)
    return hasSource || matchWork || editionId === book.editionId;
  return (
    hasSource &&
    canMatchSourceAcrossWorks(workId, book.workId) &&
    (entry.sourceEditionId ?? editionId) ===
      (book.sourceEditionId ?? book.editionId)
  );
}

function canMatchSourceAcrossWorks(first: string, second: string) {
  return ![first, second].some((id) => id.startsWith("copy-"));
}

function orderEditionFragments(
  manifest: Manifest,
  stored: readonly ImportedFragment[],
): ImportedFragment[] {
  const fragments = new Map(stored.map((fragment) => [fragment.id, fragment]));
  const ordered: ImportedFragment[] = [];
  for (const section of manifest.sections) {
    for (const id of section.fragmentIds) {
      const fragment = fragments.get(id);
      if (fragment?.sectionId !== section.id)
        throw new Error("Édition incohérente.");
      ordered.push(fragment);
      fragments.delete(id);
    }
  }
  if (ordered.length !== stored.length) throw new Error("Édition incohérente.");
  return ordered;
}

function readEditionResources(
  tx: IDBTransaction,
  key: string,
  fragments: readonly ImportedFragment[],
  capture: (resources: ImportedResource[]) => void,
  fail: (error: unknown) => void,
) {
  const ids = new Set(fragments.flatMap((fragment) => fragment.resourceIds));
  const resources: ImportedResource[] = [];
  const store = tx.objectStore("resources");
  for (const id of ids) {
    const request = store.get([key, id]);
    request.onsuccess = () => {
      const resource: ImportedResource | undefined = request.result;
      if (resource?.id !== id) {
        fail(new Error("Ressource de l’édition introuvable."));
        return;
      }
      resources.push(resource);
      if (resources.length === ids.size) capture(resources);
    };
  }
  if (ids.size === 0) capture(resources);
}

function readEditionContent(
  tx: IDBTransaction,
  key: string,
  capture: (value: Omit<ImportedBook, "resources">) => void,
  fail: (error: unknown) => void,
) {
  const catalog = tx.objectStore("catalog").getKey(key);
  const manifestRequest = tx.objectStore("manifests").get(key);
  const fragmentsRequest = tx
    .objectStore("fragments")
    .getAll(editionRange(key));
  fragmentsRequest.onsuccess = () => {
    const manifest: Manifest | undefined = manifestRequest.result;
    if (catalog.result === undefined || !manifest) {
      fail(new Error("Ouvrage introuvable."));
      return;
    }
    try {
      if (JSON.stringify([manifest.workId, manifest.editionId]) !== key)
        throw new Error("Édition incohérente.");
      const fragments = orderEditionFragments(
        manifest,
        fragmentsRequest.result,
      );
      capture({ ...manifest, fragments });
    } catch (error) {
      fail(error);
    }
  };
}

function readEditionSnapshot(
  tx: IDBTransaction,
  key: string,
  capture: (value: ImportedBook) => void,
  fail: (error: unknown) => void,
) {
  readEditionContent(
    tx,
    key,
    (book) =>
      readEditionResources(
        tx,
        key,
        book.fragments,
        (resources) => capture({ ...book, resources }),
        fail,
      ),
    fail,
  );
}

export function exportEdition(
  key: string,
  signal?: AbortSignal,
): Promise<ImportedBook> {
  return transact(
    stores,
    "readonly",
    (tx, capture, fail) => readEditionSnapshot(tx, key, capture, fail),
    signal,
  );
}

export interface BookBackupSnapshot {
  book: ImportedBook;
  progress: ProgressState;
  events: ProgressEvent[];
  bookmarks?: BookmarkRecord[];
}

export class BackupAlreadyPresentError extends Error {
  override name = "BackupAlreadyPresentError";

  constructor() {
    super("Cet ouvrage figure déjà dans la bibliothèque.");
  }
}

export class BackupDifferentEditionError extends Error {
  override name = "BackupDifferentEditionError";

  constructor() {
    super("La sauvegarde correspond à une autre édition de l’ouvrage.");
  }
}

export function exportBookBackup(
  key: string,
  signal?: AbortSignal,
): Promise<BookBackupSnapshot> {
  return transact(
    [...stores, "progress", journalEvents, remoteEvents, "preferences"],
    "readonly",
    (tx, capture, fail) => readBackupSnapshot(tx, key, capture, fail),
    signal,
  );
}

function readBackupSnapshot(
  tx: IDBTransaction,
  key: string,
  capture: (snapshot: BookBackupSnapshot) => void,
  fail: (error: unknown) => void,
) {
  const progress = tx.objectStore("progress").get(key);
  const local = readLocalEvents(tx, key);
  const remote = readRemoteEvents(tx, key);
  readEditionSnapshot(
    tx,
    key,
    (book) => {
      const request = tx
        .objectStore("preferences")
        .get(bookmarkStateKey(book.workId));
      request.onsuccess = () => {
        const bookmarks = (request.result as BookmarkSyncState | undefined)
          ?.records;
        capture({
          book,
          progress: progress.result ?? initialProgress(),
          events: [...local.result, ...remote.result],
          ...(bookmarks?.length ? { bookmarks } : {}),
        });
      };
    },
    fail,
  );
}

export function exportPreviousEdition(
  key: string,
  signal?: AbortSignal,
): Promise<BookBackupSnapshot | undefined> {
  return read(previousEditions, (store) => store.get(key), signal);
}

function removeEdition(transaction: IDBTransaction, key: string) {
  removeEditions(transaction, [key]);
}

function removeEditions(transaction: IDBTransaction, keys: readonly string[]) {
  if (!keys.length) return;
  clearEditionDriveState(transaction, keys);
  for (const key of keys) {
    for (const store of [
      "catalog",
      "manifests",
      "progress",
      "reading-indexes",
      journalHeads,
      previousEditions,
      restoredDevices,
    ])
      transaction.objectStore(store).delete(key);
    for (const store of ["fragments", "resources", journalEvents, remoteEvents])
      transaction.objectStore(store).delete(editionRange(key));
  }
}

export class LocalCopyRemovedError extends Error {
  constructor() {
    super("L’ouvrage a été retiré de cet appareil.");
  }
}

export class WorkDeletedError extends Error {
  constructor() {
    super("Cet ouvrage a été supprimé de la bibliothèque commune.");
  }
}

interface LibraryState {
  records: LibraryChange[];
  pending: LibraryChange[];
}

function libraryChangeRequest(
  tx: IDBTransaction,
): IDBRequest<LibraryState | undefined> {
  return tx.objectStore("preferences").get(sharedLibraryPreference);
}

function hasWorkDeletion(state: LibraryState | undefined, workId: string) {
  return (
    state?.records.some(
      (record) => record.workId === workId && record.kind === "delete",
    ) ?? false
  );
}

function readLibraryState(
  request: IDBRequest<LibraryState | undefined>,
): LibraryState {
  return request.result ?? { records: [], pending: [] };
}

export async function readLibraryChanges(
  signal?: AbortSignal,
): Promise<LibraryState> {
  return (
    (await read<LibraryState | undefined>(
      "preferences",
      (preferences) => preferences.get(sharedLibraryPreference),
      signal,
    )) ?? { records: [], pending: [] }
  );
}

function writeLibraryState(tx: IDBTransaction, state: LibraryState) {
  tx.objectStore("preferences").put(state, sharedLibraryPreference);
}

function recordLibraryChange(
  tx: IDBTransaction,
  state: LibraryState,
  change: LibraryChange,
) {
  writeLibraryState(tx, {
    records: mergeLibraryChanges(state.records, [change]),
    pending: mergeLibraryChanges(state.pending, [change]),
  });
}

function removeWork(
  tx: IDBTransaction,
  keys: readonly string[],
  workIds: ReadonlySet<string>,
) {
  const removed = keys.filter((key) => workIds.has(workIdentity(key)));
  removeEditions(tx, removed);
  const store = tx.objectStore("preferences");
  for (const workId of workIds) store.delete(bookmarkStateKey(workId));
  const tabs = store.get(readingTabsPreference) as IDBRequest<
    ReadingTabsState | undefined
  >;
  tabs.onsuccess = () => {
    const state = tabs.result;
    if (!state) return;
    const records = state.records.filter(({ workId }) => !workIds.has(workId));
    if (records.length !== state.records.length)
      writeReadingTabs(tx, {
        ...state,
        records,
        pending: state.pending.filter(({ workId }) => !workIds.has(workId)),
      });
  };
  return removed.length > 0;
}

const readingTabsPreference = "reading-tabs";

interface ReadingTabsState {
  records: ReadingTabRecord[];
  pending: ReadingTabRecord[];
  digests: string[];
}

export interface ReadingTabBatch {
  digest: string;
  records: readonly ReadingTabRecord[];
}

function readTabsRequest(
  tx: IDBTransaction,
): IDBRequest<ReadingTabsState | undefined> {
  return tx.objectStore("preferences").get(readingTabsPreference);
}

function writeReadingTabs(tx: IDBTransaction, state: ReadingTabsState) {
  tx.objectStore("preferences").put(state, readingTabsPreference);
}

function emptyTabs(): ReadingTabsState {
  return { records: [], pending: [], digests: [] };
}

export async function readReadingTabs(): Promise<ReadingTab[]> {
  const state = await read<ReadingTabsState | undefined>(
    "preferences",
    (store) => store.get(readingTabsPreference),
  );
  return openedTabs(state?.records ?? []);
}

export function changeReadingTabs(
  change: ReadingTabChange,
): Promise<ReadingTab[]> {
  return transact<ReadingTab[]>(["preferences"], "readwrite", (tx, capture) => {
    const library = libraryChangeRequest(tx);
    const tabs = readTabsRequest(tx);
    tabs.onsuccess = () => {
      const state = tabs.result ?? emptyTabs();
      const edits = hasWorkDeletion(library.result, change.workId)
        ? []
        : tabChanges(state.records, change);
      const records = mergeTabRecords(state.records, edits);
      if (edits.length)
        writeReadingTabs(tx, {
          ...state,
          records,
          pending: mergeTabRecords(state.pending, edits),
        });
      capture(openedTabs(records));
    };
  });
}

export async function readReadingTabsSync(
  accountId: string,
  signal?: AbortSignal,
) {
  return transact<ReadingTabsState>(
    ["preferences"],
    "readonly",
    (tx, capture, fail) => {
      const binding = tx.objectStore("preferences").get(driveBindingPreference);
      const tabs = readTabsRequest(tx);
      tabs.onsuccess = () => {
        if (binding.result !== accountId) fail(differentDriveAccount());
        else capture(tabs.result ?? emptyTabs());
      };
    },
    signal,
  );
}

function mergeTabBatches(
  state: ReadingTabsState,
  library: LibraryState | undefined,
  batches: readonly ReadingTabBatch[],
): ReadingTabsState {
  const incoming = batches
    .flatMap(({ records }) => records)
    .filter(({ workId }) => !hasWorkDeletion(library, workId));
  const remote = new Map(
    mergeTabRecords([], incoming).map((record) => [record.workId, record]),
  );
  const records = mergeTabRecords(state.records, incoming);
  const winners = new Map(records.map((record) => [record.workId, record]));
  const pending = state.pending.filter(
    (record) =>
      sameTabRecord(record, winners.get(record.workId)) &&
      !sameTabRecord(record, remote.get(record.workId)),
  );
  return {
    records,
    pending,
    digests: [
      ...new Set([...state.digests, ...batches.map(({ digest }) => digest)]),
    ],
  };
}

export function mergeReadingTabBatches(
  accountId: string,
  batches: readonly ReadingTabBatch[],
  signal?: AbortSignal,
): Promise<boolean> {
  return transact<boolean>(
    ["preferences"],
    "readwrite",
    (tx, capture, fail) => {
      const binding = tx.objectStore("preferences").get(driveBindingPreference);
      const library = libraryChangeRequest(tx);
      const tabs = readTabsRequest(tx);
      tabs.onsuccess = () => {
        if (binding.result !== accountId) {
          fail(differentDriveAccount());
          return;
        }
        const state = tabs.result ?? emptyTabs();
        const merged = mergeTabBatches(state, library.result, batches);
        writeReadingTabs(tx, merged);
        capture(
          merged.records.some((record, i) => record !== state.records[i]),
        );
      };
    },
    signal,
  );
}

export function deleteBookEverywhere(
  key: string,
  signal?: AbortSignal,
): Promise<boolean> {
  const workId = workIdentity(key);
  return transact(
    [...editionLocalStores, ...editionDriveStores],
    "readwrite",
    (tx, capture, fail) => {
      const state = libraryChangeRequest(tx);
      const binding = tx.objectStore("preferences").get(driveBindingPreference);
      const folders = libraryFoldersRequest(tx);
      const keys = tx.objectStore("catalog").getAllKeys() as IDBRequest<
        string[]
      >;
      keys.onsuccess = () => {
        const shared = binding.result !== undefined;
        capture(shared);
        if (hasWorkDeletion(state.result, workId)) return;
        if (!keys.result.includes(key)) {
          fail(new Error("L’ouvrage a changé depuis l’ouverture de son menu."));
          return;
        }
        const library = readLibraryState(state);
        if (shared)
          recordLibraryChange(tx, library, { kind: "delete", workId });
        else {
          forgetLibraryConsultation(tx, library, workId);
          const shelf = folders.result;
          if (shelf?.projection.placements.get(workId)) {
            try {
              appendFolderEvent(tx, shelf, shelf.projection, {
                kind: "place",
                workId,
                parent: null,
              });
            } catch (error) {
              fail(error);
              return;
            }
          }
        }
        removeWork(tx, keys.result, new Set([workId]));
      };
    },
    signal,
  );
}

function forgetLibraryConsultation(
  tx: IDBTransaction,
  state: LibraryState,
  workId: string,
) {
  const records = state.records.filter((record) => record.workId !== workId);
  if (records.length === state.records.length) return;
  const pending = state.pending.filter((record) => record.workId !== workId);
  writeLibraryState(tx, { records, pending });
}

function unconfirmedLibraryChanges(
  pending: readonly LibraryChange[],
  confirmed: ReadonlyMap<string, LibraryChange>,
) {
  return pending.filter((change) => {
    const sent = confirmed.get(change.workId);
    return !sent || !sameLibraryChange(change, sent);
  });
}

export function acknowledgeLibraryChanges(
  sent: readonly LibraryChange[],
  signal?: AbortSignal,
): Promise<void> {
  const confirmed = new Map(sent.map((change) => [change.workId, change]));
  return transact(
    ["preferences"],
    "readwrite",
    (tx) => {
      const request = libraryChangeRequest(tx);
      request.onsuccess = () => {
        const state = readLibraryState(request);
        const pending = unconfirmedLibraryChanges(state.pending, confirmed);
        if (pending.length !== state.pending.length)
          writeLibraryState(tx, { ...state, pending });
      };
    },
    signal,
  );
}

export function mergeRemoteLibraryChanges(
  incoming: readonly LibraryChange[],
  signal?: AbortSignal,
): Promise<boolean> {
  return transact(
    [...editionLocalStores, ...editionDriveStores],
    "readwrite",
    (tx, capture) => {
      const state = libraryChangeRequest(tx);
      state.onsuccess = () => {
        const previous = readLibraryState(state);
        const records = mergeLibraryChanges(previous.records, incoming);
        const winners = new Map(
          records.map((record) => [record.workId, record]),
        );
        const pending = unconfirmedLibraryChanges(
          previous.pending,
          new Map(incoming.map((record) => [record.workId, record])),
        ).filter((record) =>
          sameLibraryChange(record, winners.get(record.workId)!),
        );
        const changed =
          records.length !== previous.records.length ||
          records.some((record, i) => record !== previous.records[i]);
        if (changed || pending.length !== previous.pending.length)
          writeLibraryState(tx, { records, pending });
        purgeDeletedLibraryWorks(tx, records, (purged) =>
          capture(changed || purged),
        );
      };
    },
    signal,
  );
}

function purgeDeletedLibraryWorks(
  tx: IDBTransaction,
  records: readonly LibraryChange[],
  complete: (purged: boolean) => void,
) {
  const removed = new Set(
    records.filter(({ kind }) => kind === "delete").map(({ workId }) => workId),
  );
  if (!removed.size) {
    complete(false);
    return;
  }
  const keys = tx.objectStore("catalog").getAllKeys() as IDBRequest<string[]>;
  keys.onsuccess = () => complete(removeWork(tx, keys.result, removed));
}

function withRemovedDriveCopies(
  tx: IDBTransaction,
  visit: (removed: Map<string, string>, store: IDBObjectStore) => void,
) {
  const store = tx.objectStore("preferences");
  const saved = store.get(removedDriveCopiesPreference);
  saved.onsuccess = () => visit(saved.result ?? new Map(), store);
}

function forgetRemovedCopy(
  removed: Map<string, string>,
  store: IDBObjectStore,
  workId: string,
) {
  if (removed.delete(workId)) store.put(removed, removedDriveCopiesPreference);
}

export async function readRemovedDriveCopies(): Promise<
  ReadonlyMap<string, string>
> {
  return (
    (await read<Map<string, string> | undefined>("preferences", (store) =>
      store.get(removedDriveCopiesPreference),
    )) ?? new Map()
  );
}

type RestoredClocks = number[] | { clocks: number[]; generation: string };
type RestoredJournals = Map<string, RestoredClocks>;

function restoredCursorKey(
  key: string,
  deviceId: string,
  clocks?: RestoredClocks,
) {
  return JSON.stringify(
    clocks && !Array.isArray(clocks)
      ? ["restored", key, deviceId, clocks.generation]
      : ["restored", key, deviceId],
  );
}

function clocksFrom(entry: RestoredClocks) {
  return Array.isArray(entry) ? entry : entry.clocks;
}

function clearEditionDriveState(tx: IDBTransaction, keys: readonly string[]) {
  const account = tx.objectStore("preferences").get(driveBindingPreference);
  for (const key of keys) {
    const devices = tx.objectStore(restoredDevices).get(key);
    devices.onsuccess = () => {
      if (!account.result) return;
      const cursors = tx.objectStore(driveProgress);
      cursors.delete([account.result, key]);
      cursors.delete(driveProgressReceiptKey(account.result, key));
      const restored: RestoredJournals | undefined = devices.result;
      for (const [deviceId, clocks] of restored ?? [])
        cursors.delete([
          account.result,
          restoredCursorKey(key, deviceId, clocks),
        ]);
    };
  }
  account.onsuccess = () => {
    if (account.result) clearDriveSelections(tx, account.result, keys);
  };
}

function clearDriveSelections(
  tx: IDBTransaction,
  accountId: string,
  keys: readonly string[],
) {
  const removed = new Set(keys);
  const store = tx.objectStore(driveSelections);
  const selectionKey = [accountId, selectedEditions];
  const selection = store.get(selectionKey);
  selection.onsuccess = () => {
    const selected: string[] = selection.result ?? [];
    const kept = selected.filter((value) => !removed.has(value));
    if (kept.length < selected.length) store.put(kept, selectionKey);
  };
}

export function removeLocalEdition(
  key: string,
  signal?: AbortSignal,
): Promise<void> {
  return transact(
    [...editionLocalStores, ...editionDriveStores],
    "readwrite",
    (tx) => {
      const entry = tx.objectStore("catalog").get(key);
      withRemovedDriveCopies(tx, (removed, preferences) => {
        if (entry.result) {
          const [workId] = JSON.parse(key) as [string, string];
          removed.set(workId, key);
          preferences.put(removed, removedDriveCopiesPreference);
          preferences.delete(bookmarkStateKey(workId));
        }
        removeEdition(tx, key);
      });
    },
    signal,
  );
}

function editionRender(book: Omit<ImportedBook, "resources">) {
  const fragments = book.fragments.map(
    ({ id, html, blockIds, resourceIds }) => [
      id,
      fingerprint(html),
      blockIds,
      resourceIds,
    ],
  );
  const compare = (left: string, right: string) =>
    left === right ? 0 : left < right ? -1 : 1;
  const destinations = Object.entries(book.destinations).sort(
    ([left], [right]) => compare(left, right),
  );
  const diagnostics = [...book.diagnostics].sort((left, right) =>
    compare(left.code, right.code),
  );
  return JSON.stringify([
    book.sourceEditionId ?? book.editionId,
    book.sections,
    Object.fromEntries(destinations),
    diagnostics,
    fragments,
  ]);
}

export async function matchesEditionRender(
  key: string,
  incoming: ImportedBook,
  signal?: AbortSignal,
): Promise<boolean> {
  signal?.throwIfAborted();
  const expected = editionRender(incoming);
  return transact(
    ["catalog", "manifests", "fragments"],
    "readonly",
    (tx, capture, fail) =>
      readEditionContent(
        tx,
        key,
        (stored) => capture(editionRender(stored) === expected),
        fail,
      ),
    signal,
  );
}

export async function replaceEdition(
  key: string,
  incoming: ImportedBook,
  signal?: AbortSignal,
) {
  return prepareReplacement(key, incoming, signal);
}

export async function replaceWithBookBackup(
  key: string,
  snapshot: BookBackupSnapshot,
  signal?: AbortSignal,
) {
  return prepareReplacement(key, snapshot.book, signal, snapshot);
}

async function prepareReplacement(
  key: string,
  incoming: ImportedBook,
  signal?: AbortSignal,
  backup?: BookBackupSnapshot,
) {
  signal?.throwIfAborted();
  if (incoming.diagnostics.some(({ severity }) => severity === "error"))
    throw new Error("L’édition présente une perte de contenu.");
  const previous = await readManifest(key, signal);
  if (!previous) throw new Error("Ouvrage introuvable.");
  const { workId, editionId: replacedId, title } = previous;
  const render = editionRender(incoming);
  const editionId = await sha256(
    new TextEncoder().encode(JSON.stringify([replacedId, render])),
  );
  const book: ImportedBook = {
    ...incoming,
    workId,
    title,
    editionId,
    sourceEditionId: incoming.sourceEditionId ?? incoming.editionId,
    replacesEditionId: replacedId,
  };
  const index = indexFromBook(book);
  if (backup) verifyReadingProjection(index, backup);
  return publishReplacement(key, book, index, [], signal, {
    render,
    ...(backup ? { backup } : {}),
  });
}

export function adoptDriveEdition(
  previousKey: string,
  book: ImportedBook,
  index: ReadingIndex,
  received: readonly ProgressEvent[],
  signal?: AbortSignal,
  receipt?: DriveProgressReceipt,
) {
  const [workId, editionId] = JSON.parse(previousKey) as [string, string];
  if (
    workId !== book.workId ||
    editionId !== book.replacesEditionId ||
    editionId === book.editionId
  )
    throw new Error("Cette édition ne remplace pas la copie locale.");
  return publishReplacement(
    previousKey,
    book,
    index,
    received,
    signal,
    undefined,
    receipt,
  );
}

function keepLocalConsultation(
  entries: readonly CatalogEntry[],
  previousKey: string,
  progress: ProgressState,
) {
  if (!progress.last) return {};
  const order = entries.find(
    ({ key }) => key === previousKey,
  )?.localConsultationOrder;
  return order === undefined ? {} : { localConsultationOrder: order };
}

function publishReplacement(
  key: string,
  book: ImportedBook,
  nextIndex: ReadingIndex,
  received: readonly ProgressEvent[],
  signal?: AbortSignal,
  source?: ReplacementSource,
  receipt?: DriveProgressReceipt,
) {
  return transact<ReplacementResult>(
    [...editionLocalStores, ...editionDriveStores],
    "readwrite",
    (tx, capture, fail) => {
      const indexes = tx.objectStore("reading-indexes");
      const archivedIndex = indexes.get(key);
      const catalog = tx.objectStore("catalog");
      const otherBooks = catalog.getAll();
      const library = libraryChangeRequest(tx);
      library.onsuccess = () => {
        if (hasWorkDeletion(library.result, book.workId)) {
          fail(new WorkDeletedError());
          return;
        }
        readBackupSnapshot(
          tx,
          key,
          (previous) => {
            try {
              if (source && sameReplacementContent(previous.book, source)) {
                mergeReplacingIdenticalContent(
                  tx,
                  key,
                  previous.book,
                  nextIndex,
                  source.backup,
                  capture,
                  fail,
                );
                return;
              }
              capture(
                writeReplacement(
                  tx,
                  {
                    key,
                    book,
                    nextIndex,
                    received,
                    previous,
                    previousIndex: archivedIndex.result,
                    entries: otherBooks.result,
                    ...(source?.backup ? { backup: source.backup } : {}),
                    ...(receipt ? { receipt } : {}),
                  },
                  fail,
                ),
              );
            } catch (error) {
              fail(signal?.aborted ? signal.reason : error);
            }
          },
          fail,
        );
      };
    },
    signal,
  );
}

interface ReplacementSource {
  render: string;
  backup?: BookBackupSnapshot;
}

interface ReplacementResult {
  key: string;
  omitted: number;
  replaced: boolean;
  backupMerged?: boolean;
}

function sameReplacementContent(book: ImportedBook, source: ReplacementSource) {
  return source.backup
    ? sameBackupRender(book, source.backup.book)
    : editionRender(book) === source.render;
}

function mergeReplacingIdenticalContent(
  tx: IDBTransaction,
  key: string,
  book: ImportedBook,
  index: ReadingIndex,
  backup: BookBackupSnapshot | undefined,
  capture: (result: ReplacementResult) => void,
  fail: (error: unknown) => void,
) {
  const result = { key, omitted: 0, replaced: false };
  if (!backup) {
    capture(result);
    return;
  }
  mergeBackupData(
    tx,
    key,
    book,
    index,
    backup,
    (backupMerged) => capture({ ...result, backupMerged }),
    fail,
  );
}

interface EditionReplacement {
  key: string;
  book: ImportedBook;
  nextIndex: ReadingIndex;
  previous: BookBackupSnapshot;
  previousIndex: ReadingIndex | undefined;
  entries: readonly CatalogEntry[];
  received: readonly ProgressEvent[];
  backup?: BookBackupSnapshot;
  receipt?: DriveProgressReceipt;
}

function writeReplacement(
  tx: IDBTransaction,
  {
    key,
    book,
    nextIndex,
    previous,
    previousIndex,
    entries,
    received,
    backup,
    receipt,
  }: EditionReplacement,
  fail: (error: unknown) => void,
): ReplacementResult {
  if (entries.some((other) => other.key !== key && matchesBook(other, book)))
    throw new Error(
      "Cette édition correspond déjà à un autre ouvrage de la bibliothèque.",
    );
  const { progress, omitted } = migrateEditionProgress(
    previousIndex ?? indexFromBook(previous.book),
    nextIndex,
    previous.progress,
  );
  const entry = catalogEntry(book);
  tx.objectStore(previousEditions).add(previous, entry.key);
  removeEdition(tx, key);
  writeEdition(tx, entry.key, book);
  tx.objectStore("reading-indexes").add(nextIndex, entry.key);
  const merged = importReplacementProgress(
    tx,
    entry.key,
    nextIndex,
    backup
      ? mergeArchivedSnapshot(nextIndex, progress, backup.progress)
      : progress,
    received,
    previous.events,
    receipt,
  );
  if (backup?.bookmarks?.length) mergeImportedBookmarks(tx, book, backup, fail);
  tx.objectStore("progress").add(merged, entry.key);
  tx.objectStore("catalog").add(
    {
      ...entry,
      hasPreviousEdition: true,
      progress: readingCatalogProgress(nextIndex, merged),
      ...keepLocalConsultation(entries, key, progress),
    },
    entry.key,
  );
  return { key: entry.key, omitted, replaced: true };
}

function importReplacementProgress(
  tx: IDBTransaction,
  key: string,
  index: ReadingIndex,
  migrated: ProgressState,
  received: readonly ProgressEvent[],
  previous: readonly ProgressEvent[],
  receipt?: DriveProgressReceipt,
) {
  const inherited = inheritedResetChanges(migrated, previous);
  const changes = initialProgressChanges(migrated, index.sections, true).map(
    (change) =>
      change.kind === "migrate"
        ? {
            ...change,
            samples: readingSamplesWithReset(index, migrated, change.samples),
          }
        : change,
  );
  const head = { deviceId: crypto.randomUUID(), clock: 0 };
  const written = writeProgressEvents(tx, key, head, [
    ...inherited,
    ...changes,
  ]);
  if (received.length === 0 && inherited.length === 0) return migrated;
  const progress = mergeProgressEvents(index, [...written, ...received]);
  appendRemoteEvents(
    tx,
    key,
    { ...head, clock: written.length },
    received,
    written,
    [],
  );
  if (receipt)
    saveDriveProgressReceipt(
      tx,
      key,
      { ...receipt, deviceId: head.deviceId },
      undefined,
    );
  return progress;
}

function inheritedResetChanges(
  state: ProgressState,
  previous: readonly ProgressEvent[],
): ProgressChange[] {
  if (!state.resets) return [];
  const identity = (scopeId: string, resetId: string) =>
    JSON.stringify([scopeId, resetId]);
  const origins = new Map(
    previous
      .filter((event) => event.kind === "reset")
      .map((event) => [identity(event.scopeId, event.resetId), event]),
  );
  return Object.entries(state.resets).map(([scopeId, resetId]) => {
    const reset = origins.get(identity(scopeId, resetId));
    if (!reset)
      throw new Error(
        "Impossible de retrouver la remise à zéro de l’édition précédente.",
      );
    const { deviceId, clock } = reset;
    const origin = reset.inherited;
    return {
      kind: "reset",
      scopeId,
      resetId,
      inherited: origin
        ? {
            ...origin,
            distance: Math.min(
              maxProgressEditionDistance,
              (origin.distance ?? 1) + 1,
            ),
          }
        : { deviceId, clock },
    };
  });
}

function readingCatalogProgress(index: ReadingIndex, state: ProgressState) {
  return catalogProgressSummary(summarizeProgress(index, state).book, state);
}

export function catalogProgressSummary(
  { status, percent, remainingWeight }: ReadingSummary,
  state: ProgressState,
): CatalogProgress {
  return { status, percent, hasLast: Boolean(state.last), remainingWeight };
}

function matchingRecords<T>(
  left: Record<string, T>,
  right: Record<string, T>,
  matches: (sample: T, other: T) => boolean,
) {
  const entries = Object.entries(left);
  return (
    entries.length === Object.keys(right).length &&
    entries.every(
      ([key, value]) =>
        Object.hasOwn(right, key) && matches(value, right[key]!),
    )
  );
}

function matchingResetScopes(left: ProgressState, right: ProgressState) {
  return (
    matchingRecords(
      left.resets ?? {},
      right.resets ?? {},
      (actual, expected) => actual === expected,
    ) &&
    matchingRecords(
      left.inheritedResets ?? {},
      right.inheritedResets ?? {},
      (actual, expected) => actual === expected,
    )
  );
}

function positionFields(position?: ReadingPosition) {
  return JSON.stringify([
    position?.fragmentId,
    position?.blockId,
    position?.anchor,
  ]);
}

function verifyReadingProjection(
  index: ReadingIndex,
  { events, progress }: BookBackupSnapshot,
) {
  if (events.length === 0 && !Object.keys(progress.resets ?? {}).length) return;
  if (events.some(({ clock }) => clock > maxArchiveProgressClock))
    throw new Error("Horloge de progression sauvegardée hors limites.");
  const projected = mergeProgressEvents(index, events);
  if (
    positionFields(projected.last) !== positionFields(progress.last) ||
    !matchingResetScopes(projected, progress) ||
    !matchingRecords(
      projected.modes,
      progress.modes,
      (left, right) => left === right,
    ) ||
    !matchingRecords(
      projected.observations,
      progress.observations,
      (left, right) =>
        left.coverage === right.coverage &&
        Math.abs(left.elapsedMs - right.elapsedMs) < 1e-7,
    )
  )
    throw new Error(
      "Le journal de la sauvegarde ne correspond pas à sa progression.",
    );
}

export function validateBookBackup(snapshot: BookBackupSnapshot): void {
  verifyReadingProjection(indexFromBook(snapshot.book), snapshot);
}

export function mergeBookBackup(
  key: string,
  snapshot: BookBackupSnapshot,
  signal?: AbortSignal,
): Promise<{ changed: boolean }> {
  return transact(
    [...editionLocalStores, ...editionDriveStores],
    "readwrite",
    (tx, capture, fail) => {
      const library = libraryChangeRequest(tx);
      readEditionContent(
        tx,
        key,
        (book) => {
          if (hasWorkDeletion(library.result, book.workId)) {
            fail(new WorkDeletedError());
            return;
          }
          if (
            book.workId !== snapshot.book.workId ||
            !sameBackupRender(book, snapshot.book)
          ) {
            fail(new BackupDifferentEditionError());
            return;
          }
          const index = indexFromBook(snapshot.book);
          verifyReadingProjection(index, snapshot);
          mergeBackupData(
            tx,
            key,
            book,
            index,
            snapshot,
            (changed) => capture({ changed }),
            fail,
          );
        },
        fail,
      );
    },
    signal,
  );
}

function sameBackupRender(
  current: Omit<ImportedBook, "resources">,
  incoming: ImportedBook,
) {
  if (backupRenderReferences(current) !== backupRenderReferences(incoming))
    return false;
  return current.fragments.every(
    ({ html }, index) => html === incoming.fragments[index]?.html,
  );
}

function backupRenderReferences(book: Omit<ImportedBook, "resources">) {
  const sections = book.sections.map(
    ({ id, parentId, title, level, fragmentIds }) => [
      id,
      parentId,
      title,
      level,
      fragmentIds,
    ],
  );
  const anchors = Object.entries(book.destinations)
    .sort(([a], [b]) => (a === b ? 0 : a < b ? -1 : 1))
    .map(([name, { fragmentId, elementId }]) => [name, fragmentId, elementId]);
  const fragments = book.fragments.map(
    ({ id, sectionId, blockIds, resourceIds }) => [
      id,
      sectionId,
      blockIds,
      resourceIds,
    ],
  );
  return JSON.stringify([
    book.sourceEditionId ?? book.editionId,
    sections,
    anchors,
    fragments,
  ]);
}

function mergeBackupData(
  tx: IDBTransaction,
  key: string,
  book: Manifest,
  index: ReadingIndex,
  snapshot: BookBackupSnapshot,
  done: (changed: boolean) => void,
  fail: (error: unknown) => void,
) {
  const head = tx.objectStore(journalHeads).get(key);
  const local = readLocalEvents(tx, key);
  const remote = readRemoteEvents(tx, key);
  const current = tx.objectStore("progress").get(key);
  const catalog = tx.objectStore("catalog");
  const entry = catalog.get(key);
  entry.onsuccess = () => {
    try {
      const prior: ProgressState = current.result ?? initialProgress();
      const stored: CatalogEntry = entry.result;
      const next = importBackupHistory(
        tx,
        key,
        index,
        snapshot,
        prior,
        head.result,
        local.result,
        remote.result,
      );
      if (next) {
        tx.objectStore("progress").put(next, key);
        catalog.put(
          { ...stored, progress: readingCatalogProgress(index, next) },
          key,
        );
      }
      mergeImportedBookmarks(tx, book, snapshot, fail, (changed) =>
        done(Boolean(next) || changed),
      );
    } catch (error) {
      fail(error);
    }
  };
}

function isReadingEvidence(event: ProgressEvent) {
  return (
    event.kind === "observe" ||
    event.kind === "migrate" ||
    event.kind === "recover"
  );
}

function archiveRecoveryChanges(
  index: ReadingIndex,
  current: ProgressState,
  snapshot: BookBackupSnapshot,
): ProgressChange[] {
  const gained = archiveContributions(
    index,
    current,
    snapshot.progress,
    snapshot.events.length === 0 || snapshot.progress.resets !== undefined,
  );
  return recoveryBaselineChanges(gained, index, current);
}

function recoveryBaselineChanges(
  progress: ProgressState,
  index: ReadingIndex,
  causalState: ProgressState = progress,
): ProgressChange[] {
  return initialProgressChanges(progress, index.sections, true).map((change) =>
    change.kind === "migrate"
      ? {
          kind: "recover",
          samples: readingSamplesWithReset(index, causalState, change.samples),
        }
      : change,
  );
}

function importBackupHistory(
  tx: IDBTransaction,
  key: string,
  index: ReadingIndex,
  snapshot: BookBackupSnapshot,
  prior: ProgressState,
  previousHead: JournalHead | undefined,
  local: readonly ProgressEvent[],
  remote: readonly ProgressEvent[],
) {
  // Snapshots with resets can contain mixed pre- and post-reset samples under
  // the same event identity. Recover their effective readings as a baseline.
  const incoming = snapshot.progress.resets
    ? []
    : snapshot.events.filter(isReadingEvidence);
  const known = new Set([...local, ...remote].map(progressEventIdentity));
  const added = incoming.filter(
    (event) => !known.has(progressEventIdentity(event)),
  );
  const changes = archiveRecoveryChanges(index, prior, snapshot);
  if (!added.length && !changes.length) {
    if (incoming.length)
      mergeProgressEvents(index, [...local, ...remote, ...incoming]);
    return;
  }
  const head = previousHead ?? { deviceId: crypto.randomUUID(), clock: 0 };
  const baseline = previousHead ? [] : recoveryBaselineChanges(prior, index);
  const clock = [...local, ...added].reduce(
    (latest, event) => Math.max(latest, event.clock),
    head.clock,
  );
  appendRemoteEvents(tx, key, { ...head, clock }, added, local, remote);
  // A journal-less installation cannot tell which archived reads it already counted.
  const written = writeProgressEvents(tx, key, { ...head, clock }, [
    ...baseline,
    ...changes,
  ]);
  trackImportedReadingEvidence(tx, key, added);
  return mergeProgressEvents(index, [
    ...local,
    ...remote,
    ...incoming,
    ...written,
  ]);
}

function progressEventIdentity({ deviceId, clock }: ProgressEvent) {
  return JSON.stringify([deviceId, clock]);
}

function trackImportedReadingEvidence(
  tx: IDBTransaction,
  key: string,
  events: readonly ProgressEvent[],
) {
  if (!events.length) return;
  const store = tx.objectStore(restoredDevices);
  const request = store.get(key);
  const binding = tx.objectStore("preferences").get(driveBindingPreference);
  binding.onsuccess = () => {
    const restored: RestoredJournals = request.result ?? new Map();
    const grouped = new Map<string, number[]>();
    for (const { deviceId, clock } of events) {
      const clocks = grouped.get(deviceId) ?? [];
      clocks.push(clock);
      grouped.set(deviceId, clocks);
    }
    for (const [deviceId, imported] of grouped) {
      const existing = restored.get(deviceId);
      if (existing && binding.result)
        tx.objectStore(driveProgress).delete([
          binding.result,
          restoredCursorKey(key, deviceId, existing),
        ]);
      restored.set(
        deviceId,
        existing
          ? {
              clocks: [...clocksFrom(existing), ...imported],
              generation: crypto.randomUUID(),
            }
          : imported,
      );
    }
    store.put(restored, key);
  };
}

function restoreBookPreferences(
  tx: IDBTransaction,
  workId: string,
  bookmarks: readonly BookmarkRecord[] | undefined,
  fail: (error: unknown) => void,
) {
  withRemovedDriveCopies(tx, (removed, preferences) =>
    forgetRemovedCopy(removed, preferences, workId),
  );
  if (bookmarks?.length) restoreBookmarks(tx, workId, bookmarks, fail);
}

export async function restoreBookBackup(
  snapshot: BookBackupSnapshot,
  signal?: AbortSignal,
): Promise<void> {
  signal?.throwIfAborted();
  const { book, events, progress, bookmarks } = snapshot;
  const entry = catalogEntry(book);
  const { key } = entry;
  const index = indexFromBook(book);
  verifyReadingProjection(index, snapshot);
  return transact(
    [
      ...stores,
      "progress",
      "reading-indexes",
      journalHeads,
      remoteEvents,
      restoredDevices,
      ...editionDriveStores,
    ],
    "readwrite",
    (tx, _capture, fail) => {
      const catalog = tx.objectStore("catalog");
      const library = libraryChangeRequest(tx);
      const folders = libraryFoldersRequest(tx);
      const existing = catalog.getAll();
      existing.onsuccess = () => {
        try {
          if (workRemoved(book.workId, library.result, folders.result))
            throw new WorkDeletedError();
          if (
            (existing.result as CatalogEntry[]).some(
              (candidate) =>
                !folders.result?.projection.hidden.has(
                  workIdentity(candidate.key),
                ) && matchesBook(candidate, book, true),
            )
          )
            throw new BackupAlreadyPresentError();
          clearEditionDriveState(tx, [key]);
          restoreBookPreferences(tx, book.workId, bookmarks, fail);
          writeEdition(tx, key, book);
          tx.objectStore("reading-indexes").put(index, key);
          tx.objectStore("progress").add(progress, key);
          if (events.length) {
            const store = tx.objectStore(remoteEvents);
            const devices = new Map<string, number[]>();
            let clock = 0;
            for (const event of events) {
              store.add(event, [key, event.deviceId, event.clock]);
              const clocks = devices.get(event.deviceId) ?? [];
              clocks.push(event.clock);
              devices.set(event.deviceId, clocks);
              clock = Math.max(clock, event.clock);
            }
            tx.objectStore(restoredDevices).add(devices, key);
            tx.objectStore(journalHeads).add(
              { deviceId: crypto.randomUUID(), clock },
              key,
            );
          }
          catalog.add(
            { ...entry, progress: readingCatalogProgress(index, progress) },
            key,
          );
        } catch (error) {
          fail(signal?.aborted ? signal.reason : error);
        }
      };
    },
    signal,
  );
}

export function readFragment(
  key: string,
  id: string,
  signal?: AbortSignal,
): Promise<ImportedFragment | undefined> {
  return read("fragments", (store) => store.get([key, id]), signal);
}

export function readFragmentBatch(
  key: string,
  ids: readonly string[],
  signal: AbortSignal,
): Promise<ImportedFragment[]> {
  return readBookItems("fragments", key, ids, signal);
}

export function readManifest(
  key: string,
  signal?: AbortSignal,
): Promise<Manifest | undefined> {
  return transact(
    ["manifests", "preferences"],
    "readonly",
    (tx, capture) => {
      const state = libraryChangeRequest(tx);
      const folders = libraryFoldersRequest(tx);
      const request = tx.objectStore("manifests").get(key);
      request.onsuccess = () => {
        const manifest: Manifest | undefined = request.result;
        capture(
          manifest &&
            !workRemoved(manifest.workId, state.result, folders.result)
            ? manifest
            : undefined,
        );
      };
    },
    signal,
  );
}

export function readResources(
  key: string,
  ids: string[],
  signal?: AbortSignal,
): Promise<ImportedResource[]> {
  return readBookItems("resources", key, ids, signal);
}

function readBookItems<T>(
  name: "fragments" | "resources",
  key: string,
  ids: readonly string[],
  signal?: AbortSignal,
): Promise<T[]> {
  return transact(
    [name],
    "readonly",
    (tx, capture) => {
      const store = tx.objectStore(name);
      const items: T[] = [];
      capture(items);
      for (const id of ids) {
        const request = store.get([key, id]);
        request.onsuccess = () => {
          if (request.result) items.push(request.result as T);
        };
      }
    },
    signal,
  );
}

export function isFontSize(value: unknown): value is FontSize {
  return fontSizes.some((size) => size === value);
}

function readerPreferenceKey(key: string, workId?: string) {
  return workId === undefined ? key : ["reader-work", workId, key];
}

async function readReaderPreference<Value>(
  key: string,
  workId: string | undefined,
  decode: (value: unknown) => Value | undefined,
) {
  if (workId !== undefined) {
    const stored = await read("preferences", (store) =>
      store.get(readerPreferenceKey(key, workId)),
    );
    const value = decode(stored);
    if (value !== undefined) return value;
  }
  return decode(await read("preferences", (store) => store.get(key)));
}

function saveReaderPreference<Value>(
  key: string,
  value: Value,
  workId?: string,
) {
  return transact<void>(["preferences"], "readwrite", (tx) => {
    tx.objectStore("preferences").put(value, readerPreferenceKey(key, workId));
  });
}

function decodeFontSize(value: unknown): FontSize | undefined {
  if (value === "small") return 16;
  if (value === "large") return 24;
  return isFontSize(value) ? value : undefined;
}

export async function readFontSize(workId?: string): Promise<FontSize> {
  return (
    (await readReaderPreference("font-size", workId, decodeFontSize)) ??
    defaultFontSize
  );
}

export function saveFontSize(size: FontSize, workId?: string): Promise<void> {
  return saveReaderPreference("font-size", size, workId);
}

export function isReaderAppearanceValue<Key extends keyof ReaderAppearance>(
  key: Key,
  value: unknown,
): value is ReaderAppearance[Key] {
  return readerAppearanceOptions[key].some((option) => option === value);
}

export async function readReaderAppearance<Key extends keyof ReaderAppearance>(
  key: Key,
  workId?: string,
): Promise<ReaderAppearance[Key]> {
  return (
    (await readReaderPreference(`reader-${key}`, workId, (value) =>
      isReaderAppearanceValue(key, value) ? value : undefined,
    )) ?? defaultReaderAppearance[key]
  );
}

export function saveReaderAppearance<Key extends keyof ReaderAppearance>(
  key: Key,
  value: ReaderAppearance[Key],
  workId?: string,
): Promise<void> {
  return saveReaderPreference(`reader-${key}`, value, workId);
}

export function claimStoragePersistenceAttempt(signal?: AbortSignal) {
  const key = "storage-persistence-requested";
  return transact<boolean>(
    ["preferences"],
    "readwrite",
    (tx, capture) => {
      const preferences = tx.objectStore("preferences");
      const attempted = preferences.get(key);
      attempted.onsuccess = () => {
        const firstAttempt = attempted.result === undefined;
        if (firstAttempt) preferences.add(true, key);
        capture(firstAttempt);
      };
    },
    signal,
  );
}

export function isDemoReady() {
  return read<boolean | undefined>("preferences", (store) =>
    store.get("demo-ready"),
  );
}

export function markDemoReady() {
  return transact<void>(["preferences"], "readwrite", (tx) => {
    tx.objectStore("preferences").put(true, "demo-ready");
  });
}

export function readDriveBinding(): Promise<string | undefined> {
  return read("preferences", (store) => store.get(driveBindingPreference));
}

interface DriveEnablement {
  enabled: boolean;
  generation: number;
  automaticReconnect?: true;
}

const notEnabled: DriveEnablement = { enabled: false, generation: 0 };

export async function readDriveEnablement() {
  return (
    (await read<DriveEnablement | undefined>("preferences", (store) =>
      store.get(driveEnabledPreference),
    )) ?? notEnabled
  );
}

export function setDriveEnabled(
  enabled: boolean,
  signal?: AbortSignal,
  expectedGeneration?: number,
): Promise<DriveEnablement> {
  return updateDriveEnablement(
    (previous) => ({
      enabled,
      generation: previous.generation + Number(!enabled),
      ...(enabled && previous.automaticReconnect
        ? { automaticReconnect: true }
        : {}),
    }),
    signal,
    expectedGeneration,
  );
}

export function setDriveAutomaticReconnect(
  automaticReconnect: boolean,
  expectedGeneration: number,
): Promise<DriveEnablement> {
  return updateDriveEnablement(
    (previous) => ({
      enabled: previous.enabled,
      generation: previous.generation,
      ...(previous.enabled && automaticReconnect
        ? { automaticReconnect: true }
        : {}),
    }),
    undefined,
    expectedGeneration,
  );
}

function updateDriveEnablement(
  update: (previous: DriveEnablement) => DriveEnablement,
  signal?: AbortSignal,
  expectedGeneration?: number,
): Promise<DriveEnablement> {
  return transact(
    ["preferences"],
    "readwrite",
    (tx, capture, fail) => {
      const store = tx.objectStore("preferences");
      const stored = store.get(driveEnabledPreference);
      stored.onsuccess = () => {
        const previous: DriveEnablement = stored.result ?? notEnabled;
        if (
          expectedGeneration !== undefined &&
          expectedGeneration !== previous.generation
        ) {
          fail(
            new Error("L’autorisation a été interrompue par une déconnexion."),
          );
          return;
        }
        const next = update(previous);
        store.put(next, driveEnabledPreference);
        capture(next);
      };
    },
    signal,
  );
}

function differentDriveAccount() {
  return new Error(
    "Compte Google Drive différent du compte associé à cette installation.",
  );
}

export async function bindDriveAccount(accountId: string): Promise<void> {
  if (!accountId.trim()) throw new Error("Compte Google Drive invalide.");
  await transact(["preferences"], "readwrite", (tx, _capture, fail) => {
    const preferences = tx.objectStore("preferences");
    const binding = preferences.get(driveBindingPreference);
    binding.onsuccess = () => {
      try {
        if (binding.result === undefined)
          preferences.add(accountId, driveBindingPreference);
        else if (binding.result !== accountId) fail(differentDriveAccount());
      } catch (error) {
        fail(error);
      }
    };
  });
}

interface JournalOwner {
  key: string;
  deviceId: string;
}

function driveValue<T>(
  accountId: string,
  storeName: string,
  key: string,
  update?: (previous: T | undefined) => T,
  owner?: JournalOwner,
  signal?: AbortSignal,
): Promise<T | undefined> {
  const stores = ["preferences", storeName];
  if (owner) stores.push(journalHeads);
  return transact(
    stores,
    update ? "readwrite" : "readonly",
    (tx, capture, fail) => {
      const journal = owner && tx.objectStore(journalHeads).get(owner.key);
      const binding = tx.objectStore("preferences").get(driveBindingPreference);
      binding.onsuccess = () => {
        if (binding.result !== accountId) {
          fail(differentDriveAccount());
          return;
        }
        if (
          owner &&
          (journal?.result as JournalHead | undefined)?.deviceId !==
            owner.deviceId
        ) {
          fail(
            new Error(
              "Le journal de lecture a été remplacé depuis le début de l’envoi.",
            ),
          );
          return;
        }
        const store = tx.objectStore(storeName);
        const storageKey = [accountId, key];
        const request = store.get(storageKey);
        request.onsuccess = () => {
          try {
            const previous: T | undefined = request.result;
            const value = update ? update(previous) : previous;
            if (value !== previous) store.put(value, storageKey);
            capture(value);
          } catch (error) {
            fail(error);
          }
        };
      };
    },
    signal,
  );
}

export async function readLibraryDriveDigests(
  accountId: string,
  signal?: AbortSignal,
): Promise<readonly string[]> {
  return (
    (await driveValue<readonly string[]>(
      accountId,
      driveSelections,
      libraryDriveDigestsKey,
      undefined,
      undefined,
      signal,
    )) ?? []
  );
}

export async function writeLibraryDriveDigests(
  accountId: string,
  digests: readonly string[],
  signal?: AbortSignal,
): Promise<void> {
  await driveValue(
    accountId,
    driveSelections,
    libraryDriveDigestsKey,
    () => digests,
    undefined,
    signal,
  );
}

export function readDriveTicket(
  accountId: string,
  key: string,
): Promise<TransferTicket | undefined> {
  return driveValue(accountId, driveTickets, key);
}

export async function writeDriveTicket(
  accountId: string,
  key: string,
  ticket: TransferTicket,
): Promise<void> {
  await driveValue<TransferTicket>(accountId, driveTickets, key, (previous) => {
    if (previous && previous.id !== ticket.id)
      throw new Error("Transfert Google Drive déjà réservé.");
    if (previous?.finished) return previous;
    const { id, finished, location, parent } = ticket;
    return {
      id,
      finished,
      ...(!finished && location
        ? { location, ...(parent ? { parent } : {}) }
        : {}),
    };
  });
}

export function clearDisconnectedDriveSessions(
  generation: number,
): Promise<void> {
  return transact<void>(["preferences", driveTickets], "readwrite", (tx) => {
    const preferences = tx.objectStore("preferences");
    const binding = preferences.get(driveBindingPreference);
    const enablement = preferences.get(driveEnabledPreference);
    enablement.onsuccess = () => {
      const state: DriveEnablement = enablement.result ?? notEnabled;
      if (!binding.result || state.enabled || state.generation !== generation)
        return;
      const request = tx
        .objectStore(driveTickets)
        .openCursor(editionRange(binding.result as string));
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        const ticket: TransferTicket = cursor.value;
        if (!ticket.finished && ticket.location)
          cursor.update({ id: ticket.id, finished: false });
        cursor.continue();
      };
    };
  });
}

export interface DriveProgressCursor {
  sentThrough: number;
  pendingThrough?: number;
}

export async function readDriveProgressCursor(
  accountId: string,
  key: string,
): Promise<DriveProgressCursor> {
  return (
    (await driveValue<DriveProgressCursor>(accountId, driveProgress, key)) ?? {
      sentThrough: 0,
    }
  );
}

export function hasPendingDriveProgress(accountId: string): Promise<boolean> {
  return transact(
    ["preferences", "catalog", driveProgress, journalEvents, restoredDevices],
    "readonly",
    (tx, capture, fail) => {
      const binding = tx.objectStore("preferences").get(driveBindingPreference);
      binding.onsuccess = () => {
        if (binding.result !== accountId) {
          fail(differentDriveAccount());
          return;
        }
        capture(false);
        const library = libraryChangeRequest(tx);
        library.onsuccess = () => {
          if (library.result?.pending.length) capture(true);
        };
        const tabs = readTabsRequest(tx);
        tabs.onsuccess = () => {
          if (tabs.result?.pending.length) capture(true);
        };
        const folders = libraryFoldersRequest(tx);
        folders.onsuccess = () => {
          if (folders.result?.pending.length) capture(true);
        };
        const editions = tx.objectStore("catalog").getAllKeys();
        editions.onsuccess = () => {
          const found = () => capture(true);
          for (const key of editions.result as string[]) {
            if (folders.result?.projection.hidden.has(workIdentity(key)))
              continue;
            checkPendingBookmarks(tx, key, found);
            checkPendingEditionProgress(tx, accountId, key, found);
          }
        };
      };
    },
  );
}

function checkPendingBookmarks(
  tx: IDBTransaction,
  editionKey: string,
  found: () => void,
) {
  const [workId] = JSON.parse(editionKey) as [string, string];
  const request = tx.objectStore("preferences").get(bookmarkStateKey(workId));
  request.onsuccess = () => {
    if (
      (request.result as BookmarkSyncState | undefined)?.pendingClock !==
      undefined
    )
      found();
  };
}

function checkPendingEditionProgress(
  tx: IDBTransaction,
  accountId: string,
  key: string,
  found: () => void,
) {
  const cursors = tx.objectStore(driveProgress);
  const local = cursors.get([accountId, key]);
  local.onsuccess = () => {
    const sentThrough =
      (local.result as DriveProgressCursor | undefined)?.sentThrough ?? 0;
    // A received event can raise the journal head without adding a local event.
    const range = IDBKeyRange.bound([key, sentThrough], [key, []], true, true);
    const event = tx.objectStore(journalEvents).getKey(range);
    event.onsuccess = () => {
      if (event.result !== undefined) found();
    };
  };
  const devices = tx.objectStore(restoredDevices).get(key);
  devices.onsuccess = () => {
    const restored: RestoredJournals | undefined = devices.result;
    for (const [deviceId, clocks] of restored ?? []) {
      const receipt = cursors.get([
        accountId,
        restoredCursorKey(key, deviceId, clocks),
      ]);
      receipt.onsuccess = () => {
        const sentThrough =
          (receipt.result as DriveProgressCursor | undefined)?.sentThrough ?? 0;
        if (clocksFrom(clocks).some((clock) => clock > sentThrough)) found();
      };
    }
  };
}

function validDriveClock(clock: number) {
  return Number.isSafeInteger(clock) && clock >= 0 && clock <= maxProgressClock;
}

function cursorIsObsolete(
  previous: DriveProgressCursor,
  next: DriveProgressCursor,
) {
  if (previous.pendingThrough === undefined)
    return next.sentThrough !== previous.sentThrough;
  if (next.sentThrough === previous.pendingThrough) return false;
  return (
    next.sentThrough !== previous.sentThrough ||
    next.pendingThrough !== previous.pendingThrough
  );
}

export async function writeDriveProgressCursor(
  accountId: string,
  key: string,
  cursor: DriveProgressCursor,
  owner?: JournalOwner,
): Promise<void> {
  const { sentThrough, pendingThrough } = cursor;
  if (
    !validDriveClock(sentThrough) ||
    (pendingThrough !== undefined &&
      (!validDriveClock(pendingThrough) || pendingThrough <= sentThrough))
  )
    throw new Error("Curseur Google Drive invalide.");
  await driveValue<DriveProgressCursor>(
    accountId,
    driveProgress,
    key,
    (previous) => {
      if (cursorIsObsolete(previous ?? { sentThrough: 0 }, cursor))
        throw new Error("Curseur Google Drive obsolète.");
      return {
        sentThrough,
        ...(pendingThrough !== undefined ? { pendingThrough } : {}),
      };
    },
    owner,
  );
}

export async function readDriveSelections(
  accountId: string,
): Promise<string[]> {
  const [selected, local] = await Promise.all([
    driveValue<string[]>(accountId, driveSelections, selectedEditions),
    listBooks(),
  ]);
  const available = new Set(local.map(({ key }) => key));
  return (selected ?? []).filter((key) => available.has(key));
}

export async function trackDriveEdition(
  accountId: string,
  key: string,
): Promise<void> {
  await driveValue<string[]>(
    accountId,
    driveSelections,
    selectedEditions,
    (previous) =>
      previous?.includes(key) ? previous : [...(previous ?? []), key],
  );
}

interface BookmarkSyncState {
  records: BookmarkRecord[];
  pendingClock?: number;
}

function bookmarkStateKey(workId: string) {
  return ["bookmarks", workId];
}

export async function readBookmarkSyncState(
  workId: string,
  signal?: AbortSignal,
): Promise<BookmarkSyncState> {
  const saved = await read<BookmarkSyncState | undefined>(
    "preferences",
    (store) => store.get(bookmarkStateKey(workId)),
    signal,
  );
  return saved ?? { records: [] };
}

export async function readBookmarks(workId: string, signal?: AbortSignal) {
  return (await readBookmarkSyncState(workId, signal)).records;
}

function withBookmarks(
  tx: IDBTransaction,
  workId: string,
  visit: (previous: BookmarkSyncState, store: IDBObjectStore) => void,
) {
  const store = tx.objectStore("preferences");
  const found = store.get(bookmarkStateKey(workId));
  found.onsuccess = () => visit(found.result ?? { records: [] }, store);
}

function withBookmarkGeneration(
  store: IDBObjectStore,
  visit: (deviceId: string, generation: number) => void,
  fail: (error: unknown) => void,
) {
  const request = store.get(bookmarkDevicePreference);
  request.onsuccess = () => {
    try {
      const previous: { deviceId: string; generation: number } =
        request.result ?? {
          deviceId: crypto.randomUUID(),
          generation: 0,
        };
      const { deviceId } = previous;
      const generation = previous.generation + 1;
      if (!Number.isSafeInteger(generation))
        throw new Error("Compteur de synchronisation des signets épuisé.");
      visit(deviceId, generation);
      store.put({ deviceId, generation }, bookmarkDevicePreference);
    } catch (error) {
      fail(error);
    }
  };
}

function saveLocalBookmarks(
  store: IDBObjectStore,
  workId: string,
  records: BookmarkRecord[],
  pendingClock: number,
) {
  encodeBookmarkSnapshot(workId, records);
  store.put({ records, pendingClock }, bookmarkStateKey(workId));
}

function restoreBookmarks(
  tx: IDBTransaction,
  workId: string,
  fromArchive: readonly BookmarkRecord[],
  fail: (error: unknown) => void,
) {
  withBookmarks(tx, workId, (previous, store) => {
    const merged = mergeBookmarkRecords(previous.records, fromArchive);
    withBookmarkGeneration(
      store,
      (_deviceId, generation) =>
        saveLocalBookmarks(store, workId, merged, generation),
      fail,
    );
  });
}

function mergeImportedBookmarks(
  tx: IDBTransaction,
  book: Manifest,
  snapshot: BookBackupSnapshot,
  fail: (error: unknown) => void,
  done: (changed: boolean) => void = () => {},
) {
  const incoming = snapshot.bookmarks;
  if (!incoming?.length) {
    done(false);
    return;
  }
  withBookmarks(tx, book.workId, ({ records }, store) => {
    try {
      const { added, remapped } = planImportedBookmarks(
        records,
        incoming,
        book,
        snapshot.book,
      );
      const merged = mergeBookmarkRecords(records, added);
      if (
        merged.length === records.length &&
        merged.every((record, index) => record === records[index])
      ) {
        done(false);
        return;
      }
      withBookmarkGeneration(
        store,
        (deviceId, generation) => {
          const stamped = merged.map((record) =>
            remapped.has(record.id)
              ? {
                  ...record,
                  deviceId: bookmarkRevisionDeviceId(
                    deviceId,
                    bookmarkGeneration(record),
                  ),
                }
              : record,
          );
          saveLocalBookmarks(store, book.workId, stamped, generation);
          done(true);
        },
        fail,
      );
    } catch (error) {
      fail(error);
    }
  });
}

function planImportedBookmarks(
  records: readonly BookmarkRecord[],
  incoming: readonly BookmarkRecord[],
  target: Manifest,
  source: Manifest,
) {
  const priorById = new Map(records.map((record) => [record.id, record]));
  const added: BookmarkRecord[] = [];
  const remapped = new Set<string>();
  for (const record of incoming) {
    if (record.deleted && target.workId !== source.workId) continue;
    const candidate = importedBookmark(
      record,
      priorById.get(record.id),
      target,
      source,
    );
    if (!candidate) continue;
    if (candidate !== record) remapped.add(candidate.id);
    added.push(candidate);
  }
  return { added, remapped };
}

function importedBookmark(
  record: BookmarkRecord,
  previous: BookmarkRecord | undefined,
  target: Manifest,
  source: Manifest,
): BookmarkRecord | undefined {
  if (record.deleted) return record;
  if (previous?.deleted) return;
  if (
    record.editionId !== source.editionId ||
    record.editionId === target.editionId
  )
    return record;
  if (previous?.editionId === target.editionId) return;
  const newest = previous && previous.clock > record.clock ? previous : record;
  return {
    ...record,
    editionId: target.editionId,
    clock: nextBookmarkClock(record, newest),
    generation: bookmarkGeneration(record),
  };
}

type LocalBookmarkUpdate =
  | Omit<Extract<BookmarkRecord, { deleted: false }>, "clock" | "deviceId">
  | { id: string; deleted: true };

function nextBookmarkClock(
  update: LocalBookmarkUpdate,
  previous?: BookmarkRecord,
) {
  const clock = (previous?.clock ?? 0) + 1;
  if (clock <= maxBookmarkClock) return clock;
  // A removal wins a tie, so a remote value at the limit cannot prevent deletion.
  if (update.deleted) return maxBookmarkClock;
  throw new Error("Horloge de ce signet épuisée.");
}

function stampLocalBookmark(
  update: LocalBookmarkUpdate,
  previous: BookmarkRecord | undefined,
  deviceId: string,
  edit: BookmarkEdit | undefined,
): BookmarkRecord {
  const clock = nextBookmarkClock(update, previous);
  const generation =
    previous && !previous.deleted ? bookmarkGeneration(previous) : clock;
  const revision = {
    deviceId: bookmarkRevisionDeviceId(deviceId, generation),
    clock,
  };
  const record = {
    ...update,
    ...revision,
    generation,
  };
  if (record.deleted) return record;
  return edit ? updateBookmarkAnnotation(record, edit, revision) : record;
}

function changeLocalBookmark(
  workId: string,
  prepare: (records: BookmarkRecord[]) => LocalBookmarkUpdate | undefined,
  signal?: AbortSignal,
  editionKey?: string,
  edit?: BookmarkEdit,
) {
  return transact<BookmarkRecord[]>(
    editionKey ? ["preferences", "manifests"] : ["preferences"],
    "readwrite",
    (tx, capture, fail) => {
      function changeBookmark() {
        withBookmarks(tx, workId, ({ records }, store) => {
          try {
            const update = prepare(records);
            if (!update) {
              capture(records);
              return;
            }
            const previous = records.find(({ id }) => id === update.id);
            withBookmarkGeneration(
              store,
              (deviceId, generation) => {
                const changed = mergeBookmarkRecords(records, [
                  stampLocalBookmark(update, previous, deviceId, edit),
                ]);
                saveLocalBookmarks(store, workId, changed, generation);
                capture(changed);
              },
              fail,
            );
          } catch (error) {
            fail(error);
          }
        });
      }
      if (!editionKey) {
        changeBookmark();
        return;
      }
      const available = tx.objectStore("manifests").getKey(editionKey);
      available.onsuccess = () => {
        if (available.result === undefined)
          fail(new Error("Édition indisponible sur cet appareil."));
        else changeBookmark();
      };
    },
    signal,
  );
}

function cleanBookmarkTarget(target: BookmarkTarget) {
  return readBookmarkTarget({
    ...target,
    title: target.title.trim().slice(0, bookmarkTitleLength),
    excerpt: target.excerpt.trim().slice(0, bookmarkExcerptLength),
  });
}

export async function addBookmark(
  workId: string,
  target: BookmarkTarget,
  signal?: AbortSignal,
) {
  const clean = cleanBookmarkTarget(target);
  if (clean.selection) throw new Error("Cette action requiert une annotation.");
  const key = JSON.stringify([workId, clean.editionId]);
  const manifest = await readManifest(key, signal);
  if (!manifest) throw new Error("Édition indisponible sur cet appareil.");
  const index = await readReadingIndex(key, manifest, signal);
  if (!bookmarkLocation(clean, index))
    throw new Error("Passage du signet introuvable.");
  const portable = canMoveBookmark(clean, index);
  const id = await bookmarkAnnotationId(workId, clean, portable);
  return changeLocalBookmark(
    workId,
    (records) =>
      records.some((record) => record.id === id && !record.deleted)
        ? undefined
        : {
            id,
            ...clean,
            deleted: false,
            ...(portable ? { portable: true } : {}),
          },
    signal,
    key,
  );
}

function sameSelection(
  left: BookmarkSelection | undefined,
  right: BookmarkSelection,
) {
  return Boolean(left && JSON.stringify(left) === JSON.stringify(right));
}

async function validateSelection(
  key: string,
  selection: BookmarkSelection,
  fragmentIds: readonly string[],
  signal?: AbortSignal,
) {
  const fragments = await readBookItems<ImportedFragment>(
    "fragments",
    key,
    fragmentIds,
    signal,
  );
  if (fragments.length !== fragmentIds.length)
    throw new Error("Passage du signet introuvable.");
  const contents = document.createElement("div");
  for (const fragment of fragments) {
    const wrapper = document.createElement("div");
    const template = document.createElement("template");
    // Keep imported DOM inert, including resources, while checking the exact quote.
    template.innerHTML = fragment.html;
    wrapper.dataset.readerFragment = fragment.id;
    wrapper.append(template.content);
    contents.append(wrapper);
  }
  if (!restoreBookmarkRange(contents, selection))
    throw new Error("Le texte du signet a changé.");
}

export async function saveBookmarkAnnotation(
  key: string,
  target: BookmarkTarget,
  edit: BookmarkEdit,
  signal?: AbortSignal,
): Promise<BookmarkRecord[]> {
  const clean = cleanBookmarkTarget(target);
  const changes = readBookmarkEdit(edit);
  const manifest = await readManifest(key, signal);
  if (!manifest || manifest.editionId !== clean.editionId)
    throw new Error("Édition indisponible sur cet appareil.");
  const index = await readReadingIndex(key, manifest, signal);
  const selection = clean.selection;
  const fragmentIds = bookmarkSelectionFragments(clean, index);
  if (selection ? !fragmentIds : !bookmarkLocation(clean, index))
    throw new Error("Passage du signet introuvable.");
  if (changes.highlighted && !selection)
    throw new Error("Sélectionnez un passage à surligner.");
  if (selection && fragmentIds)
    await validateSelection(key, selection, fragmentIds, signal);
  const portable = canMoveBookmark(clean, index);
  const id = await bookmarkAnnotationId(manifest.workId, clean, portable);
  return changeLocalBookmark(
    manifest.workId,
    (records) => {
      const previous = records.find(
        (record) =>
          !record.deleted &&
          (record.id === id ||
            (selection &&
              sameSelection(
                resolveBookmarkSelection(record, manifest.editionId, index),
                selection,
              ))),
      );
      if (previous?.deleted || !bookmarkAnnotationChanged(previous, changes))
        return;
      return {
        ...previous,
        ...clean,
        id: previous?.id ?? id,
        deleted: false,
        ...(portable ? { portable: true } : {}),
      };
    },
    signal,
    key,
    changes,
  );
}

async function bookmarkAnnotationId(
  workId: string,
  target: BookmarkTarget,
  portable: boolean,
) {
  const { editionId, sectionId, position, selection } = target;
  const scope = portable
    ? [workId, sectionId]
    : [workId, editionId, sectionId, position.fragmentId];
  const end =
    portable && selection
      ? [selection.end.blockId, selection.end.offset]
      : selection?.end;
  const location = selection
    ? [
        "selection",
        selection.start.blockId,
        selection.start.offset,
        end,
        selection.quote,
      ]
    : [position.blockId];
  return sha256(
    new TextEncoder().encode(JSON.stringify([...scope, ...location])),
  );
}

export async function editBookmark(
  workId: string,
  id: string,
  edit: BookmarkEdit,
): Promise<BookmarkRecord[]> {
  const changes = readBookmarkEdit(edit);
  return changeLocalBookmark(
    workId,
    (records) => {
      const previous = records.find((record) => record.id === id);
      if (
        !previous ||
        previous.deleted ||
        !bookmarkAnnotationChanged(previous, changes)
      )
        return;
      if (changes.highlighted && !previous.selection)
        throw new Error("Sélectionnez un passage à surligner.");
      return previous;
    },
    undefined,
    undefined,
    changes,
  );
}

export function removeBookmark(
  workId: string,
  id: string,
  signal?: AbortSignal,
) {
  return changeLocalBookmark(
    workId,
    (records) =>
      records.some((record) => record.id === id && !record.deleted)
        ? { id, deleted: true }
        : undefined,
    signal,
  );
}

export async function mergeRemoteBookmarks(
  workId: string,
  incoming: readonly BookmarkRecord[],
  signal?: AbortSignal,
) {
  return transact<BookmarkRecord[]>(
    ["preferences"],
    "readwrite",
    (tx, capture, fail) => {
      const library = libraryChangeRequest(tx);
      withRemovedDriveCopies(tx, (removed) => {
        if (removed.has(workId) || hasWorkDeletion(library.result, workId)) {
          capture([]);
          return;
        }
        withBookmarks(tx, workId, (previous, store) => {
          try {
            const records = mergeBookmarkRecords(previous.records, incoming);
            // Canonical validation also bounds the result of combining snapshots from replicas.
            if (
              records.length !== previous.records.length ||
              records.some((entry, i) => entry !== previous.records[i])
            ) {
              encodeBookmarkSnapshot(workId, records);
              store.put({ ...previous, records }, bookmarkStateKey(workId));
            }
            capture(records);
          } catch (error) {
            fail(error);
          }
        });
      });
    },
    signal,
  );
}

export async function acknowledgeBookmarkSync(
  workId: string,
  pendingClock: number,
  signal?: AbortSignal,
) {
  await transact<void>(
    ["preferences"],
    "readwrite",
    (tx) => {
      withBookmarks(tx, workId, (previous, store) => {
        if (previous.pendingClock === pendingClock)
          store.put({ records: previous.records }, bookmarkStateKey(workId));
      });
    },
    signal,
  );
}

function initialProgress(): ProgressState {
  return structuredClone(EMPTY_PROGRESS);
}

export async function readProgress(
  key: string,
  signal?: AbortSignal,
): Promise<ProgressState> {
  const saved = await read<ProgressState | undefined>(
    "progress",
    (store) => store.get(key),
    signal,
  );
  return saved ?? initialProgress();
}

function writeProgressEvents(
  tx: IDBTransaction,
  key: string,
  head: JournalHead,
  changes: readonly ProgressChange[],
) {
  if (head.clock + changes.length > maxProgressClock)
    throw new Error("Horloge de progression épuisée.");
  const events = tx.objectStore(journalEvents);
  const written: ProgressEvent[] = [];
  let { clock } = head;
  for (const change of changes) {
    const event: ProgressEvent = {
      ...change,
      deviceId: head.deviceId,
      clock: ++clock,
    };
    events.add(event, [key, clock]);
    written.push(event);
  }
  tx.objectStore(journalHeads).put({ deviceId: head.deviceId, clock }, key);
  return written;
}

function initializeJournal(
  tx: IDBTransaction,
  key: string,
  state: ProgressState,
  changes: readonly ProgressChange[],
  fail: (error: unknown) => void,
) {
  const manifestRequest = tx.objectStore("manifests").get(key);
  manifestRequest.onsuccess = () => {
    const manifest: Manifest | undefined = manifestRequest.result;
    if (!manifest) {
      fail(new Error("Ouvrage introuvable."));
      return;
    }
    try {
      writeProgressEvents(
        tx,
        key,
        { deviceId: crypto.randomUUID(), clock: 0 },
        [
          ...initialProgressChanges(
            state,
            manifest.sections,
            Boolean(manifest.sourceEditionId),
          ),
          ...changes,
        ],
      );
    } catch (error) {
      fail(error);
    }
  };
}

function recordProgressChanges(
  tx: IDBTransaction,
  key: string,
  previous: ProgressState,
  changes: readonly ProgressChange[],
  fail: (error: unknown) => void,
) {
  const headRequest = tx.objectStore(journalHeads).get(key);
  headRequest.onsuccess = () => {
    const head: JournalHead | undefined = headRequest.result;
    try {
      if (!head) initializeJournal(tx, key, previous, changes, fail);
      else if (changes.length > 0) writeProgressEvents(tx, key, head, changes);
    } catch (error) {
      fail(error);
    }
  };
}

export function ensureProgressJournal(
  key: string,
  signal?: AbortSignal,
): Promise<void> {
  return transact(
    ["progress", ...journalWriteStores],
    "readwrite",
    (tx, _capture, fail) => {
      const previous = tx.objectStore("progress").get(key);
      previous.onsuccess = () =>
        recordProgressChanges(
          tx,
          key,
          previous.result ?? initialProgress(),
          [],
          fail,
        );
    },
    signal,
  );
}

export function readProgressJournal(
  key: string,
  signal?: AbortSignal,
): Promise<ProgressJournal | undefined> {
  return transact(
    [journalHeads, journalEvents],
    "readonly",
    (tx, capture) => {
      const head = tx.objectStore(journalHeads).get(key);
      head.onsuccess = () => {
        const journal: JournalHead | undefined = head.result;
        if (!journal) {
          capture(undefined);
          return;
        }
        const entries = readLocalEvents(tx, key);
        entries.onsuccess = () =>
          capture({ deviceId: journal.deviceId, events: entries.result });
      };
    },
    signal,
  );
}

function driveProgressReceiptKey(accountId: string, key: string) {
  return [accountId, key, "received"];
}

export function readDriveProgressState(
  accountId: string,
  key: string,
  signal?: AbortSignal,
) {
  return transact<
    { deviceId: string; receipt?: VerifiedDriveProgress } | undefined
  >(
    ["preferences", journalHeads, driveProgress],
    "readonly",
    (tx, capture, fail) => {
      const binding = tx.objectStore("preferences").get(driveBindingPreference);
      const head = tx.objectStore(journalHeads).get(key);
      const received = tx
        .objectStore(driveProgress)
        .get(driveProgressReceiptKey(accountId, key));
      received.onsuccess = () => {
        if (binding.result !== accountId) {
          fail(differentDriveAccount());
          return;
        }
        const journal = head.result as JournalHead | undefined;
        const receipt = received.result as VerifiedDriveProgress | undefined;
        capture(
          journal && {
            deviceId: journal.deviceId,
            ...(receipt?.deviceId === journal.deviceId ? { receipt } : {}),
          },
        );
      };
    },
    signal,
  );
}

export function readRestoredProgressJournals(
  key: string,
  signal?: AbortSignal,
): Promise<{ journal: ProgressJournal; cursorKey: string }[]> {
  return transact(
    [restoredDevices, remoteEvents],
    "readonly",
    (tx, capture) => {
      const devices = tx.objectStore(restoredDevices).get(key);
      const journals: { journal: ProgressJournal; cursorKey: string }[] = [];
      capture(journals);
      devices.onsuccess = () => {
        const store = tx.objectStore(remoteEvents);
        const restored: RestoredJournals | undefined = devices.result;
        for (const [deviceId, clocks] of restored ?? []) {
          const pending = new Set(clocksFrom(clocks));
          const entries = store.getAll(
            IDBKeyRange.bound(
              [key, deviceId, 1],
              [key, deviceId + "\u0000"],
              false,
              true,
            ),
          );
          entries.onsuccess = () =>
            journals.push({
              journal: {
                deviceId,
                events: (entries.result as ProgressEvent[]).filter(
                  ({ clock }) => pending.has(clock),
                ),
              },
              cursorKey: restoredCursorKey(key, deviceId, clocks),
            });
        }
      };
    },
    signal,
  );
}

function readLocalEvents(
  tx: IDBTransaction,
  key: string,
): IDBRequest<ProgressEvent[]> {
  const range = IDBKeyRange.bound([key, 1], [key, maxProgressClock]);
  return tx.objectStore(journalEvents).getAll(range);
}

function readRemoteEvents(
  tx: IDBTransaction,
  key: string,
): IDBRequest<ProgressEvent[]> {
  return tx.objectStore(remoteEvents).getAll(editionRange(key));
}

function appendRemoteEvents(
  tx: IDBTransaction,
  key: string,
  head: JournalHead,
  received: readonly ProgressEvent[],
  local: readonly ProgressEvent[],
  knownRemote: readonly ProgressEvent[],
) {
  const localClocks = new Set(local.map(({ clock }) => clock));
  const known = new Set(
    knownRemote.map(({ deviceId, clock }) => JSON.stringify([deviceId, clock])),
  );
  let clock = head.clock;
  let added = false;
  const store = tx.objectStore(remoteEvents);
  for (const event of received) {
    if (event.deviceId === head.deviceId) {
      if (!localClocks.has(event.clock))
        throw new Error("Événement local inconnu.");
      continue;
    }
    if (event.clock > maxRemoteProgressClock)
      throw new Error("Horloge de progression distante hors limites.");
    clock = Math.max(clock, event.clock);
    const identity = JSON.stringify([event.deviceId, event.clock]);
    if (known.has(identity)) continue;
    known.add(identity);
    store.add(event, [key, event.deviceId, event.clock]);
    added = true;
  }
  if (clock !== head.clock)
    tx.objectStore(journalHeads).put({ ...head, clock }, key);
  return added;
}

function saveDriveProgressReceipt(
  tx: IDBTransaction,
  key: string,
  receipt: VerifiedDriveProgress,
  previous: VerifiedDriveProgress | undefined,
) {
  const { accountId, deviceId, fingerprint, digests } = receipt;
  const received =
    previous?.deviceId === deviceId && previous.fingerprint === fingerprint
      ? previous.digests
      : [];
  tx.objectStore(driveProgress).put(
    { ...receipt, digests: [...new Set([...received, ...digests])] },
    driveProgressReceiptKey(accountId, key),
  );
}

function prepareDriveProgressReceipt(
  tx: IDBTransaction,
  key: string,
  receipt: VerifiedDriveProgress,
) {
  const binding = tx.objectStore("preferences").get(driveBindingPreference);
  const previous = tx
    .objectStore(driveProgress)
    .get(driveProgressReceiptKey(receipt.accountId, key));
  return ({ deviceId }: JournalHead) => {
    if (binding.result !== receipt.accountId) throw differentDriveAccount();
    if (deviceId !== receipt.deviceId)
      throw new Error(
        "Le journal de lecture a été remplacé depuis le début de la réception.",
      );
    saveDriveProgressReceipt(tx, key, receipt, previous.result);
  };
}

export async function applyRemoteProgress(
  key: string,
  index: ReadingIndex,
  received: readonly ProgressEvent[],
  signal?: AbortSignal,
): Promise<ProgressState> {
  return (await applyRemoteEvents(key, index, received, signal)).state;
}

export async function applyVerifiedDriveProgress(
  key: string,
  index: ReadingIndex,
  received: readonly ProgressEvent[],
  receipt: VerifiedDriveProgress,
  signal?: AbortSignal,
): Promise<boolean> {
  return (await applyRemoteEvents(key, index, received, signal, receipt)).added;
}

function applyRemoteEvents(
  key: string,
  index: ReadingIndex,
  received: readonly ProgressEvent[],
  signal?: AbortSignal,
  receipt?: VerifiedDriveProgress,
) {
  const stores = [
    "catalog",
    "progress",
    journalHeads,
    journalEvents,
    remoteEvents,
  ];
  if (receipt) stores.push("preferences", driveProgress);
  return transact<{ state: ProgressState; added: boolean }>(
    stores,
    "readwrite",
    (tx, capture, fail) => {
      const headRequest = tx.objectStore(journalHeads).get(key);
      const localRequest = readLocalEvents(tx, key);
      const remoteRequest = readRemoteEvents(tx, key);
      const saveReceipt =
        receipt && prepareDriveProgressReceipt(tx, key, receipt);
      const catalog = tx.objectStore("catalog");
      const entry = catalog.get(key);
      entry.onsuccess = () => {
        // Requests within the transaction finish in submission order.
        const head: JournalHead | undefined = headRequest.result;
        const book: CatalogEntry | undefined = entry.result;
        if (!head || !book) {
          fail(new Error("Journal de progression introuvable."));
          return;
        }
        try {
          const local = localRequest.result;
          const remote: ProgressEvent[] = remoteRequest.result;
          const state = mergeProgressEvents(index, [
            ...local,
            ...remote,
            ...received,
          ]);
          const added = appendRemoteEvents(
            tx,
            key,
            head,
            received,
            local,
            remote,
          );
          saveReceipt?.(head);
          signal?.throwIfAborted();
          tx.objectStore("progress").put(state, key);
          catalog.put(
            {
              ...book,
              progress: readingCatalogProgress(index, state),
            },
            key,
          );
          capture({ state, added });
        } catch (error) {
          fail(signal?.aborted ? signal.reason : error);
        }
      };
    },
    signal,
  );
}

interface ProgressUpdate {
  state: ProgressState;
  summary?: CatalogProgress;
  events?: readonly ProgressChange[];
}

function writeCatalogProgress(
  tx: IDBTransaction,
  book: CatalogEntry,
  summary: CatalogProgress | undefined,
  markConsulted: boolean,
) {
  const catalog = tx.objectStore("catalog");
  const entry = summary ? { ...book, progress: summary } : book;
  if (!markConsulted) {
    if (summary) catalog.put(entry, book.key);
    return;
  }
  const preferences = tx.objectStore("preferences");
  const library = libraryChangeRequest(tx);
  library.onsuccess = () => {
    const state = readLibraryState(library);
    recordLibraryChange(tx, state, {
      kind: "visit",
      workId: workIdentity(book.key),
      at: nextLibraryVisitAt(state.records),
    });
  };
  const clock = preferences.get(consultationOrderPreference);
  clock.onsuccess = () => {
    const previous: number | undefined = clock.result;
    const localConsultationOrder = (previous ?? 0) + 1;
    preferences.put(localConsultationOrder, consultationOrderPreference);
    catalog.put({ ...entry, localConsultationOrder }, book.key);
  };
}

export function updateProgress(
  key: string,
  change: (
    current: ProgressState,
    summary: CatalogProgress | undefined,
  ) => ProgressUpdate,
  { markConsulted = false }: { markConsulted?: boolean } = {},
): Promise<ProgressState> {
  return transact(
    [
      "catalog",
      "progress",
      ...journalWriteStores,
      ...(markConsulted ? ["preferences"] : []),
    ],
    "readwrite",
    (tx, capture, fail) => {
      const catalog = tx.objectStore("catalog");
      const progress = tx.objectStore("progress");
      const entry = catalog.get(key);
      entry.onsuccess = () => {
        const book: CatalogEntry | undefined = entry.result;
        if (!book) {
          fail(new Error("Ouvrage introuvable."));
          return;
        }
        const current = progress.get(key);
        current.onsuccess = () => {
          try {
            const previous: ProgressState = current.result ?? initialProgress();
            const result = change(previous, book.progress);
            progress.put(result.state, key);
            writeCatalogProgress(
              tx,
              book,
              result.summary,
              markConsulted && !!result.state.last,
            );
            if (result.events?.length)
              recordProgressChanges(tx, key, previous, result.events, fail);
            capture(result.state);
          } catch (error) {
            fail(error);
          }
        };
      };
    },
  );
}

function unitsForFragment(
  fragment: ImportedFragment,
  id: string,
  section: string,
) {
  if (
    fragment?.id !== id ||
    fragment.sectionId !== section ||
    typeof fragment.html !== "string" ||
    !Array.isArray(fragment.blockIds) ||
    !fragment.blockIds.length
  ) {
    throw new Error("Fragment incohérent.");
  }
  return extractReadingUnits(fragment.html, fragment.blockIds);
}

function editionSections(manifest: Manifest): ReadingIndex["sections"] {
  return manifest.sections.map(({ id, parentId, fragmentIds }) => ({
    id,
    parentId,
    fragmentIds: [...fragmentIds],
  }));
}

export function indexFromBook(book: ImportedBook): ReadingIndex {
  const fragments = new Map<string, ReadingUnit[]>();
  for (const fragment of book.fragments)
    fragments.set(
      fragment.id,
      unitsForFragment(fragment, fragment.id, fragment.sectionId),
    );
  return {
    sections: editionSections(book),
    fragments: Object.fromEntries(fragments),
  };
}

function scanReadingUnits(
  key: string,
  expected: ReadonlyMap<string, string>,
  signal: AbortSignal,
): Promise<ReadingIndex["fragments"]> {
  return transact(
    ["fragments"],
    "readonly",
    (tx, capture, fail) => {
      const results = new Map<string, ReadingUnit[]>();
      const ids = new Set<string>();
      const request = tx.objectStore("fragments").openCursor(editionRange(key));
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) {
          if (results.size !== expected.size)
            fail(new Error("Fragment introuvable."));
          else capture(Object.fromEntries(results));
          return;
        }
        try {
          const [, id] = cursor.primaryKey as [string, string];
          const section = expected.get(id);
          if (section !== undefined) {
            const units = unitsForFragment(
              cursor.value as ImportedFragment,
              id,
              section,
            );
            for (const unit of units) {
              if (ids.has(unit.id))
                throw new Error("Identifiant de passage en double.");
              ids.add(unit.id);
            }
            results.set(id, units);
          }
          cursor.continue();
        } catch (error) {
          fail(error);
        }
      };
    },
    signal,
  );
}

function cacheReadingIndex(
  key: string,
  index: ReadingIndex,
  signal: AbortSignal,
) {
  return transact<ReadingIndex>(
    ["reading-indexes", "manifests"],
    "readwrite",
    (tx, capture, fail) => {
      const store = tx.objectStore("reading-indexes");
      const manifest = tx.objectStore("manifests").getKey(key);
      const existing = store.get(key);
      existing.onsuccess = () => {
        if (manifest.result === undefined) {
          fail(new Error("Ouvrage introuvable."));
          return;
        }
        capture(existing.result ?? index);
        if (!existing.result) store.add(index, key);
      };
    },
    signal,
  );
}

async function buildReadingIndex(
  key: string,
  manifest: Manifest,
  signal: AbortSignal,
) {
  const cached = await read<ReadingIndex | undefined>(
    "reading-indexes",
    (store) => store.get(key),
    signal,
  );
  if (cached) return cached;

  const sections = editionSections(manifest);
  const expected = new Map<string, string>();
  for (const section of sections) {
    for (const fragment of section.fragmentIds) {
      if (expected.has(fragment))
        throw new Error("Fragment déclaré plusieurs fois.");
      expected.set(fragment, section.id);
    }
  }
  const fragments = await scanReadingUnits(key, expected, signal);
  return cacheReadingIndex(key, { sections, fragments }, signal);
}

interface IndexBuild {
  controller: AbortController;
  result: Promise<ReadingIndex>;
  readers: number;
}

const builds = new Map<string, IndexBuild>();

function getIndexBuild(key: string, manifest: Manifest) {
  const existing = builds.get(key);
  if (existing) return existing;

  const controller = new AbortController();
  const build: IndexBuild = {
    controller,
    result: buildReadingIndex(key, manifest, controller.signal),
    readers: 0,
  };
  builds.set(key, build);
  return build;
}

export async function readReadingIndex(
  key: string,
  manifest: Manifest,
  signal?: AbortSignal,
): Promise<ReadingIndex> {
  signal?.throwIfAborted();
  if (JSON.stringify([manifest.workId, manifest.editionId]) !== key) {
    throw new Error("Édition incohérente.");
  }
  const build = getIndexBuild(key, manifest);
  build.readers++;

  let abort: (() => void) | undefined;
  try {
    return await new Promise<ReadingIndex>((resolve, reject) => {
      abort = () => reject(signal?.reason);
      signal?.addEventListener("abort", abort, { once: true });
      void build.result.then(resolve, reject);
    });
  } finally {
    if (abort) signal?.removeEventListener("abort", abort);
    if (--build.readers === 0) {
      builds.delete(key);
      build.controller.abort();
    }
  }
}
