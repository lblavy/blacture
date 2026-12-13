import "fake-indexeddb/auto";
import { beforeEach, expect, it } from "vitest";
import { importMarkdown } from "../src/import";
import {
  changeLibraryFolders,
  deleteBookEverywhere,
  listBooks,
  mergeFolderSync,
  mergeRemoteLibraryChanges,
  readFolderSync,
  readLibraryBackupMetadata,
  readLibraryChanges,
  readLibraryFolders,
  restoreLibraryBackupMetadata,
  saveEdition,
  validateBookBackup,
} from "../src/storage";

function clearLibrary() {
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase("blacture-library");
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

beforeEach(clearLibrary);

async function addBook(title: string, workId: string) {
  const book = {
    ...(await importMarkdown(`# ${title}\n\nUne phrase.`)),
    workId,
  };
  return saveEdition(book);
}

it("exports active and empty folders, active placements and historical visits", async () => {
  await addBook("Garde", "keep");
  const removed = await addBook("Retiré", "removed");
  await changeLibraryFolders({ kind: "create", parent: null, name: "Rayon" });
  const parent = [...(await readLibraryFolders()).folders.values()][0]!;
  await changeLibraryFolders({
    kind: "create",
    parent: parent.id,
    name: "Niche vide",
  });
  const child = [...(await readLibraryFolders()).folders.values()][1]!;
  for (const workId of ["keep", "removed"])
    await changeLibraryFolders({ kind: "place", workId, parent: parent.id });
  await mergeRemoteLibraryChanges([
    { kind: "visit", workId: "keep", at: 20 },
    { kind: "visit", workId: "missing", at: 30 },
    { kind: "delete", workId: "other" },
  ]);
  await deleteBookEverywhere(removed.key);

  await expect(readLibraryBackupMetadata()).resolves.toEqual({
    capturedAt: expect.any(Number),
    folders: [parent, child],
    placements: [{ workId: "keep", folderId: parent.id }],
    visits: [{ workId: "keep", at: 20 }],
  });
});

it("restores nested and empty folders, maps work identities and queues changes only once", async () => {
  await addBook("Traité", "restored");
  const parent = { id: "parent", name: "Classiques", parent: null };
  const child = { id: "child", name: "Textes", parent: parent.id };
  const empty = { id: "empty", name: "Vide", parent: child.id };
  const metadata = {
    capturedAt: 50,
    folders: [empty, child, parent],
    placements: [{ workId: "original", folderId: child.id }],
    visits: [{ workId: "original", at: 40 }],
  };
  const restored = new Map([["original", "restored"]]);
  await restoreLibraryBackupMetadata(metadata, restored);
  const shelf = await readLibraryFolders();
  expect([...shelf.folders.values()]).toEqual([parent, child, empty]);
  expect([...shelf.placements]).toEqual([["restored", child.id]]);
  const folderSync = await readFolderSync();
  expect(folderSync.pending).toHaveLength(4);
  expect(folderSync.events.every(({ kind }) => kind !== "remove-folder")).toBe(
    true,
  );
  expect(await readLibraryChanges()).toEqual({
    pending: [{ kind: "visit", workId: "restored", at: 40 }],
    records: [{ kind: "visit", workId: "restored", at: 40 }],
  });
  expect((await listBooks())[0]?.consultedAt).toBe(40);
  await restoreLibraryBackupMetadata(metadata, restored);
  expect(await readFolderSync()).toEqual(folderSync);
});

it("preserves existing placements, folder edits and later visits while ignoring skipped works", async () => {
  await addBook("Présent", "here");
  await addBook("Ignoré", "skipped");
  await changeLibraryFolders({ kind: "create", parent: null, name: "Renommé" });
  const parent = [...(await readLibraryFolders()).folders.values()][0]!;
  await changeLibraryFolders({ kind: "place", workId: "here", parent: null });
  await mergeRemoteLibraryChanges([{ kind: "visit", workId: "here", at: 80 }]);

  await restoreLibraryBackupMetadata(
    {
      capturedAt: 70,
      folders: [
        { ...parent, name: "Ancien titre" },
        { id: "child", name: "Nouveau", parent: parent.id },
      ],
      placements: [
        { workId: "old", folderId: "child" },
        { workId: "skipped", folderId: "child" },
      ],
      visits: [
        { workId: "old", at: 60 },
        { workId: "skipped", at: 90 },
      ],
    },
    new Map([["old", "here"]]),
  );

  const shelf = await readLibraryFolders();
  expect(shelf.folders.get(parent.id)).toEqual(parent);
  expect(shelf.folders.get("child")?.parent).toBe(parent.id);
  expect([...shelf.placements]).toEqual([["here", null]]);
  expect(await readLibraryChanges()).toEqual({
    records: [{ kind: "visit", workId: "here", at: 80 }],
    pending: [],
  });
});

it("keeps valid shelf depth if an existing parent moved deep since the export", async () => {
  const ancestors = Array.from({ length: 32 }, (_, i) => ({
    id: `shelf-${i}`,
    name: `Étage ${i}`,
    parent: i > 0 ? `shelf-${i - 1}` : null,
  }));
  await restoreLibraryBackupMetadata(
    { capturedAt: 100, folders: ancestors, placements: [], visits: [] },
    new Map(),
  );
  await restoreLibraryBackupMetadata(
    {
      capturedAt: 200,
      folders: [
        { ...ancestors.at(-1)!, parent: null },
        { id: "child", name: "Dossier restauré", parent: "shelf-31" },
      ],
      placements: [],
      visits: [],
    },
    new Map(),
  );
  const shelf = await readLibraryFolders();
  expect(shelf.folders.get("shelf-31")).toEqual(ancestors.at(-1));
  expect(shelf.folders.get("child")?.parent).toBe("shelf-30");
});

it("keeps later moves and removals from Drive when a fresh profile restores first", async () => {
  await addBook("Traité", "book");
  const removed = { id: "removed", name: "Dossier supprimé", parent: null };
  const former = { id: "former", name: "Ancien dossier", parent: null };
  const metadata = {
    capturedAt: 100,
    folders: [removed, former],
    placements: [{ workId: "book", folderId: former.id }],
    visits: [],
  };
  const works = new Map([["book", "book"]]);
  await restoreLibraryBackupMetadata(metadata, works);
  await mergeFolderSync(
    [
      {
        kind: "folder",
        at: 110,
        id: "rename",
        path: [{ ...former, name: "Renommé" }],
      },
      { kind: "place", at: 120, id: "move", path: [], workId: "book" },
      {
        kind: "remove-folder",
        at: 130,
        id: "remove",
        folderId: removed.id,
        mode: "root",
        folderIds: [removed.id],
        workIds: [],
      },
    ],
    [],
    new Set(),
  );

  const shelf = await readLibraryFolders();
  expect(shelf.folders.get(former.id)?.name).toBe("Renommé");
  expect(shelf.folders.has(removed.id)).toBe(false);
  expect(shelf.placements.get("book")).toBeNull();
  const synced = await readFolderSync();
  await restoreLibraryBackupMetadata(metadata, works);
  expect(await readFolderSync()).toEqual(synced);
});

it("keeps different projected restoration paths distinct across profiles", async () => {
  const parent = { id: "parent", name: "Dossier d’origine", parent: null };
  const metadata = {
    capturedAt: 100,
    folders: [
      parent,
      { id: "child", name: "Dossier enfant", parent: parent.id },
    ],
    placements: [],
    visits: [],
  };
  const first = await restoreUnder("Nom connu à gauche");
  await clearLibrary();
  const second = await restoreUnder("Nom connu à droite");
  expect(first).not.toBe(second);

  async function restoreUnder(name: string) {
    await mergeFolderSync(
      [{ kind: "folder", at: 110, id: name, path: [{ id: parent.id, name }] }],
      [],
      new Set(),
    );
    await restoreLibraryBackupMetadata(metadata, new Map());
    return (await readFolderSync()).pending[0];
  }
});

it("does not write any metadata if cancelled before the transaction", async () => {
  const stop = new DOMException("Arrêt demandé.", "AbortError");
  const signal = AbortSignal.abort(stop);
  await expect(readLibraryBackupMetadata(signal)).rejects.toBe(stop);
  await expect(
    restoreLibraryBackupMetadata(
      {
        capturedAt: 100,
        folders: [{ id: "a", name: "Archive", parent: null }],
        placements: [],
        visits: [],
      },
      new Map(),
      signal,
    ),
  ).rejects.toBe(stop);
  expect((await readLibraryFolders()).folders.size).toBe(0);
});

it("validates the reading projection before a book is written", async () => {
  const book = await importMarkdown("# Test\n\nLecture d’un texte.");
  expect(() =>
    validateBookBackup({
      book,
      events: [],
      progress: {
        observations: {},
        modes: {},
        resets: { [book.sections[0]!.id]: "lost" },
      },
    }),
  ).toThrow(/journal/iu);
  expect(await listBooks()).toEqual([]);
});
