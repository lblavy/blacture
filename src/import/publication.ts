import type {
  BookBackupSnapshot,
  CatalogEntry,
  listBooks,
  matchesEditionRender,
  mergeBookBackup,
  replaceEdition,
  replaceWithBookBackup,
  restoreBookBackup,
  saveEdition,
} from "../storage";
import {
  BackupAlreadyPresentError,
  BackupDifferentEditionError,
} from "../storage";
import {
  exactEdition,
  independentCopy,
  likelyEditions,
  type EditionChoice,
} from "./edition-selection";
import { writeExplicitImport } from "./readd-book";
import type { ImportedBook } from "./types";

export const importCompleteMessage = "Import terminé.";

export interface PublicationServices {
  listBooks: typeof listBooks;
  matchesEditionRender: typeof matchesEditionRender;
  saveEdition: typeof saveEdition;
  replaceEdition: typeof replaceEdition;
  restoreBookBackup: typeof restoreBookBackup;
  mergeBookBackup: typeof mergeBookBackup;
  replaceWithBookBackup: typeof replaceWithBookBackup;
}

export interface ImportCandidate {
  book: ImportedBook;
  archive?: BookBackupSnapshot;
}

export interface PublicationOutcome {
  message: string;
  replaced?: { from: string; to: string };
  open?: CatalogEntry;
  changed?: boolean;
  workId?: string;
}

interface PublicationControls {
  choose: (candidates: readonly CatalogEntry[]) => Promise<EditionChoice>;
  writing: () => void;
  libraryArchive?: boolean;
}

function replacementMessage({
  replaced,
  omitted,
}: {
  replaced: boolean;
  omitted: number;
}) {
  if (!replaced) return "Cette édition est déjà à jour.";
  const completed =
    "Ouvrage remplacé. L’édition précédente est disponible dans le menu de l’ouvrage.";
  if (omitted === 1)
    return `${completed} 1 élément du suivi reste dans la sauvegarde.`;
  if (omitted > 1)
    return `${completed} ${omitted} éléments du suivi restent dans la sauvegarde.`;
  return completed;
}

function alreadyImported(entry: CatalogEntry): PublicationOutcome {
  return {
    message: "Cet ouvrage est déjà dans la bibliothèque.",
    open: entry,
  };
}

async function mergeExisting(
  entry: CatalogEntry,
  archive: BookBackupSnapshot,
  services: PublicationServices,
  signal: AbortSignal,
): Promise<PublicationOutcome | undefined> {
  try {
    const { changed } = await services.mergeBookBackup(
      entry.key,
      archive,
      signal,
    );
    return {
      message: mergeMessage(changed),
      changed,
      workId: archive.book.workId,
    };
  } catch (error) {
    if (!(error instanceof BackupDifferentEditionError)) throw error;
    return undefined;
  }
}

function mergeMessage(changed: boolean) {
  return changed
    ? "Progression et signets récupérés."
    : "Cet ouvrage est déjà à jour.";
}

async function add(
  { book, archive }: ImportCandidate,
  services: PublicationServices,
  signal: AbortSignal,
): Promise<PublicationOutcome> {
  const { workId, changed } = await writeExplicitImport(
    book,
    async (candidate) => {
      const { workId } = candidate;
      if (!archive) {
        await services.saveEdition(candidate, signal);
        return { workId, changed: true };
      }
      const changed = await restoreExplicitBook(
        { ...archive, book: candidate },
        services,
        signal,
      );
      return { workId, changed };
    },
    signal,
  );
  return {
    message: archive
      ? restoredBookMessage(book.title, changed)
      : importCompleteMessage,
    changed,
    workId,
  };
}

function restoredBookMessage(title: string, changed: boolean) {
  return changed ? `Ouvrage « ${title} » restauré.` : mergeMessage(changed);
}

async function restoreExplicitBook(
  snapshot: BookBackupSnapshot,
  services: PublicationServices,
  signal: AbortSignal,
) {
  try {
    await services.restoreBookBackup(snapshot, signal);
    return true;
  } catch (error) {
    if (!(error instanceof BackupAlreadyPresentError)) throw error;
    const existing = exactEdition(
      await services.listBooks(),
      snapshot.book,
      true,
    );
    if (!existing) throw error;
    return (await services.mergeBookBackup(existing.key, snapshot, signal))
      .changed;
  }
}

function continueImport(
  candidate: ImportCandidate,
  entries: readonly CatalogEntry[],
  choice: Exclude<EditionChoice, { kind: "cancel" }>,
  services: PublicationServices,
  signal: AbortSignal,
) {
  if (choice.kind === "copy") {
    const book = independentCopy(candidate.book, entries);
    return add({ ...candidate, book }, services, signal);
  }
  return replace(candidate, choice.target, services, signal);
}

async function replace(
  { book, archive }: ImportCandidate,
  { key }: CatalogEntry,
  services: PublicationServices,
  signal: AbortSignal,
): Promise<PublicationOutcome> {
  const publication = archive
    ? await services.replaceWithBookBackup(key, archive, signal)
    : await services.replaceEdition(key, book, signal);
  const workId = archive ? (JSON.parse(key) as [string, string])[0] : undefined;
  if (
    "backupMerged" in publication &&
    typeof publication.backupMerged === "boolean"
  )
    return {
      message: mergeMessage(publication.backupMerged),
      changed: publication.backupMerged,
      ...(workId ? { workId } : {}),
    };
  return {
    message: replacementMessage(publication),
    replaced: { from: key, to: publication.key },
    changed: publication.replaced,
    ...(workId ? { workId } : {}),
  };
}

export async function publishImport(
  candidate: ImportCandidate,
  controls: PublicationControls,
  services: PublicationServices,
  signal: AbortSignal,
): Promise<PublicationOutcome | undefined> {
  const { book, archive } = candidate;
  const entries = await services.listBooks();
  signal.throwIfAborted();
  const exact = exactEdition(entries, book, archive !== undefined);
  if (
    exact &&
    !archive &&
    (await services.matchesEditionRender(exact.key, book, signal))
  )
    return alreadyImported(exact);
  if (exact && archive) {
    controls.writing();
    const merged = await mergeExisting(exact, archive, services, signal);
    if (merged) return merged;
  }
  const candidates = exact
    ? [exact]
    : likelyEditions(entries, book, controls.libraryArchive);
  if (candidates.length > 0) {
    const choice = await controls.choose(candidates);
    signal.throwIfAborted();
    if (choice.kind === "cancel") return undefined;
    controls.writing();
    return continueImport(candidate, entries, choice, services, signal);
  }
  controls.writing();
  return add(candidate, services, signal);
}
