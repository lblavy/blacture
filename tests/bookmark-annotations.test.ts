// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readBookmarkTarget, type Bookmark } from "../src/domain/bookmarks";
import { mountBookmarkAnnotations } from "../src/reader/bookmark-annotations";
import { selectedBookmarkTarget } from "../src/reader/bookmark-selection";
import type { Manifest } from "../src/storage";

const storage = vi.hoisted(() => ({
  readBookmarks: vi.fn(),
  readReadingIndex: vi.fn(),
  saveBookmarkAnnotation: vi.fn(),
  editBookmark: vi.fn(),
}));
vi.mock("../src/storage", () => storage);

function setup(comparison = false) {
  document.body.innerHTML = `
    <header>
      <div hidden>
        <button id="highlight">Surligner</button>
        <button id="review"><span data-annotation-review-label>À traiter</span></button>
        <button id="note">Note</button>
        <button id="show">Signets</button>
        <div id="choices" hidden></div>
      </div>
      <p role="status"></p>
    </header>
    <main><div data-reader-fragment="one"><p data-block-id="a">Une phrase.</p></div></main>
    <aside><div data-reader-fragment="one"><p data-block-id="a">Une phrase.</p></div></aside>
    <div id="markers"></div>`;
  const contents = document.querySelector("main")!;
  const header = document.querySelector("header")!;
  const tools = header.querySelector("div")!;
  const controls = {
    tools,
    highlight: header.querySelector<HTMLButtonElement>("#highlight")!,
    review: header.querySelector<HTMLButtonElement>("#review")!,
    note: header.querySelector<HTMLButtonElement>("#note")!,
    show: header.querySelector<HTMLButtonElement>("#show")!,
    choices: header.querySelector<HTMLElement>("#choices")!,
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
    openNote: vi.fn(),
    ...(comparison
      ? {
          consultation: {
            contents: document.querySelector<HTMLElement>("aside")!,
          },
        }
      : {}),
  };
  const picker = mountBookmarkAnnotations(controls, context);
  return { controls, context, picker };
}

function selectWord(surface = "main", start = 4, end = 10) {
  const node = document.querySelector(`${surface} p`)!.firstChild!;
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  document.dispatchEvent(new Event("selectionchange"));
}

function clickPassage(surface = "main") {
  document.getSelection()!.removeAllRanges();
  document.dispatchEvent(new Event("selectionchange"));
  document
    .querySelector(`${surface} p`)!
    .dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientX: 50, clientY: 242 }),
    );
}

function installRangeRect() {
  Object.defineProperty(Range.prototype, "getClientRects", {
    configurable: true,
    value: () => [new DOMRect(48, 240, 32, 24)],
  });
}

function savedBookmark(
  target: ReturnType<typeof selectedBookmarkTarget>,
  id: string,
): Bookmark {
  return { ...target, id, deviceId: "desktop", clock: 1, deleted: false };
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
  storage.editBookmark.mockResolvedValue([]);
});

afterEach(() => {
  document.getSelection()?.removeAllRanges();
  Reflect.deleteProperty(Range.prototype, "getClientRects");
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

  it("opens a clicked margin marker and activates the exact bookmark in the text", async () => {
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
      clickPassage();
      expect(context.showMark).toHaveBeenCalledOnce();
      expect(controls.tools.dataset.annotationMode).toBe("bookmark");
      expect(controls.tools.dataset.bookmarkId).toBe("selected");
      expect(registry.get("reader-bookmark-active")?.size).toBe(1);
      controls.show.click();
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

  it("offers an explicit choice when two marks overlap and edits only the chosen one", async () => {
    const { picker, controls, context } = setup();
    try {
      selectWord("main", 0);
      const full = savedBookmark(context.target(picker.current()!), "wide");
      selectWord();
      const word = savedBookmark(context.target(picker.current()!), "word");
      storage.readBookmarks.mockResolvedValue([full, word]);
      installRangeRect();
      await picker.refresh();

      clickPassage();
      expect(controls.tools.dataset.annotationMode).toBe("overlap");
      expect(controls.choices.textContent).toContain("2 signets");
      expect(controls.review.hidden).toBe(true);
      expect(controls.note.hidden).toBe(true);
      expect(context.showMark).not.toHaveBeenCalled();
      const option = Array.from(
        controls.choices.querySelectorAll("button"),
      ).find((button) => button.textContent?.includes("Une phrase"))!;
      option.click();
      expect(controls.tools.dataset.bookmarkId).toBe("wide");
      controls.review.click();
      await picker.settled();
      expect(storage.editBookmark).toHaveBeenCalledWith("work", "wide", {
        toReview: true,
      });
      expect(storage.saveBookmarkAnnotation).not.toHaveBeenCalled();
    } finally {
      picker.dispose();
    }
  });

  it("opens a new note from a selection and preloads an exact existing mark", async () => {
    const { picker, controls, context } = setup();
    try {
      selectWord();
      const target = context.target(picker.current()!);
      controls.note.click();
      expect(context.openNote).toHaveBeenLastCalledWith({
        contents: context.contents,
        target,
      });
      expect(storage.saveBookmarkAnnotation).not.toHaveBeenCalled();
      const record = {
        ...savedBookmark(readBookmarkTarget(target), "word"),
        note: "Note existante",
      };
      storage.readBookmarks.mockResolvedValue([record]);
      await picker.refresh();
      selectWord();
      controls.note.click();
      expect(context.openNote).toHaveBeenLastCalledWith({
        contents: context.contents,
        target,
        bookmark: record,
      });
      expect(storage.editBookmark).not.toHaveBeenCalled();
    } finally {
      picker.dispose();
    }
  });

  it("clears the active mark on an outside click or a fresh selection", async () => {
    const { picker, controls, context } = setup();
    try {
      selectWord();
      const record = savedBookmark(context.target(picker.current()!), "word");
      storage.readBookmarks.mockResolvedValue([record]);
      installRangeRect();
      await picker.refresh();
      clickPassage();
      context.header.click();
      expect(controls.tools.hidden).toBe(true);
      expect(registry.has("reader-bookmark-active")).toBe(false);
      clickPassage();
      selectWord("main", 0, 3);
      expect(controls.tools.dataset.annotationMode).toBe("selection");
      expect(registry.has("reader-bookmark-active")).toBe(false);
    } finally {
      picker.dispose();
    }
  });

  it("uses the consultation surface for existing bookmarks and native selections", async () => {
    const { picker, controls, context } = setup(true);
    try {
      selectWord();
      const target = context.target(picker.current()!);
      const bookmark = { ...savedBookmark(target, "word"), note: "Contexte" };
      storage.readBookmarks.mockResolvedValue([bookmark]);
      installRangeRect();
      await picker.refresh();

      clickPassage("aside");
      const consultation = context.consultation!.contents;
      const active = [...registry.get("reader-bookmark-active")!][0]!;
      expect(consultation.contains(active.startContainer)).toBe(true);
      controls.note.click();
      expect(context.openNote).toHaveBeenLastCalledWith({
        contents: consultation,
        target,
        bookmark,
      });

      selectWord("aside", 0, 3);
      controls.note.click();
      expect(context.openNote).toHaveBeenLastCalledWith({
        contents: consultation,
        target: expect.objectContaining({ excerpt: "Une" }),
      });
    } finally {
      picker.dispose();
    }
  });

  it("clears the active mark when its range leaves the screen", async () => {
    const { picker, controls, context } = setup();
    try {
      selectWord();
      const bookmark = savedBookmark(context.target(picker.current()!), "word");
      storage.readBookmarks.mockResolvedValue([bookmark]);
      const rect = new DOMRect(48, 240, 32, 24);
      Object.defineProperty(Range.prototype, "getClientRects", {
        configurable: true,
        value: () => [rect],
      });
      await picker.refresh();
      clickPassage();
      await vi.waitFor(() =>
        expect(controls.tools.hasAttribute("data-anchored")).toBe(true),
      );
      rect.y = -100;
      window.dispatchEvent(new Event("scroll"));
      await vi.waitFor(() => {
        expect(controls.tools.hidden).toBe(true);
        expect(registry.has("reader-bookmark-active")).toBe(false);
      });
    } finally {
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
