import { findBookmarkBlock, restoreBookmarkRange } from "../bookmark-range";
import {
  resolveBookmark,
  resolveBookmarkSelection,
  type Bookmark,
  type BookmarkSelection,
} from "../domain/bookmarks";
import type { ReadingIndex, ReadingPosition } from "../domain/progress";
import { sameBookmarkSelection } from "./bookmark-selection";

const highlightNames = {
  highlight: "reader-bookmark-highlight",
  review: "reader-bookmark-review",
  combined: "reader-bookmark-combined",
  quote: "reader-bookmark-quote",
};

export interface ReaderMark {
  bookmark: Bookmark;
  position: ReadingPosition;
  selection?: BookmarkSelection;
}

interface MarkedRange {
  mark: ReaderMark;
  range: Range;
}

export interface BookmarkMarkSurface {
  contents: HTMLElement;
  markers?: HTMLElement;
}

interface BookmarkMarkActions {
  openMarker(contents: HTMLElement, id: string): void;
  activate(contents: HTMLElement, ids: string[]): void;
  repaint(): void;
}

export function positionBookmark(
  bookmark: Bookmark,
  editionId: string,
  index?: ReadingIndex,
): ReaderMark | undefined {
  if (bookmark.editionId === editionId)
    return {
      bookmark,
      position: bookmark.position,
      ...(bookmark.selection ? { selection: bookmark.selection } : {}),
    };
  if (!index) return;
  const position = resolveBookmark(bookmark, editionId, index);
  if (!position) return;
  const selection = resolveBookmarkSelection(bookmark, editionId, index);
  return { bookmark, position, ...(selection ? { selection } : {}) };
}

export function paintHighlight(name: string, ranges: Range[], priority = 0) {
  const registry = globalThis.CSS?.highlights;
  if (!registry) return;
  if (ranges.length && typeof Highlight !== "undefined") {
    const highlight = new Highlight(...ranges);
    highlight.priority = priority;
    registry.set(name, highlight);
  } else registry.delete(name);
}

function highlightType(bookmark: Bookmark) {
  if (bookmark.toReview) return bookmark.highlighted ? "combined" : "review";
  return bookmark.highlighted ? "highlight" : "quote";
}

function markerAnchor(
  contents: HTMLElement,
  { fragmentId, blockId }: ReadingPosition,
) {
  if (blockId) return findBookmarkBlock(contents, { fragmentId, blockId });
  return Array.from(contents.children).find(
    (element) => element.getAttribute("data-reader-fragment") === fragmentId,
  );
}

function rectangleContains(rect: DOMRect, x: number, y: number) {
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    x >= rect.left &&
    x < rect.right &&
    y >= rect.top &&
    y < rect.bottom
  );
}

function interactiveTarget(target: EventTarget | null) {
  return (
    target instanceof Element &&
    target.closest("a, button, summary, input, select, textarea")
  );
}

export function mountBookmarkMarks(
  surfaces: readonly BookmarkMarkSurface[],
  actions: BookmarkMarkActions,
  signal: AbortSignal,
) {
  let marks = new Map<HTMLElement, ReaderMark[]>();
  const states = surfaces.map(({ contents, markers }) => ({
    contents,
    markers,
    ranges: new Map<string, MarkedRange>(),
    buttons: new Map<string, HTMLButtonElement>(),
  }));
  type SurfaceState = (typeof states)[number];

  function marksFor(contents: HTMLElement) {
    return marks.get(contents) ?? [];
  }

  function addMarker(
    mark: ReaderMark,
    markers: HTMLElement,
    contents: HTMLElement,
  ) {
    const { id, title, excerpt } = mark.bookmark;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "reader-bookmark-marker";
    button.setAttribute(
      "aria-label",
      `Ouvrir le signet : ${excerpt || title || "Passage"}`,
    );
    button.title = "Ouvrir le signet";
    button.addEventListener(
      "click",
      (event) => {
        event.stopPropagation();
        actions.openMarker(contents, id);
      },
      { signal },
    );
    markers.append(button);
    return button;
  }

  function positionMarkers({ contents, markers, buttons }: SurfaceState) {
    if (!markers) return;
    const origin = markers.getBoundingClientRect();
    const shown = new Set<string>();
    for (const mark of marksFor(contents)) {
      if (mark.bookmark.selection) continue;
      const bounds = markerAnchor(
        contents,
        mark.position,
      )?.getBoundingClientRect();
      if (!bounds?.height) continue;
      const id = mark.bookmark.id;
      const button = buttons.get(id) ?? addMarker(mark, markers, contents);
      buttons.set(id, button);
      button.style.left = `${Math.max(bounds.left, 22) - origin.left}px`;
      button.style.top = `${bounds.top - origin.top}px`;
      shown.add(id);
    }
    for (const [id, button] of buttons) {
      if (shown.has(id)) continue;
      button.remove();
      buttons.delete(id);
    }
  }

  function updateMarkerPositions() {
    for (const state of states) positionMarkers(state);
  }

  function paint() {
    const groups = {
      highlight: [],
      review: [],
      combined: [],
      quote: [],
    } as Record<keyof typeof highlightNames, Range[]>;
    for (const { contents, ranges } of states) {
      ranges.clear();
      for (const mark of marksFor(contents)) {
        const { bookmark, selection } = mark;
        if (!selection) continue;
        const range = restoreBookmarkRange(contents, selection);
        if (!range) continue;
        groups[highlightType(bookmark)].push(range);
        ranges.set(bookmark.id, { mark, range });
      }
    }
    for (const kind of Object.keys(
      highlightNames,
    ) as (keyof typeof highlightNames)[])
      paintHighlight(
        highlightNames[kind],
        groups[kind],
        kind === "combined" ? 1 : 0,
      );
    updateMarkerPositions();
    actions.repaint();
  }

  function clickedText(event: MouseEvent, { contents, ranges }: SurfaceState) {
    if (event.defaultPrevented || interactiveTarget(event.target)) return;
    if (event.button !== 0 || !document.getSelection()?.isCollapsed) return;
    const matches = [...ranges].filter(([, { range }]) =>
      Array.from(range.getClientRects()).some((rect) =>
        rectangleContains(rect, event.clientX, event.clientY),
      ),
    );
    if (!matches.length) return;
    event.stopPropagation();
    matches.sort(
      ([, a], [, b]) =>
        (a.mark.selection?.quote.length ?? 0) -
        (b.mark.selection?.quote.length ?? 0),
    );
    actions.activate(
      contents,
      matches.map(([id]) => id),
    );
  }

  const resize =
    typeof ResizeObserver === "function"
      ? new ResizeObserver(updateMarkerPositions)
      : undefined;
  const observeFragments = new MutationObserver(paint);
  for (const state of states) {
    const { contents } = state;
    contents.addEventListener("click", (event) => clickedText(event, state), {
      signal,
    });
    contents.addEventListener("toggle", () => positionMarkers(state), {
      signal,
      capture: true,
    });
    resize?.observe(contents);
    observeFragments.observe(contents, { childList: true });
  }

  return {
    update(next: Map<HTMLElement, ReaderMark[]>) {
      marks = next;
      paint();
    },
    get(contents: HTMLElement, id: string) {
      return states
        .find((state) => state.contents === contents)
        ?.ranges.get(id);
    },
    findExact(contents: HTMLElement, selection: BookmarkSelection) {
      return marksFor(contents).find((mark) =>
        sameBookmarkSelection(mark.selection, selection),
      )?.bookmark;
    },
    dispose() {
      resize?.disconnect();
      observeFragments.disconnect();
    },
  };
}
