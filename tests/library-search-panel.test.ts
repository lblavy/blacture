import { afterEach, expect, it, vi } from "vitest";
import markup from "../index.html?raw";
import { mountLibrarySearchPanel } from "../src/library-search-panel";
import type { searchSemanticLibrary } from "../src/reader/semantic-search";
import type {
  LibrarySearchHit,
  searchLibrary,
} from "../src/reader/library-search";

const hit: LibrarySearchHit = {
  editionKey: '["ouvrage","edition"]',
  title: "L’arbre",
  fragmentId: "racines",
  occurrence: 2,
  path: ["Introduction", "Racines"],
  excerpt: "La <terre> fraîche",
};

function fixture() {
  const page = new DOMParser().parseFromString(markup, "text/html");
  const section = page.querySelector<HTMLElement>("#library-search")!;
  document.body.append(section);
  section.hidden = false;
  const search = vi.fn<typeof searchLibrary>().mockResolvedValue(undefined);
  const catalog = vi.fn().mockResolvedValue([
    {
      key: hit.editionKey,
      title: hit.title,
      firstFragmentId: "racines",
      resourceBytes: 0,
    },
  ]);
  const open = vi.fn().mockResolvedValue(true);
  const embedder = {
    version: "test",
    embed: vi.fn().mockResolvedValue(new Float32Array([1])),
  };
  const semantic = vi.fn<typeof searchSemanticLibrary>().mockResolvedValue([]);
  const panel = mountLibrarySearchPanel(
    { catalog, open, embedder },
    search,
    semantic,
  );
  const field = section.querySelector<HTMLInputElement>("input")!;
  const form = section.querySelector<HTMLFormElement>("form")!;
  const results = section.querySelector<HTMLUListElement>(
    "#library-search-results",
  )!;
  const status = section.querySelector<HTMLElement>("#library-search-status")!;
  const cancel = section.querySelector<HTMLButtonElement>(
    "#library-search-cancel",
  )!;
  const next = section.querySelector<HTMLButtonElement>(
    "#library-search-next",
  )!;
  const previous = section.querySelector<HTMLButtonElement>(
    "#library-search-previous",
  )!;
  const mode = section.querySelector<HTMLSelectElement>(
    "#library-search-mode",
  )!;
  function submit(query: string) {
    field.value = query;
    form.dispatchEvent(new Event("submit", { cancelable: true }));
  }
  return {
    section,
    panel,
    search,
    catalog,
    open,
    field,
    results,
    status,
    cancel,
    next,
    previous,
    mode,
    embedder,
    semantic,
    submit,
  };
}

afterEach(() => document.body.replaceChildren());

it("marks just the matched occurrence without interpreting the excerpt as HTML", async () => {
  const view = fixture();
  const excerpt = "Mer <img src=x> MER";
  view.search.mockImplementation(async (_entries, _query, _signal, batch) =>
    batch([{ ...hit, excerpt, highlight: { start: 16, end: 19 } }]),
  );
  view.submit("mer");
  await vi.waitFor(() => expect(view.results.children).toHaveLength(1));
  expect(view.results.querySelector("span")?.textContent).toBe(excerpt);
  expect(view.results.querySelector("img")).toBeNull();
  expect(view.results.querySelector("mark")?.textContent).toBe("MER");
});

it("refines only the requested page and reuses the sentence when returning", async () => {
  const view = fixture();
  const intro = "Une promenade. ";
  const focus = "La rivière déborde.";
  const passage = intro.repeat(30) + focus;
  const matches = Array.from({ length: 51 }, (_, occurrence) => ({
    ...hit,
    occurrence,
    matchText: "Une",
    pendingFocus: {
      text: occurrence === 50 ? passage : "Une phrase.",
      queryVector: Float32Array.of(1, 0),
    },
  }));
  view.semantic.mockResolvedValue(matches);
  view.embedder.embed.mockImplementation(async (text: string) =>
    text.includes("rivière") ? Float32Array.of(1, 0) : Float32Array.of(0, 1),
  );
  view.panel.start("crue", { mode: "semantic" });
  await vi.waitFor(() => expect(view.results.children).toHaveLength(50));
  expect(view.embedder.embed).not.toHaveBeenCalled();
  expect(view.results.querySelector("mark")?.textContent).toBe("Une phrase.");
  view.next.click();
  await vi.waitFor(() => expect(view.results.children).toHaveLength(1));
  const highlight = view.results.querySelector("mark")!.textContent!;
  expect(highlight).toContain(focus);
  expect(view.results.querySelector("span")!.textContent!.length).toBeLessThan(
    355,
  );
  view.results.querySelector("button")!.click();
  expect(view.open).toHaveBeenCalledWith(
    expect.objectContaining({
      focus: { text: highlight, offset: passage.indexOf(highlight) },
    }),
    "crue",
  );
  view.embedder.embed.mockClear();
  view.previous.click();
  view.next.click();
  await vi.waitFor(() => expect(view.results.children).toHaveLength(1));
  expect(view.embedder.embed).not.toHaveBeenCalled();
});

it("keeps the previous page available after a failed or cancelled refinement", async () => {
  const view = fixture();
  const last = {
    ...hit,
    pendingFocus: {
      text: "La forêt est calme. Les pins se dressent autour du lac.",
      queryVector: Float32Array.of(1),
    },
  };
  view.semantic.mockResolvedValue([
    ...Array<LibrarySearchHit>(50).fill(hit),
    last,
  ]);
  view.panel.start("arbres", { mode: "semantic" });
  await vi.waitFor(() => expect(view.results.children).toHaveLength(50));
  view.embedder.embed.mockRejectedValueOnce(new Error("unavailable"));
  view.next.click();
  await vi.waitFor(() =>
    expect(view.status.textContent).toContain("Impossible"),
  );
  expect(view.next.disabled).toBe(false);
  view.next.click();
  view.cancel.click();
  expect(view.results.children).toHaveLength(50);
  expect(view.next.disabled).toBe(false);
  view.next.click();
  await vi.waitFor(() => expect(view.results.children).toHaveLength(1));
  expect(view.status.textContent).toContain("51 résultats");
  expect(view.status.textContent).not.toContain("interrompue");
});

it("discards a sentence calculation when a new query replaces it", async () => {
  const view = fixture();
  let release!: (vector: Float32Array) => void;
  view.embedder.embed.mockReturnValue(
    new Promise<Float32Array>((resolve) => {
      release = resolve;
    }),
  );
  view.semantic.mockResolvedValueOnce([
    {
      ...hit,
      pendingFocus: {
        text: "Le bateau glisse sur l’eau. Les arbres bourgeonnent au printemps.",
        queryVector: Float32Array.of(1, 0),
      },
    },
  ]);
  view.panel.start("navigation", { mode: "semantic" });
  await vi.waitFor(() => expect(view.embedder.embed).toHaveBeenCalled());
  view.panel.start("jardin", { mode: "text" });
  release(Float32Array.of(1, 0));
  await vi.waitFor(() =>
    expect(view.status.textContent).toContain("Aucun résultat"),
  );
  expect(view.results.children).toHaveLength(0);
});

it("preserves results and the query through tab switches and opens the exact hit", async () => {
  const view = fixture();
  view.search.mockImplementation(async (_entries, _query, _signal, batch) =>
    batch([hit]),
  );
  view.panel.focus();
  expect(document.activeElement).toBe(view.field);
  view.submit("terre");
  await vi.waitFor(() => expect(view.results.children).toHaveLength(1));
  expect(view.results.textContent).toContain("Introduction");
  expect(view.results.textContent).toContain(hit.excerpt);
  expect(view.results.querySelector("terre")).toBeNull();
  view.results.querySelector("button")!.click();
  await vi.waitFor(() => expect(view.open).toHaveBeenCalledWith(hit, "terre"));
  view.section.hidden = true;
  view.section.hidden = false;
  expect(view.field.value).toBe("terre");
  expect(view.results.children).toHaveLength(1);
});

it("invalidates deleted-edition hits and stops a stale search without removing a typed query", async () => {
  const view = fixture();
  let aborted = false;
  view.search.mockImplementation(async (_entries, _query, signal, batch) => {
    batch([hit]);
    await new Promise<void>((resolve) =>
      signal.addEventListener(
        "abort",
        () => {
          aborted = true;
          resolve();
        },
        { once: true },
      ),
    );
    batch([hit]);
  });
  view.submit("terre");
  await vi.waitFor(() => expect(view.results.children).toHaveLength(1));
  view.panel.catalogChanged(await view.catalog());
  expect(view.results.children).toHaveLength(1);
  view.panel.catalogChanged([]);
  expect(aborted).toBe(true);
  expect(view.results.children).toHaveLength(0);
  expect(view.field.value).toBe("terre");
  expect(view.status.textContent).toContain("Relancez");
});

it("removes a related-passage query if its source edition disappears", () => {
  const view = fixture();
  view.panel.start("Un extrait supprimé", {
    mode: "semantic",
    exclude: { editionKey: hit.editionKey, fragmentId: hit.fragmentId },
  });
  view.panel.catalogChanged([]);
  expect(view.field.value).toBe("");
  expect(view.results.children).toHaveLength(0);
});

it("offers only text and semantic search, using hybrid ranking for a typed semantic query", async () => {
  const view = fixture();
  expect(
    Array.from(view.mode.options, (option) => [option.value, option.text]),
  ).toEqual([
    ["text", "Textuelle"],
    ["semantic", "Sémantique"],
  ]);
  view.semantic.mockImplementation(
    async (_entries, _query, _embedder, _signal, progress) => {
      progress?.({
        phase: "index",
        completed: 1,
        total: 2,
        title: "Un ouvrage",
      });
      expect(view.status.textContent).toContain("Un ouvrage");
      return [{ ...hit, matchText: "La terre" }];
    },
  );
  view.mode.value = "semantic";
  view.submit("fraîcheur");
  await vi.waitFor(() => expect(view.results.children).toHaveLength(1));
  expect(view.semantic.mock.calls[0]?.[1]).toBe("fraîcheur");
  expect(view.semantic.mock.calls[0]?.[2]).toBe(view.embedder);
  expect(view.semantic.mock.calls[0]?.[5]).toMatchObject({ hybrid: true });
  expect(view.search).not.toHaveBeenCalled();
  view.results.querySelector("button")!.click();
  await vi.waitFor(() =>
    expect(view.open).toHaveBeenCalledWith(
      { ...hit, matchText: "La terre" },
      "fraîcheur",
    ),
  );
  view.mode.value = "text";
  view.mode.dispatchEvent(new Event("change"));
  expect(view.field.value).toBe("fraîcheur");
  expect(view.results.children).toHaveLength(0);
  expect(view.semantic).toHaveBeenCalledOnce();
  view.submit(view.field.value);
  await vi.waitFor(() => expect(view.search).toHaveBeenCalledOnce());
  expect(view.semantic).toHaveBeenCalledOnce();
});

it("launches related passages with the source fragment excluded", async () => {
  const view = fixture();
  const exclude = { editionKey: hit.editionKey, fragmentId: hit.fragmentId };
  view.panel.start("Le\n passage", { mode: "semantic", exclude });
  await vi.waitFor(() => expect(view.semantic).toHaveBeenCalledOnce());
  expect(view.mode.value).toBe("semantic");
  expect(view.field.value).toBe("Le passage");
  expect(view.semantic.mock.calls[0]?.[5]).toMatchObject({
    exclude,
    hybrid: false,
  });
  view.submit("Le passage");
  await vi.waitFor(() => expect(view.semantic).toHaveBeenCalledTimes(2));
  expect(view.semantic.mock.calls[1]?.[5]).toMatchObject({
    exclude,
    hybrid: false,
  });
  view.submit("Une autre requête");
  await vi.waitFor(() => expect(view.semantic).toHaveBeenCalledTimes(3));
  expect(view.semantic.mock.calls[2]?.[5]?.exclude).toBeUndefined();
  expect(view.semantic.mock.calls[2]?.[5]).toMatchObject({ hybrid: true });
});

it("switches from related passages to an ordinary text query", async () => {
  const view = fixture();
  const exclude = { editionKey: hit.editionKey, fragmentId: hit.fragmentId };
  view.panel.start("Un extrait", { mode: "semantic", exclude });
  await vi.waitFor(() => expect(view.semantic).toHaveBeenCalledOnce());
  view.mode.value = "text";
  view.mode.dispatchEvent(new Event("change"));
  expect(
    view.section.querySelector<HTMLElement>("#library-search-source")?.hidden,
  ).toBe(true);
  view.submit("Un extrait");
  await vi.waitFor(() => expect(view.search).toHaveBeenCalledOnce());
  view.mode.value = "semantic";
  view.submit("Un extrait");
  await vi.waitFor(() => expect(view.semantic).toHaveBeenCalledTimes(2));
  expect(view.semantic.mock.calls[1]?.[5]).toMatchObject({ hybrid: true });
  expect(view.semantic.mock.calls[1]?.[5]?.exclude).toBeUndefined();
});

it("cancels semantic indexing and ignores late ranked results and progress", async () => {
  const view = fixture();
  view.semantic.mockImplementation(
    async (_entries, _query, _embedder, signal, progress) => {
      await new Promise<void>((resolve) =>
        signal.addEventListener("abort", () => {
          progress?.({
            phase: "search",
            completed: 2,
            total: 2,
            title: "Un ouvrage",
          });
          resolve();
        }),
      );
      return [hit];
    },
  );
  view.panel.start("terre", { mode: "semantic" });
  await vi.waitFor(() => expect(view.semantic).toHaveBeenCalledOnce());
  view.cancel.click();
  await vi.waitFor(() =>
    expect(view.status.textContent).toContain("interrompue"),
  );
  expect(view.results.children).toHaveLength(0);
  view.semantic.mockRejectedValueOnce(new Error("Modèle absent"));
  view.submit("eau");
  await vi.waitFor(() =>
    expect(view.status.textContent).toContain("modèle local"),
  );
});

it("limits rendered results and supports paging while retaining all matches", async () => {
  const view = fixture();
  view.search.mockImplementation(async (_entries, _query, _signal, batch) => {
    batch(
      Array.from({ length: 60 }, (_, occurrence) => ({ ...hit, occurrence })),
    );
  });
  view.submit("terre");
  await vi.waitFor(() => expect(view.results.children).toHaveLength(50));
  expect(view.previous.disabled).toBe(true);
  view.next.click();
  expect(view.results.children).toHaveLength(10);
  expect(view.next.disabled).toBe(true);
  view.results.querySelector("button")!.click();
  await vi.waitFor(() =>
    expect(view.open).toHaveBeenCalledWith({ ...hit, occurrence: 50 }, "terre"),
  );
  view.previous.click();
  expect(view.results.children).toHaveLength(50);
});

it("cancels work and ignores late batches while keeping partial results", async () => {
  const view = fixture();
  view.search.mockImplementation(async (_entries, _query, signal, batch) => {
    batch([hit]);
    await new Promise<void>((resolve) =>
      signal.addEventListener("abort", () => {
        batch([hit]);
        resolve();
      }),
    );
  });
  view.submit("terre");
  await vi.waitFor(() => expect(view.results.children).toHaveLength(1));
  view.cancel.click();
  await vi.waitFor(() =>
    expect(view.status.textContent).toContain("interrompue"),
  );
  expect(view.results.children).toHaveLength(1);
  expect(view.cancel.hidden).toBe(true);
});

it("replaces a running search and distinguishes empty result from a failure", async () => {
  const view = fixture();
  view.search.mockImplementationOnce(
    async (_entries, _query, signal) =>
      new Promise<void>((resolve) =>
        signal.addEventListener("abort", () => resolve()),
      ),
  );
  view.submit("terre");
  await vi.waitFor(() => expect(view.search).toHaveBeenCalledTimes(1));
  view.submit("ciel");
  await vi.waitFor(() =>
    expect(view.status.textContent).toContain("Aucun résultat"),
  );
  expect(view.search.mock.calls[0]![2].aborted).toBe(true);
  view.search.mockRejectedValueOnce(new Error("storage"));
  view.submit("eau");
  await vi.waitFor(() =>
    expect(view.status.textContent).toContain("Impossible"),
  );
  view.submit("   ");
  expect(view.results.children).toHaveLength(0);
  expect(view.status.textContent).toBe("");
});

it("handles an unavailable result and clears state on close", async () => {
  const view = fixture();
  view.search.mockImplementation(async (_entries, _query, _signal, batch) =>
    batch([hit]),
  );
  view.open.mockResolvedValue(false);
  view.submit("terre");
  await vi.waitFor(() => expect(view.results.children).toHaveLength(1));
  view.results.querySelector("button")!.click();
  await vi.waitFor(() =>
    expect(view.status.textContent).toContain("Impossible d’ouvrir"),
  );
  view.panel.reset();
  expect(view.field.value).toBe("");
  expect(view.results.children).toHaveLength(0);
  view.panel.dispose();
  view.submit("new");
  expect(view.search).toHaveBeenCalledTimes(1);
});

it("keeps the results from accessible books if another book becomes unavailable", async () => {
  const view = fixture();
  view.search.mockImplementation(
    async (entries, _query, _signal, batch, onBookError) => {
      onBookError?.(entries[0]!);
      batch([hit]);
    },
  );
  view.submit("terre");
  await vi.waitFor(() =>
    expect(view.status.textContent).toContain(
      "1 ouvrage n’a pas pu être parcouru",
    ),
  );
  expect(view.results.children).toHaveLength(1);
});

it("reports the total even when the displayable result limit is reached", async () => {
  const view = fixture();
  view.search.mockImplementation(async (_entries, _query, _signal, batch) => {
    batch(
      Array.from({ length: 10_002 }, (_, occurrence) => ({
        ...hit,
        occurrence,
      })),
    );
    batch([hit]);
  });
  view.submit("terre");
  await vi.waitFor(() =>
    expect(view.status.textContent).toContain("10003 résultats"),
  );
  expect(view.status.textContent).toContain("10000 premiers");
  expect(view.results.children).toHaveLength(50);
  expect(
    view.section.querySelector("#library-search-range")?.textContent,
  ).toContain("sur 10000");
});
