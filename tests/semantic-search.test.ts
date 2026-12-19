import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import type { ImportedBook } from "../src/import";
import { findBookSearchRange } from "../src/reader/book-search";
import { saveEdition } from "../src/storage";
import { searchSemanticLibrary } from "../src/reader/semantic-search";
import { pruneSemanticIndex } from "../src/reader/semantic-index";

async function store(title: string, passages: string[]) {
  const book: ImportedBook = {
    schemaVersion: 1,
    title,
    workId: crypto.randomUUID(),
    editionId: crypto.randomUUID(),
    sections: [
      {
        id: "chapter",
        parentId: null,
        level: 1,
        title: "Chapitre",
        fragmentIds: passages.map((_, i) => String(i)),
      },
    ],
    destinations: {},
    resources: [],
    diagnostics: [],
    fragments: passages.map((html, i) => ({
      id: String(i),
      sectionId: "chapter",
      html,
      blockIds: [],
      resourceIds: [],
    })),
  };
  return saveEdition(book);
}
function model() {
  return {
    version: crypto.randomUUID(),
    embed: vi.fn(async (text: string, signal: AbortSignal) => {
      signal.throwIfAborted();
      return Float32Array.from(
        /jardin|verger|arbres/i.test(text) ? [1, 0] : [0, 1],
      );
    }),
  };
}
const signal = () => new AbortController().signal;

describe("index et recherche sémantique locale", () => {
  it("excludes every fragment crossed by a source selection", async () => {
    const source = await store("Source", [
      "<p>jardin A</p>",
      "<p>jardin B</p>",
      "<p>jardin C</p>",
      "<p>jardin D</p>",
    ]);
    const embedder = model();
    const hits = await searchSemanticLibrary(
      [source],
      "jardin",
      embedder,
      signal(),
      undefined,
      {
        exclude: {
          editionKey: source.key,
          fragmentId: "0",
          endFragmentId: "2",
        },
      },
    );
    expect(hits.map(({ fragmentId }) => fragmentId)).toEqual(["3"]);
    const missingEnd = await searchSemanticLibrary(
      [source],
      "jardin",
      embedder,
      signal(),
      undefined,
      {
        exclude: {
          editionKey: source.key,
          fragmentId: "0",
          endFragmentId: "absent",
        },
      },
    );
    expect(missingEnd.map(({ fragmentId }) => fragmentId)).toEqual([
      "1",
      "2",
      "3",
    ]);
  });
  it("ordonne par proximité et réutilise l'index lors d'une seconde recherche", async () => {
    const source = await store("Source", [
      "<p>Le verger verdoyant.</p>",
      "<p>Les planètes lumineuses.</p>",
    ]);
    const other = await store("Autre", ["<p>Les arbres fleuris.</p>"]);
    const embedder = model();
    const progress = vi.fn();
    const hits = await searchSemanticLibrary(
      [source, other],
      "jardin",
      embedder,
      signal(),
      progress,
    );
    expect(hits.slice(0, 2).map((hit) => hit.excerpt)).toEqual([
      "Le verger verdoyant.",
      "Les arbres fleuris.",
    ]);
    expect(hits[0]?.path).toEqual(["Chapitre"]);
    expect(embedder.embed).toHaveBeenCalledTimes(4);
    expect(progress).toHaveBeenCalledWith(
      expect.objectContaining({
        phase: "index",
        completed: 2,
        total: 2,
        title: "Source",
      }),
    );
    expect(progress).toHaveBeenCalledWith(
      expect.objectContaining({
        phase: "search",
        completed: 1,
        total: 1,
        title: "Autre",
      }),
    );
    embedder.embed.mockClear();
    await searchSemanticLibrary([source, other], "jardin", embedder, signal());
    expect(embedder.embed).toHaveBeenCalledTimes(1);
  });

  it("reprend après interruption sans réencoder le fragment enregistré", async () => {
    const source = await store("Source", [
      "<p>Le verger.</p>",
      "<p>Les arbres.</p>",
    ]);
    const embedder = model();
    const controller = new AbortController();
    await expect(
      searchSemanticLibrary(
        [source],
        "jardin",
        embedder,
        controller.signal,
        (progress) => {
          if (progress.phase === "index" && progress.completed === 1)
            controller.abort();
        },
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    embedder.embed.mockClear();
    await searchSemanticLibrary([source], "jardin", embedder, signal());
    expect(embedder.embed).toHaveBeenCalledTimes(2);
    expect(embedder.embed.mock.calls.map(([text]) => text)).toContain(
      "Les arbres.",
    );
  });

  it("exclut la source B39, retrouve l'ancre dans un fragment long et respecte les mots de l'hybride", async () => {
    const long = `<p>${"jardin ".repeat(165)}verger distinct ${"arbres ".repeat(210)}</p>`;
    const source = await store("Source", [long, "<p>Un jardin.</p>"]);
    const embedder = model();
    const result = await searchSemanticLibrary(
      [source],
      "verger distinct",
      embedder,
      signal(),
      undefined,
      { hybrid: true },
    );
    expect(result[0]?.fragmentId).toBe("0");
    expect(result[0]?.excerpt).toContain("verger distinct");
    const view = document.createElement("div");
    view.innerHTML = long;
    const hit = result[0]!;
    expect(
      findBookSearchRange(view, hit.matchText!, hit.occurrence)?.toString(),
    ).toBe(hit.matchText);
    const other = await searchSemanticLibrary(
      [source],
      "jardin",
      embedder,
      signal(),
      undefined,
      { exclude: { editionKey: source.key, fragmentId: "0" } },
    );
    expect(other.map((hit) => hit.fragmentId)).toEqual(["1"]);
  });

  it("supprime l'index des éditions écartées et réindexe lors d'un changement de version", async () => {
    const source = await store("Source", ["<p>Les arbres.</p>"]);
    const embedder = model();
    await searchSemanticLibrary([source], "jardin", embedder, signal());
    await pruneSemanticIndex([]);
    embedder.embed.mockClear();
    await searchSemanticLibrary([source], "jardin", embedder, signal());
    expect(embedder.embed).toHaveBeenCalledTimes(2);
    const next = model();
    await searchSemanticLibrary([source], "jardin", next, signal());
    expect(next.embed).toHaveBeenCalledTimes(2);
  });

  it("borne les morceaux sans espaces, et retrouve chaque ancre répétée", async () => {
    const text = "a".repeat(2200);
    const source = await store("Long", [`<p>${text}</p>`]);
    const embedder = model();
    const hits = await searchSemanticLibrary(
      [source],
      "planètes",
      embedder,
      signal(),
    );
    expect(hits.length).toBeGreaterThan(1);
    expect(
      embedder.embed.mock.calls.every(([passage]) => passage.length <= 900),
    ).toBe(true);
    const view = document.createElement("div");
    view.innerHTML = `<p>${text}</p>`;
    const positions = hits.map(
      (hit) =>
        findBookSearchRange(view, hit.matchText!, hit.occurrence)?.startOffset,
    );
    expect(positions).toEqual([0, 900, 1800]);
  });

  it("ignore les fragments sans texte exploitable et garde les autres ouvrages si l'un échoue", async () => {
    const source = await store("Source", [
      "<p>\u0301</p>",
      "<p hidden>jardin</p>",
      "<p>arbre jardin</p>",
    ]);
    const embedder = model();
    const error = vi.fn();
    const hits = await searchSemanticLibrary(
      [{ ...source, key: "missing" }, source],
      "jardin",
      embedder,
      signal(),
      undefined,
      { onBookError: error },
    );
    expect(error).toHaveBeenCalledTimes(1);
    expect(hits.map((hit) => hit.fragmentId)).toEqual(["2"]);
  });

  it("une recherche ciblée préserve l'index des autres éditions et la limite de résultats", async () => {
    const source = await store(
      "Source",
      Array.from({ length: 105 }, () => "<p>jardin</p>"),
    );
    const other = await store("Autre", ["<p>verger</p>"]);
    const embedder = model();
    expect(
      await searchSemanticLibrary(
        [source, other],
        "jardin",
        embedder,
        signal(),
      ),
    ).toHaveLength(100);
    await searchSemanticLibrary([other], "jardin", embedder, signal());
    embedder.embed.mockClear();
    await searchSemanticLibrary([source], "jardin", embedder, signal());
    expect(embedder.embed).toHaveBeenCalledTimes(1);
  });

  it("n'initialise aucun calcul pour une requête vide et ignore les vecteurs nuls", async () => {
    const source = await store("Source", ["<p>jardin</p>"]);
    const embedder = model();
    expect(
      await searchSemanticLibrary([], "jardin", embedder, signal()),
    ).toEqual([]);
    expect(
      await searchSemanticLibrary([source], "   ", embedder, signal()),
    ).toEqual([]);
    expect(embedder.embed).not.toHaveBeenCalled();
    embedder.embed.mockResolvedValue(new Float32Array(2));
    expect(
      await searchSemanticLibrary([source], "jardin", embedder, signal()),
    ).toEqual([]);
    embedder.embed.mockResolvedValue(Float32Array.from([NaN, 1]));
    await expect(
      searchSemanticLibrary([source], "jardin", embedder, signal()),
    ).rejects.toThrow("Vecteur");
  });

  it("signale une incohérence de version ou la disparition d'un ouvrage", async () => {
    const source = await store("Source", ["<p>jardin</p>"]);
    const embedder = model();
    await searchSemanticLibrary([source], "jardin", embedder, signal());
    embedder.embed.mockResolvedValue(Float32Array.from([1, 0, 0]));
    await expect(
      searchSemanticLibrary([source], "jardin", embedder, signal()),
    ).rejects.toThrow("Version");
    await expect(
      searchSemanticLibrary(
        [{ ...source, key: "missing" }],
        "jardin",
        embedder,
        signal(),
      ),
    ).rejects.toThrow("ouvrage");
  });

  it("regroupe des paragraphes courts et conserve les termes chinois", async () => {
    const source = await store("Source", [
      "<p>Éveil silencieux.</p><p>山水。</p>",
    ]);
    const embedder = model();
    const results = await searchSemanticLibrary(
      [source],
      "山",
      embedder,
      signal(),
      undefined,
      { hybrid: true },
    );
    expect(results).toHaveLength(1);
    expect(results[0]?.excerpt).toBe("Éveil silencieux. 山水。");
    expect(results[0]?.matchText).toBe("Éveil");
  });

  it("la suppression de l'index attend la fin de la recherche en cours", async () => {
    const source = await store("Source", ["<p>jardin</p>"]);
    const embedder = model();
    let release!: () => void;
    const pause = new Promise<void>((resolve) => (release = resolve));
    let reached!: () => void;
    const ready = new Promise<void>((resolve) => (reached = resolve));
    embedder.embed.mockImplementationOnce(async () => {
      reached();
      await pause;
      return Float32Array.from([1, 0]);
    });
    const search = searchSemanticLibrary(
      [source],
      "jardin",
      embedder,
      signal(),
    );
    await ready;
    const cleanup = pruneSemanticIndex([]);
    release();
    expect(await search).toHaveLength(1);
    await cleanup;
    embedder.embed.mockClear();
    await searchSemanticLibrary([source], "jardin", embedder, signal());
    expect(embedder.embed).toHaveBeenCalledTimes(2);
  });
});
