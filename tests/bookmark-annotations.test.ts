// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bookmark } from "../src/domain/bookmarks";
import { mountBookmarkAnnotations } from "../src/reader/bookmark-annotations";
import { selectedBookmarkTarget } from "../src/reader/bookmark-selection";
import type { Manifest } from "../src/storage";

const storage = vi.hoisted(() => ({
  readBookmarks: vi.fn(),
  readReadingIndex: vi.fn(),
  saveBookmarkAnnotation: vi.fn(),
}));
vi.mock("../src/storage", () => storage);

function setup() {
  document.body.innerHTML = `
    <header>
      <div hidden><button>Surligner</button><button>À traiter</button></div>
      <p role="status"></p>
    </header>
    <main><div data-reader-fragment="one"><p data-block-id="a">Une phrase.</p></div></main>
    <div id="markers"></div>`;
  const contents = document.querySelector("main")!;
  const header = document.querySelector("header")!;
  const tools = header.querySelector("div")!;
  const buttons = header.querySelectorAll("button");
  const controls = {
    tools,
    highlight: buttons[0]!,
    review: buttons[1]!,
    status: header.querySelector("p")!,
    markers: document.querySelector<HTMLElement>("#markers")!,
  };
  const manifest = { editionId: "edition", workId: "work" } as Manifest;
  const book = { key: "key", manifest };
  const context = {
    header,
    contents,
    book: () => book,
    target: (selection: Parameters<typeof selectedBookmarkTarget>[0]) =>
      selectedBookmarkTarget(selection, "edition", {
        id: "section",
        title: "Le passage",
      }),
    changed: vi.fn(),
    showMark: vi.fn(),
  };
  const picker = mountBookmarkAnnotations(controls, context);
  return { controls, context, picker };
}

function selectWord() {
  const node = document.querySelector("main p")!.firstChild!;
  const range = document.createRange();
  range.setStart(node, 4);
  range.setEnd(node, 10);
  document.getSelection()!.addRange(range);
  document.dispatchEvent(new Event("selectionchange"));
}

const registry = new Map<string, Set<Range>>();

beforeEach(() => {
  vi.resetAllMocks();
  registry.clear();
  vi.stubGlobal("CSS", { highlights: registry });
  vi.stubGlobal(
    "Highlight",
    class extends Set<Range> {
      constructor(...ranges: Range[]) {
        super(ranges);
      }
    },
  );
  storage.readBookmarks.mockResolvedValue([]);
  storage.saveBookmarkAnnotation.mockResolvedValue([]);
});

afterEach(() => {
  document.getSelection()?.removeAllRanges();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("selection toolbar", () => {
  it("uses the last pointer selection even when the browser collapses it", async () => {
    const { picker, controls, context } = setup();
    try {
      selectWord();
      expect(controls.tools.hidden).toBe(false);
      controls.highlight.dispatchEvent(
        new Event("pointerdown", { bubbles: true, cancelable: true }),
      );
      document.getSelection()!.removeAllRanges();
      document.dispatchEvent(new Event("selectionchange"));
      controls.highlight.click();
      await picker.settled();
      expect(controls.tools.hidden).toBe(true);
      expect(storage.saveBookmarkAnnotation).toHaveBeenCalledWith(
        "key",
        expect.objectContaining({
          selection: expect.objectContaining({ quote: "phrase" }),
        }),
        { highlighted: true },
      );
      expect(context.changed).toHaveBeenCalledOnce();
    } finally {
      picker.dispose();
    }
  });

  it("repaints the persistent selection after reading it and after remounting", async () => {
    const { picker, context } = setup();
    try {
      selectWord();
      const target = context.target(picker.current()!);
      const record: Bookmark = {
        ...target,
        id: "record",
        deviceId: "device",
        clock: 1,
        deleted: false,
        highlighted: true,
      };
      storage.readBookmarks.mockResolvedValue([record]);
      await picker.refresh();
      expect(
        [...registry.get("reader-bookmark-highlight")!].map((range) =>
          range.toString(),
        ),
      ).toEqual(["phrase"]);
      const fragment = context.contents.firstElementChild!;
      fragment.remove();
      await Promise.resolve();
      expect(registry.has("reader-bookmark-highlight")).toBe(false);
      context.contents.append(fragment);
      await Promise.resolve();
      expect(registry.get("reader-bookmark-highlight")?.size).toBe(1);
    } finally {
      picker.dispose();
    }
  });

  it("paints a pending passage distinctly and opens the clicked marker or passage", async () => {
    const { picker, controls, context } = setup();
    try {
      selectWord();
      const target = context.target(picker.current()!);
      const mark: Bookmark = {
        ...target,
        id: "selected",
        deviceId: "desktop",
        clock: 1,
        deleted: false,
        toReview: true,
      };
      const point = { ...mark };
      delete point.selection;
      storage.readBookmarks.mockResolvedValue([
        mark,
        { ...point, id: "point", toReview: false },
      ]);
      const rect = new DOMRect(48, 240, 32, 24);
      vi.spyOn(
        context.contents.querySelector("p")!,
        "getBoundingClientRect",
      ).mockReturnValue(rect);
      Object.defineProperty(Range.prototype, "getClientRects", {
        configurable: true,
        value: () => [rect],
      });
      await picker.refresh();
      expect(registry.get("reader-bookmark-review")?.size).toBe(1);
      expect(registry.has("reader-bookmark-highlight")).toBe(false);
      controls.markers.querySelector("button")?.click();
      expect(context.showMark).toHaveBeenLastCalledWith("point");
      document.getSelection()!.removeAllRanges();
      context.contents.querySelector("p")!.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          clientX: 50,
          clientY: 242,
        }),
      );
      expect(context.showMark).toHaveBeenLastCalledWith("selected");
      storage.readBookmarks.mockResolvedValue([{ ...mark, highlighted: true }]);
      await picker.refresh();
      expect(registry.has("reader-bookmark-review")).toBe(false);
      expect(registry.get("reader-bookmark-combined")?.size).toBe(1);
      expect(controls.markers.querySelector("button")).toBeNull();
    } finally {
      Reflect.deleteProperty(Range.prototype, "getClientRects");
      picker.dispose();
    }
  });

  it("opens a folded editorial passage before measuring the selected text", () => {
    const { picker, context } = setup();
    try {
      const paragraph = context.contents.querySelector("p")!;
      const details = document.createElement("details");
      paragraph.before(details);
      details.append(paragraph);
      selectWord();
      const selection = picker.current()!;
      const scroll = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
      Object.defineProperty(Range.prototype, "getClientRects", {
        configurable: true,
        value: () => (details.open ? [new DOMRect(0, 100, 10, 10)] : []),
      });
      try {
        expect(picker.reveal(selection)).toBe(true);
        expect(details.open).toBe(true);
        expect(scroll).toHaveBeenCalledOnce();
      } finally {
        Reflect.deleteProperty(Range.prototype, "getClientRects");
      }
    } finally {
      picker.dispose();
    }
  });

  it("drops the pending selection if the pointer is released outside its action", async () => {
    const { picker, controls, context } = setup();
    try {
      selectWord();
      controls.highlight.dispatchEvent(
        new Event("pointerdown", { bubbles: true, cancelable: true }),
      );
      document.getSelection()!.removeAllRanges();
      document.dispatchEvent(new Event("selectionchange"));
      context.contents.dispatchEvent(new Event("pointerup", { bubbles: true }));
      expect(controls.tools.hidden).toBe(true);
      controls.highlight.click();
      await picker.settled();
      expect(storage.saveBookmarkAnnotation).not.toHaveBeenCalled();
    } finally {
      picker.dispose();
    }
  });

  it("reports a refused write and keeps the remaining reading controls usable", async () => {
    const { picker, controls, context } = setup();
    try {
      selectWord();
      storage.saveBookmarkAnnotation.mockRejectedValueOnce(
        new Error("Disque plein."),
      );
      controls.review.click();
      await picker.settled();
      expect(controls.status.textContent).toBe("Disque plein.");
      expect(controls.status.hasAttribute("data-error")).toBe(true);
      expect(context.changed).not.toHaveBeenCalled();
      selectWord();
      expect(controls.tools.hidden).toBe(false);
    } finally {
      picker.dispose();
    }
  });
});
