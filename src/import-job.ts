import { publicationFormat } from "./format-import/publication";
import type { ImportedBook, ImportStage } from "./import";
import type { ReadingLoss } from "./import/types";

export type ImportJobStage = ImportStage | "read";
export interface ImportFeedback {
  lines: Readonly<Partial<Record<string, number>>>;
  losses: Readonly<Partial<Record<ReadingLoss, number>>>;
}

export type ImportMessage =
  | { type: "progress"; stage: ImportStage }
  | { type: "progress"; stage: "read"; percent?: number }
  | { type: "result"; book: ImportedBook; feedback?: ImportFeedback }
  | { type: "error"; message?: string }
  | { type: "unsupported-file" };

function createWorker() {
  return new Worker(new URL("./import-worker.ts", import.meta.url), {
    type: "module",
  });
}

export async function runImport(
  file: File,
  signal: AbortSignal,
  onProgress: (stage: ImportJobStage, percent?: number) => void,
  makeWorker = createWorker,
): Promise<ImportedBook & { importFeedback?: ImportFeedback }> {
  signal.throwIfAborted();
  const worker = makeWorker();
  const format = publicationFormat(file.name) ?? "fichier";
  const importError = new Error(
    format === "Markdown"
      ? "Impossible de lire le Markdown UTF-8 ou de terminer son analyse."
      : `Impossible d’importer ce ${format}. Vérifie que le fichier s’ouvre dans son lecteur d’origine, puis réessaie.`,
  );
  let abort: (() => void) | undefined;
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      worker.onerror = (event) => {
        event.preventDefault();
        reject(importError);
      };
      worker.onmessageerror = () => reject(importError);
      worker.onmessage = ({ data }: MessageEvent<ImportMessage>) => {
        switch (data.type) {
          case "progress":
            if (data.stage === "read") onProgress(data.stage, data.percent);
            else onProgress(data.stage);
            break;
          case "result":
            resolve(
              data.feedback
                ? { ...data.book, importFeedback: data.feedback }
                : data.book,
            );
            break;
          case "error":
            reject(data.message ? new Error(data.message) : importError);
            break;
          case "unsupported-file":
            reject(
              new Error(
                "Sélectionne un fichier Markdown, EPUB, MOBI ou PDF, ou une sauvegarde Blacture (.blacture).",
              ),
            );
            break;
        }
      };
      worker.postMessage(file);
    });
  } finally {
    if (abort) signal.removeEventListener("abort", abort);
    worker.terminate();
  }
}
