import { importMarkdown } from "./import";
import type { ImportMessage } from "./import-job";
import type { ReadingLoss } from "./import/types";

const worker = globalThis as unknown as {
  onmessage: (event: MessageEvent<File>) => void;
  postMessage(message: ImportMessage, buffers?: Transferable[]): void;
};
const markdownExtension = /\.(?:md|markdown)$/i;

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

function importFeedbackCollector() {
  const lines = new Map<string, number>();
  const losses = new Map<ReadingLoss, number>();
  function recordLine(code: string, line: number) {
    lines.set(code, Math.min(lines.get(code) ?? line, line));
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

worker.onmessage = async ({ data: file }) => {
  if (!markdownExtension.test(file.name)) {
    worker.postMessage({ type: "unsupported-file" });
    return;
  }
  try {
    worker.postMessage({ type: "progress", stage: "read" });
    const source = new TextDecoder("utf-8", { fatal: true }).decode(
      await readSource(file),
    );
    const feedbackCollector = importFeedbackCollector();
    const book = await importMarkdown(source, {
      title: file.name.replace(markdownExtension, ""),
      onProgress: (stage) => worker.postMessage({ type: "progress", stage }),
      onDiagnosticLine: feedbackCollector.recordLine,
      onReadingLoss: feedbackCollector.recordLoss,
    });
    const feedback = feedbackCollector.result();
    worker.postMessage(
      {
        type: "result",
        book,
        ...(feedback ? { feedback } : {}),
      },
      book.resources.map(({ bytes }) => bytes.buffer),
    );
  } catch {
    worker.postMessage({ type: "error" });
  }
};
