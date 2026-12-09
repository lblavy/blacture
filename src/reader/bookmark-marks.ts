import { findBookmarkBlock, restoreBookmarkRange } from "../bookmark-range";
import {
  resolveBookmark,
  resolveBookmarkSelection,
  type Bookmark,
  type BookmarkSelection,
} from "../domain/bookmarks";
import type { ReadingIndex, ReadingPosition } from "../domain/progress";

const highlightNames = {
  highlight: "reader-bookmark-highlight",
  review: "reader-bookmark-review",
  combined: "reader-bookmark-combined",
  quote: "reader-bookmark-quote",
};

interface ReaderMark {
  bookmark: Bookmark;
  position: ReadingPosition;
  selection?: BookmarkSelection;
}

interface MarkedRange {
  id: string;
  range: Range;
  size: number;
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
  contents: HTMLElement,
  markers: HTMLElement,
  show: (id: string) => void,
  signal: AbortSignal,
) {
  let marks: ReaderMark[] = [];
  let ranges: MarkedRange[] = [];
  const buttons = new Map<string, HTMLButtonElement>();

  function showBookmark(event: MouseEvent, id: string) {
    event.stopPropagation();
    show(id);
  }

  function addMarker(mark: ReaderMark) {
    const { id, title, excerpt } = mark.bookmark;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "reader-bookmark-marker";
    button.setAttribute(
      "aria-label",
      `Ouvrir le signet : ${excerpt || title || "Passage"}`,
    );
    button.title = "Ouvrir le signet";
    button.addEventListener("click", (event) => showBookmark(event, id), {
      signal,
    });
    markers.append(button);
    buttons.set(id, button);
    return button;
  }

  function positionMarkers() {
    const origin = markers.getBoundingClientRect();
    const shown = new Set<string>();
    for (const mark of marks) {
      if (mark.bookmark.selection) continue;
      const bounds = markerAnchor(
        contents,
        mark.position,
      )?.getBoundingClientRect();
      if (!bounds?.height) continue;
      const id = mark.bookmark.id;
      const button = buttons.get(id) ?? addMarker(mark);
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

  function paint() {
    const groups = {
      highlight: [],
      review: [],
      combined: [],
      quote: [],
    } as Record<keyof typeof highlightNames, Range[]>;
    ranges = [];
    for (const { bookmark, selection } of marks) {
      if (!selection) continue;
      const range = restoreBookmarkRange(contents, selection);
      if (!range) continue;
      groups[highlightType(bookmark)].push(range);
      ranges.push({ id: bookmark.id, range, size: selection.quote.length });
    }
    ranges.sort((left, right) => left.size - right.size);
    for (const kind of Object.keys(
      highlightNames,
    ) as (keyof typeof highlightNames)[])
      paintHighlight(
        highlightNames[kind],
        groups[kind],
        kind === "combined" ? 1 : 0,
      );
    positionMarkers();
  }

  function clickedText(event: MouseEvent) {
    if (event.defaultPrevented || interactiveTarget(event.target)) return;
    if (event.button !== 0 || !document.getSelection()?.isCollapsed) return;
    const match = ranges.find(({ range }) =>
      Array.from(range.getClientRects()).some((rect) =>
        rectangleContains(rect, event.clientX, event.clientY),
      ),
    );
    if (match) showBookmark(event, match.id);
  }

  contents.addEventListener("click", clickedText, { signal });
  contents.addEventListener("toggle", positionMarkers, {
    signal,
    capture: true,
  });
  const resize =
    typeof ResizeObserver === "function"
      ? new ResizeObserver(positionMarkers)
      : undefined;
  resize?.observe(contents);
  const observeFragments = new MutationObserver(paint);
  observeFragments.observe(contents, { childList: true });

  return {
    update(next: ReaderMark[]) {
      marks = next;
      paint();
    },
    dispose() {
      resize?.disconnect();
      observeFragments.disconnect();
    },
  };
}
