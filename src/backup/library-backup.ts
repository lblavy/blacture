import type { EditionChoice } from "../import/edition-selection";
import { publishImport } from "../import/publication";
import type { ImportedBook } from "../import/types";
import * as storage from "../storage";
import { decodeBookArchive, encodeBookArchive } from "./book-archive";
import {
  decodeLibraryArchive,
  encodeLibraryArchive,
  type LibraryBackupMetadata,
} from "./library-archive";

type Progress = (completed: number, total: number) => void;

interface RestoreControls {
  choose: (
    book: ImportedBook,
    entries: readonly storage.CatalogEntry[],
  ) => Promise<EditionChoice>;
  checking: Progress;
  writing: Progress;
  changed: () => void;
  replaced: (title: string, message: string) => void;
}

export async function exportLibraryBackup(
  signal: AbortSignal,
  progress?: Progress,
) {
  const [entries, metadata] = await Promise.all([
    storage.listBooks(),
    storage.readLibraryBackupMetadata(signal),
  ]);
  const books: Blob[] = [];
  const works = new Set<string>();
  for (const { key } of entries) {
    progress?.(books.length, entries.length);
    const snapshot = await storage.exportBookBackup(key, signal);
    if (works.has(snapshot.book.workId))
      throw new Error(
        "Plusieurs éditions du même ouvrage figurent dans la bibliothèque.",
      );
    books.push(await encodeBookArchive(snapshot, signal));
    works.add(snapshot.book.workId);
  }
  const archive = await encodeLibraryArchive(
    {
      capturedAt: metadata.capturedAt,
      folders: metadata.folders,
      placements: metadata.placements.filter(({ workId }) => works.has(workId)),
      visits: metadata.visits.filter(({ workId }) => works.has(workId)),
    },
    books,
    signal,
  );
  return { archive, bookCount: books.length };
}

function invalidLibraryContents(): never {
  throw new Error("Le catalogue de la sauvegarde est invalide.");
}

async function verifyBooks(
  books: readonly Blob[],
  metadata: LibraryBackupMetadata,
  progress: Progress,
  signal: AbortSignal,
) {
  const works = new Set<string>();
  for (const [index, file] of books.entries()) {
    progress(index, books.length);
    const snapshot = await decodeBookArchive(file, signal);
    storage.validateBookBackup(snapshot);
    const { workId } = snapshot.book;
    if (works.has(workId)) invalidLibraryContents();
    works.add(workId);
  }
  for (const { workId } of [...metadata.placements, ...metadata.visits])
    if (!works.has(workId)) invalidLibraryContents();
}

export async function restoreLibraryBackup(
  file: Blob,
  controls: RestoreControls,
  signal: AbortSignal,
) {
  const { metadata, books } = await decodeLibraryArchive(file, signal);
  // Verify every book before the first write. Keep only one decoded book at a time.
  await verifyBooks(books, metadata, controls.checking, signal);
  const restored = new Map<string, string>();
  for (const [index, book] of books.entries()) {
    const snapshot = await decodeBookArchive(book, signal);
    const outcome = await publishImport(
      { book: snapshot.book, archive: snapshot },
      {
        libraryArchive: true,
        choose: (entries) => controls.choose(snapshot.book, entries),
        writing: () => controls.writing(index, books.length),
      },
      storage,
      signal,
    );
    if (outcome?.workId) restored.set(snapshot.book.workId, outcome.workId);
    if (outcome?.changed) {
      controls.changed();
      if (outcome.replaced)
        controls.replaced(snapshot.book.title, outcome.message);
    }
  }
  await storage.restoreLibraryBackupMetadata(metadata, restored, signal);
  controls.changed();
  return { restored: restored.size, skipped: books.length - restored.size };
}
