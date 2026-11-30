import type {
  BookBackupSnapshot,
  CatalogEntry,
  listBooks,
  mergeBookBackup,
  replaceEdition,
  replaceWithBookBackup,
  restoreBookBackup,
  saveEdition,
} from "../storage";
import { BackupDifferentEditionError } from "../storage";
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
}

interface PublicationControls {
  manualReplacement: boolean;
  choose: (
    entries: readonly CatalogEntry[],
    suggested: readonly CatalogEntry[],
  ) => Promise<EditionChoice>;
  writing: () => void;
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
    return { message: mergeMessage(changed), changed };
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
  await writeExplicitImport(
    book,
    (candidate): Promise<unknown> =>
      archive
        ? services.restoreBookBackup({ ...archive, book: candidate }, signal)
        : services.saveEdition(candidate, signal),
    signal,
  );
  return {
    message: archive
      ? `Ouvrage « ${book.title} » restauré.`
      : importCompleteMessage,
    changed: true,
  };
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
  if (
    "backupMerged" in publication &&
    typeof publication.backupMerged === "boolean"
  )
    return {
      message: mergeMessage(publication.backupMerged),
      changed: publication.backupMerged,
    };
  return {
    message: replacementMessage(publication),
    replaced: { from: key, to: publication.key },
    changed: publication.replaced,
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
  if (exact && !controls.manualReplacement) {
    if (!archive) return alreadyImported(exact);
    controls.writing();
    const merged = await mergeExisting(exact, archive, services, signal);
    if (merged) return merged;
  }
  const recommended = exact ? [exact] : likelyEditions(entries, book);
  const needsChoice = controls.manualReplacement || recommended.length > 0;
  if (needsChoice) {
    if (!entries.length)
      throw new Error("Aucun ouvrage n’est disponible pour le remplacement.");
    const choice = await controls.choose(entries, recommended);
    signal.throwIfAborted();
    if (choice.kind === "cancel") return undefined;
    controls.writing();
    return continueImport(candidate, entries, choice, services, signal);
  }
  controls.writing();
  return add(candidate, services, signal);
}
