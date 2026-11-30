import { WorkDeletedError } from "../storage";
import { sha256 } from "./identity";
import type { ImportedBook } from "./types";

export async function writeExplicitImport<T>(
  book: ImportedBook,
  write: (candidate: ImportedBook) => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  let candidate = book;
  for (;;) {
    signal.throwIfAborted();
    try {
      return await write(candidate);
    } catch (error) {
      if (!(error instanceof WorkDeletedError)) throw error;
      const { workId, editionId } = candidate;
      const identity = new TextEncoder().encode(
        JSON.stringify(["readded-work", workId, editionId]),
      );
      candidate = { ...candidate, workId: `work-${await sha256(identity)}` };
      delete candidate.sourceEditionId;
      delete candidate.replacesEditionId;
    }
  }
}
