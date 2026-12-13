import "fake-indexeddb/auto";
import { Blob as FileBlob } from "node:buffer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  decodeLibraryArchive,
  encodeLibraryArchive,
} from "../src/backup/library-archive";
import {
  exportLibraryBackup,
  restoreLibraryBackup,
} from "../src/backup/library-backup";
import { setLastConsultation } from "../src/domain/progress";
import { importMarkdown } from "../src/import";
import {
  addBookmark,
  bindDriveAccount,
  changeLibraryFolders,
  deleteBookEverywhere,
  exportBookBackup,
  indexFromBook,
  listBooks,
  readBookmarks,
  readLibraryFolders,
  readProgress,
  replaceEdition,
  saveEdition,
  updateProgress,
} from "../src/storage";

const text =
  "# Jardin\n\nUne passerelle borde le canal.\n\n# Rivage\n\nUne lumière remonte le fleuve.";
const signal = () => new AbortController().signal;

function clearLibrary() {
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase("blacture-library");
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

beforeEach(async () => {
  vi.stubGlobal("Blob", FileBlob);
  await clearLibrary();
});
afterEach(() => vi.unstubAllGlobals());

function controls() {
  return {
    choose: vi.fn().mockResolvedValue({ kind: "cancel" }),
    checking: vi.fn(),
    writing: vi.fn(),
    changed: vi.fn(),
    replaced: vi.fn(),
  };
}

async function consult(
  book: Awaited<ReturnType<typeof importMarkdown>>,
  key: string,
  section: number,
) {
  const index = indexFromBook(book);
  const fragmentId = book.sections[section]!.fragmentIds[0]!;
  const position = { fragmentId, blockId: index.fragments[fragmentId]![0]!.id };
  await updateProgress(
    key,
    (state) => ({
      state: setLastConsultation(index, state, position),
      events: [{ kind: "visit", position }],
    }),
    { markConsulted: true },
  );
  return position;
}

it("exports and restores books, folders, positions and signets with one file", async () => {
  const book = await importMarkdown(text);
  const other = await importMarkdown("# Montagne\n\nUn autre ouvrage.");
  const { key } = await saveEdition(book);
  // A deliberately distinct copy can have the same title as an archived book.
  await saveEdition({ ...other, workId: "copy-other", title: book.title });
  const position = await consult(book, key, 1);
  await addBookmark(book.workId, {
    editionId: book.editionId,
    sectionId: book.sections[1]!.id,
    title: "Rivage",
    excerpt: "Une lumière remonte le fleuve.",
    position,
  });
  await changeLibraryFolders({ kind: "create", parent: null, name: "Notes" });
  const folder = [...(await readLibraryFolders()).folders.values()][0]!;
  await changeLibraryFolders({
    kind: "place",
    workId: book.workId,
    parent: folder.id,
  });
  const before = await listBooks();
  const { archive, bookCount } = await exportLibraryBackup(signal());
  expect(bookCount).toBe(2);

  await clearLibrary();
  const feedback = controls();
  expect(await restoreLibraryBackup(archive, feedback, signal())).toEqual({
    restored: 2,
    skipped: 0,
  });
  expect(feedback.choose).not.toHaveBeenCalled();
  expect(
    (await listBooks()).map((entry) => [entry.key, entry.consultedAt]),
  ).toEqual(before.map((entry) => [entry.key, entry.consultedAt]));
  expect((await readProgress(key)).last).toEqual(position);
  expect(await readBookmarks(book.workId)).toHaveLength(1);
  const shelf = await readLibraryFolders();
  expect(shelf.folders.get(folder.id)).toEqual(folder);
  expect(shelf.placements.get(book.workId)).toBe(folder.id);
});

it("keeps a later local position and completes the same archive without creating duplicate books", async () => {
  const book = await importMarkdown(text);
  const { key } = await saveEdition(book);
  await consult(book, key, 0);
  const { archive } = await exportLibraryBackup(signal());
  const newer = await consult(book, key, 1);
  const before = await listBooks();

  await restoreLibraryBackup(archive, controls(), signal());
  await restoreLibraryBackup(archive, controls(), signal());
  expect(await listBooks()).toEqual(before);
  expect((await readProgress(key)).last).toEqual(newer);
});

it("imports a missing resume position for an already present edition", async () => {
  const book = await importMarkdown(text);
  const { key } = await saveEdition(book);
  const position = await consult(book, key, 1);
  const { archive } = await exportLibraryBackup(signal());
  await clearLibrary();
  await saveEdition(book);
  await restoreLibraryBackup(archive, controls(), signal());
  expect((await readProgress(key)).last).toEqual(position);
});

it("requires a choice for a conflicting edition and still restores unrelated books", async () => {
  const archived = await importMarkdown(text);
  const archivedEntry = await saveEdition(archived);
  const other = await importMarkdown("# Montagne\n\nUn autre ouvrage.");
  const otherEntry = await saveEdition(other);
  const { archive } = await exportLibraryBackup(signal());
  await clearLibrary();
  const revision = await importMarkdown(`${text}\n\nPassage révisé.`, {
    title: archived.title,
  });
  const current = await saveEdition({ ...revision, workId: archived.workId });
  const feedback = controls();
  const position = await consult(revision, current.key, 1);

  expect(await restoreLibraryBackup(archive, feedback, signal())).toEqual({
    restored: 1,
    skipped: 1,
  });
  expect(feedback.choose).toHaveBeenCalledWith(archived, [
    expect.objectContaining({ key: current.key }),
  ]);
  expect((await listBooks()).map(({ key }) => key).sort()).toEqual(
    [current.key, otherEntry.key].sort(),
  );
  expect((await readProgress(current.key)).last).toEqual(position);

  feedback.choose.mockImplementation(async (_book, [target]) => ({
    kind: "replace",
    target,
  }));
  expect(await restoreLibraryBackup(archive, feedback, signal())).toEqual({
    restored: 2,
    skipped: 0,
  });
  const restored = (await listBooks()).find(
    ({ title }) => title === archived.title,
  )!;
  expect(restored.key).not.toBe(current.key);
  expect(restored.hasPreviousEdition).toBe(true);
  expect(feedback.replaced).toHaveBeenCalledWith(
    archived.title,
    expect.stringContaining("L’édition précédente"),
  );
  expect(archivedEntry.key).not.toBe(current.key);
});

it("keeps completed books after interruption and finishes on a new import", async () => {
  await saveEdition(await importMarkdown(text));
  await saveEdition(await importMarkdown("# Montagne\n\nUn autre ouvrage."));
  const { archive } = await exportLibraryBackup(signal());
  await clearLibrary();
  const controller = new AbortController();
  const feedback = controls();
  feedback.changed.mockImplementationOnce(() => controller.abort());

  await expect(
    restoreLibraryBackup(archive, feedback, controller.signal),
  ).rejects.toHaveProperty("name", "AbortError");
  expect(await listBooks()).toHaveLength(1);
  await restoreLibraryBackup(archive, controls(), signal());
  expect(await listBooks()).toHaveLength(2);
});

it("checks the entire file before writing, including the last nested book", async () => {
  await saveEdition(await importMarkdown(text));
  await saveEdition(await importMarkdown("# Montagne\n\nUn autre ouvrage."));
  const { archive } = await exportLibraryBackup(signal());
  const { metadata, books } = await decodeLibraryArchive(archive);
  const last = books[1]!;
  const bytes = new Uint8Array(await last.arrayBuffer());
  bytes[bytes.length - 1]! ^= 0xff;
  const corrupted = await encodeLibraryArchive(metadata, [
    books[0]!,
    new Blob([bytes]),
  ]);
  await clearLibrary();
  await expect(
    restoreLibraryBackup(corrupted, controls(), signal()),
  ).rejects.toThrow(/invalide|empreinte/iu);
  expect(await listBooks()).toEqual([]);

  const repeated = await encodeLibraryArchive(metadata, [books[0]!, books[0]!]);
  await expect(
    restoreLibraryBackup(repeated, controls(), signal()),
  ).rejects.toThrow(/invalide/iu);
  expect(await listBooks()).toEqual([]);
});

it("keeps restoring when a revision is already present as an independent import", async () => {
  const original = await importMarkdown(text);
  const revised = await importMarkdown(`${text}\n\nAutre passage.`);
  const originalEntry = await saveEdition(original);
  await replaceEdition(originalEntry.key, revised);
  const other = await saveEdition(
    await importMarkdown("# Montagne\n\nUn autre ouvrage."),
  );
  const { archive } = await exportLibraryBackup(signal());
  await clearLibrary();
  const existing = await saveEdition(revised);
  const feedback = controls();

  expect(await restoreLibraryBackup(archive, feedback, signal())).toEqual({
    restored: 1,
    skipped: 1,
  });
  expect(feedback.choose).toHaveBeenCalledWith(
    expect.objectContaining({ workId: original.workId }),
    [expect.objectContaining({ key: existing.key })],
  );
  expect((await listBooks()).map(({ key }) => key).sort()).toEqual(
    [existing.key, other.key].sort(),
  );
});

it("restores an explicitly deleted book under a new identity and reuses it on retry", async () => {
  await bindDriveAccount("test-account");
  const book = await importMarkdown(text);
  const { key } = await saveEdition(book);
  const snapshot = await exportBookBackup(key);
  const { archive } = await exportLibraryBackup(signal());
  await deleteBookEverywhere(key);
  await restoreLibraryBackup(archive, controls(), signal());
  await restoreLibraryBackup(archive, controls(), signal());
  const entries = await listBooks();
  expect(entries).toHaveLength(1);
  expect(entries[0]!.key).not.toBe(key);
  expect((await exportBookBackup(entries[0]!.key)).book.fragments).toEqual(
    snapshot.book.fragments,
  );
});
