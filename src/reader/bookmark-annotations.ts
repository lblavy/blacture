import {
  type Bookmark,
  type BookmarkEdit,
  type BookmarkRecord,
  type BookmarkSelection,
  type BookmarkTarget,
} from "../domain/bookmarks";
import {
  editBookmark,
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
  type BookmarkMarkSurface,
  type ReaderMark,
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
import "./bookmark-context.css";

export interface BookmarkAnnotationControls {
  tools: HTMLElement;
  highlight: HTMLButtonElement;
  review: HTMLButtonElement;
  note: HTMLButtonElement;
  related?: HTMLButtonElement;
  show: HTMLButtonElement;
  choices: HTMLElement;
  status: HTMLElement;
  markers: HTMLElement;
}

export interface BookmarkNoteContext {
  contents: HTMLElement;
  target: BookmarkTarget;
  bookmark?: Bookmark;
}

interface AnnotationBook {
  key: string;
  manifest: Manifest;
}

interface AnnotationReader {
  contents: HTMLElement;
  header: HTMLElement;
  book: (contents?: HTMLElement) => AnnotationBook | undefined;
  target: (
    selection: BookmarkSelection,
    contents: HTMLElement,
  ) => BookmarkTarget | undefined;
  changed: () => void;
  showMark: (id: string, contents: HTMLElement) => void;
  consultation?: BookmarkMarkSurface;
  openNote?: (source: BookmarkNoteContext) => void;
  related?: (selection: BookmarkSelection, contents: HTMLElement) => void;
}

const visited = "reader-bookmark-visited";
const activeHighlight = "reader-bookmark-active";

interface PickedSelection {
  contents: HTMLElement;
  selection: BookmarkSelection;
}

interface ActiveMarks {
  contents: HTMLElement;
  ids: string[];
}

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
  const surfaces: BookmarkMarkSurface[] = [
    { contents, markers: controls.markers },
  ];
  if (reader.consultation) surfaces.push(reader.consultation);
  const reviewLabel = controls.review.querySelector(
    "[data-annotation-review-label]",
  );
  const marks = mountBookmarkMarks(
    surfaces,
    {
      openMarker(surface, id) {
        clearSelection();
        reader.showMark(id, surface);
      },
      activate: activateMarks,
      repaint: renderActive,
    },
    listeners.signal,
  );
  let reading: AbortController | undefined;
  let contextKey: string | undefined;
  let readingMarks: Promise<void> | undefined;
  const loaded = new Set<string>();
  const paintedMarks = new Map<HTMLElement, ReaderMark[]>();
  let picked: PickedSelection | undefined;
  let pressed: { button: Element; picked: PickedSelection } | undefined;
  let active: ActiveMarks | undefined;
  let revealed: (PickedSelection & { scroll: number }) | undefined;
  let writing: Promise<void> = Promise.resolve();
  let feedback: number | undefined;
  let toolbarFrame: number | undefined;
  let reviewing = false;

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
    clearActive();
    hideToolbar();
    paintHighlight(visited, []);
  }

  function clearActive() {
    active = undefined;
    paintHighlight(activeHighlight, []);
    controls.choices.replaceChildren();
    delete controls.tools.dataset.bookmarkId;
  }

  function hideToolbar() {
    controls.tools.hidden = true;
    controls.tools.removeAttribute("data-anchored");
    delete controls.tools.dataset.annotationMode;
  }

  function clear() {
    reading?.abort();
    contextKey = undefined;
    loaded.clear();
    clearSelection();
    paintedMarks.clear();
    marks.update(paintedMarks);
    displayStatus("");
  }

  function scheduleToolbarPosition() {
    if (controls.tools.hidden || toolbarFrame !== undefined) return;
    toolbarFrame = window.requestAnimationFrame(() => {
      toolbarFrame = undefined;
      positionToolbar();
    });
  }

  function positionedMarks() {
    const current = active;
    return (
      current?.ids.flatMap((id) => {
        const position = marks.get(current.contents, id);
        return position ? [position] : [];
      }) ?? []
    );
  }

  function positionToolbar() {
    if (controls.tools.hidden) return;
    const current = active;
    if (current) {
      const visible = positionedMarks().some(({ range }) =>
        positionSelectionToolbar(
          controls.tools,
          header,
          range,
          current.contents,
        ),
      );
      if (!visible) clearSelection();
      return;
    }
    const selection = document.getSelection();
    if (picked && selection?.rangeCount)
      positionSelectionToolbar(
        controls.tools,
        header,
        selection.getRangeAt(0),
        picked.contents,
      );
  }

  function setReviewLabel(label: string, accessible: string) {
    if (reviewLabel) reviewLabel.textContent = label;
    controls.review.setAttribute("aria-label", accessible);
  }

  function showToolbar(mode: "selection" | "bookmark" | "overlap") {
    controls.tools.hidden = false;
    controls.tools.dataset.annotationMode = mode;
    controls.tools.setAttribute(
      "aria-label",
      mode === "selection" ? "Annoter la sélection" : "Actions du signet",
    );
    controls.highlight.hidden = mode !== "selection";
    controls.review.hidden = mode === "overlap";
    controls.note.hidden = mode === "overlap" || !reader.openNote;
    if (controls.related)
      controls.related.hidden = mode !== "selection" || !reader.related;
    controls.show.hidden = mode !== "bookmark";
    controls.choices.hidden = mode !== "overlap";
    scheduleToolbarPosition();
  }

  function chooseOne(id: string) {
    if (!active?.ids.includes(id)) return;
    active.ids = [id];
    renderActive();
    const first = controls.note.hidden ? controls.review : controls.note;
    first.focus({ preventScroll: true });
  }

  function renderChoices(matches: ReturnType<typeof positionedMarks>) {
    const label = document.createElement("p");
    label.textContent = `${matches.length} signets`;
    const choices = matches.map(({ mark: { bookmark, selection } }) => {
      const option = document.createElement("button");
      option.type = "button";
      option.dataset.bookmarkChoice = bookmark.id;
      const quote = selection?.quote.trim().replace(/\s+/gu, " ");
      option.textContent =
        quote && quote.length > 200
          ? `${quote.slice(0, 130).trimEnd()}… ${quote.slice(-60).trimStart()}`
          : quote || bookmark.excerpt || bookmark.title || "Passage";
      return option;
    });
    controls.choices.replaceChildren(label, ...choices);
  }

  function renderActive() {
    if (!active) return;
    const positions = positionedMarks();
    const [position] = positions;
    if (!position) {
      clearSelection();
      return;
    }
    if (positions.length > 1) {
      paintHighlight(activeHighlight, []);
      renderChoices(positions);
      showToolbar("overlap");
      return;
    }
    const { bookmark } = position.mark;
    active.ids = [bookmark.id];
    controls.tools.dataset.bookmarkId = bookmark.id;
    controls.note.setAttribute(
      "aria-label",
      bookmark.note ? "Modifier la note" : "Ajouter une note",
    );
    setReviewLabel(
      bookmark.toReview ? "Traité" : "À traiter",
      bookmark.toReview
        ? "Marquer le signet comme traité"
        : "Mettre le signet à traiter",
    );
    paintHighlight(activeHighlight, [position.range], 3);
    showToolbar("bookmark");
  }

  function activateMarks(surface: HTMLElement, ids: string[]) {
    clearSelection();
    active = { contents: surface, ids };
    renderActive();
  }

  function findSelection(range: Range) {
    for (const { contents: surface } of surfaces) {
      if (!reader.book(surface)) continue;
      const selection = captureBookmarkSelection(surface, range);
      if (selection) return { contents: surface, selection };
    }
    return undefined;
  }

  function noteLabel({ contents: surface, selection }: PickedSelection) {
    return marks.findExact(surface, selection)?.note
      ? "Modifier la note"
      : "Ajouter une note";
  }

  function selectionChanged() {
    const selection = document.getSelection();
    picked = selection?.rangeCount
      ? findSelection(selection.getRangeAt(0))
      : undefined;
    if (selection && !selection.isCollapsed) clearActive();
    const saved = picked ?? pressed?.picked;
    if (saved) {
      controls.note.setAttribute("aria-label", noteLabel(saved));
      setReviewLabel("À traiter", "Mettre la sélection à traiter");
      showToolbar("selection");
    } else if (!active) hideToolbar();
  }

  function bookContext() {
    const paneBooks = surfaces.map(({ contents: surface }) => ({
      surface,
      book: reader.book(surface),
    }));
    const key = JSON.stringify(paneBooks.map(({ book }) => book?.key));
    return { paneBooks, key };
  }

  function refresh({ paneBooks, key } = bookContext()) {
    reading?.abort();
    const controller = new AbortController();
    reading = controller;
    if (key !== contextKey) {
      if (contextKey !== undefined) clearSelection();
      contextKey = key;
      loaded.clear();
      paintedMarks.clear();
      marks.update(paintedMarks);
    }
    const requests = new Map<string, Promise<ReaderMark[] | undefined>>();
    const paneMarks = paneBooks.map(async ({ surface, book }) => {
      if (!book) return undefined;
      let request = requests.get(book.key);
      if (!request) {
        request = loadMarks(book, controller.signal);
        requests.set(book.key, request);
      }
      return { surface, key: book.key, positions: await request };
    });
    readingMarks = Promise.all(paneMarks).then((next) => {
      if (controller.signal.aborted) return;
      for (const pane of next) {
        if (!pane?.positions) continue;
        paintedMarks.set(pane.surface, pane.positions);
        loaded.add(pane.key);
      }
      marks.update(paintedMarks);
    });
    return readingMarks;
  }

  async function loadMarks(book: AnnotationBook, signal: AbortSignal) {
    const { editionId, workId } = book.manifest;
    try {
      const records = await readBookmarks(workId, signal);
      const old = records.some((record) => markNeedsIndex(record, editionId));
      const index = old
        ? await readReadingIndex(book.key, book.manifest, signal)
        : undefined;
      signal.throwIfAborted();
      return records.flatMap((record) => {
        const mark =
          !record.deleted && positionBookmark(record, editionId, index);
        return mark ? [mark] : [];
      });
    } catch (error) {
      if (!signal.aborted)
        displayStatus(
          error instanceof Error ? error.message : "Signets indisponibles.",
          true,
        );
      return undefined;
    }
  }

  function open() {
    const current = bookContext();
    if (current.key !== contextKey) void refresh(current);
  }

  function activate(edit: BookmarkEdit, message: string) {
    const current = pressed?.picked ?? picked;
    if (!current) return;
    const key = reader.book(current.contents)?.key;
    const target = reader.target(current.selection, current.contents);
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

  function currentMark() {
    if (!active || active.ids.length !== 1) return;
    return marks.get(active.contents, active.ids[0]!)?.mark;
  }

  function toggleReview() {
    const mark = currentMark();
    if (!mark) {
      activate({ toReview: true }, "Passage ajouté aux signets à traiter.");
      return;
    }
    const book = reader.book(active?.contents);
    if (!book || reviewing) return;
    const toReview = !mark.bookmark.toReview;
    reviewing = true;
    controls.review.disabled = true;
    writing = writing.then(async () => {
      try {
        await editBookmark(book.manifest.workId, mark.bookmark.id, {
          toReview,
        });
        reader.changed();
        await refresh();
      } catch (error) {
        if (reader.book()?.key === book.key)
          displayStatus(
            error instanceof Error ? error.message : "Signet non enregistré.",
            true,
          );
      } finally {
        reviewing = false;
        controls.review.disabled = false;
      }
    });
  }

  function openSelectedNote() {
    const mark = currentMark();
    if (active && mark?.selection) {
      startNote(active.contents, mark.selection, mark.bookmark);
      return;
    }
    const selection = pressed?.picked ?? picked;
    if (!selection) return;
    const book = reader.book(selection.contents);
    if (!book) return;
    if (loaded.has(book.key) || !readingMarks) {
      startNote(selection.contents, selection.selection);
      return;
    }
    void readingMarks.then(() => {
      const current = pressed?.picked ?? picked;
      if (
        reader.book(selection.contents)?.key === book.key &&
        loaded.has(book.key) &&
        current === selection
      )
        startNote(selection.contents, selection.selection);
    });
  }

  function startNote(
    surface: HTMLElement,
    selection: BookmarkSelection,
    existing?: Bookmark,
  ) {
    const target = reader.target(selection, surface);
    if (!target || !reader.openNote) return;
    const bookmark = existing ?? marks.findExact(surface, selection);
    clearSelection();
    document.getSelection()?.removeAllRanges();
    reader.openNote({
      contents: surface,
      target,
      ...(bookmark ? { bookmark } : {}),
    });
  }

  function openBookmark() {
    const current = currentMark();
    const surface = active?.contents;
    if (!current || !surface) return;
    clearSelection();
    reader.showMark(current.bookmark.id, surface);
  }

  function findRelated() {
    const current = pressed?.picked ?? picked;
    if (!current || !reader.related) return;
    clearSelection();
    document.getSelection()?.removeAllRanges();
    reader.related(current.selection, current.contents);
  }

  function reveal(selection: BookmarkSelection, surface = contents) {
    const range = restoreBookmarkRange(surface, selection);
    if (!range || !scrollToRange(range, surface, header)) return false;
    paintHighlight(visited, [range], 2);
    revealed = {
      contents: surface,
      selection,
      scroll: readingScrollOffset(surface),
    };
    return true;
  }

  function clearVisitedAfterScroll(surface: HTMLElement) {
    if (
      revealed?.contents === surface &&
      Math.abs(revealed.scroll - readingScrollOffset(surface)) > 8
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
  for (const { contents: surface } of surfaces)
    listenReadingScroll(
      surface,
      () => {
        clearVisitedAfterScroll(surface);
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
      pressed = { button, picked };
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
  controls.review.addEventListener("click", toggleReview, options);
  controls.note.addEventListener("click", openSelectedNote, options);
  controls.related?.addEventListener("click", findRelated, options);
  controls.show.addEventListener("click", openBookmark, options);
  controls.choices.addEventListener(
    "click",
    ({ target }) => {
      const choice =
        target instanceof Element &&
        target.closest<HTMLElement>("[data-bookmark-choice]");
      if (choice && choice.dataset.bookmarkChoice)
        chooseOne(choice.dataset.bookmarkChoice);
    },
    options,
  );
  document.addEventListener(
    "click",
    ({ target }) => {
      if (active && target instanceof Node && !controls.tools.contains(target))
        clearSelection();
    },
    options,
  );
  document.addEventListener(
    "keydown",
    ({ key }) => {
      if (key === "Escape" && active) clearSelection();
    },
    options,
  );

  return {
    open,
    refresh,
    panelChanged,
    clear,
    clearSelection,
    reveal,
    current: (surface?: HTMLElement) => {
      const current = picked ?? revealed;
      return !surface || current?.contents === surface
        ? current?.selection
        : undefined;
    },
    settled: () => writing,
    dispose() {
      clear();
      if (toolbarFrame !== undefined) window.cancelAnimationFrame(toolbarFrame);
      marks.dispose();
      listeners.abort();
    },
  };
}
