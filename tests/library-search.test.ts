import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ImportedBook } from "../src/import";
import { findBookSearchRange } from "../src/reader/book-search";
import {
  searchLibrary,
  type LibrarySearchHit,
} from "../src/reader/library-search";
import {
  readFragmentBatch,
  readManifest,
  readResources,
  saveEdition,
} from "../src/storage";

vi.mock("../src/storage", { spy: true });
beforeEach(() => vi.clearAllMocks());

async function storeBook(title: string, fragments: string[]) {
  const book: ImportedBook = {
    schemaVersion: 1,
    title,
    workId: crypto.randomUUID(),
    editionId: crypto.randomUUID(),
    sections: [
      {
        id: "parent",
        parentId: null,
        level: 1,
        title: "Partie",
        fragmentIds: [],
      },
      {
        id: "child",
        parentId: "parent",
        level: 2,
        title: "Chapitre",
        fragmentIds: fragments.map((_, index) => String(index)),
      },
    ],
    destinations: {},
    resources: [],
    diagnostics: [],
    fragments: fragments.map((html, index) => ({
      id: String(index),
      html,
      sectionId: "child",
      blockIds: [],
      resourceIds: ["no-resource-read"],
    })),
  };
  return saveEdition(book);
}

describe("recherche textuelle de bibliothèque", () => {
  it("retourne chaque occurrence sourcée, dans l’ordre des ouvrages et fragments, avec un extrait fidèle", async () => {
    const html =
      "<p>Écho du <em>port</em>. Puis encore écho du port !</p><p hidden>écho du port</p>";
    const first = await storeBook("Première source", [html, "<p>Rien.</p>"]);
    const second = await storeBook("Seconde source", ["<p>Écho du port.</p>"]);
    const hits: LibrarySearchHit[] = [];
    await searchLibrary(
      [first, second],
      " ECHO du port ",
      new AbortController().signal,
      (batch) => hits.push(...batch),
    );
    expect(
      hits.map(({ editionKey, title, fragmentId, occurrence, path }) => ({
        editionKey,
        title,
        fragmentId,
        occurrence,
        path,
      })),
    ).toEqual([
      {
        editionKey: first.key,
        title: first.title,
        fragmentId: "0",
        occurrence: 0,
        path: ["Partie", "Chapitre"],
      },
      {
        editionKey: first.key,
        title: first.title,
        fragmentId: "0",
        occurrence: 1,
        path: ["Partie", "Chapitre"],
      },
      {
        editionKey: second.key,
        title: second.title,
        fragmentId: "0",
        occurrence: 0,
        path: ["Partie", "Chapitre"],
      },
    ]);
    expect(hits[0]?.excerpt).toContain("Écho du port");
    expect(
      hits.map(({ excerpt, highlight }) =>
        excerpt.slice(highlight?.start, highlight?.end),
      ),
    ).toEqual(["Écho du port", "écho du port", "Écho du port"]);
    const view = document.createElement("div");
    view.innerHTML = html;
    expect(
      findBookSearchRange(
        view,
        "echo du port",
        hits[1]!.occurrence,
      )?.toString(),
    ).toBe("écho du port");
    expect(readResources).not.toHaveBeenCalled();
  });

  it("borne les extraits, préserve les accents et ne rassemble pas deux paragraphes", async () => {
    const first = await storeBook("Source", [
      `<p>${"a".repeat(500)} e\u0301cho ${"b".repeat(500)}</p><p>écho</p><p>port</p>`,
    ]);
    const hits: LibrarySearchHit[] = [];
    await searchLibrary(
      [first],
      "echo",
      new AbortController().signal,
      (batch) => hits.push(...batch),
    );
    expect(hits).toHaveLength(2);
    expect(hits[0]?.excerpt).toContain("e\u0301cho");
    expect(hits[0]?.excerpt.length).toBeLessThan(200);
    expect(hits[1]?.excerpt).toBe("écho");
    await searchLibrary(
      [first],
      "echo port",
      new AbortController().signal,
      (batch) => hits.push(...batch),
    );
    expect(hits).toHaveLength(2);
  });

  it("ne lit aucune donnée pour une recherche blanche et finit sans résultat pour une bibliothèque vide", async () => {
    const first = await storeBook("Source", ["<p>écho</p>"]);
    const onBatch = vi.fn();
    await searchLibrary([first], "  ", new AbortController().signal, onBatch);
    await searchLibrary([], "écho", new AbortController().signal, onBatch);
    expect(onBatch).not.toHaveBeenCalled();
    expect(readManifest).not.toHaveBeenCalled();
  });

  it("interrompt la lecture des lots et des ouvrages suivants sur annulation", async () => {
    const first = await storeBook(
      "Source",
      Array.from({ length: 60 }, () => "<p>écho</p>"),
    );
    const second = await storeBook("Autre", ["<p>écho</p>"]);
    const controller = new AbortController();
    await expect(
      searchLibrary([first, second], "écho", controller.signal, () =>
        controller.abort(),
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(readManifest).toHaveBeenCalledTimes(1);
    expect(readFragmentBatch).toHaveBeenCalledTimes(1);
  });

  it("livre progressivement les nombreuses occurrences du même fragment", async () => {
    const first = await storeBook("Source", ["<p>écho ".repeat(120) + "</p>"]);
    const batches: LibrarySearchHit[][] = [];
    await searchLibrary(
      [first],
      "echo",
      new AbortController().signal,
      (batch) => batches.push(batch),
    );
    expect(batches.length).toBeGreaterThan(1);
    expect(batches.flat().map((hit) => hit.occurrence)).toEqual(
      Array.from({ length: 120 }, (_, index) => index),
    );
  });

  it("signale un ouvrage indisponible et poursuit si le demandeur gère son erreur", async () => {
    const first = await storeBook("Source", ["<p>écho</p>"]);
    const unavailable = { ...first, key: "missing", title: "Absent" };
    const onBookError = vi.fn();
    const onBatch = vi.fn();
    const signal = new AbortController().signal;
    await expect(
      searchLibrary([unavailable, first], "echo", signal, onBatch),
    ).rejects.toThrow("Un ouvrage");
    expect(onBatch).not.toHaveBeenCalled();
    await searchLibrary(
      [unavailable, first],
      "echo",
      signal,
      onBatch,
      onBookError,
    );
    expect(onBookError).toHaveBeenCalledWith(unavailable);
    expect(onBatch).toHaveBeenCalledOnce();
  });
});
