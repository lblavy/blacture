// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import type { ImportMessage } from "../src/import-job";

type WorkerScope = { onmessage: (event: { data: File }) => Promise<void> };

class FileReaderDouble {
  onload?: () => void;
  onprogress?: (event: {
    lengthComputable: boolean;
    loaded: number;
    total: number;
  }) => void;
  result: ArrayBuffer | null = null;

  async readAsArrayBuffer(file: File) {
    this.onprogress?.({ lengthComputable: false, loaded: file.size, total: 0 });
    this.onprogress?.({
      lengthComputable: true,
      loaded: file.size / 2,
      total: file.size,
    });
    this.result = await file.arrayBuffer();
    this.onload?.();
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function processFile(
  file: File,
  reader: new () => unknown = FileReaderDouble,
) {
  const send = vi.fn<(message: ImportMessage) => void>();
  vi.stubGlobal("postMessage", send);
  vi.stubGlobal("onmessage", undefined);
  vi.stubGlobal("FileReader", reader);
  await import("../src/import-worker");
  await (globalThis as unknown as WorkerScope).onmessage({ data: file });
  return send.mock.calls.map(([message]) => message);
}

it("decodes a UTF-8 file and replies with the book and its analysis stages", async () => {
  const messages = await processFile(
    new File(["# Un titre\n\n道"], "ouvrage.markdown"),
  );
  expect(messages.map(({ type }) => type)).toEqual([
    "progress",
    "progress",
    "progress",
    "progress",
    "progress",
    "result",
  ]);
  expect(messages[0]).toEqual({ type: "progress", stage: "read" });
  expect(messages[1]).toEqual({ type: "progress", stage: "read", percent: 50 });
  expect(messages.at(-1)).toMatchObject({
    type: "result",
    book: { title: "ouvrage", diagnostics: [] },
  });
});

it("responds with a safe error for invalid UTF-8", async () => {
  const messages = await processFile(
    new File([new Uint8Array([0xff, 0xfe])], "invalide.md"),
  );
  expect(messages.at(-1)).toEqual({ type: "error" });
  expect(messages).not.toContainEqual({ type: "progress", stage: "parse" });
});

it.each(["onerror", "onabort"] as const)(
  "reports a safe import error when the file reader triggers %s",
  async (failure) => {
    class FailedReader {
      onerror?: () => void;
      onabort?: () => void;
      error = new DOMException("Source inaccessible.", "NotReadableError");

      readAsArrayBuffer() {
        this[failure]?.();
      }
    }
    const messages = await processFile(
      new File(["Texte"], "livre.md"),
      FailedReader,
    );
    expect(messages).toEqual([
      { type: "progress", stage: "read" },
      { type: "error" },
    ]);
  },
);

it("preserves multibyte UTF-8 through a large byte read", async () => {
  const text = "道 café 🌿 ".repeat(8_192);
  const messages = await processFile(
    new File([`# Texte\n\n${text}`], "texte.md"),
  );
  const result = messages.at(-1);
  expect(result?.type).toBe("result");
  if (result?.type !== "result") return;
  expect(result.book.fragments.map(({ html }) => html).join("")).toContain(
    text.trim(),
  );
});

it("rejects an HTML file selected outside the Markdown picker filter", async () => {
  const messages = await processFile(
    new File(["<p>Un document</p>"], "document.html"),
  );
  expect(messages).toEqual([{ type: "unsupported-file" }]);
});
