import {
  type BookmarkEdit,
  type BookmarkRecord,
  type BookmarkSelection,
  type BookmarkTarget,
} from "../domain/bookmarks";
import {
  readBookmarks,
  readReadingIndex,
  saveBookmarkAnnotation,
  type Manifest,
} from "../storage";
import { setStatusMessage } from "../status-message";
import { positionSelectionToolbar } from "./bookmark-annotation-popup";
import {
  mountBookmarkMarks,
  paintHighlight,
  positionBookmark,
} from "./bookmark-marks";
import {
  captureBookmarkSelection,
  restoreBookmarkRange,
} from "./bookmark-selection";
import { openContainingDetails } from "./references";
import {
  listenReadingScroll,
  readingScrollOffset,
  readingViewport,
  scrollReadingBy,
} from "./viewport";

export interface BookmarkAnnotationControls {
  tools: HTMLElement;
  highlight: HTMLButtonElement;
  review: HTMLButtonElement;
  status: HTMLElement;
  markers: HTMLElement;
}

interface AnnotationReader {
  contents: HTMLElement;
  header: HTMLElement;
  book: () => { key: string; manifest: Manifest } | undefined;
  target: (selection: BookmarkSelection) => BookmarkTarget | undefined;
  changed: () => void;
  showMark: (id: string) => void;
}

const visited = "reader-bookmark-visited";

function scrollToRange(
  range: Range,
  contents: HTMLElement,
  header: HTMLElement,
) {
  openContainingDetails(range.startContainer);
  openContainingDetails(range.endContainer);
  const rect = range.getClientRects()[0];
  if (!rect) return false;
  const table = range.startContainer.parentElement?.closest(".reader-table");
  if (table) {
    const bounds = table.getBoundingClientRect();
    if (rect.left < bounds.left || rect.right > bounds.right)
      table.scrollLeft += rect.left - bounds.left;
  }
  const { top, bottom } = readingViewport(contents, header);
  scrollReadingBy(contents, rect.top - (top + bottom) / 2);
  return true;
}

function markNeedsIndex(record: BookmarkRecord, editionId: string) {
  return !record.deleted && record.portable && record.editionId !== editionId;
}

export function mountBookmarkAnnotations(
  controls: BookmarkAnnotationControls,
  reader: AnnotationReader,
) {
  const { contents, header } = reader;
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  const marks = mountBookmarkMarks(
    contents,
    controls.markers,
    reader.showMark,
    listeners.signal,
  );
  let reading: AbortController | undefined;
  let editionKey: string | undefined;
  let picked: BookmarkSelection | undefined;
  let pressed: { button: Element; selection: BookmarkSelection } | undefined;
  let revealed: BookmarkSelection | undefined;
  let revealScroll = 0;
  let writing: Promise<void> = Promise.resolve();
  let feedback: number | undefined;
  let toolbarFrame: number | undefined;

  function displayStatus(message: string, failed = false) {
    window.clearTimeout(feedback);
    setStatusMessage(controls.status, message, failed);
    feedback = message
      ? window.setTimeout(() => setStatusMessage(controls.status, ""), 3500)
      : undefined;
  }

  function clearSelection() {
    picked = undefined;
    pressed = undefined;
    revealed = undefined;
    controls.tools.hidden = true;
    controls.tools.removeAttribute("data-anchored");
    paintHighlight(visited, []);
  }

  function clear() {
    reading?.abort();
    editionKey = undefined;
    clearSelection();
    marks.update([]);
    displayStatus("");
  }

  function scheduleToolbarPosition() {
    if (controls.tools.hidden || toolbarFrame !== undefined) return;
    toolbarFrame = window.requestAnimationFrame(() => {
      toolbarFrame = undefined;
      const selection = document.getSelection();
      if (picked && selection?.rangeCount)
        positionSelectionToolbar(
          controls.tools,
          header,
          selection.getRangeAt(0),
        );
    });
  }

  function selectionChanged() {
    const selection = document.getSelection();
    picked = selection?.rangeCount
      ? captureBookmarkSelection(contents, selection.getRangeAt(0))
      : undefined;
    controls.tools.hidden = !picked && !pressed;
    scheduleToolbarPosition();
  }

  async function refresh() {
    const book = reader.book();
    if (!book) return;
    const controller = new AbortController();
    reading?.abort();
    reading = controller;
    editionKey = book.key;
    const { editionId, workId } = book.manifest;
    try {
      const records = await readBookmarks(workId, controller.signal);
      const old = records.some((record) => markNeedsIndex(record, editionId));
      const index = old
        ? await readReadingIndex(book.key, book.manifest, controller.signal)
        : undefined;
      controller.signal.throwIfAborted();
      marks.update(
        records.flatMap((record) => {
          const mark =
            !record.deleted && positionBookmark(record, editionId, index);
          return mark ? [mark] : [];
        }),
      );
    } catch (error) {
      if (!controller.signal.aborted)
        displayStatus(
          error instanceof Error ? error.message : "Signets indisponibles.",
          true,
        );
    }
  }

  function open() {
    if (reader.book()?.key !== editionKey) void refresh();
  }

  function activate(edit: BookmarkEdit, message: string) {
    const selection = pressed?.selection ?? picked;
    if (!selection) return;
    const key = reader.book()?.key;
    const target = reader.target(selection);
    clearSelection();
    if (!key || !target) return;
    document.getSelection()?.removeAllRanges();
    writing = writing.then(async () => {
      try {
        await saveBookmarkAnnotation(key, target, edit);
        reader.changed();
        if (reader.book()?.key === key) displayStatus(message);
      } catch (error) {
        if (reader.book()?.key === key)
          displayStatus(
            error instanceof Error ? error.message : "Signet non enregistré.",
            true,
          );
      }
    });
  }

  function reveal(selection: BookmarkSelection) {
    const range = restoreBookmarkRange(contents, selection);
    if (!range || !scrollToRange(range, contents, header)) return false;
    paintHighlight(visited, [range], 2);
    revealed = selection;
    revealScroll = readingScrollOffset(contents);
    return true;
  }

  function clearVisitedAfterScroll() {
    if (
      revealed &&
      Math.abs(revealScroll - readingScrollOffset(contents)) > 8
    ) {
      revealed = undefined;
      paintHighlight(visited, []);
    }
  }

  function panelChanged() {
    paintHighlight(visited, []);
    return refresh();
  }

  function releaseAction(event: Event) {
    if (
      !pressed ||
      (event.target instanceof Node && pressed.button.contains(event.target))
    )
      return;
    pressed = undefined;
    selectionChanged();
  }

  document.addEventListener("selectionchange", selectionChanged, options);
  document.addEventListener("pointerup", releaseAction, options);
  listenReadingScroll(
    contents,
    () => {
      clearVisitedAfterScroll();
      scheduleToolbarPosition();
    },
    listeners.signal,
  );
  window.addEventListener("resize", scheduleToolbarPosition, options);
  window.visualViewport?.addEventListener(
    "scroll",
    scheduleToolbarPosition,
    options,
  );
  window.visualViewport?.addEventListener(
    "resize",
    scheduleToolbarPosition,
    options,
  );

  controls.tools.addEventListener(
    "pointerdown",
    (event) => {
      if (!picked || !(event.target instanceof Element)) return;
      const button = event.target.closest("button");
      if (!button) return;
      pressed = { button, selection: picked };
      event.preventDefault();
    },
    options,
  );
  controls.tools.addEventListener(
    "pointercancel",
    () => {
      pressed = undefined;
      selectionChanged();
    },
    options,
  );
  controls.highlight.addEventListener(
    "click",
    () => activate({ highlighted: true }, "Passage surligné."),
    options,
  );
  controls.review.addEventListener(
    "click",
    () => activate({ toReview: true }, "Passage ajouté aux signets à traiter."),
    options,
  );

  return {
    open,
    refresh,
    panelChanged,
    clear,
    clearSelection,
    reveal,
    current: () => picked ?? revealed,
    settled: () => writing,
    dispose() {
      clear();
      if (toolbarFrame !== undefined) window.cancelAnimationFrame(toolbarFrame);
      marks.dispose();
      listeners.abort();
    },
  };
}
