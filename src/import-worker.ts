import {
  FormatImportError,
  publicationFormat,
  type PublicationFormat,
} from "./format-import/publication";
import { importConvertedPublication, importMarkdown } from "./import";
import { sha256 } from "./import/identity";
import type { ImportMessage } from "./import-job";
import type { ImportOptions, ReadingLoss } from "./import/types";

const worker = globalThis as unknown as {
  onmessage: (event: MessageEvent<File>) => void;
  postMessage(message: ImportMessage, buffers?: Transferable[]): void;
};
const maxConvertedSourceBytes = 128 * 1024 * 1024;

function readSource(file: File): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = ({ lengthComputable, loaded, total }) => {
      if (lengthComputable && total > 0)
        worker.postMessage({
          type: "progress",
          stage: "read",
          percent: Math.floor((loaded / total) * 100),
        });
    };
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(reader.result);
      else reject(new Error("Lecture du fichier incomplète."));
    };
    reader.onerror = () => reject(reader.error);
    reader.onabort = () =>
      reject(new DOMException("Lecture annulée.", "AbortError"));
    reader.readAsArrayBuffer(file);
  });
}

function importFeedbackCollector(markdown: boolean) {
  const lines = new Map<string, number>();
  const losses = new Map<ReadingLoss, number>();
  function recordLine(code: string, line: number) {
    if (markdown) lines.set(code, Math.min(lines.get(code) ?? line, line));
  }
  return {
    recordLine,
    recordLoss(code: ReadingLoss, line?: number) {
      losses.set(code, (losses.get(code) ?? 0) + 1);
      if (line !== undefined) recordLine(code, line);
    },
    result() {
      if (lines.size || losses.size)
        return {
          lines: Object.fromEntries(lines),
          losses: Object.fromEntries(losses),
        };
      return undefined;
    },
  };
}

async function convertPublication(
  bytes: Uint8Array<ArrayBuffer>,
  format: Exclude<PublicationFormat, "Markdown">,
  options: ImportOptions,
) {
  // PDF.js can transfer the input buffer to its worker during conversion.
  const editionId = await sha256(bytes);
  const convert = {
    EPUB: async () => (await import("./format-import/epub")).convertEpub(bytes),
    MOBI: async () => (await import("./format-import/mobi")).convertMobi(bytes),
    PDF: async () => (await import("./format-import/pdf")).convertPdf(bytes),
  };
  options.onProgress?.("parse");
  const publication = await convert[format]();
  return importConvertedPublication(publication, editionId, options);
}

worker.onmessage = async ({ data: file }) => {
  const format = publicationFormat(file.name);
  if (!format) {
    worker.postMessage({ type: "unsupported-file" });
    return;
  }
  try {
    if (format !== "Markdown" && file.size > maxConvertedSourceBytes)
      throw new FormatImportError(
        `Ce ${format} dépasse 128 Mio. Essaie une version plus légère ou importe le document en plusieurs parties.`,
      );
    worker.postMessage({ type: "progress", stage: "read" });
    const bytes = new Uint8Array(await readSource(file));
    const feedbackCollector = importFeedbackCollector(format === "Markdown");
    const options: ImportOptions = {
      title: file.name.replace(/\.[a-z]+$/iu, ""),
      onProgress: (stage) => worker.postMessage({ type: "progress", stage }),
      onDiagnosticLine: feedbackCollector.recordLine,
      onReadingLoss: feedbackCollector.recordLoss,
    };
    const book =
      format === "Markdown"
        ? await importMarkdown(
            new TextDecoder("utf-8", { fatal: true }).decode(bytes),
            options,
          )
        : await convertPublication(bytes, format, options);
    const feedback = feedbackCollector.result();
    worker.postMessage(
      {
        type: "result",
        book,
        ...(feedback ? { feedback } : {}),
      },
      book.resources.map(({ bytes }) => bytes.buffer),
    );
  } catch (error) {
    worker.postMessage(
      error instanceof FormatImportError
        ? { type: "error", message: error.message }
        : { type: "error" },
    );
  }
};
