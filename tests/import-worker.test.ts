// @vitest-environment node
import { createHash } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import type { ImportMessage } from "../src/import-job";
import { encodeEditionPackage } from "../src/sync/edition-package";
import { createEpubFixture } from "./fixtures/epub-format";
import { createMobiFixture } from "./fixtures/mobi-format";
import { fixturePdf } from "./fixtures/pdf-format";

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

it("rejects an oversized PDF before allocating its input buffer", async () => {
  const file = new File([], "grand.pdf");
  Object.defineProperty(file, "size", { value: 128 * 1024 * 1024 + 1 });
  const messages = await processFile(file);
  expect(messages).toEqual([
    { type: "error", message: expect.stringContaining("128 Mio") },
  ]);
});

it.each([
  ["EPUB", createEpubFixture, "Les chemins du verger", "Premier passage"],
  ["MOBI", createMobiFixture, "Un récit synthétique", "Élan du récit."],
  ["PDF", fixturePdf, "Chroniques du jardin", "Lune tranquille."],
] as const)(
  "assembles a %s in the import worker",
  async (extension, fixture, title, passage) => {
    const bytes = fixture();
    const expectedEdition = createHash("sha256").update(bytes).digest("hex");
    const messages = await processFile(
      new File([bytes], `publication.${extension}`),
    );
    expect(messages).toContainEqual({ type: "progress", stage: "parse" });
    const result = messages.at(-1);
    if (result?.type !== "result") throw new Error("Édition indisponible");
    expect(result.book.title).toBe(title);
    expect(result.book.editionId).toBe(expectedEdition);
    expect(result.book.fragments.map(({ html }) => html).join("")).toContain(
      passage,
    );
    expect(result.book.resources).toHaveLength(1);
    expect(result.feedback?.lines ?? {}).toEqual({});
  },
);

it("keeps the PDF converter’s explanation when the file contains only a scan", async () => {
  const messages = await processFile(
    new File([fixturePdf({ text: false })], "scan.pdf"),
  );
  expect(messages.at(-1)).toEqual({
    type: "error",
    message: expect.stringContaining("texte sélectionnable"),
  });
});

it("reports source lines with the import result without putting them in the book", async () => {
  const messages = await processFile(
    new File(
      [
        "# Titre\n\n[Suite](chapitre.md)\n\n[Absent](#inconnu)\n\n<svg><text>Dessin</text></svg>",
      ],
      "témoin.md",
    ),
  );
  const result = messages.at(-1);
  expect(result).toMatchObject({
    type: "result",
    feedback: {
      lines: {
        "unsupported-link": 3,
        "unresolved-anchor": 5,
        "removed-embedded-content": 7,
      },
      losses: { "removed-embedded-content": 1 },
    },
  });
  expect(result?.type === "result" && result.book).not.toHaveProperty(
    "importFeedback",
  );
});

it("keeps the B11 edition digest while reporting stripped editorial content", async () => {
  const source =
    "# Halte\n\nUne passerelle borde le canal.\n\n<svg><text>Dessin</text></svg>\n\n<form><p>Texte éditorial supprimé</p></form>";
  const messages = await processFile(new File([source], "Halte.md"));
  const result = messages.at(-1);
  if (result?.type !== "result") throw new Error("Édition indisponible");
  // Golden digest obtained from the same fixture in commit 160ace2 (B11).
  expect(
    createHash("sha256")
      .update(encodeEditionPackage(result.book))
      .digest("hex"),
  ).toBe("add268f9f6c15778565e095ed6d13f11e644d91bbc7a1e9be8e0f43f14bd7a7e");
  expect(result).toMatchObject({
    feedback: {
      lines: { "removed-embedded-content": 5 },
      losses: { "removed-embedded-content": 2 },
    },
  });
});

it("locates unmatched and unsupported Pandoc markers in the original Markdown", async () => {
  const source =
    '# Halte\n\nUne &amp; deux.\n::: {.encadre}\n\nTexte.\n\n::: {.note style="color: red"}\n\nEncore du texte.\n\n:::';
  const messages = await processFile(new File([source], "Halte.md"));
  expect(messages.at(-1)).toMatchObject({
    type: "result",
    feedback: {
      lines: {
        "unmatched-container-marker": 4,
        "unsupported-container-marker": 8,
      },
    },
  });
});

it("reports a form only when it removes text and locates that loss", async () => {
  const source =
    "# Halte\n\nUn texte.\n\n<form><input></form>\n\n<form><p>Texte éditorial supprimé</p></form>";
  const messages = await processFile(new File([source], "Halte.md"));
  expect(messages.at(-1)).toMatchObject({
    type: "result",
    feedback: {
      lines: { "removed-embedded-content": 7 },
      losses: { "removed-embedded-content": 1 },
    },
  });
});

it("reports links whose destinations the sanitizer strips without changing stored diagnostics", async () => {
  const source =
    '# Halte\n\n[Appeler](tel:0900000000)\n\n<a href="ftp://example.invalid">Télécharger</a>\n\n[Relatif](chapitre.md)';
  const messages = await processFile(new File([source], "Halte.md"));
  const result = messages.at(-1);
  expect(result).toMatchObject({
    type: "result",
    feedback: {
      lines: { "unsupported-link": 3 },
      losses: { "unsupported-link": 2 },
    },
    book: {
      diagnostics: [
        { code: "unsupported-link", severity: "warning", count: 1 },
      ],
    },
  });
  if (result?.type !== "result") throw new Error("Édition indisponible");
  expect(result.book.fragments.map(({ html }) => html).join("")).not.toMatch(
    /tel:|ftp:/u,
  );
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
