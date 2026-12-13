// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  decodeBookArchive,
  encodeBookArchive,
} from "../src/backup/book-archive";
import {
  decodeLibraryArchive,
  encodeLibraryArchive,
  isLibraryArchive,
  type LibraryBackupMetadata,
} from "../src/backup/library-archive";
import { EMPTY_PROGRESS } from "../src/domain/progress";
import { importMarkdown } from "../src/import";
import { sha256 } from "../src/import/identity";

const encoder = new TextEncoder();
const first = await importMarkdown("# Une île\n\nUn phare.");
const second = await importMarkdown("# Un verger\n\nDes pommiers.");
const books = await Promise.all(
  [first, second].map((book) =>
    encodeBookArchive({ book, progress: EMPTY_PROGRESS, events: [] }),
  ),
);
const [firstFile, secondFile] = books as [Blob, Blob];
const metadata: LibraryBackupMetadata = {
  capturedAt: Date.UTC(2026, 11, 13),
  folders: [
    { id: "parent", name: "Essais", parent: null },
    { id: "child", name: "Îles", parent: "parent" },
    { id: "empty", name: "À lire", parent: null },
  ],
  placements: [
    { workId: first.workId, folderId: "child" },
    { workId: second.workId, folderId: null },
  ],
  visits: [{ workId: first.workId, at: Date.UTC(2026, 11, 13) }],
};
const empty: LibraryBackupMetadata = {
  capturedAt: Date.UTC(2026, 11, 13),
  folders: [],
  placements: [],
  visits: [],
};

async function withManifest(json: unknown, payload: Blob[] = []) {
  const manifest = encoder.encode(JSON.stringify(json));
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, manifest.length);
  return new Blob([
    "BLACLB01",
    length,
    await sha256(manifest),
    manifest,
    ...payload,
  ]);
}

describe("archive complète de bibliothèque", () => {
  it("conserve dossiers, classement, consultations et ouvrages avec leurs validations propres", async () => {
    const saved = await encodeLibraryArchive(metadata, books);
    expect(await isLibraryArchive(saved)).toBe(true);
    expect(await isLibraryArchive(firstFile)).toBe(false);
    expect(await isLibraryArchive(new Blob())).toBe(false);
    const decoded = await decodeLibraryArchive(saved);
    expect(decoded.metadata).toEqual(metadata);
    expect(decoded.books.map(({ size }) => size)).toEqual([
      firstFile.size,
      secondFile.size,
    ]);
    const restored = await Promise.all(
      decoded.books.map((book) => decodeBookArchive(book)),
    );
    expect(restored.map(({ book }) => book.workId)).toEqual([
      first.workId,
      second.workId,
    ]);
  });

  it("préserve les dossiers vides sans obliger à remplir la bibliothèque", async () => {
    const onlyFolders = { ...empty, folders: metadata.folders };
    const saved = await encodeLibraryArchive(onlyFolders, []);
    expect(await decodeLibraryArchive(saved)).toEqual({
      metadata: onlyFolders,
      books: [],
    });
  });

  it("ignore une consultation trop avancée tout en gardant l’ouvrage et la marge de décalage d’horloge", async () => {
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    const withinSkew = { workId: first.workId, at: now + day - 1_000 };
    const outlier = { workId: second.workId, at: now + day + 60_000 };
    const saved = await encodeLibraryArchive(
      { ...metadata, capturedAt: outlier.at, visits: [withinSkew, outlier] },
      books,
    );

    const restored = await decodeLibraryArchive(saved);
    expect(restored.metadata.capturedAt).toBe(1);
    expect(restored.metadata.visits).toEqual([withinSkew]);
    await expect(decodeBookArchive(restored.books[1]!)).resolves.toMatchObject({
      book: { workId: second.workId },
    });
  });

  it("lit seulement l’en-tête et le manifeste lors du découpage de l’archive", async () => {
    const saved = await encodeLibraryArchive(metadata, books);
    const readWhole = vi.spyOn(saved, "arrayBuffer");
    const slice = saved.slice.bind(saved);
    let bytesRead = 0;
    vi.spyOn(saved, "slice").mockImplementation((...args) => {
      const part = slice(...args);
      const readPart = part.arrayBuffer.bind(part);
      vi.spyOn(part, "arrayBuffer").mockImplementation(() => {
        bytesRead += part.size;
        return readPart();
      });
      return part;
    });
    const decoded = await decodeLibraryArchive(saved);
    expect(readWhole).not.toHaveBeenCalled();
    expect(bytesRead).toBe(saved.size - firstFile.size - secondFile.size);
    expect(decoded.books).toHaveLength(2);
  });

  it("rejette une signature inconnue, un en-tête ou un ouvrage tronqué et tout octet en trop", async () => {
    const saved = await encodeLibraryArchive(metadata, books);
    for (const invalid of [
      firstFile,
      saved.slice(0, 8),
      saved.slice(0, -1),
      new Blob([saved, "!"]),
    ]) {
      await expect(decodeLibraryArchive(invalid)).rejects.toThrow(
        /invalide|incomplète/u,
      );
    }
  });

  it("rejette la corruption du manifeste ou une longueur annoncée excessive", async () => {
    const saved = await encodeLibraryArchive(empty, []);
    const corrupt = new Uint8Array(await saved.arrayBuffer());
    corrupt[corrupt.length - 1] = 0;
    await expect(decodeLibraryArchive(new Blob([corrupt]))).rejects.toThrow(
      /empreinte/u,
    );
    new DataView(corrupt.buffer).setUint32(8, 0xffffffff);
    await expect(decodeLibraryArchive(new Blob([corrupt]))).rejects.toThrow(
      /invalide|incomplète/u,
    );
  });

  it("rejette les tailles d'ouvrages impropres et les manifestes invalides même signés", async () => {
    const manifest = { ...empty, bookSizes: [] };
    const cases = [
      null,
      { ...manifest, extra: true },
      { ...manifest, capturedAt: 0 },
      { ...manifest, folders: false },
      { ...manifest, bookSizes: [0] },
      { ...manifest, bookSizes: [1.5] },
      { ...manifest, bookSizes: [Number.MAX_SAFE_INTEGER] },
      { ...manifest, bookSizes: Array.from({ length: 4097 }, () => 1) },
      { ...manifest, bookSizes: [firstFile.size - 1] },
    ];
    for (const invalid of cases) {
      await expect(
        decodeLibraryArchive(await withManifest(invalid, [firstFile])),
      ).rejects.toThrow(/invalide|incomplète/u);
    }
  });

  it("rejette les arbres invalides, les doublons et les consultations hors limites", async () => {
    const [parent, child] = metadata.folders;
    const valid = { ...metadata, bookSizes: [firstFile.size, secondFile.size] };
    const invalid = [
      { ...valid, folders: [parent, parent] },
      { ...valid, folders: [child] },
      { ...valid, folders: [{ ...parent, parent: "child" }, child] },
      { ...valid, folders: [{ ...parent, name: " " }, child] },
      {
        ...valid,
        folders: Array.from({ length: 33 }, (_, i) => ({
          id: `${i}`,
          name: `${i}`,
          parent: i > 0 ? `${i - 1}` : null,
        })),
        placements: [],
      },
      { ...valid, placements: [{ workId: first.workId, folderId: "absent" }] },
      { ...valid, placements: [valid.placements[0], valid.placements[0]] },
      { ...valid, visits: [valid.visits[0], valid.visits[0]] },
      {
        ...valid,
        visits: [{ workId: first.workId, at: Date.UTC(2100, 0, 1) }],
      },
    ];
    for (const entry of invalid) {
      await expect(
        decodeLibraryArchive(await withManifest(entry, books)),
      ).rejects.toThrow(/invalide|incomplète/u);
    }
  });

  it("refuse de produire une archive invalide et respecte une annulation", async () => {
    const badMetadata = {
      ...empty,
      placements: [{ workId: first.workId, folderId: null }],
    };
    await expect(encodeLibraryArchive(badMetadata, [])).rejects.toThrow(
      /invalide/u,
    );
    const signal = AbortSignal.abort(new DOMException("Annulé", "AbortError"));
    const saved = await encodeLibraryArchive(empty, []);
    await expect(encodeLibraryArchive(empty, [], signal)).rejects.toMatchObject(
      { name: "AbortError" },
    );
    await expect(isLibraryArchive(saved, signal)).rejects.toMatchObject({
      name: "AbortError",
    });
    await expect(decodeLibraryArchive(saved, signal)).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});
