import { importMarkdown } from "./import";
import type { ImportMessage } from "./import-job";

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
    const book = await importMarkdown(source, {
      title: file.name.replace(markdownExtension, ""),
      onProgress: (stage) => worker.postMessage({ type: "progress", stage }),
    });
    worker.postMessage(
      { type: "result", book },
      book.resources.map(({ bytes }) => bytes.buffer),
    );
  } catch {
    worker.postMessage({ type: "error" });
  }
};
