import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ImportedBook } from "../src/import";
import {
  findBookSearchRange,
  matchingExcerptsWithHighlights,
  normalizedText,
  searchBook,
  type BookSearchResults,
} from "../src/reader/book-search";
import { readFragmentBatch, readResources, saveEdition } from "../src/storage";
import { revealSearchMatch } from "../src/reader/search-highlight";

vi.mock("../src/storage", { spy: true });

async function storeFragments(fragments: Record<string, string>) {
  const book: ImportedBook = {
    schemaVersion: 1,
    title: "Carnet synthétique",
    workId: crypto.randomUUID(),
    editionId: crypto.randomUUID(),
    sections: [],
    destinations: {},
    resources: [],
    diagnostics: [],
    fragments: Object.entries(fragments).map(([id, html]) => ({
      id,
      html,
      sectionId: id === "opening" ? "section-prelude" : "chapter",
      blockIds: [],
      resourceIds: ["no-resource-read"],
    })),
  };
  return (await saveEdition(book)).key;
}

function view(html: string) {
  const fragment = document.createElement("div");
  fragment.innerHTML = html;
  return fragment;
}

function occurrences(results: BookSearchResults) {
  return Array.from({ length: results.length }, (_, index) =>
    results.at(index),
  );
}

beforeEach(() => vi.clearAllMocks());

describe("recherche dans les fragments de l’ouvrage", () => {
  it("suit l’ordre des fragments et trouve le texte accentué à travers les éléments inline", async () => {
    const key = await storeFragments({
      a: "<p>Écho\u00a0 du <em>port</em> et écho du port.</p>",
      b: "<h2>Écho du port</h2><p>Une carte <img alt='Écho du port'></p>",
    });
    const results = await searchBook(
      key,
      ["b", "a"],
      "  ECHO du port  ",
      new AbortController().signal,
    );
    expect(occurrences(results)).toEqual([
      { fragmentId: "b", occurrence: 0 },
      { fragmentId: "a", occurrence: 0 },
      { fragmentId: "a", occurrence: 1 },
    ]);
    expect(results.firstIn("a")).toBe(1);
    expect(results.firstIn("b")).toBe(0);
    expect(results.firstIn("absent")).toBeUndefined();
    expect(results.at(-1)).toEqual({ fragmentId: "a", occurrence: 1 });
    expect(results.at(3)).toBeUndefined();
    expect(readResources).not.toHaveBeenCalled();
  });

  it("écarte le contenu caché, ne joint pas les paragraphes ou cellules et traite les signes littéralement", async () => {
    const key = await storeFragments({
      a: `<div hidden>vent [x].</div><script>vent [x].</script><style>vent [x].</style>
        <p>vent</p><p>[x].</p><table><tr><td>vent</td><td>[x].</td></tr></table>
        <p>vent<br>[x].</p><details><summary>Repères</summary><p>vent [x].</p></details>`,
    });
    const results = await searchBook(
      key,
      ["a"],
      "vent [x].",
      new AbortController().signal,
    );
    expect(occurrences(results)).toEqual([{ fragmentId: "a", occurrence: 0 }]);
  });

  it("compte les occurrences chinoises non chevauchantes, ignore les requêtes vides et signale un fragment manquant", async () => {
    const key = await storeFragments({ a: "<p>山山山 山山</p>" });
    const { signal } = new AbortController();
    expect((await searchBook(key, ["a"], "　", signal)).length).toBe(0);
    expect(readFragmentBatch).not.toHaveBeenCalled();
    expect(occurrences(await searchBook(key, ["a"], "山山", signal))).toEqual([
      { fragmentId: "a", occurrence: 0 },
      { fragmentId: "a", occurrence: 1 },
    ]);
    await expect(
      searchBook(key, ["a", "absent"], "山", signal),
    ).rejects.toThrow();
  });

  it("écarte les délimiteurs Pandoc anciens uniquement lorsque le lecteur les masque", async () => {
    const opening = '<p data-block-id="open">::: {.front-matter}</p>';
    const closing =
      '<h1 data-block-id="heading">Le verger</h1><p data-block-id="end">:::</p>';
    const order = ["opening", "closing"];
    const paired = await storeFragments({ opening, closing });
    const unpaired = await storeFragments({
      opening,
      closing: closing.replace(":::", "::::"),
    });
    const { signal } = new AbortController();
    expect((await searchBook(paired, order, ":::", signal)).length).toBe(0);
    expect((await searchBook(paired, order, "verger", signal)).length).toBe(1);
    expect((await searchBook(unpaired, order, ":::", signal)).length).toBe(2);
  });

  it("borne les lots de lecture et interrompt une recherche entre les lots", async () => {
    const order = Array.from({ length: 60 }, (_, index) => String(index));
    const key = await storeFragments(
      Object.fromEntries(order.map((id) => [id, "<p>Un signal.</p>"])),
    );
    const controller = new AbortController();
    const storage =
      await vi.importActual<typeof import("../src/storage")>("../src/storage");
    vi.mocked(readFragmentBatch).mockImplementationOnce(async (...args) => {
      const batch = await storage.readFragmentBatch(...args);
      controller.abort();
      return batch;
    });
    await expect(
      searchBook(key, order, "signal", controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(readFragmentBatch).toHaveBeenCalledOnce();
    expect(vi.mocked(readFragmentBatch).mock.calls[0]?.[1].length).toBeLessThan(
      order.length,
    );
    await expect(
      searchBook(key, order, "signal", controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(readFragmentBatch).toHaveBeenCalledOnce();
  });
});

describe("localisation dans le DOM de lecture", () => {
  it("affiche la recherche au-dessus des signets et ne peint pas une ancre de secours", () => {
    const highlights = new Map<string, Highlight>();
    vi.stubGlobal("CSS", { highlights });
    vi.stubGlobal(
      "Highlight",
      class {
        priority = 0;
      },
    );
    const createRange = document.createRange.bind(document);
    const ranges = vi.spyOn(document, "createRange").mockImplementation(() => {
      const range = createRange();
      Object.defineProperty(range, "getClientRects", { value: () => [] });
      return range;
    });
    try {
      const fragment = view("<p>Début. Du vent.</p>");
      const match = {
        fragmentId: "a",
        occurrence: 0,
        focus: { offset: 7, text: "Du vent." },
      };
      expect(revealSearchMatch(fragment, "Début.", match, fragment)).toBe(true);
      expect(highlights.get("reader-search-match")?.priority).toBeGreaterThan(
        1,
      );
      match.focus.text = "Une autre phrase.";
      expect(revealSearchMatch(fragment, "Début.", match, fragment)).toBe(true);
      expect(highlights.size).toBe(0);
    } finally {
      ranges.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("distingue les répétitions après réduction des espaces dans les extraits", () => {
    const text =
      "\0   🌊  Écho\u00a0 du PORT puis E\u0301cho du port ! \0suite";
    const matches = [...matchingExcerptsWithHighlights(text, "echo du port")];
    expect(matches.map(({ excerpt }) => excerpt)).toEqual([
      "🌊 Écho du PORT puis E\u0301cho du port !",
      "🌊 Écho du PORT puis E\u0301cho du port !",
    ]);
    expect(
      matches.map(({ excerpt, highlight }) =>
        excerpt.slice(highlight.start, highlight.end),
      ),
    ).toEqual(["Écho du PORT", "E\u0301cho du port"]);
  });

  it("inclut les points de suspension dans le décalage d’un extrait tronqué", () => {
    const [match] = [
      ...matchingExcerptsWithHighlights(
        "山".repeat(90) + "茶" + "水".repeat(90),
        "茶",
      ),
    ];
    expect(match).toEqual({
      excerpt: "…" + "山".repeat(70) + "茶" + "水".repeat(70) + "…",
      highlight: { start: 71, end: 72 },
    });
  });

  it("retrouve la bonne phrase dans un passage répété malgré les frontières de blocs", () => {
    const fragment = view(
      "<p>Début. Du vent.</p><h2>De\u0301but.</h2>\n   <p>Du vent. Du <em>vent</em>   à l’ouest.</p>",
    );
    const focus = {
      offset: normalizedText("Début.\nDu vent. ").length,
      text: "Du vent à l’ouest.",
    };
    const match = findBookSearchRange(fragment, "Début.", 1, focus);
    expect(match?.toString()).toBe("Du vent   à l’ouest.");
    expect(findBookSearchRange(fragment, "Début.", 0, focus)).toBeUndefined();
  });

  it("retrouve un texte scindé entre nœuds, accents décomposés inclus", () => {
    const fragment = view(
      "<p>écho plus tôt.</p><p>éc<em>ho\u00a0du</em> porte\u0301.</p>",
    );
    const match = findBookSearchRange(fragment, "echo du porte", 0);
    expect(match?.toString()).toBe("écho\u00a0du porte\u0301");
    expect(match?.startContainer.textContent).toBe("éc");
    expect(match?.endContainer.textContent).toBe(" porte\u0301.");
    expect(findBookSearchRange(fragment, "echo du porte", 1)).toBeUndefined();
  });

  it("ouvre les détails qui contiennent le résultat, conserve l’ordre et ignore le message d’image manquante", () => {
    const fragment =
      view(`<p>Sentier.</p><span role="status">Image indisponible · Sentier</span>
      <details><summary>Sentier de côte</summary><details><summary>Notes</summary><p>Sentier retenu.</p></details></details>`);
    const details = Array.from(fragment.querySelectorAll("details"));
    expect(findBookSearchRange(fragment, "sentier", 1)?.toString()).toBe(
      "Sentier",
    );
    expect(details.map(({ open }) => open)).toEqual([false, false]);
    const match = findBookSearchRange(fragment, "sentier", 2);
    expect(match?.toString()).toBe("Sentier");
    expect(match?.commonAncestorContainer.textContent).toBe("Sentier retenu.");
    expect(details.map(({ open }) => open)).toEqual([true, true]);
  });
});
