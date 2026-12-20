import type { CatalogEntry } from "../storage";

export interface IndexedPassage {
  text: string;
  matchText: string;
  occurrence: number;
  vector: Float32Array;
}

export interface IndexedFragment {
  version: string;
  editionKey: string;
  fragmentId: string;
  passages: IndexedPassage[];
}

const databaseName =
  import.meta.env.MODE === "demo"
    ? "blacture-demo-semantic-index"
    : "blacture-semantic-index";
const storeName = "fragments";
let pending: Promise<unknown> = Promise.resolve();

function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function completed(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("Indexation interrompue."));
  });
}

async function openIndex() {
  const request = indexedDB.open(databaseName, 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore(storeName, {
      keyPath: ["version", "editionKey", "fragmentId"],
    });
  };
  return result(request);
}

export function withSemanticIndex<T>(
  action: (db: IDBDatabase) => Promise<T>,
): Promise<T> {
  async function run() {
    const db = await openIndex();
    try {
      return await action(db);
    } finally {
      db.close();
    }
  }
  // Coordinate catalog pruning and searches including across browser tabs.
  const next = pending.then(() =>
    navigator.locks ? navigator.locks.request(databaseName, run) : run(),
  );
  pending = next.catch(() => undefined);
  return next;
}

export async function indexedFragmentIds(
  db: IDBDatabase,
  version: string,
  editionKey: string,
) {
  const store = db.transaction(storeName).objectStore(storeName);
  const range = IDBKeyRange.bound(
    [version, editionKey],
    [version, editionKey, []],
  );
  const keys = await result(store.getAllKeys(range));
  return new Set(keys.map((key) => (key as string[])[2]!));
}

export async function saveIndexedFragment(
  db: IDBDatabase,
  fragment: IndexedFragment,
) {
  const tx = db.transaction(storeName, "readwrite");
  const commit = completed(tx);
  tx.objectStore(storeName).put(fragment);
  await commit;
}

export function readIndexedFragments(
  db: IDBDatabase,
  version: string,
  editionKey: string,
  ids: readonly string[],
): Promise<(IndexedFragment | undefined)[]> {
  const store = db.transaction(storeName).objectStore(storeName);
  return Promise.all(
    ids.map((id) =>
      result<IndexedFragment | undefined>(store.get([version, editionKey, id])),
    ),
  );
}

export async function pruneIndex(
  db: IDBDatabase,
  entries: readonly CatalogEntry[],
  version?: string,
) {
  const present = new Set(entries.map((entry) => entry.key));
  const tx = db.transaction(storeName, "readwrite");
  const done = completed(tx);
  const store = tx.objectStore(storeName);
  const request = store.openKeyCursor();
  request.onsuccess = () => {
    const cursor = request.result;
    if (!cursor) return;
    const [indexedVersion, editionKey] = cursor.primaryKey as string[];
    const end = [indexedVersion!, editionKey!, []];
    const obsolete =
      version === undefined
        ? !present.has(editionKey!)
        : present.has(editionKey!) && indexedVersion !== version;
    if (obsolete)
      store.delete(IDBKeyRange.bound([indexedVersion!, editionKey!], end));
    // All passages of a given version and edition share the same prefix key.
    cursor.continue(end);
  };
  await done;
}

export function pruneSemanticIndex(entries: readonly CatalogEntry[]) {
  return withSemanticIndex((db) => pruneIndex(db, entries));
}
