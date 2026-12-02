import { expect, it, vi } from "vitest";
import { visibleBookmarkTarget } from "../src/reader/bookmark-position";

function box(top: number, bottom: number) {
  return new DOMRect(0, top, 300, bottom - top);
}

function passage(id: string, y: number, text: string) {
  const section = document.createElement("section");
  section.dataset.readerFragment = id;
  vi.spyOn(section, "getBoundingClientRect").mockReturnValue(
    box(y - 10, y + 100),
  );
  const readerBlock = document.createElement("p");
  readerBlock.dataset.blockId = `block-${id}`;
  readerBlock.textContent = text;
  vi.spyOn(readerBlock, "getBoundingClientRect").mockReturnValue(
    box(y, y + 50),
  );
  section.append(readerBlock);
  return section;
}

function fixture() {
  const toolbar = document.createElement("header");
  vi.spyOn(toolbar, "getBoundingClientRect").mockReturnValue(box(0, 50));
  const contents = document.createElement("article");
  const first = passage("a", 90, "Une fleur   pousse.");
  const second = passage("b", 370, "Une feuille tombe.");
  const ignored = passage("unindexed", 395, "Un contenu hors index.");
  contents.append(first, second, ignored);
  const index = {
    sections: [],
    fragments: {
      a: [{ id: "block-a", weight: 10 }],
      b: [{ id: "block-b", weight: 10 }],
    },
  };
  const sectionOf = (id: string) => ({ id, title: `Section ${id}` });
  return { toolbar, contents, index, sectionOf };
}

it("targets the visible block nearest the reading area even when the active passage is higher", () => {
  const { toolbar, contents, index, sectionOf } = fixture();
  vi.stubGlobal("innerHeight", 740);
  try {
    expect(
      visibleBookmarkTarget(
        { toolbar, contents, currentFragment: "a" },
        index,
        "edition",
        sectionOf,
      ),
    ).toEqual({
      title: "Section b",
      excerpt: "Une feuille tombe.",
      editionId: "edition",
      sectionId: "b",
      position: { fragmentId: "b", blockId: "block-b" },
    });
  } finally {
    vi.unstubAllGlobals();
  }
});

it("uses the nearest indexed passage when the current passage is hidden", () => {
  const { toolbar, contents, index, sectionOf } = fixture();
  vi.mocked(contents.children[0]!.getBoundingClientRect).mockReturnValue(
    box(-90, 0),
  );
  const result = visibleBookmarkTarget(
    { toolbar, contents, currentFragment: "a" },
    index,
    "edition",
    sectionOf,
  );
  expect(result?.position).toEqual({ fragmentId: "b", blockId: "block-b" });
  expect(
    visibleBookmarkTarget(
      { toolbar, contents, currentFragment: "a" },
      index,
      "edition",
      () => undefined,
    ),
  ).toBeUndefined();
});

it("prefers the active passage when visible blocks are equally near the reading area", () => {
  const { toolbar, contents, index, sectionOf } = fixture();
  vi.stubGlobal("innerHeight", 460);
  try {
    const result = visibleBookmarkTarget(
      { toolbar, contents, currentFragment: "b" },
      index,
      "edition",
      sectionOf,
    );
    expect(result?.position).toEqual({ fragmentId: "b", blockId: "block-b" });
  } finally {
    vi.unstubAllGlobals();
  }
});

it("keeps a visible block in the explicitly opened passage before the reader scrolls", () => {
  const { toolbar, contents, index, sectionOf } = fixture();
  vi.stubGlobal("innerHeight", 740);
  try {
    const result = visibleBookmarkTarget(
      { toolbar, contents, currentFragment: "a", preferCurrent: true },
      index,
      "edition",
      sectionOf,
    );
    expect(result?.position).toEqual({ fragmentId: "a", blockId: "block-a" });
  } finally {
    vi.unstubAllGlobals();
  }
});
